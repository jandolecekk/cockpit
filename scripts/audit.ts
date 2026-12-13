// The data audit as a readable report: likely duplicate people and topics, people and topics
// nobody mentions, quiet active projects, old undated tasks, forgotten waiting tasks, links to
// projects that no longer exist, context without a source (lib/audit.ts). Read-only: it opens the
// database read-only (no migration, no write), and it is a report, not a check, so findings never
// fail it (exit code 0; 1 only when it cannot run, e.g. a database from an older version).
//   npm run audit:data                 the report, in the config's language
//   npm run audit:data -- --json       the same as JSON, every finding
//   npm run audit:data -- --limit 5    at most 5 findings of each kind
// The /audit skill walks through the findings with you and applies only the fixes you approve.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");

const args = process.argv.slice(2);
const json = args.includes("--json");
const at = args.indexOf("--limit");
const limitArg = at >= 0 ? Number(args[at + 1]) : NaN;

const { getConfig } = await import("../lib/config.ts");
const { dbPath } = await import("../lib/db.ts");

const pl = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

const TEXT = {
  en: {
    title: (d: string) => `cockpit data audit · ${d}`,
    readOnly: "Read-only: nothing was changed.",
    noDb: "No database yet: nothing to audit. Run /sync first.",
    oldSchema: (detail: string) => `This database was written by an older cockpit (${detail}). Open the app or run any cockpit command once to bring it up to date, then audit again. Nothing was changed.`,
    clean: "Nothing to report. The data looks tidy.",
    total: (n: number) => `${n} ${n === 1 ? "finding" : "findings"}. In Claude Code, /audit goes through them with you and applies only the fixes you approve.`,
    more: (n: number) => `… and ${n} more (--limit or --json lists them)`,
    days: (n: number) => `${n} ${n === 1 ? "day" : "days"}`,
    mentions: (n: number) => `${n} ${n === 1 ? "mention" : "mentions"}`,
    person: "person",
    topic: "topic",
    reason: { same_name: "same name", alias: "answers to the other's name", first_name: "bare first name", similar: "similar spelling" },
    created: (d: string) => `added ${d}`,
    lastMention: (d: string, days: string) => `last mention ${d} (${days} ago)`,
    lastActivity: (d: string, days: string) => `last activity ${d} (${days} ago)`,
    noActivity: (d: string) => `no activity at all, last edited ${d}`,
    untouched: (days: string) => `untouched for ${days}`,
    waitingOn: (who: string) => `waiting on ${who}`,
    project: (slug: string) => `project "${slug}"`,
    items: (n: number) => `${n} ${n === 1 ? "item" : "items"}`,
    kinds: {
      duplicate_entity: "Likely duplicate people and topics",
      entity_never_mentioned: "People and topics with no mention at all",
      entity_quiet: (d: number) => `People and topics not mentioned for over ${d} days`,
      project_quiet: (d: number) => `Active projects with no activity for over ${d} days`,
      task_old_undated: (d: number) => `Open tasks without a due date, untouched for over ${d} days`,
      task_waiting_stale: (d: number) => `Waiting tasks with no follow-up for ${d} days or more`,
      task_missing_project: "Tasks whose project does not exist",
      context_missing_project: "Context linked to a project that does not exist",
      context_no_source: "Context without a source",
    },
    fix: {
      duplicate_entity: "merge the first into the second (merge_entities); the old name stays findable",
      entity_never_mentioned: "merge it if it duplicates someone; otherwise it can stay",
      entity_quiet: "nothing to fix; worth knowing",
      project_quiet: "pause it, or mark it done (upsert_project); its history stays",
      task_old_undated: "give it a due date, or drop it (never deleted)",
      task_waiting_stale: "nudge again, mark the reply, or give up (drop)",
      task_missing_project: "re-create the project (upsert_project), or move the task to another one",
      context_missing_project: "re-create the project (upsert_project) so the items show on its timeline",
      context_no_source: "every item should carry its source; never invent one",
    },
  },
  cs: {
    title: (d: string) => `cockpit: audit dat · ${d}`,
    readOnly: "Jen čtení: nic se nezměnilo.",
    noDb: "Zatím žádná databáze, není co kontrolovat. Nejdřív spusť /sync.",
    oldSchema: (detail: string) => `Tuhle databázi zapsala starší verze cockpitu (${detail}). Jednou otevři aplikaci nebo spusť jiný příkaz cockpitu, aby se aktualizovala, a pak audit zopakuj. Nic se nezměnilo.`,
    clean: "Nic k nahlášení. Data vypadají uklizeně.",
    total: (n: number) => `${n} ${pl(n, "nález", "nálezy", "nálezů")}. V Claude Code je s tebou /audit projde a provede jen opravy, které schválíš.`,
    more: (n: number) => `… a ${n} ${pl(n, "další", "další", "dalších")} (vypíše je --limit nebo --json)`,
    days: (n: number) => `${n} ${pl(n, "den", "dny", "dní")}`,
    mentions: (n: number) => `${n} ${pl(n, "zmínka", "zmínky", "zmínek")}`,
    person: "člověk",
    topic: "téma",
    reason: { same_name: "stejné jméno", alias: "odpovídá jménu toho druhého", first_name: "samotné křestní jméno", similar: "podobný zápis" },
    created: (d: string) => `přidáno ${d}`,
    lastMention: (d: string, days: string) => `naposledy zmíněno ${d} (před ${days})`,
    lastActivity: (d: string, days: string) => `poslední aktivita ${d} (před ${days})`,
    noActivity: (d: string) => `zatím žádná aktivita, naposledy upraveno ${d}`,
    untouched: (days: string) => `beze změny ${days}`,
    waitingOn: (who: string) => `čeká se na: ${who}`,
    project: (slug: string) => `projekt „${slug}“`,
    items: (n: number) => `${n} ${pl(n, "položka", "položky", "položek")}`,
    kinds: {
      duplicate_entity: "Pravděpodobně zdvojení lidé a témata",
      entity_never_mentioned: "Lidé a témata bez jediné zmínky",
      entity_quiet: (d: number) => `Lidé a témata bez zmínky déle než ${d} dní`,
      project_quiet: (d: number) => `Aktivní projekty bez aktivity déle než ${d} dní`,
      task_old_undated: (d: number) => `Otevřené tasky bez termínu, beze změny déle než ${d} dní`,
      task_waiting_stale: (d: number) => `Čekající tasky bez připomenutí ${d} a více dní`,
      task_missing_project: "Tasky, jejichž projekt neexistuje",
      context_missing_project: "Kontext odkazující na neexistující projekt",
      context_no_source: "Kontext bez zdroje",
    },
    fix: {
      duplicate_entity: "sloučit první do druhého (merge_entities); staré jméno zůstane dohledatelné",
      entity_never_mentioned: "sloučit, pokud jde o duplicitu; jinak může zůstat",
      entity_quiet: "není co opravovat; jen pro přehled",
      project_quiet: "pozastavit, nebo označit jako hotový (upsert_project); historie zůstane",
      task_old_undated: "dát mu termín, nebo ho zahodit (nic se nemaže)",
      task_waiting_stale: "připomenout se znovu, zaznamenat odpověď, nebo to vzdát (zahodit)",
      task_missing_project: "znovu založit projekt (upsert_project), nebo task přesunout jinam",
      context_missing_project: "znovu založit projekt (upsert_project), aby se položky ukázaly v jeho timeline",
      context_no_source: "každá položka má nést svůj zdroj; nikdy ho nevymýšlej",
    },
  },
};

