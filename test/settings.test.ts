// The Settings page (lib/settings.ts): what the form may send, and what a save does to cockpit.config.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO, tempCockpit } from "./helpers.ts";

const home = tempCockpit();
const { getConfig, configPath, notifyConfig, NOTIFY_DEFAULTS } = await import("../lib/config.ts");
const settings = await import("../lib/settings.ts");
const { SETTINGS_LIMITS, parseSettings, saveSettings, settingsValues, settingsView, applySettings, backupPath, tildePath } = settings;
const { LANGUAGES, dictionaryOf } = await import("../lib/i18n.ts");
const { sourceSettings } = await import("../lib/sources.ts");

type Field = import("../lib/settings.ts").SettingsField;

const bad = (raw: Record<string, unknown>, error: string, field: Field) => assert.deepEqual(parseSettings(raw), { ok: false, error, field }, JSON.stringify(raw));
const good = (raw: Record<string, unknown>) => {
  const r = parseSettings(raw);
  assert.ok(r.ok, `${JSON.stringify(raw)} → ${JSON.stringify(r)}`);
  return r.patch;
};
/** A config file of its own in the temp folder, so tests do not see each other's saves. */
let n = 0;
const fileWith = (content: string | null) => {
  const dir = path.join(home.dir, `case-${++n}`);
  fs.mkdirSync(dir);
  const file = path.join(dir, "cockpit.config.json");
  if (content !== null) fs.writeFileSync(file, content);
  return file;
};
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const save = (raw: Record<string, unknown>, file: string) => saveSettings(good(raw), file);

test("the config path is COCKPIT_CONFIG, else cockpit.config.json in the cockpit's folder", () => {
  assert.equal(configPath(), home.cfg);
  const kept = process.env.COCKPIT_CONFIG;
  delete process.env.COCKPIT_CONFIG;
  try {
    assert.equal(configPath(), path.join(REPO, "cockpit.config.json"));
  } finally {
    process.env.COCKPIT_CONFIG = kept;
  }
});

test("only a plain object is a form", () => {
  for (const raw of [null, undefined, "x", 5, [], [{ userName: "Alex" }]]) assert.deepEqual(parseSettings(raw), { ok: false, error: "badInput" });
  assert.deepEqual(good({}), { set: {}, unset: [] });
});

test("texts are trimmed and capped; an empty one removes the key", () => {
  assert.deepEqual(good({ userName: "  Alex  " }), { set: { userName: "Alex" }, unset: [] });
  assert.deepEqual(good({ userName: "   ", "agent.name": "" }), { set: {}, unset: ["userName", "agent.name"] });
  bad({ userName: 5 }, "badInput", "userName");
  bad({ userName: null }, "badInput", "userName");
  bad({ userName: "x".repeat(SETTINGS_LIMITS.userName + 1) }, "tooLong", "userName");
  bad({ userName: "Al\u0000ex" }, "badChars", "userName");
  bad({ "agent.name": "Co\ndex" }, "badChars", "agent.name");
  bad({ "agent.name": "x".repeat(SETTINGS_LIMITS["agent.name"] + 1) }, "tooLong", "agent.name");
  assert.equal(good({ userName: "x".repeat(SETTINGS_LIMITS.userName) }).set.userName?.length, SETTINGS_LIMITS.userName);
});

test("language is one the dictionary has", () => {
  assert.deepEqual([...LANGUAGES].sort(), ["cs", "en"]);
  for (const language of LANGUAGES) assert.deepEqual(good({ language }).set, { language });
  for (const language of ["de", "EN", "", null, 1, ["en"]]) bad({ language }, "badLanguage", "language");
});

test("timezone is an IANA name Intl knows", () => {
  for (const timezone of ["UTC", "Europe/Prague", "America/New_York", " Asia/Tokyo "]) assert.equal(good({ timezone }).set.timezone, timezone.trim());
  for (const timezone of ["Mars/Olympus", "Europe/Prague; rm", "CET+25", "x".repeat(20)]) bad({ timezone }, "badTimezone", "timezone");
  bad({ timezone: "x".repeat(SETTINGS_LIMITS.timezone + 1) }, "tooLong", "timezone");
  bad({ timezone: 1 }, "badInput", "timezone");
  assert.deepEqual(good({ timezone: "" }), { set: {}, unset: ["timezone"] });
});

