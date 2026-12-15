// Demo data: a fictional person's last six weeks, in data/demo.db (your own data/cockpit.db is never touched).
//   node scripts/demo.ts            (re)create data/demo.db
//   npm run demo                    create it and serve it on http://localhost:3335
//   npm run demo:empty              an empty cockpit instead, as right after install (no tasks, no sync)
//   COCKPIT_DEMO_DIR=<dir>          write demo.db and demo.config.json there instead of data/ (npm run test:pages)
// Every person, project and company here is made up.
import fs from "node:fs";
import path from "node:path";

const home = path.resolve(import.meta.dirname, "..");
process.env.COCKPIT_HOME ||= home;
const dir = process.env.COCKPIT_DEMO_DIR ? path.resolve(process.env.COCKPIT_DEMO_DIR) : path.join(home, "data");
const file = path.join(dir, "demo.db");
process.env.COCKPIT_DB = file;
process.env.COCKPIT_CONFIG = path.join(dir, "demo.config.json");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(
  process.env.COCKPIT_CONFIG,
  JSON.stringify({ userName: "Alex", language: process.env.COCKPIT_DEMO_LANG || "en", projectsRoot: "~/projects", exclude: [], updateCheck: false, closeDayFrom: "00:00" }, null, 2) + "\n",
);
for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });

const db = await import("../lib/db.ts");
const { localDate } = await import("../lib/config.ts");

if (process.argv.includes("--empty")) {
  db.getDb(); // schema only
  console.log(`empty cockpit written to ${path.relative(process.cwd(), file) || file}`);
  process.exit(0);
}

// Deterministic pseudo-random numbers, so every run gives the same demo.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

const DAY = 864e5;
const now = Date.now();
/** ISO time `days` ago at roughly `hour` o'clock (weekends shift to Friday). */
const at = (days: number, hour = 10 + Math.floor(rand() * 7)) => {
  const d = new Date(now - days * DAY);
  if (d.getDay() === 0) d.setDate(d.getDate() - 2);
  if (d.getDay() === 6) d.setDate(d.getDate() - 1);
  d.setHours(hour, Math.floor(rand() * 60), 0, 0);
  return d.toISOString();
};

const projects = [
  {
    slug: "website",
    name: "Website relaunch",
    summary: "New marketing site on Next.js, launching with the spring campaign.",
    left_off: "Pricing page is built behind a flag; the hero copy is still waiting on marketing. Lighthouse is at 92 on mobile.",
    next_step: "Ship the pricing page to staging and ask Chloe for the final hero copy.",
  },
  {
    slug: "pricing-calc",
    name: "Pricing calculator",
    summary: "Interactive calculator that turns usage into a monthly price.",
    left_off: "Annual discount logic is done and tested. The Stripe price IDs for the new tiers are not created yet.",
    next_step: "Create the Stripe prices and wire them into the checkout link.",
  },
  {
    slug: "onboarding",
    name: "Onboarding emails",
    summary: "Five-email onboarding sequence for new trial users.",
    left_off: "Emails 1–3 are approved. The A/B test on the subject line of email 2 has run for 9 days.",
    next_step: "Read the A/B result with David and pick the winner.",
  },
  {
    slug: "data-pipeline",
    name: "Data pipeline",
    summary: "Nightly export of product events into the warehouse.",
    left_off: "The nightly job failed twice last week on a schema change; a fix with a column allowlist is in review.",
    next_step: "Merge the allowlist fix after Ben's review and watch the next two runs.",
  },
  {
    slug: "hiring",
    name: "Frontend hire",
    summary: "Hiring a senior frontend engineer.",
    left_off: "Three candidates in the final loop; the take-home was updated to 2 hours.",
    next_step: "Send interview feedback for the Thursday candidate.",
  },
];
for (const p of projects) db.upsertProject({ ...p, folder: `~/projects/${p.slug}`, last_activity: at(0, 9) });