const file = dbPath();
const tx = TEXT[getConfig().language === "cs" ? "cs" : "en"];

if (!fs.existsSync(file)) {
  // Opening would create an empty database; an audit never writes.
  if (json) console.log(JSON.stringify({ error: "no database", findings: [] }, null, 2));
  else console.log(`\n${tx.noDb}\n`);
  process.exit(0);
}

const { runAudit, FINDING_KINDS } = await import("../lib/audit.ts");
type Finding = import("../lib/audit.ts").Finding;
type FindingKind = import("../lib/audit.ts").FindingKind;

let report: ReturnType<typeof runAudit>;
try {
  // Opened read-only, not through getDb(): the audit never creates a table, migrates or writes.
  const db = new DatabaseSync(file, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000");
  // Text: 20 per kind unless --limit says otherwise; JSON: every finding unless --limit.
  report = runAudit({ db, limit: Number.isInteger(limitArg) && limitArg >= 0 ? limitArg : json ? null : 20 });
  db.close();
} catch (e) {
  // Not a finding: the audit could not run at all. A missing table or column = a database from an older version.
  const msg = e instanceof Error ? e.message : String(e);
  const old = /no such (table|column)/i.test(msg);
  if (json) console.log(JSON.stringify({ error: old ? "old schema" : "audit failed", detail: msg, findings: [] }, null, 2));
  else if (old) console.log(`\n${tx.oldSchema(msg)}\n`);
  console.error(`audit failed: ${msg}`);
  process.exit(1);
}

if (json) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const th = report.thresholds;
const heading = (k: FindingKind): string => {
  const h = tx.kinds[k];
  if (typeof h === "string") return h;
  const days = { entity_quiet: th.entity_quiet_days, project_quiet: th.project_quiet_days, task_old_undated: th.old_undated_days, task_waiting_stale: th.waiting_quiet_days }[k as string] ?? 0;
  return h(days);
};
const kindName = (k: string | undefined) => (k === "person" ? tx.person : k === "topic" ? tx.topic : k ?? "");
const q = (s: string) => `"${s}"`;

function line(f: Finding): string {
  const [a, b] = f.items;
  switch (f.kind) {
    case "duplicate_entity":
      return `${q(a.name)} (${kindName(a.kind)}, ${tx.mentions(f.mentions![0])}) → ${q(b.name)} (${tx.mentions(f.mentions![1])}) · ${tx.reason[f.reason!]}`;
    case "entity_never_mentioned":
      return `${q(a.name)} (${kindName(a.kind)}, ${tx.created(f.since!)})`;
    case "entity_quiet":
      return `${q(a.name)} (${kindName(a.kind)}, ${tx.mentions(f.mentions![0])}) · ${tx.lastMention(f.since!, tx.days(f.days!))}`;
    case "project_quiet":
      return `${a.name} (${a.id}) · ${f.never_active ? tx.noActivity(f.since!) : tx.lastActivity(f.since!, tx.days(f.days!))}`;
    case "task_old_undated":
      return `#${a.id} ${a.name}${a.project ? ` [${a.project}]` : ""} · ${tx.untouched(tx.days(f.days!))}`;
    case "task_waiting_stale":
      return `#${a.id} ${a.name}${a.project ? ` [${a.project}]` : ""}${a.waiting_on ? ` · ${tx.waitingOn(a.waiting_on)}` : ""} · ${tx.untouched(tx.days(f.days!))}`;
    case "task_missing_project":
      return `#${a.id} ${a.name} → ${tx.project(String(b.id))}`;
    case "context_missing_project": {
      const n = (f.item_count ?? f.items.length) - 1;
      const ids = f.items.slice(1, 9).map((i) => `#${i.id}`).join(", ");
      return `${tx.project(String(a.id))}: ${tx.items(n)} (${ids}${n > 8 ? ", …" : ""})`;
    }
    case "context_no_source":
      return `#${a.id} ${a.name} (${a.kind}, ${f.since})`;
  }
}

console.log(`\n${tx.title(report.today)}\n${tx.readOnly}\n`);
if (!report.total) {
  console.log(`${tx.clean}\n`);
  process.exit(0);
}
for (const k of FINDING_KINDS) {
  const n = report.counts[k];
  if (!n) continue;
  const shown = report.findings.filter((f) => f.kind === k);
  console.log(`${heading(k)} (${n})`);
  console.log(`  \x1b[2m→ ${tx.fix[k]}\x1b[0m`);
  for (const f of shown) console.log(`  • ${line(f)}`);
  if (n > shown.length) console.log(`  ${tx.more(n - shown.length)}`);
  console.log("");
}
console.log(`${tx.total(report.total)}\n`);