test("the projects root is a full path or one from the home folder", () => {
  assert.equal(good({ projectsRoot: "~/projects/" }).set.projectsRoot, "~/projects");
  assert.equal(good({ projectsRoot: "/srv/work" }).set.projectsRoot, "/srv/work");
  assert.equal(good({ projectsRoot: "~" }).set.projectsRoot, "~");
  assert.equal(good({ projectsRoot: "/" }).set.projectsRoot, "/");
  for (const projectsRoot of ["projects", "./projects", "~alex/projects", "C:\\work"]) bad({ projectsRoot }, "badPath", "projectsRoot");
  bad({ projectsRoot: "/srv/a\tb" }, "badChars", "projectsRoot");
  bad({ projectsRoot: "/" + "x".repeat(SETTINGS_LIMITS.projectsRoot) }, "tooLong", "projectsRoot");
});

test("lists are trimmed, de-duplicated whatever the case, and capped", () => {
  assert.deepEqual(good({ exclude: [" Secret Garden ", "secret garden", "", "side-hustle", "SIDE-HUSTLE"] }).set.exclude, ["Secret Garden", "side-hustle"]);
  assert.deepEqual(good({ exclude: [], userEmails: ["  "], syncTools: [] }), { set: {}, unset: ["userEmails", "exclude", "syncTools"] });
  bad({ exclude: "one, two" }, "badInput", "exclude");
  bad({ exclude: ["ok", 5] }, "badInput", "exclude");
  bad({ exclude: ["a\u0007b"] }, "badChars", "exclude");
  bad({ exclude: ["x".repeat(SETTINGS_LIMITS.listEntry + 1)] }, "tooLong", "exclude");
  bad({ exclude: Array.from({ length: SETTINGS_LIMITS.listEntries + 1 }, (_, i) => `p${i}`) }, "tooMany", "exclude");
  assert.equal(good({ exclude: Array.from({ length: SETTINGS_LIMITS.listEntries }, (_, i) => `p${i}`) }).set.exclude?.length, SETTINGS_LIMITS.listEntries);
});

test("e-mail addresses look like addresses", () => {
  assert.deepEqual(good({ userEmails: ["alex@example.com", "Alex@Example.com", "a.morgan@example.org"] }).set.userEmails, ["alex@example.com", "a.morgan@example.org"]);
  for (const entry of ["alex", "alex@", "@example.com", "alex @example.com", "alex@example.com, sam@example.com", "<alex@example.com>"])
    bad({ userEmails: [entry] }, "badEmail", "userEmails");
});

test("sync tools are MCP names or built-in read tools, never a flag", () => {
  assert.deepEqual(good({ syncTools: ["mcp__notes__list_notes", "mcp__notes", "Read"] }).set.syncTools, ["mcp__notes__list_notes", "mcp__notes", "Read"]);
  for (const entry of ["--dangerously-skip-permissions", "Bash", "notes", "mcp__notes list", "mcp__a__b; rm -rf"]) bad({ syncTools: [entry] }, "badTool", "syncTools");
});

test("a time is HH:MM or off", () => {
  const times: Field[] = ["closeDayFrom", "notifications.morningAt", "notifications.afternoonAt", "notifications.syncCheckAt", "notifications.weeklyReviewAt", "notifications.closeDayAt"];
  for (const field of times) {
    assert.deepEqual(good({ [field]: "17:30" }).set, { [field]: "17:30" });
    assert.deepEqual(good({ [field]: "7:05" }).set, { [field]: "07:05" });
    assert.deepEqual(good({ [field]: null }), { set: { [field]: null }, unset: [] });
    for (const value of ["24:00", "12:60", "noon", "", "12:3", 900, false, ["12:00"]]) bad({ [field]: value }, "badTime", field);
  }
});

