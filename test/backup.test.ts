import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit({ backups: 3 });
const db = await import("../lib/db.ts");
const { localDate } = await import("../lib/config.ts");
const backups = path.join(dir, "backups");

test("a backup is a readable copy of the database, one per day", () => {
  db.createTask({ title: "Ship the pricing page", project: "website" });
  const file = db.backupDb();
  assert.equal(file, path.join(backups, `cockpit-${localDate()}.db`));
  const copy = new DatabaseSync(file!, { readOnly: true });
  assert.equal((copy.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n, 1);
  copy.close();
  // A second run the same day replaces that day's copy.
  db.createTask({ title: "Read the A/B result", project: "onboarding" });
  db.backupDb();
  const again = new DatabaseSync(file!, { readOnly: true });
  assert.equal((again.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n, 2);
  again.close();
  assert.equal(db.listBackups().length, 1);
});

test("only the newest backups are kept, other files are left alone", () => {
  for (const d of ["2020-01-01", "2020-01-02", "2020-01-03", "2020-01-04"]) fs.writeFileSync(path.join(backups, `cockpit-${d}.db`), "");
  fs.writeFileSync(path.join(backups, "notes.txt"), "mine");
  db.backupDb();
  assert.deepEqual(
    db.listBackups().map((b) => b.date),
    [localDate(), "2020-01-04", "2020-01-03"],
  );
  assert.ok(fs.existsSync(path.join(backups, "notes.txt")));
});

test("backups: 0 turns them off", () => {
  assert.equal(db.backupDb(0), null);
});