const people = [
  ["Anna Novak", "Product designer, owns the website design system."],
  ["Ben Carter", "Engineering lead, reviews the pipeline and the website."],
  ["Chloe Martin", "Marketing, writes the website and email copy."],
  ["David Kim", "Data analyst, runs the A/B tests."],
  ["Eva Horvat", "Recruiter for the frontend role."],
] as const;
for (const [name, notes] of people) db.upsertEntity({ kind: "person", name, notes });

type Item = { days: number; project: string; kind: string; title: string; body: string; people?: string[]; topics?: string[]; related?: string[] };
const items: Item[] = [
  { days: 41, project: "website", kind: "decision", title: "Website: Next.js + Tailwind, content in MDX", body: "- Decided against a headless CMS for v1\n- Marketing edits MDX through pull requests", people: ["Ben Carter", "Anna Novak"], topics: ["design system"] },
  { days: 38, project: "pricing-calc", kind: "session", title: "Pricing calculator: first working version", body: "- Usage slider and tier table\n- Prices still hard-coded", topics: ["Stripe"] },
  { days: 35, project: "data-pipeline", kind: "meeting", title: "Pipeline kickoff with Ben and David", body: "- Nightly export at 02:00 UTC\n- David owns the event dictionary", people: ["Ben Carter", "David Kim"], topics: ["analytics events"] },
  { days: 31, project: "onboarding", kind: "meeting", title: "Onboarding sequence review", body: "- Five emails over 14 days\n- Chloe writes copy, Alex builds the flows", people: ["Chloe Martin"], topics: ["A/B test"] },
  { days: 28, project: "hiring", kind: "slack", title: "Eva: role is approved, posting Monday", body: "- Senior frontend, remote in EU time zones", people: ["Eva Horvat"], topics: ["interview loop"] },
  { days: 24, project: "website", kind: "commit", title: "website: component library from the design system", body: "- Buttons, cards, nav, footer\n- Storybook on every pull request", people: ["Anna Novak"], topics: ["design system"] },
  { days: 21, project: "pricing-calc", kind: "decision", title: "Annual plans get 2 months free", body: "- Shown as a toggle, monthly is the default", people: ["Chloe Martin"], topics: ["Stripe"], related: ["website"] },
  { days: 17, project: "data-pipeline", kind: "session", title: "Pipeline: retries and alerting", body: "- Three retries with backoff\n- Alert to #data-alerts on the final failure", topics: ["analytics events"] },
  { days: 14, project: "onboarding", kind: "commit", title: "onboarding: emails 1–3 live for 10% of trials", body: "- A/B test on the subject line of email 2", people: ["David Kim"], topics: ["A/B test"] },
  { days: 10, project: "hiring", kind: "meeting", title: "Hiring sync: take-home too long", body: "- Cut the take-home from 4 to 2 hours\n- Three candidates moved to the final loop", people: ["Eva Horvat", "Ben Carter"], topics: ["interview loop"] },
  { days: 7, project: "data-pipeline", kind: "slack", title: "Nightly job failed on a new column", body: "- The events table got a column the warehouse did not expect\n- Ben suggests an allowlist", people: ["Ben Carter"], topics: ["analytics events"] },
  { days: 6, project: "website", kind: "session", title: "Website: pricing page behind a flag", body: "- Uses the calculator component\n- Lighthouse 92 on mobile", topics: ["design system"], related: ["pricing-calc"] },
  { days: 4, project: "pricing-calc", kind: "session", title: "Calculator: annual discount logic and tests", body: "- 14 unit tests\n- Rounding matches the invoice", topics: ["Stripe"] },
  { days: 3, project: "data-pipeline", kind: "commit", title: "pipeline: column allowlist (in review)", body: "- Unknown columns are logged, not loaded", people: ["Ben Carter"], topics: ["analytics events"] },
  { days: 2, project: "onboarding", kind: "slack", title: "David: subject line B is ahead after 9 days", body: "- B opens 31% vs 26%, not yet significant", people: ["David Kim"], topics: ["A/B test"] },
  { days: 1, project: "website", kind: "slack", title: "Chloe: hero copy by Friday", body: "- Two options, she wants a quick vote first", people: ["Chloe Martin"], related: ["onboarding"] },
  { days: 1, project: "hiring", kind: "meeting", title: "Final interview: candidate C", body: "- Strong on accessibility and testing\n- Feedback due within 24 hours", people: ["Eva Horvat", "Anna Novak"], topics: ["interview loop"] },
];
// Background activity so the heatmap looks like real weeks.
const fillers = [
  ["website", "session", "Website: layout fixes"],
  ["pricing-calc", "commit", "pricing-calc: refactor tier table"],
  ["data-pipeline", "commit", "pipeline: tidy logging"],
  ["onboarding", "session", "Onboarding: email templates"],
  ["website", "commit", "website: image optimisation"],
] as const;
for (let d = 1; d <= 60; d++) {
  const n = Math.floor(rand() * 4);
  for (let i = 0; i < n; i++) {
    const [project, kind, title] = pick([...fillers]);
    items.push({ days: d, project, kind, title, body: "- Routine work" });
  }
}
for (const [i, it] of items.entries()) {
  // Session items carry "<session id>@<date>" like real ones, so the UI shows its resume command.
  const sessionRef = `${(i + 1).toString(16).padStart(8, "0")}-0000-4000-8000-000000000000@${at(it.days).slice(0, 10)}`;
  db.pushContext({
    ts: at(it.days),
    project: it.project,
    kind: it.kind,
    title: it.title,
    body: it.body,
    people: it.people ?? [],
    topics: it.topics ?? [],
    related_projects: it.related ?? [],
    source_ref: it.kind === "session" ? sessionRef : `demo:${it.kind}:${it.days}:${it.title.slice(0, 20)}`,
    // Meetings and chat threads link to where they came from, as a source tool's permalink would (made-up addresses).
    url: it.kind === "meeting" ? `https://notes.example.com/meetings/${1000 + i}` : it.kind === "slack" ? `https://chat.example.com/archives/C01DEMO/p${170000 + i}` : undefined,
  });
}