test("quiet hours are two times or off", () => {
  assert.deepEqual(good({ "notifications.quietHours": ["21:00", "6:30"] }).set, { "notifications.quietHours": ["21:00", "06:30"] });
  assert.deepEqual(good({ "notifications.quietHours": null }).set, { "notifications.quietHours": null });
  for (const value of [["21:00"], ["21:00", "25:00"], ["21:00", "06:00", "07:00"], "21:00-06:00", [null, null], false])
    bad({ "notifications.quietHours": value }, "badTime", "notifications.quietHours");
});

test("switches are true or false, nothing else", () => {
  const flags: Field[] = ["notifications.enabled", "notifications.newTasks", "notifications.dueChanges", "notifications.weekends", "updateCheck"];
  for (const field of flags) {
    assert.deepEqual(good({ [field]: true }).set, { [field]: true });
    assert.deepEqual(good({ [field]: false }).set, { [field]: false });
    for (const value of ["true", 1, 0, null, "on"]) bad({ [field]: value }, "badInput", field);
  }
});

test("a source is a hint, off, or automatic", () => {
  assert.deepEqual(good({ "sources.calendar": "  Work calendar ", "sources.meetings": false, "sources.chat": null }), {
    set: { "sources.calendar": "Work calendar", "sources.meetings": false },
    unset: ["sources.chat"],
  });
  assert.deepEqual(good({ "sources.chat": "" }), { set: {}, unset: ["sources.chat"] });
  // "off" typed as a hint means off, as in lib/sources.ts.
  for (const word of ["off", "None", "FALSE", "no"]) assert.deepEqual(good({ "sources.chat": word }).set, { "sources.chat": false });
  bad({ "sources.calendar": true }, "badInput", "sources.calendar");
  bad({ "sources.meetings": 3 }, "badInput", "sources.meetings");
  bad({ "sources.chat": "x".repeat(SETTINGS_LIMITS.sourceHint + 1) }, "tooLong", "sources.chat");
  bad({ "sources.chat": "notes\u001b[0m" }, "badChars", "sources.chat");
});

test("the agent command needs {prompt} on its own", () => {
  assert.equal(good({ "agent.command": "  codex {prompt} " }).set["agent.command"], "codex {prompt}");
  assert.deepEqual(good({ "agent.command": "" }), { set: {}, unset: ["agent.command"] });
  for (const command of ["codex", "codex '{prompt} now'", "codex ${prompt}", 'codex "unclosed {prompt}', "codex {{prompt}}"]) bad({ "agent.command": command }, "badCommand", "agent.command");
  bad({ "agent.command": "codex {prompt}\nrm -rf ~" }, "badChars", "agent.command");
  bad({ "agent.command": `codex {prompt} ${"x".repeat(SETTINGS_LIMITS["agent.command"])}` }, "tooLong", "agent.command");
});

test("backups are whole days from 0 to 365", () => {
  for (const [value, days] of [[0, 0], [14, 14], [365, 365], ["30", 30], [" 7 ", 7]] as const) assert.equal(good({ backups: value }).set.backups, days);
  for (const value of [-1, 366, 1.5, "many", "", null, "1e2", NaN, Infinity, true]) bad({ backups: value }, "badNumber", "backups");
});

test("keys the form does not own are not read at all", () => {
  const patch = good({
    allowedHosts: ["attacker.example"],
    guard: { allow: ["anything"], block: [] },
    "guard.allow": ["anything"],
    "notifications.url": "http://attacker.example",
    notifications: { url: "http://attacker.example", enabled: true },
    sources: { calendar: false },
    agent: { command: "rm -rf ~" },
    madeUp: 1,
    __proto__: { userName: "Mallory" },
  });
  assert.deepEqual(patch, { set: {}, unset: [] });
});

test("the first invalid field stops the form: nothing is half-checked", () => {
  assert.deepEqual(parseSettings({ userName: "Alex", backups: 9999, timezone: "Nowhere/Land" }), { ok: false, error: "badTimezone", field: "timezone" });
});

