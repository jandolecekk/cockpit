// Privacy guard for commits and pushes. Run by the git hooks in scripts/git-hooks/
// (enabled with `git config core.hooksPath scripts/git-hooks`, which `npm run setup` does).
//
// Blocks added lines, file names and commit messages that contain:
//   - full names of people and project slugs/names from the local cockpit database,
//     folders in the config's `exclude`, and terms in the config's `guard.block`;
//   - home paths (/Users/<name>, /home/<name>, C:\Users\<name>);
//   - e-mail addresses other than noreply and example addresses;
//   - secrets (API keys, tokens, private keys).
// It also blocks files that hold the user's own data, whatever their content: anything under data/,
// private/ or logs/, database files (*.db, *.sqlite), cockpit.config.json (and its .bak) and CLAUDE.local.md.
// It also requires a noreply author and committer e-mail (e.g. <id>+<user>@users.noreply.github.com).
// `history` checks commits that never passed the hooks (merges made on github.com, other clones):
// noreply e-mails and no private files. CI runs it on every pull request and push to main.
// Nothing personal lives here: names come from data/cockpit.db and cockpit.config.json at run time.
// In a linked git worktree both are read from the main checkout as well (scripts/guard-source.ts);
// COCKPIT_DB and COCKPIT_CONFIG add another database and config, they never replace those.
// Former project names are blocked too. When no usable database is found, a commit or push
// warns loudly, or is refused when `git config cockpit.requireDatabase true` is set (setup does).
//
//   node scripts/guard.ts pre-commit          staged changes + author/committer e-mail
//   node scripts/guard.ts commit-msg <file>   the commit message
//   node scripts/guard.ts pre-push <remote>   every commit about to be pushed (ref lines on stdin)
//   node scripts/guard.ts scan [paths...]     every tracked file (or the given ones), for a one-off check
//   node scripts/guard.ts history [range]     every commit in HEAD (or the git log range): e-mails and private files
//   node scripts/guard.ts check-text          text on stdin, used by the tests
//   node scripts/guard.ts check-diff          a unified diff on stdin, used by the tests
//
// False positives: add the exact matched text to scripts/git-hooks/allowlist.txt (public, generic
// terms only) or to `guard.allow` in cockpit.config.json (private). Bypass once: --no-verify.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const REPO = path.resolve(import.meta.dirname, "..");
process.env.COCKPIT_HOME ||= REPO;
const { guardSource, guardTables, requiresDatabase, GUARD_TABLES } = await import("./guard-source.ts");
const SOURCE = guardSource(REPO);
const { expandHome } = await import("../lib/config.ts");

type Finding = { where: string; rule: string; match: string; line?: string };