type T = { title: string; project?: string; status?: "todo" | "doing" | "waiting" | "done"; priority?: number; due?: number; waiting_on?: string; source: string; source_ref?: string; reviewed?: boolean; doneDaysAgo?: number; dropDaysAgo?: number; dropReason?: "done" | "not_mine" | "duplicate" | "irrelevant"; createdDaysAgo: number; notes?: string };
const tasks: T[] = [
  { title: "Send interview feedback for candidate C", project: "hiring", priority: 1, due: 0, source: "meeting Final interview: candidate C", source_ref: "demo:meeting:1:Final interview: can", createdDaysAgo: 1 },
  { title: "Vote on Chloe's two hero copy options", project: "website", source: "slack #website / Chloe Martin", createdDaysAgo: 1 },
  { title: "Pick the winning subject line with David", project: "onboarding", source: "slack DM David Kim", createdDaysAgo: 2 },
  { title: "Create Stripe prices for the new tiers", project: "pricing-calc", status: "doing", priority: 1, source: "session pricing-calc", reviewed: true, createdDaysAgo: 4 },
  { title: "Ship the pricing page to staging", project: "website", priority: 1, due: 1, source: "session website", reviewed: true, createdDaysAgo: 6 },
  { title: "Review of the allowlist fix", project: "data-pipeline", status: "waiting", waiting_on: "Ben Carter", source: "commit pipeline: column allowlist", reviewed: true, createdDaysAgo: 3 },
  { title: "Final hero copy", project: "website", status: "waiting", waiting_on: "Chloe Martin", due: -2, source: "slack #website", reviewed: true, createdDaysAgo: 8 },
  // Old and undated, for the weekly review's section and Today's hint; two are past 30 days.
  { title: "Archive the old trial cohort exports", project: "data-pipeline", priority: 3, source: "session data-pipeline", reviewed: true, createdDaysAgo: 41 },
  { title: "Ask legal about the testimonial wording", project: "onboarding", source: "meeting Onboarding sequence review", reviewed: true, createdDaysAgo: 34 },
  { title: "Compare two scheduling tools for interviews", project: "hiring", source: "meeting Hiring sync", reviewed: true, createdDaysAgo: 22 },
  { title: "Document the currency rounding rule", project: "pricing-calc", source: "session pricing-calc", reviewed: true, createdDaysAgo: 18 },
  { title: "Write email 4 (case study)", project: "onboarding", source: "meeting Onboarding sequence review", reviewed: true, createdDaysAgo: 12 },
  { title: "Add the pipeline runbook to the wiki", project: "data-pipeline", priority: 3, source: "session data-pipeline", reviewed: true, createdDaysAgo: 15 },
  { title: "Accessibility pass on the nav", project: "website", source: "session website", reviewed: true, createdDaysAgo: 9 },
  { title: "Rename the staging bucket", project: "data-pipeline", source: "session data-pipeline", reviewed: true, createdDaysAgo: 2, dropDaysAgo: 1, dropReason: "done" },
  { title: "Reply to the conference invite", project: "hiring", source: "slack DM Eva Horvat", reviewed: true, createdDaysAgo: 3, dropDaysAgo: 2, dropReason: "not_mine" },
  // Dropped with a reason (and one without): the weekly review counts them, /sync learns from them.
  { title: "Send the launch date to the agency", project: "website", source: "meeting Website weekly", reviewed: true, createdDaysAgo: 2, dropDaysAgo: 1, dropReason: "duplicate" },
  { title: "Read the vendor's product newsletter", project: "onboarding", source: "chat #announcements", reviewed: true, createdDaysAgo: 1, dropDaysAgo: 0, dropReason: "irrelevant" },
  { title: "Update the interview scorecard template", project: "hiring", source: "meeting Hiring sync", reviewed: true, createdDaysAgo: 1, dropDaysAgo: 0 },
  // One project with most of the open work, so Today's "By project" view has something to fold.
  { title: "Check the pricing page in Safari", project: "website", due: -1, source: "session website", reviewed: true, createdDaysAgo: 5 },
  { title: "Fix the mobile menu overlap", project: "website", due: 0, source: "session website", reviewed: true, createdDaysAgo: 3 },
  { title: "Redirects from the old URLs", project: "website", priority: 1, source: "session website", reviewed: true, createdDaysAgo: 4 },
  { title: "Compress the hero video", project: "website", source: "session website", reviewed: true, createdDaysAgo: 6 },
  { title: "Add Open Graph images", project: "website", source: "session website", reviewed: true, createdDaysAgo: 5 },
  { title: "Sitemap and robots.txt", project: "website", source: "session website", reviewed: true, createdDaysAgo: 5 },
  { title: "Cookie banner copy", project: "website", source: "slack #website", reviewed: true, createdDaysAgo: 3 },
  { title: "Footer links audit", project: "website", source: "session website", reviewed: true, createdDaysAgo: 2 },
  { title: "Design the 404 page", project: "website", priority: 3, source: "session website", reviewed: true, createdDaysAgo: 6 },
  { title: "Renew the domain", source: "email registrar reminder", reviewed: true, createdDaysAgo: 4 },
  { title: "Shorten the take-home to 2 hours", project: "hiring", status: "done", source: "meeting Hiring sync", reviewed: true, createdDaysAgo: 10, doneDaysAgo: 8 },
  { title: "Retries and alerting for the nightly job", project: "data-pipeline", status: "done", source: "meeting Pipeline kickoff", reviewed: true, createdDaysAgo: 30, doneDaysAgo: 17 },
  { title: "Launch emails 1–3 for 10% of trials", project: "onboarding", status: "done", source: "meeting Onboarding sequence review", reviewed: true, createdDaysAgo: 28, doneDaysAgo: 14 },
  { title: "Annual discount logic", project: "pricing-calc", status: "done", source: "decision Annual plans", reviewed: true, createdDaysAgo: 21, doneDaysAgo: 4 },
  { title: "Component library from the design system", project: "website", status: "done", source: "decision Website stack", reviewed: true, createdDaysAgo: 40, doneDaysAgo: 24 },
];
const raw = db.getDb();
// Task history, written as the app would have: what happened to each task and who did it.
const addEvent = raw.prepare("INSERT INTO task_events (task_id, ts, actor, kind, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?)");
const hist = (id: number, ts: string, actor: "me" | "claude" | "sync", kind: string, from: string | null, to: string | null) =>
  addEvent.run(id, ts, actor, kind, from, to);