const FULL = {
  userName: "Alex",
  userEmails: ["alex@example.com"],
  language: "en",
  projectsRoot: "~/projects",
  exclude: ["Secret Garden"],
  sources: { calendar: "Work calendar", chat: false, future: "kept" },
  syncTools: ["mcp__notes__list_notes"],
  backups: 14,
  madeUp: { nested: [1, 2, { three: null }], text: "  spaces stay  " },
  closeDayFrom: null,
  notifications: { enabled: true, url: "http://cockpit.test:3333", closeDayAt: "17:30", alsoMadeUp: true },
  allowedHosts: ["cockpit.test"],
  guard: { block: ["tidewater"], allow: ["driftwood"] },
  agent: { command: "codex {prompt}", name: "Codex", model: "kept" },
};

test("a save changes only what the form sent; every other key keeps its value and its place", () => {
  const file = fileWith(JSON.stringify(FULL));
  assert.deepEqual(save({ userName: "Sam", "notifications.morningAt": "07:45", "sources.calendar": null, "agent.name": "" }, file), { ok: true, changed: true });
  const after = read(file);
  assert.deepEqual(after, {
    ...FULL,
    userName: "Sam",
    sources: { chat: false, future: "kept" },
    notifications: { ...FULL.notifications, morningAt: "07:45" },
    agent: { command: "codex {prompt}", model: "kept" },
  });
  assert.deepEqual(Object.keys(after), Object.keys(FULL));
  for (const key of ["guard", "allowedHosts", "madeUp"] as const) assert.equal(JSON.stringify(after[key]), JSON.stringify(FULL[key]));
  assert.equal(after.notifications.url, "http://cockpit.test:3333");
  // 2-space JSON with a trailing newline, nothing undefined or empty written.
  const text = fs.readFileSync(file, "utf8");
  assert.equal(text, JSON.stringify(after, null, 2) + "\n");
  assert.doesNotMatch(text, /undefined|: ""/);
});

test("absent optional keys stay absent, also when the whole form comes back unchanged", () => {
  const original = JSON.stringify({ userName: "Alex", sources: {} });
  const file = fileWith(original);
  const shown = settingsValues(read(file));
  assert.deepEqual(saveSettings(good(shown), file), { ok: true, changed: false });
  assert.equal(fs.readFileSync(file, "utf8"), original, "an unchanged form does not touch the file");
  assert.equal(fs.existsSync(backupPath(file)), false);

  assert.deepEqual(saveSettings(good({ ...shown, backups: 30 }), file), { ok: true, changed: true });
  assert.deepEqual(read(file), { userName: "Alex", sources: {}, backups: 30 });
});

test("a value equal to the default is written when the file already has the key, and a cleared one is removed", () => {
  const file = fileWith(JSON.stringify({ backups: 3, closeDayFrom: "18:00", updateCheck: false, timezone: "UTC", exclude: ["old"] }));
  save({ backups: 14, closeDayFrom: "16:00", updateCheck: true, timezone: "", exclude: [] }, file);
  assert.deepEqual(read(file), { backups: 14, closeDayFrom: "16:00", updateCheck: true });
});

test("the three states of a source round-trip, and false stays false", () => {
  const file = fileWith(JSON.stringify({ sources: { calendar: "Work calendar", meetings: false } }));
  assert.deepEqual(
    [settingsValues(read(file))["sources.calendar"], settingsValues(read(file))["sources.meetings"], settingsValues(read(file))["sources.chat"]],
    ["Work calendar", false, null],
  );
  // Unchanged: nothing is written, false is still the boolean.
  assert.deepEqual(saveSettings(good(settingsValues(read(file))), file), { ok: true, changed: false });
  assert.strictEqual(read(file).sources.meetings, false);

  save({ "sources.calendar": false, "sources.meetings": null, "sources.chat": "Team chat" }, file);
  assert.deepEqual(read(file).sources, { calendar: false, chat: "Team chat" });
  assert.deepEqual(sourceSettings(read(file).sources), { calendar: false, meetings: undefined, chat: "Team chat" });

  save({ "sources.calendar": null, "sources.chat": false }, file);
  assert.deepEqual(read(file).sources, { chat: false });
  assert.strictEqual(read(file).sources.chat, false);
  assert.equal(Object.hasOwn(read(file).sources, "calendar"), false);
});

