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
  console.log("no full-text index (this Node's SQLite has no FTS5, or COCKPIT_NO_FTS=1): search uses plain substring matching");
  process.exit(0);
}
if (process.argv.includes("--rebuild")) {
  rebuildSearchIndex(conn);
  console.log("search index rebuilt");
}
const status = searchIndexStatus(conn, { deep: true })!;
for (const s of status)
  console.log(`  ${s.inStep ? "ok " : "OUT"} ${s.table}: ${s.indexed} of ${s.rows} rows indexed${s.problem === "content" ? ", but the indexed words differ from the table" : s.inStep && !s.verified ? " (counts only)" : ""}`);
process.exit(status.every((s) => s.inStep) ? 0 : 1);