const ids: Record<string, number> = {};
for (const t of tasks) {
  const { task } = db.createTask({
    title: t.title,
    project: t.project,
    status: t.status === "waiting" ? "waiting" : "todo",
    priority: t.priority,
    due: t.due === undefined ? undefined : localDate(new Date(now + t.due * DAY)),
    waiting_on: t.waiting_on,
    source: t.source,
    source_ref: t.source_ref,
    created_by: "claude",
    allow_similar: true,
  });
  raw
    .prepare("UPDATE tasks SET created_at = ?, updated_at = ?, reviewed = ? WHERE id = ?")
    .run(at(t.createdDaysAgo), at(t.createdDaysAgo), t.reviewed ? 1 : 0, task.id);
  ids[t.title] = task.id;
  // Triaged the morning after the sync created it.
  const triaged = at(Math.max(t.createdDaysAgo - 1, 0), 9);
  if (t.reviewed && t.dropDaysAgo === undefined) hist(task.id, triaged, "me", "triage", null, t.due === undefined ? "kept" : "planned");
  if (t.status === "done") {
    const done = at(t.doneDaysAgo ?? 0);
    raw.prepare("UPDATE tasks SET status = 'done', done_at = ?, updated_at = ? WHERE id = ?").run(done, done, task.id);
    hist(task.id, done, "me", "status", "todo", "done");
  }
  if (t.status === "doing") {
    const started = at(1, 9);
    raw.prepare("UPDATE tasks SET status = 'doing', updated_at = ? WHERE id = ?").run(started, task.id);
    hist(task.id, started, "me", "status", "todo", "doing");
  }
  if (t.dropDaysAgo !== undefined) {
    const dropped = at(t.dropDaysAgo, 9);
    raw.prepare("UPDATE tasks SET status = 'dropped', updated_at = ? WHERE id = ?").run(dropped, task.id);
    hist(task.id, dropped, "me", "triage", null, "dropped");
    hist(task.id, dropped, "me", "status", "todo", "dropped");
    // Picked in the toast a few seconds after the drop.
    if (t.dropReason) hist(task.id, new Date(Date.parse(dropped) + 4000).toISOString(), "me", "drop_reason", null, t.dropReason);
  }
}
// One task with a longer story: asked, nudged twice, the date moved by Claude after a Slack message.
{
  const id = ids["Final hero copy"];
  const nudge1 = at(5, 10);
  hist(id, nudge1, "me", "follow_up", null, "nudge");
  hist(id, nudge1, "me", "due", localDate(new Date(now - 5 * DAY)), localDate(new Date(now - 3 * DAY)));
  const moved = at(3, 8);
  hist(id, moved, "sync", "due", localDate(new Date(now - 3 * DAY)), localDate(new Date(now - 2 * DAY)));
  hist(id, moved, "sync", "note", null, 'due from "by Friday", slack #website');
  hist(id, at(2, 15), "me", "priority", "2", "1");
  hist(id, at(2, 16), "me", "priority", "1", "2");
  const s = ids["Create Stripe prices for the new tiers"];
  hist(s, at(2, 11), "claude", "due", null, localDate(new Date(now + DAY)));
  hist(s, at(2, 12), "me", "due", localDate(new Date(now + DAY)), null);
}
// A few more finished tasks spread over the weeks, for the heatmap and weekly review.
for (let i = 0; i < 18; i++) {
  const [project] = pick([...fillers]);
  const { task } = db.createTask({ title: `Small fix #${i + 1}`, project, source: "session", created_by: "claude", allow_similar: true });
  const done = at(1 + Math.floor(rand() * 50));
  raw.prepare("UPDATE tasks SET status = 'done', reviewed = 1, created_at = ?, done_at = ?, updated_at = ? WHERE id = ?").run(done, done, done, task.id);
  hist(task.id, done, "claude", "status", "todo", "done");
}