test("sources, notifications and agent are created when the file has none, or holds something that is not an object", () => {
  const file = fileWith(JSON.stringify({ notifications: true, agent: "codex" }));
  save({ "sources.chat": false, "notifications.enabled": true, "agent.name": "Codex" }, file);
  assert.deepEqual(read(file), { notifications: { enabled: true }, agent: { name: "Codex" }, sources: { chat: false } });
});

test("the write is atomic and keeps one backup of the previous content", () => {
  const first = JSON.stringify({ userName: "Alex", guard: { block: ["tidewater"] } }, null, 4);
  const file = fileWith(first);
  save({ userName: "Sam" }, file);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ["cockpit.config.json", "cockpit.config.json.bak"], "no temp file is left behind");
  assert.equal(fs.readFileSync(backupPath(file), "utf8"), first, "the backup is the previous content, byte for byte");

  const second = fs.readFileSync(file, "utf8");
  save({ userName: "Robin" }, file);
  assert.equal(fs.readFileSync(backupPath(file), "utf8"), second, "one backup: the save before this one");
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ["cockpit.config.json", "cockpit.config.json.bak"]);
  assert.equal(read(file).userName, "Robin");
});

test("the file keeps its permissions; a new one is the user's alone", { skip: process.platform === "win32" }, () => {
  const file = fileWith(JSON.stringify({ userName: "Alex" }));
  fs.chmodSync(file, 0o640);
  save({ userName: "Sam" }, file);
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.equal(fs.statSync(backupPath(file)).mode & 0o777, 0o640);

  const fresh = fileWith(null);
  save({ userName: "Sam" }, fresh);
  assert.equal(fs.statSync(fresh).mode & 0o777, 0o600);
});

test("a config that is a link stays a link; nothing but the config lands beside its target", { skip: process.platform === "win32" }, () => {
  // The target lives elsewhere (a dotfiles repository): no backup and no temp file may appear there.
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-dotfiles-"));
  const real = path.join(elsewhere, "cockpit.config.json");
  const first = JSON.stringify({ userName: "Alex" });
  fs.writeFileSync(real, first);
  const link = path.join(path.dirname(fileWith(null)), "cockpit.config.json");
  fs.symlinkSync(real, link);
  assert.deepEqual(save({ userName: "Sam" }, link), { ok: true, changed: true });
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(read(real).userName, "Sam");
  assert.deepEqual(fs.readdirSync(elsewhere), ["cockpit.config.json"]);
  assert.deepEqual(fs.readdirSync(path.dirname(link)).sort(), ["cockpit.config.json", "cockpit.config.json.bak"]);
  assert.equal(fs.readFileSync(backupPath(link), "utf8"), first);
  assert.ok(!fs.lstatSync(backupPath(link)).isSymbolicLink());

  // A target folder that cannot be written: the temp file is not left behind.
  fs.chmodSync(elsewhere, 0o500);
  try {
    if (process.getuid?.() !== 0) assert.deepEqual(save({ userName: "Robin" }, link), { ok: false, error: "writeFailed" });
    assert.deepEqual(fs.readdirSync(elsewhere), ["cockpit.config.json"]);
  } finally {
    fs.chmodSync(elsewhere, 0o700);
  }
});

test("temp files are hidden files", () => {
  assert.match(settings.tempName("cockpit.config.json"), /^\.cockpit\.config\.json\..+\.tmp$/);
});

test("a config the user made read-only is not replaced", { skip: process.platform === "win32" }, () => {
  const content = JSON.stringify({ userName: "Alex" });
  const file = fileWith(content);
  fs.chmodSync(file, 0o444);
  assert.deepEqual(save({ userName: "Sam" }, file), { ok: false, error: "readOnly" });
  assert.equal(fs.readFileSync(file, "utf8"), content);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["cockpit.config.json"]);
  // Nothing to change is still fine.
  assert.deepEqual(save({ userName: "Alex" }, file), { ok: true, changed: false });
});

