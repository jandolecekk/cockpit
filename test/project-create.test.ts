// "New project" in the UI (lib/project-create.ts): validation, the slug rules, exclude and former names.
import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ exclude: ["Secret Garden", "side-hustle"] });
const db = await import("../lib/db.ts");
const { PROJECT_FOLDER_MAX, createProject, parseProjectCreate, projectSlug } = await import("../lib/project-create.ts");
const { PROJECT_LIMITS } = await import("../lib/project-edit.ts");
const { PROJECT_COLORS } = await import("../lib/ui-format.ts");

const count = () => db.listProjects({ includeDone: true }).length;

test("the slug is safe for a URL whatever the name", () => {
  assert.equal(projectSlug("Website Relaunch"), "website-relaunch");
  assert.equal(projectSlug("  Žluťoučký kůň!  "), "zlutoucky-kun");
  assert.equal(projectSlug("Q3/Q4: plan?#1"), "q3-q4-plan-1");
  assert.equal(projectSlug("../../etc"), "etc");
  assert.equal(projectSlug("???"), "");
  assert.equal(projectSlug("<script>"), "script");
  // Another script keeps its letters, and nothing else.
  assert.equal(projectSlug("Проект / два?"), "проект-два");
  assert.ok(projectSlug("x".repeat(200)).length <= 60);
  assert.doesNotMatch(projectSlug(`${"a".repeat(59)} b`), /-$/);
});

test("the form is validated before anything is written", () => {
  const before = count();
  assert.deepEqual(createProject({ name: "   " }), { ok: false, error: "nameRequired", field: "name" });
  assert.deepEqual(createProject({}), { ok: false, error: "nameRequired", field: "name" });
  assert.deepEqual(createProject({ name: 5 }), { ok: false, error: "badInput", field: "name" });
  assert.deepEqual(createProject({ name: "?!" }), { ok: false, error: "nameChars", field: "name" });
  assert.deepEqual(createProject({ name: "x".repeat(PROJECT_LIMITS.name + 1) }), { ok: false, error: "tooLong", field: "name" });
  assert.deepEqual(createProject({ name: "Fine", summary: "x".repeat(PROJECT_LIMITS.summary + 1) }), { ok: false, error: "tooLong", field: "summary" });
  assert.deepEqual(createProject({ name: "Fine", color: "magenta" }), { ok: false, error: "badColor", field: "color" });
  assert.deepEqual(createProject({ name: "Fine", folder: "relative/path" }), { ok: false, error: "badFolder", field: "folder" });
  assert.deepEqual(createProject({ name: "Fine", folder: "/tmp/a\nrm -rf" }), { ok: false, error: "badFolder", field: "folder" });
  assert.deepEqual(createProject({ name: "Fine", folder: "/" + "x".repeat(PROJECT_FOLDER_MAX) }), { ok: false, error: "tooLong", field: "folder" });
  assert.equal(createProject(null).ok, false);
  assert.equal(createProject("Fine").ok, false);
  assert.equal(count(), before);
  // Unknown keys are not read: a form cannot choose the slug or the status.
  const parsed = parseProjectCreate({ name: "Fine", slug: "evil", status: "done", left_off: "x" });
  assert.deepEqual(parsed, { ok: true, project: { name: "Fine" } });
});

test("a new project is active, gets a free colour and the slug of its name", () => {
  const r = createProject({ name: "  Website   Relaunch ", summary: " New site ", folder: "" });
  assert.equal(r.ok, true);
  const p = db.getProject("website-relaunch")!;
  assert.equal(p.name, "Website Relaunch");
  assert.equal(p.status, "active");
  assert.equal(p.summary, "New site");
  assert.equal(p.folder, null);
  assert.equal(p.color, PROJECT_COLORS[0]);
  const second = createProject({ name: "Hiring", color: "teal", folder: "~/work/hiring/" });
  assert.equal(second.ok && second.project.color, "teal");
  assert.equal(second.ok && second.project.folder, path.join(os.homedir(), "work/hiring"));
  const third = createProject({ name: "Pipeline", folder: "/srv/pipeline" });
  assert.equal(third.ok && third.project.folder, "/srv/pipeline");
  assert.equal(third.ok && third.project.color, PROJECT_COLORS[1]);
});

test("a name a project has is refused, however it is written", () => {
  const before = count();
  for (const name of ["Website Relaunch", "website relaunch", "Website-Relaunch!", "WEBSITE  RELAUNCH"]) {
    assert.deepEqual(createProject({ name }), { ok: false, error: "nameTaken", field: "name", other: "Website Relaunch" });
  }
  // An archived project still owns its name.
  db.updateProject("hiring", { status: "done" });
  assert.deepEqual(createProject({ name: "Hiring" }), { ok: false, error: "nameTaken", field: "name", other: "Hiring" });
  assert.equal(count(), before);
});

test("a former name stays taken after a rename, and a slug is never reused", () => {
  const before = count();
  db.updateProject("website-relaunch", { name: "Storefront" });
  assert.deepEqual(db.formerProjectNames(db.getProject("website-relaunch")!), ["Website Relaunch"]);
  db.updateProject("website-relaunch", { name: "Shop" });
  for (const name of ["Website Relaunch", "storefront", "Shop"]) {
    assert.deepEqual(createProject({ name }), { ok: false, error: "nameTaken", field: "name", other: "Shop" });
  }

  // A project whose name was its slug leaves no former name behind; the slug is still its own.
  db.upsertProject({ slug: "alpha" });
  db.updateProject("alpha", { name: "Beta" });
  assert.deepEqual(db.formerProjectNames(db.getProject("alpha")!), []);
  assert.deepEqual(createProject({ name: "Alpha" }), { ok: false, error: "nameTaken", field: "name", other: "Beta" });
  assert.equal(db.getProject("alpha")!.name, "Beta");
  assert.equal(count(), before + 1);
  // Every slug in the database is distinct.
  const slugs = db.listProjects({ includeDone: true }).map((p) => p.slug);
  assert.equal(new Set(slugs).size, slugs.length);
});

test("names and folders on the config's exclude list never become a project", () => {
  const before = count();
  for (const name of ["Secret Garden", "secret garden", "Secret-Garden", "side hustle", "Side-Hustle"]) {
    assert.deepEqual(createProject({ name }), { ok: false, error: "excluded", field: "name" });
  }
  assert.deepEqual(createProject({ name: "Gardening", folder: "~/projects/Secret Garden" }), { ok: false, error: "excluded", field: "folder" });
  assert.deepEqual(createProject({ name: "Gardening", folder: "/work/side-hustle/" }), { ok: false, error: "excluded", field: "folder" });
  // Inside an excluded folder, or the folder itself written with a trailing dot.
  assert.deepEqual(createProject({ name: "Gardening", folder: "/work/side-hustle/app" }), { ok: false, error: "excluded", field: "folder" });
  assert.deepEqual(createProject({ name: "Gardening", folder: "~/projects/Secret Garden/." }), { ok: false, error: "excluded", field: "folder" });
  assert.equal(count(), before);
  assert.equal(createProject({ name: "Gardening", folder: "/work/garden" }).ok, true);
});
