// Shows whether the full-text search index (lib/search.ts) is in step with the tables, and
// rebuilds it on request. A rebuild reads the tables and rewrites only the index.
//   node --no-warnings scripts/search-index.ts            # status
//   node --no-warnings scripts/search-index.ts --rebuild  # index everything again
import fs from "node:fs";
import path from "node:path";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");
const db = await import("../lib/db.ts");
const { searchIndexStatus, rebuildSearchIndex } = await import("../lib/search.ts");

if (!fs.existsSync(db.dbPath())) {
  console.log("no database yet: npm run setup");
  process.exit(1);
}
const conn = db.getDb();
if (!searchIndexStatus(conn)) {
  console.log("this Node's SQLite has no FTS5: search uses plain substring matching and there is no index");
  process.exit(0);
}
if (process.argv.includes("--rebuild")) {
  rebuildSearchIndex(conn);
  console.log("search index rebuilt");
}
const status = searchIndexStatus(conn)!;
for (const s of status) console.log(`  ${s.inStep ? "ok " : "OUT"} ${s.table}: ${s.indexed} of ${s.rows} rows indexed`);
process.exit(status.every((s) => s.inStep) ? 0 : 1);