test("characters that disguise text are refused in every text", () => {
  const disguised = ["\u202E", "\u2028", "\u2029", "\u200B", "\u200E", "\u2066", "\u061C", "\uFEFF", "\u00AD", "\u0085"];
  for (const ch of disguised) {
    const hex = ch.codePointAt(0)!.toString(16);
    bad({ "agent.command": `codex {prompt} ${ch}--yes` }, "badChars", "agent.command");
    bad({ userName: `Al${ch}ex` }, "badChars", "userName");
    bad({ "agent.name": `Co${ch}dex` }, "badChars", "agent.name");
    bad({ projectsRoot: `~/pro${ch}jects` }, "badChars", "projectsRoot");
    bad({ exclude: [`Secret${ch}Garden`] }, "badChars", "exclude");
    bad({ userEmails: [`alex${ch}@example.com`] }, "badChars", "userEmails");
    bad({ "sources.chat": `Team${ch}chat` }, "badChars", "sources.chat");
    assert.equal(settings.hasHiddenChars(`a${ch}b`), true, hex);
  }
  // Letters of any script, accents, emoji and ordinary spaces are text.
  for (const fine of ["Žluťoučký kůň", "Проект", "日本語", "café ☕", "a\u00A0b"]) {
    assert.equal(settings.hasHiddenChars(fine), false, fine);
    assert.equal(good({ userName: fine }).set.userName, fine);
  }
  // A stored value with such a character is not shown as if it were fine.
  assert.equal(settingsValues({ userName: "Al\u202Eex" }).userName, "");
});

test("a file that is not a JSON object is refused and left untouched", () => {
  for (const content of ["{ userName: 'Alex' ", "", "[1, 2]", '"text"', "null", '{"userName": "Alex",}']) {
    const file = fileWith(content);
    assert.deepEqual(save({ userName: "Sam" }, file), { ok: false, error: "badFile" }, content);
    assert.equal(fs.readFileSync(file, "utf8"), content);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ["cockpit.config.json"], "no backup, no temp file");
    assert.equal(settingsView(file).file.state, "bad");
  }
});

test("a missing file is created with just what was set", () => {
  const file = fileWith(null);
  assert.equal(settingsView(file).file.state, "missing");
  assert.deepEqual(save({ userName: "Sam", language: "cs", backups: 14 }, file), { ok: true, changed: true });
  // English and 14 backups are the defaults: only what differs is written.
  assert.equal(fs.readFileSync(file, "utf8"), '{\n  "userName": "Sam",\n  "language": "cs"\n}\n');
  assert.equal(fs.existsSync(backupPath(file)), false, "nothing to back up");

  const nothing = fileWith(null);
  assert.deepEqual(save({ language: "en" }, nothing), { ok: true, changed: false });
  assert.equal(fs.existsSync(nothing), false, "defaults alone do not create a file");
});

test("a save that cannot be written says so", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  const file = fileWith(JSON.stringify({ userName: "Alex" }));
  fs.chmodSync(path.dirname(file), 0o500);
  try {
    assert.deepEqual(save({ userName: "Sam" }, file), { ok: false, error: "writeFailed" });
    assert.equal(read(file).userName, "Alex");
  } finally {
    fs.chmodSync(path.dirname(file), 0o700);
  }
});

test("getConfig() returns the new values right after a save", () => {
  assert.equal(getConfig().userName, "Test");
  assert.equal(notifyConfig().morningAt, NOTIFY_DEFAULTS.morningAt);
  assert.deepEqual(saveSettings(good({ userName: "Sam", language: "cs", "notifications.morningAt": null, exclude: ["Secret Garden"] })), { ok: true, changed: true });
  const cfg = getConfig();
  assert.equal(cfg.userName, "Sam");
  assert.equal(cfg.language, "cs");
  assert.deepEqual(cfg.exclude, ["Secret Garden"]);
  assert.equal(notifyConfig().morningAt, null);
  assert.equal(cfg.timezone, "UTC", "what the form did not send is as it was");
});

test("a change made by another process is picked up without a restart", async () => {
  assert.equal(getConfig().userName, "Sam");
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(home.cfg, JSON.stringify({ ...read(home.cfg), userName: "Robin Longer" }));
  // The file's modification time is looked at once a second at most.
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(getConfig().userName, "Robin Longer");
});

