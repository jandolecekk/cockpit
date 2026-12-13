// Export your data (lib/export.ts) to standard output or a file.
//   npm run export                              everything as JSON
//   npm run export -- --format csv --out tasks.csv
//   npm run export -- --format md --dropped     a Markdown snapshot, dropped tasks included
// Reads the database only; nothing from cockpit.config.json goes into the export.
import fs from "node:fs";
import path from "node:path";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");
const { EXPORT_USAGE, exportFile, parseExportArgs } = await import("../lib/export.ts");
const { dbPath } = await import("../lib/db.ts");

const args = parseExportArgs(process.argv.slice(2));
if ("error" in args) {
  process.stderr.write(`export: ${args.error}\n\n${EXPORT_USAGE}`);
  process.exit(2);
}
if (args.help) {
  process.stdout.write(EXPORT_USAGE);
  process.exit(0);
}
// Opening a missing database would create an empty one: say so instead.
if (!fs.existsSync(dbPath())) {
  process.stderr.write("export: there is no cockpit database yet (run npm run setup first), nothing to export\n");
  process.exit(1);
}

const file = exportFile(args.format, { includeDone: args.includeDone, includeDropped: args.includeDropped });
if (args.out) {
  // npm run starts scripts in the package folder: a relative --out means the folder npm was run
  // in (INIT_CWD), never the repository, where a private export could end up in a commit.
  const out = path.resolve(process.env.INIT_CWD || process.cwd(), args.out);
  fs.writeFileSync(out, file.body, { mode: 0o600 });
  fs.chmodSync(out, 0o600); // also when the file was already there
  process.stderr.write(`export: wrote ${args.format} to ${out}\n`);
} else {
  process.stdout.write(file.body);
}
