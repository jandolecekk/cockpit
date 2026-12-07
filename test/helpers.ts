// Shared test helpers: every test file gets its own temporary cockpit (database, config, home).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const REPO = path.resolve(import.meta.dirname, "..");

/** A fresh temp folder with a config file; sets COCKPIT_DB and COCKPIT_CONFIG for this process. */
export function tempCockpit(config: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-test-"));
  const db = path.join(dir, "cockpit.db");
  const cfg = path.join(dir, "cockpit.config.json");
  fs.writeFileSync(cfg, JSON.stringify({ userName: "Test", language: "en", timezone: "UTC", projectsRoot: path.join(dir, "projects"), ...config }));
  process.env.COCKPIT_HOME = REPO;
  process.env.COCKPIT_DB = db;
  process.env.COCKPIT_CONFIG = cfg;
  return { dir, db, cfg };
}