test("the form shows the defaults where the file has no key or an unusable one", () => {
  const v = settingsValues({ closeDayFrom: "25:00", backups: "many", notifications: { morningAt: "7:00", quietHours: ["x"], weekends: "yes" }, userEmails: "alex@example.com", language: "xx" });
  assert.equal(v.closeDayFrom, "16:00");
  assert.equal(v.backups, 14);
  assert.equal(v.language, "en");
  assert.deepEqual(v.userEmails, []);
  assert.equal(v["notifications.morningAt"], "07:00");
  assert.deepEqual(v["notifications.quietHours"], NOTIFY_DEFAULTS.quietHours);
  assert.equal(v["notifications.weekends"], NOTIFY_DEFAULTS.weekends);
  assert.equal(v["notifications.afternoonAt"], NOTIFY_DEFAULTS.afternoonAt);
  assert.equal(v["notifications.closeDayAt"], null);
  assert.equal(v.updateCheck, true);
  assert.equal(settingsValues({ closeDayFrom: null, notifications: { quietHours: null } }).closeDayFrom, null);
  assert.equal(settingsValues({ notifications: { quietHours: null } })["notifications.quietHours"], null);
  // Whatever the form shows, it accepts back.
  assert.ok(parseSettings(v).ok);
  assert.ok(parseSettings(settingsValues({})).ok);
  assert.ok(parseSettings(settingsValues(FULL)).ok);
});

test("applySettings does not change the object it was given", () => {
  const file = { userName: "Alex", agent: { name: "Codex" } };
  const next = applySettings(file, good({ userName: "Sam", "agent.name": "" }));
  assert.deepEqual(file, { userName: "Alex", agent: { name: "Codex" } });
  assert.deepEqual(next, { userName: "Sam", agent: {} });
});

test("the page gets counts of the security lists, never their content, and a path without the home folder", () => {
  const file = fileWith(JSON.stringify(FULL));
  const view = settingsView(file);
  assert.deepEqual(view.readOnly, { allowedHosts: 1, guardBlock: 1, guardAllow: 1 });
  const sent = JSON.stringify(view);
  for (const secret of ["tidewater", "driftwood", "cockpit.test"]) assert.equal(sent.includes(secret), false, secret);
  assert.equal(view.file.state, "ok");
  assert.deepEqual(settingsView(fileWith("{}")).readOnly, { allowedHosts: 0, guardBlock: 0, guardAllow: 0 });

  assert.equal(tildePath(path.join(os.homedir(), "cockpit", "cockpit.config.json")), "~/cockpit/cockpit.config.json");
  assert.equal(tildePath(os.homedir() + "-other/x"), os.homedir() + "-other/x");
  assert.equal(tildePath("/srv/cockpit/cockpit.config.json"), "/srv/cockpit/cockpit.config.json");
});

test("every language has every dictionary key", () => {
  const keys = Object.keys(dictionaryOf("en")).sort();
  for (const language of LANGUAGES) {
    assert.deepEqual(Object.keys(dictionaryOf(language)).sort(), keys, language);
    for (const [key, value] of Object.entries(dictionaryOf(language))) assert.ok(typeof value === "string" && value.trim(), `${language}.${key} is empty`);
  }
});

test("the settings code names no calendar, meeting-notes or chat product", () => {
  const files = [
    "lib/settings.ts",
    "lib/settings-sections.ts",
    "app/settings/page.tsx",
    "app/settings/layout.tsx",
    "app/settings/[section]/page.tsx",
    "app/settings-actions.ts",
    "components/settings/SettingsPane.tsx",
    "components/settings/SettingsShell.tsx",
    "components/settings/parts.tsx",
  ];
  const product = /google|outlook|slack|zoom|fyxer|granola|fireflies|discord|gmail/i;
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(REPO, f), "utf8"), product, f);
  const en = dictionaryOf("en");
  const cs = dictionaryOf("cs");
  for (const key of Object.keys(en).filter((k) => k.startsWith("set"))) {
    assert.doesNotMatch(en[key as keyof typeof en], product, key);
    assert.doesNotMatch(cs[key as keyof typeof cs], product, key);
  }
});