// Finished today, for step 1 of "Close the day" (the demo config offers it at any hour).
for (const [title, project] of [["Reply to the two candidates", "hiring"], ["Fix the broken link in email 2", "onboarding"], ["Merge the allowlist fix", "data-pipeline"]]) {
  const { task } = db.createTask({ title, project, source: "session", created_by: "claude", allow_similar: true });
  const done = new Date(now - 3600e3).toISOString();
  raw.prepare("UPDATE tasks SET status = 'done', reviewed = 1, created_at = ?, done_at = ?, updated_at = ? WHERE id = ?").run(at(2), done, done, task.id);
  hist(task.id, at(1, 9), "me", "triage", null, "kept");
  hist(task.id, done, "me", "status", "todo", "done");
}
// Due today and yesterday and still open, for step 2.
for (const [title, project, due] of [["Book the room for the hiring debrief", "hiring", 0], ["Send the staging link to Chloe", "website", 0], ["Check the nightly job's alert channel", "data-pipeline", -1]] as const) {
  const { task } = db.createTask({ title, project, due: localDate(new Date(now + due * DAY)), source: "session", created_by: "claude", allow_similar: true });
  raw.prepare("UPDATE tasks SET reviewed = 1, created_at = ?, updated_at = ? WHERE id = ?").run(at(3), at(3), task.id);
  hist(task.id, at(2, 9), "me", "triage", null, "planned");
}

