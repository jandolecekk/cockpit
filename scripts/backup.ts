// Saves today's copy of the database in data/backups and lists the backups. Every /sync does
// this on its own (record_sync); run it by hand before anything risky.
//   npm run backup
import path from "node:path";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");
const db = await import("../lib/db.ts");
const { getConfig } = await import("../lib/config.ts");

const keep = getConfig().backups;
if (!(keep > 0)) {
  console.log('backups are off ("backups": 0 in cockpit.config.json)');
  process.exit(0);
}
const file = db.backupDb(keep);
const rel = (f: string) => path.relative(process.cwd(), f) || f;
console.log(`saved ${rel(file!)}`);
console.log(`backups (newest first, keeping ${keep}):`);
for (const b of db.listBackups()) console.log(`  ${b.date}  ${rel(b.file)}`);