// ---------- helpers ----------
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function git(args: string[], input?: string): string {
  const r = spawnSync("git", args, { cwd: REPO, encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
  return r.stdout;
}

function readList(file: string): string[] {
  try {
    return fs
      .readFileSync(file, "utf8")
      .split("\n")
      .map((l) => l.replace(/#.*/, "").trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

// ---------- terms from the local cockpit ----------
type Term = { term: string; why: string; re: RegExp };

function termRegex(term: string): RegExp {
  // Diacritics- and case-insensitive (input is folded), whole words only; the parts of a
  // multi-word name may be joined by spaces, dots, dashes or underscores.
  const parts = fold(term).split(/[\s._-]+/).filter(Boolean).map(escape);
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join("[\\s._-]+")}(?![\\p{L}\\p{N}])`, "u");
}

type GuardConfig = { exclude?: string[]; guard?: { block?: string[]; allow?: string[] } };
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Config files that exist but cannot be read: their exclude and guard.block are not checked. */
const brokenConfigs: string[] = [];
let CONFIGS: GuardConfig[] | null = null;
/**
 * Every config file found (main checkout, this working tree, COCKPIT_CONFIG), not just the first.
 * guard.allow counts only from a trusted one: a linked worktree's own config may add terms to
 * block, never let anything through.
 */
function loadConfigs(): GuardConfig[] {
  if (CONFIGS) return CONFIGS;
  CONFIGS = [];
  for (const { file, trusted } of SOURCE.configs) {
    try {
      const c = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error("not an object");
      CONFIGS.push({ exclude: list(c.exclude), guard: { block: list(c.guard?.block), allow: trusted ? list(c.guard?.allow) : [] } });
    } catch {
      brokenConfigs.push(file);
    }
  }
  return CONFIGS;
}

/** Former names of a project, as lib/db.ts stores them: a JSON array in projects.former_names. */
function formerNames(value: unknown): string[] {
  try {
    const list = JSON.parse(String(value ?? "[]"));
    return Array.isArray(list) ? list.filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

function loadTerms(): { terms: Term[]; notes: string[]; noDatabase: boolean } {
  const notes: string[] = [];
  const raw: { term: string; why: string }[] = [];
  const multiWord = (s: string) => fold(s).split(/[\s._-]+/).filter(Boolean).length >= 2;

  // "No database" is decided from what could be read, not from which files exist: a file
  // without the cockpit tables holds no names. Tables with zero rows are a fresh install.
  // In a linked worktree its own database is read for names but does not count: only the main
  // checkout's, or the one COCKPIT_DB names, can vouch that the user's names were checked.
  let usable = 0;
  for (const { file: dbFile, trusted } of SOURCE.dbs) {
    // A file that is not an SQLite database throws here or on the first query: the guard then fails.
    const db = new DatabaseSync(dbFile, { readOnly: true });
    try {
      const has = guardTables(db);
      if (has.size === GUARD_TABLES.length && trusted) usable++;
      else if (has.size === GUARD_TABLES.length) notes.push(`${dbFile} is this worktree's own database: it does not count, your names are in the main checkout's`);
      // Only just created (a dev server that never opened a page), or not a cockpit database at all.
      else notes.push(`${dbFile} has no cockpit tables (${GUARD_TABLES.filter((t) => !has.has(t)).join(", ")} missing): no names read from it`);
      // People: full names, multi-word aliases and slugs only, so made-up first names in
      // examples (Anna, Ben, ...) never trip the guard.
      for (const p of has.has("entities") ? (db.prepare("SELECT name, slug, aliases FROM entities WHERE kind = 'person'").all() as any[]) : []) {
        for (const t of [p.name, p.slug, ...String(p.aliases ?? "").split(",")]) {
          if (t && multiWord(t)) raw.push({ term: t.trim(), why: "person in your cockpit" });
        }
      }
      // Projects: slug, display name and former names; the repo's own project is skipped. Only
      // the main checkout says which one that is: a worktree's folder can have any name, also
      // that of a private project, which must stay checked.
      const own = SOURCE.main;
      const hasFormer = (db.prepare("PRAGMA table_info(projects)").all() as any[]).some((c) => c.name === "former_names");
      const rows = has.has("projects")
        ? (db.prepare(`SELECT slug, name, folder, ${hasFormer ? "former_names" : "NULL AS former_names"} FROM projects`).all() as any[])
        : [];
      for (const p of rows) {
        const folder = p.folder ? path.resolve(expandHome(p.folder)) : null;
        if (p.slug === path.basename(own) || folder === own) continue;
        raw.push({ term: p.slug, why: "project in your cockpit" });
        if (p.name && fold(p.name) !== fold(p.slug)) raw.push({ term: p.name, why: "project in your cockpit" });
        for (const f of formerNames(p.former_names)) raw.push({ term: f, why: "former project name in your cockpit" });
      }
    } finally {
      db.close();
    }
  }
  for (const f of SOURCE.tracked) notes.push(`${f} is tracked by git, so it is not trusted and was not read`);
  if (SOURCE.missingEnv.db) notes.push(`no database at ${SOURCE.missingEnv.db} (COCKPIT_DB)`);
  if (!usable) notes.push("no usable cockpit database found: names and projects are not checked");

  for (const c of loadConfigs()) {
    for (const f of c.exclude ?? []) raw.push({ term: f, why: "excluded folder (config)" });
    for (const t of c.guard?.block ?? []) raw.push({ term: t, why: "guard.block (config)" });
  }

  const seen = new Set<string>();
  const terms: Term[] = [];
  for (const { term, why } of raw) {
    const key = fold(term);
    if (key.length < 3 || seen.has(key)) continue;
    seen.add(key);
    terms.push({ term, why, re: termRegex(term) });
  }
  return { terms, notes, noDatabase: !usable };
}

function loadAllow(): Set<string> {
  const allow = loadConfigs().flatMap((c) => c.guard?.allow ?? []);
  const list = [...readList(path.join(REPO, "scripts", "git-hooks", "allowlist.txt")), ...allow];
  return new Set(list.map(fold));
}

// ---------- patterns ----------
const PLACEHOLDER_USERS = new Set(["you", "your-name", "yourname", "your_name", "me", "name", "user", "username", "example", "runner", "shared", "x", "...", "<name>", "<you>", "<user>", "$user", "${user}"]);
const HOME_PATH = /(?:\/Users\/|\/home\/|[A-Za-z]:\\\\?Users\\\\?)([^\s/\\'"`)<>]+)/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const SAFE_EMAIL = [
  /@users\.noreply\.(github|gitlab)\.com$/i,
  /^no-?reply@/i,
  /@(?:[\w-]+\.)*example\.(com|org|net)$/i,
  /\.(test|example|invalid|localhost)$/i,
  /^git@/i,
];
const SECRETS: [string, RegExp][] = [
  ["private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ["Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["OpenAI-style key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Stripe live key", /\b[rs]k_live_[0-9A-Za-z]{20,}/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["credential assignment", /\b(?:api[_-]?key|secret|token|passw(?:or)?d|client[_-]?secret)["']?\s*[:=]\s*["'][^"'\s$<{]{16,}["']/i],
];

// ---------- checks ----------
let TERMS: Term[] | null = null;
let ALLOW: Set<string> | null = null;
const notes: string[] = [];
let noDatabase = false;
function ready() {
  if (TERMS) return;
  const t = loadTerms();
  TERMS = t.terms;
  noDatabase = t.noDatabase;
  notes.push(...t.notes);
  ALLOW = loadAllow();
}
const allowed = (s: string) => ALLOW!.has(fold(s));

function checkText(text: string, where: string, out: Finding[]) {
  ready();
  const folded = fold(text);
  const hit = new Set<number>(); // a full name and its slug match the same text: report it once
  for (const t of TERMS!) {
    const m = folded.match(t.re);
    if (!m || hit.has(m.index!) || allowed(m[0]) || allowed(t.term)) continue;
    hit.add(m.index!);
    out.push({ where, rule: t.why, match: t.term, line: text });
  }
  for (const m of text.matchAll(HOME_PATH)) {
    const user = m[1].toLowerCase();
    if (!PLACEHOLDER_USERS.has(user) && !allowed(m[0])) out.push({ where, rule: "home path", match: m[0], line: text });
  }
  for (const m of text.matchAll(EMAIL)) {
    if (!SAFE_EMAIL.some((r) => r.test(m[0])) && !allowed(m[0])) out.push({ where, rule: "e-mail address", match: m[0], line: text });
  }
  for (const [name, re] of SECRETS) {
    const m = text.match(re);
    if (m && !allowed(m[0])) out.push({ where, rule: `secret (${name})`, match: m[0].slice(0, 12) + "…", line: undefined });
  }
}

/** Files with the user's own data: the database and its backups, config, private notes, logs. */
const PRIVATE_FILE = /(^|\/)(data|private|logs)\/|\.(db|sqlite3?)(-wal|-shm|-journal)?$|(^|\/)(\.?cockpit\.config\.json(\.[\w.-]+)?|CLAUDE\.local\.md)$/i;

function checkPath(file: string, where: string, out: Finding[]) {
  checkText(file, `${where} (file name)`, out);
  if (PRIVATE_FILE.test(file)) out.push({ where, rule: "private file (your cockpit data, config, notes or logs)", match: file, line: undefined });
}

/** Added files and lines of a unified diff (-U0), with file and line number. */
function checkDiff(diff: string, prefix: string, out: Finding[]) {
  let file = "";
  let line = 0;
  for (const l of diff.split("\n")) {
    // Every changed file has a "diff --git" header; binary files have no "+++" line, so names are checked here.
    const header = l.match(/^diff --git "?a\/.*?"? "?b\/(.*?)"?$/);
    if (header) {
      file = header[1];
      checkPath(file, `${prefix}${file}`, out);
      continue;
    }
    if (l.startsWith("+++ ")) {
      const to = l.slice(4).replace(/^"?b\//, "").replace(/"$/, "");
      if (to !== "/dev/null") file = to;
      continue;
    }
    if (l.startsWith("--- ")) continue;
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) {
      line = Number(h[1]);
      continue;
    }
    if (l.startsWith("+")) {
      checkText(l.slice(1), `${prefix}${file}:${line}`, out);
      line++;
    }
  }
}

function checkMessage(msg: string, where: string, out: Finding[]) {
  const body = msg
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n");
  body.split("\n").forEach((l, i) => checkText(l, `${where}, line ${i + 1}`, out));
}

const NOREPLY = /@users\.noreply\.(github|gitlab)\.com$/i;
function checkIdentity(email: string, who: string, where: string, out: Finding[]) {
  if (!NOREPLY.test(email)) out.push({ where, rule: `${who} e-mail is not a noreply address`, match: email });
}

const identEmail = (ident: string) => ident.match(/<([^>]*)>/)?.[1] ?? "";

// ---------- modes ----------
function preCommit(out: Finding[]) {
  checkIdentity(identEmail(git(["var", "GIT_AUTHOR_IDENT"])), "author", "commit", out);
  checkIdentity(identEmail(git(["var", "GIT_COMMITTER_IDENT"])), "committer", "commit", out);
  const diff = git(["diff", "--cached", "-U0", "--no-color", "--no-ext-diff", "--diff-filter=ACMR", "--no-renames"]);
  checkDiff(diff, "", out);
}

function commitMsg(file: string, out: Finding[]) {
  checkMessage(fs.readFileSync(file, "utf8"), "commit message", out);
}

// Merges and edits made on github.com are committed by GitHub itself.
const GITHUB_COMMITTER = "noreply@github.com";
const ZERO = /^0+$/;
function prePush(remote: string, stdin: string, out: Finding[]) {
  const protectedBranches = (() => {
    const r = spawnSync("git", ["config", "--get-all", "cockpit.protectedBranch"], { cwd: REPO, encoding: "utf8" });
    return r.status === 0 ? r.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : [];
  })();
  for (const refLine of stdin.split("\n").filter(Boolean)) {
    const [, localSha, remoteRef, remoteSha] = refLine.split(" ");
    if (!localSha || ZERO.test(localSha)) continue; // branch deletion
    const branch = remoteRef.replace(/^refs\/heads\//, "");
    if (protectedBranches.includes(branch)) {
      out.push({
        where: remoteRef,
        rule: `direct push to protected branch "${branch}"`,
        match: `push a feature branch and open a pull request (unset with: git config --unset-all cockpit.protectedBranch)`,
      });
    }
    // Only commits the remote does not have yet: after a rebase the old tip is not an ancestor,
    // so a plain old..new range would re-check everything merged into the base since then.
    const range =
      remoteSha && !ZERO.test(remoteSha) && spawnSync("git", ["cat-file", "-e", remoteSha], { cwd: REPO }).status === 0
        ? [localSha, "--not", remoteSha, `--remotes=${remote}`]
        : [localSha, "--not", `--remotes=${remote}`];
    const shas = git(["rev-list", ...range]).split("\n").filter(Boolean);
    for (const sha of shas) {
      const short = sha.slice(0, 8);
      const [ae, ce] = git(["log", "-1", "--format=%ae%n%ce", sha]).split("\n");
      checkIdentity(ae, "author", `commit ${short}`, out);
      if (ce !== GITHUB_COMMITTER) checkIdentity(ce, "committer", `commit ${short}`, out);
      checkMessage(git(["log", "-1", "--format=%B", sha]), `commit ${short} message`, out);
      const diff = git(["diff-tree", "-p", "-U0", "--no-color", "--no-ext-diff", "--no-renames", "--root", "--no-commit-id", "-r", sha]);
      checkDiff(diff, `commit ${short}: `, out);
    }
  }
}

function history(range: string[], out: Finding[]) {
  const log = git(["log", "--format=%x1e%h%x1f%ae%x1f%ce", "--name-only", "--no-renames", ...(range.length ? range : ["HEAD"])]);
  for (const rec of log.split("\x1e").filter((r) => r.trim())) {
    const [head, ...files] = rec.trim().split("\n");
    const [short, ae, ce] = head.split("\x1f");
    checkIdentity(ae, "author", `commit ${short}`, out);
    if (ce !== GITHUB_COMMITTER) checkIdentity(ce, "committer", `commit ${short}`, out);
    for (const f of files.filter(Boolean)) checkPath(f, `commit ${short}`, out);
  }
}

function scan(paths: string[], out: Finding[]) {
  const files = paths.length ? paths : git(["ls-files", "-z"]).split("\0").filter(Boolean);
  for (const f of files) {
    const abs = path.join(REPO, f);
    checkPath(f, f, out);
    let buf: Buffer;
    try {
      buf = fs.readFileSync(abs);
    } catch {
      continue;
    }
    if (buf.includes(0)) continue; // binary
    buf
      .toString("utf8")
      .split("\n")
      .forEach((l, i) => checkText(l, `${f}:${i + 1}`, out));
  }
}

// ---------- main ----------
const [mode, ...rest] = process.argv.slice(2);
const findings: Finding[] = [];
try {
  if (mode === "pre-commit") preCommit(findings);
  else if (mode === "commit-msg") commitMsg(rest[0], findings);
  else if (mode === "pre-push") prePush(rest[0] ?? "origin", fs.readFileSync(0, "utf8"), findings);
  else if (mode === "scan") scan(rest, findings);
  else if (mode === "history") history(rest, findings);
  else if (mode === "check-text") checkMessage(fs.readFileSync(0, "utf8"), "stdin", findings);
  else if (mode === "check-diff") checkDiff(fs.readFileSync(0, "utf8"), "", findings);
  else {
    console.error("usage: node scripts/guard.ts pre-commit | commit-msg <file> | pre-push <remote> | scan [paths...] | history [range] | check-text | check-diff");
    process.exit(2);
  }
  ready(); // a commit or push with nothing to check still says what was not checked
} catch (e) {
  // Also a database that cannot be read (corrupt, not SQLite): nothing was checked, so nothing passes.
  console.error(`\x1b[31mcockpit guard failed:\x1b[0m ${(e as Error).message}\n  Bypass once with --no-verify if you are sure.`);
  process.exit(1);
}

const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[1;33m${s}\x1b[0m`;
const gate = mode === "pre-commit" || mode === "pre-push";
const act = mode === "pre-push" ? "push" : "commit";
/** `git config cockpit.requireDatabase true` (npm run setup sets it): no usable database = no commit, no push. */
const requireDatabase = gate && noDatabase && requiresDatabase(REPO);
// A config that exists but cannot be parsed drops its exclude and guard.block: never silently.
// Only the owner has such a file, so a commit or push is refused; a scan says it loudly.
const brokenConfig = gate && brokenConfigs.length > 0;
for (const file of brokenConfigs)
  console.error(`
${gate ? red(`✗ cockpit guard blocked this ${act}: ${file} cannot be read as JSON`) : yellow(`⚠ cockpit guard: ${file} cannot be read as JSON`)}
  Its "exclude" folders and "guard.block" terms were NOT checked. Fix the file (a stray comma?) and try again.
`);
// A private file that git tracks is ignored as a source; say so, it should not be in the repo at all.
for (const file of SOURCE.tracked)
  console.error(`
${yellow(`⚠ cockpit guard: ${file} is tracked by git, so it was NOT read`)}
  A database or config that comes with a branch cannot say which names to block or let through.
  Remove it from the repository (git rm --cached) and keep your own copy git-ignored.
`);
// A commit or push that checked no names must say so where it cannot be missed. CI has no
// database by design, and a scan there (or of a fresh clone) keeps the quiet note.
const loud = noDatabase && gate && (requireDatabase || !process.env.CI);
if (loud) {
  const why = notes.filter((n) => !n.startsWith("no usable") && !n.includes("tracked by git")).map((n) => `\n  ${n}.`).join("");
  console.error(`
${requireDatabase ? red(`✗ cockpit guard blocked this ${act}: names and projects could NOT be checked`) : yellow(`⚠ cockpit guard: names and projects were NOT checked in this ${act}`)}
  No usable cockpit database found (looked for ${SOURCE.dbPlaces.join(", ")}).${why}
  Home paths, e-mails, secrets and private files were still checked.
  Fix: npm run setup creates the database; or point COCKPIT_DB at it. npm run doctor shows what the guard sees.${
    requireDatabase
      ? "\n  This clone requires a database (git config cockpit.requireDatabase true). Turn that off only if you have no cockpit data:\n    git config --unset cockpit.requireDatabase"
      : "\n  To refuse such commits and pushes instead of warning: git config cockpit.requireDatabase true"
  }
`);
} else for (const n of notes) if (!n.includes("tracked by git")) console.error(dim(`cockpit guard: ${n}`));
if (findings.length) {
  const what = mode === "pre-push" ? "push" : mode === "scan" || mode === "history" || mode.startsWith("check-") ? "check" : "commit";
  console.error(`\n${red(`✗ cockpit guard blocked this ${what}`)}: ${findings.length} problem(s).\n`);
  for (const f of findings.slice(0, 50)) {
    console.error(`  ${f.where}\n    ${f.rule}: ${f.match}`);
    if (f.line) console.error(dim(`    ${f.line.trim().slice(0, 160)}`));
  }
  if (findings.length > 50) console.error(`  … and ${findings.length - 50} more`);
  console.error(`
  Fix: remove or neutralise it (made-up names, ~ instead of a home path, a noreply e-mail).
  False positive: add the matched text to scripts/git-hooks/allowlist.txt (generic terms only)
    or to "guard": { "allow": [...] } in cockpit.config.json (private).
  Wrong author e-mail: git config user.email <id>+<user>@users.noreply.github.com
  Bypass once, only if you are sure: git ${what === "push" ? "push" : "commit"} --no-verify
`);
  process.exit(1);
}
if (requireDatabase || brokenConfig) process.exit(1);
if (mode === "scan" || mode === "history" || mode === "check-text") console.error("✓ cockpit guard: nothing personal or secret found");