const today = localDate();
db.setEvents(today, [
  { start: "09:30", end: "09:45", title: "Team standup", attendees: ["Ben", "Anna", "David"] },
  // Attendees as calendars give them: first names, full names, addresses, and someone the cockpit has not met.
  { start: "11:00", end: "11:30", title: "Hero copy review", attendees: ["Chloe Martin <chloe.martin@example.com>", "Anna", "Sam Lee"] },
  { start: "14:00", end: "14:45", title: "A/B test readout", attendees: ["David"] },
  { start: "16:00", end: "16:30", title: "Hiring debrief", attendees: ["Eva", "Ben"], source_ref: "demo:series:hiring-debrief" },
]);
// A recurring meeting: last week's occurrence with its notes and three tasks from them (one still
// mine, one the others owe, one done since), so the prep shows "From the last meeting".
{
  const last = new Date(now - 7 * DAY);
  last.setHours(16, 0, 0, 0);
  const ref = "demo:meeting:hiring-debrief-last-week";
  db.setEvents(localDate(last), [{ start: "16:00", end: "16:30", title: "Hiring debrief", attendees: ["Eva", "Ben"], source_ref: "demo:series:hiring-debrief" }]);
  db.pushContext({
    ts: last.toISOString(),
    project: "hiring",
    kind: "meeting",
    title: "Hiring debrief (weekly)",
    body: "- Two candidates go to the final loop\n- Eva checks the salary band before any offer",
    people: ["Eva Horvat", "Ben Carter"],
    topics: ["interview loop"],
    source_ref: ref,
    url: "https://notes.example.com/meetings/2001",
  });
  const carried: { title: string; status?: "waiting" | "done"; waiting_on?: string }[] = [
    { title: "Write the scorecard for the final loop" },
    { title: "Salary band for the offer", status: "waiting", waiting_on: "Eva Horvat" },
    { title: "Book the final-loop interview slots", status: "done" },
  ];
  for (const c of carried) {
    const { task } = db.createTask({ title: c.title, project: "hiring", status: c.status === "waiting" ? "waiting" : "todo", waiting_on: c.waiting_on, source: "meeting Hiring debrief", source_ref: ref, created_by: "claude", allow_similar: true });
    const created = new Date(last.getTime() + 3600e3).toISOString();
    raw.prepare("UPDATE tasks SET created_at = ?, updated_at = ?, reviewed = 1 WHERE id = ?").run(created, created, task.id);
    if (c.status === "done") {
      const done = new Date(now - 3 * DAY).toISOString();
      raw.prepare("UPDATE tasks SET status = 'done', done_at = ?, updated_at = ? WHERE id = ?").run(done, done, task.id);
      hist(task.id, done, "me", "status", "todo", "done");
    }
  }
}

