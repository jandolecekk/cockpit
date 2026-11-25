// Create a project for every folder in the projects root (name from its CLAUDE.md heading).
// Safe to re-run: only fills fields that are empty.
//   node scripts/seed.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");
const { getConfig, expandHome } = await import("../lib/config.ts");
const { getProject, upsertProject } = await import("../lib/db.ts");

const cfg = getConfig();
const root = expandHome(cfg.projectsRoot);
const skip = new Set([...cfg.exclude, "scratch"]);
let created = 0;

for (const d of fs.readdirSync(root, { withFileTypes: true })) {
  if (!d.isDirectory() || d.name.startsWith(".") || skip.has(d.name)) continue;
  const dir = path.join(root, d.name);
  const md = path.join(dir, "CLAUDE.md");
  let name = d.name;
  let summary: string | undefined;
  if (fs.existsSync(md)) {
    const heading = fs.readFileSync(md, "utf8").match(/^#\s+(.+)$/m)?.[1]?.trim();
    if (heading) {
      const [head, ...rest] = heading.split(/\s+[—–-]\s+|:\s+/);
      name = head.trim() || name;
      if (rest.length) summary = rest.join(" – ").trim();
    }
  }
  const existing = getProject(d.name);
  const lastActivity = fs.statSync(dir).mtime.toISOString();
  upsertProject({
    slug: d.name,
    name: existing && existing.name !== existing.slug ? undefined : name,
    summary: existing?.summary ? undefined : summary,
    folder: dir.replace(os.homedir(), "~"),
    last_activity: lastActivity,
  });
  if (!existing) created++;
}
console.log(`seeded: ${created} new project(s) from ${root.replace(os.homedir(), "~")}`);