db.writeBrief(
  today,
  [
    "**Today is about the website launch and closing the hiring loop.**",
    "",
    "- **Due today:** interview feedback for candidate C (hiring debrief at 16:00).",
    "- **Pricing page** goes to staging tomorrow; Stripe prices for the new tiers are the blocker.",
    "- **Waiting on:** Ben's review of the pipeline allowlist fix (3 days), Chloe's hero copy (8 days, ask at 11:00).",
    "- **A/B test:** subject line B leads 31% vs 26%; decide with David at 14:00.",
  ].join("\n"),
);
// Sessions as the Stop hook saves them: where each ended and the state of its folder.
const demoSessions = [
  { id: "b7c8d9e0-1f2a-4b3c-9d4e-5f6a7b8c9d02", project: "pricing-calc", branch: "feat/stripe-prices", dirty_files: 2, unpushed: 0, hours: 3, turns: 8,
    last_message: "Created the three test-mode prices and added their IDs to the config. Next: create the live prices once the tier names are final, then wire the checkout link." },
  { id: "3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b01", project: "website", branch: "feat/pricing-page", dirty_files: 3, unpushed: 2, hours: 1, turns: 14,
    last_message: "The pricing page now reads the tiers from the calculator. Lighthouse is 92 on mobile. Next: wire the Stripe price IDs once they exist, then open the PR." },
  { id: "8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e04", project: "website", branch: "main", dirty_files: 0, unpushed: 0, hours: 27, turns: 6,
    last_message: "Merged the nav accessibility fixes. Focus rings and skip link are in." },
  { id: "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9", project: "data-pipeline", branch: "fix/allowlist", dirty_files: 1, unpushed: 1, hours: 50, turns: 9,
    last_message: "The allowlist fix is pushed for review. One file left uncommitted: the runbook draft." },
];
// This session was opened from a task ("Work on it"), so it is linked to it.
const linked: Record<string, number> = { "b7c8d9e0-1f2a-4b3c-9d4e-5f6a7b8c9d02": ids["Create Stripe prices for the new tiers"] };
for (const s of demoSessions) {
  const t = new Date(now - s.hours * 3600e3).toISOString();
  db.recordSessionTurn({ ...s, cwd: `~/projects/${s.project}`, at: t, task_id: linked[s.id] });
  for (let i = 1; i < s.turns; i++) db.recordSessionTurn({ ...s, cwd: `~/projects/${s.project}`, at: t });
}

// Where the time went: three weeks of work blocks (as the Stop hook stores them from the prompts
// typed in Claude Code) and the daily standup plus a few meetings with others in the calendar.
{
  const plans: [string, number, number][][] = [
    // [project, start hour, length in hours] per weekday pattern
    [["website", 9.9, 1.6], ["pricing-calc", 13.2, 2.1], ["data-pipeline", 15.5, 0.9]],
    [["data-pipeline", 8.4, 1.0], ["website", 10.1, 2.3], ["onboarding", 14.9, 1.2], ["scratch", 17.1, 0.5]],
    [["pricing-calc", 9.8, 1.4], ["website", 12.9, 1.1], ["hiring", 16.6, 0.8]],
    [["website", 8.9, 0.5], ["onboarding", 10.2, 1.5], ["pricing-calc", 13.4, 2.4], ["website", 15.0, 1.0]],
    [["data-pipeline", 9.9, 1.8], ["website", 13.1, 1.6]],
  ];
  const extra: Record<number, { start: string; end: string; title: string; attendees: string[] }[]> = {
    0: [{ start: "14:00", end: "15:00", title: "Pipeline review", attendees: ["Ben Carter"] }],
    2: [{ start: "11:00", end: "12:00", title: "Website sync", attendees: ["Chloe Martin", "Anna"] }, { start: "15:00", end: "16:00", title: "Candidate interview", attendees: ["Eva", "Ben"] }],
    3: [{ start: "16:30", end: "17:00", title: "Hiring debrief", attendees: ["Eva", "Ben"] }],
    4: [{ start: "11:30", end: "12:30", title: "Pricing workshop", attendees: ["David Kim", "Chloe Martin"] }],
  };
  const keep = new Set([today, localDate(new Date(now - 7 * DAY))]); // days whose calendar is set above
  let n = 0;
  for (let back = 20; back >= 0; back--) {
    const day = new Date(now - back * DAY);
    const wd = day.getDay();
    if (wd === 0 || wd === 6) continue;
    const date = localDate(day);
    if (!keep.has(date)) db.setEvents(date, [{ start: "09:30", end: "09:45", title: "Team standup", attendees: ["Ben", "Anna", "David"] }, ...(extra[wd - 1] ?? [])]);
    for (const [project, hour, len] of plans[wd - 1]) {
      const start = new Date(day);
      start.setHours(Math.floor(hour), Math.round((hour % 1) * 60) + Math.floor(rand() * 10), 0, 0);
      const end = new Date(start.getTime() + (len + (rand() - 0.5) * 0.4) * 3600e3);
      if (end.getTime() > now) continue; // nothing from the future
      db.replaceWorkBlocks(`demo-time-${n++}`, project, [{ start: start.toISOString(), end: end.toISOString(), prompts: 3 + Math.floor(rand() * 12) }]);
    }
  }
}

const syncEnd = new Date(now - 2 * 3600e3).toISOString();
// Make the last sync consistent with its summary: context items were written when they happened,
// except the 17 newest, which this sync added; the new (untriaged) tasks were created by this sync.
const inSync = new Date(now - 2 * 3600e3 + 3 * 60e3).toISOString();
raw.prepare("UPDATE context_items SET created_at = ts").run();
raw.prepare("UPDATE context_items SET created_at = ? WHERE id IN (SELECT id FROM context_items ORDER BY ts DESC LIMIT 17)").run(inSync);
raw.prepare("UPDATE tasks SET created_at = ?, updated_at = ? WHERE reviewed = 0").run(inSync, inSync);
// Every task was created by the sync that found it, at the time the task says.
raw.prepare("UPDATE task_events SET actor = 'sync', ts = (SELECT created_at FROM tasks WHERE tasks.id = task_id) WHERE kind = 'created'").run();
// The sync wrote the brief too, so its time agrees with "Synced 2 hours ago".
raw.prepare("UPDATE briefs SET created_at = ?").run(inSync);
// The last sync is a linked run (begin_sync … record_sync): what it wrote carries its id, so
// Today offers "Undo this sync" on it.
const run = db.beginSync();
raw.prepare("UPDATE context_items SET sync_id = ? WHERE created_at = ?").run(run.id, inSync);
raw.prepare("UPDATE tasks SET sync_id = ? WHERE reviewed = 0").run(run.id);
raw.prepare("UPDATE task_events SET sync_id = ? WHERE kind = 'created' AND task_id IN (SELECT id FROM tasks WHERE sync_id = ?)").run(run.id, run.id);
db.recordSync({ window_start: at(1, 7), window_end: syncEnd, summary: "17 context items, 3 new tasks, brief written", sync_id: run.id });

console.log(`demo data written to ${path.relative(process.cwd(), file) || file}`);
