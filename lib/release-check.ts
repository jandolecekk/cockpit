// "New version available": compares this version with the latest GitHub release of the repository
// named in package.json. At most one request a day, in the background (a page never waits for it),
// failing silently: nothing here can make a page fail. Sends nothing about you: a plain GET of the
// public release, like opening the releases page. Off with "updateCheck": false in the config file
// (the demo turns it off).
import { getConfig } from "./config.ts";
import { getState, setState } from "./db.ts";
import { REPOSITORY } from "./version.ts";

const KEY = "release_check";
const DAY_MS = 86_400_000;
const TIMEOUT_MS = 5_000;

type Saved = { checked_at: string; version: string | null; url: string | null };
export type Update = { version: string; url: string };
type Fetcher = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "json">>;

export const releasesApi = (repo: string) => `https://api.github.com/repos/${repo}/releases/latest`;
/** Only a link to one of this repository's releases is shown. */
const releasePage = (repo: string) => `https://github.com/${repo}/releases/`;

const parts = (v: string) => v.replace(/^v/, "").split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);

/** Whether `latest` is a higher major.minor.patch than `current` ("v" prefix allowed). */
export function isNewer(latest: string, current: string): boolean {
  const [a, b] = [parts(latest), parts(current)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function saved(): Saved | null {
  try {
    const s = JSON.parse(getState(KEY) || "null") as Saved | null;
    return s && typeof s.checked_at === "string" ? s : null;
  } catch {
    return null;
  }
}

/** Remember an answer; a failed write (database locked, read-only) is only a missed cache. */
function save(s: Saved) {
  try {
    setState(KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export const updateCheckOn = (repo: string | null = REPOSITORY) => !!repo && getConfig().updateCheck !== false;

let running: Promise<void> | null = null;

/** Ask GitHub for the latest release now and remember the answer (and when we asked, even if it failed). */
export function checkNow(fetcher: Fetcher = fetch, now = Date.now(), repo: string | null = REPOSITORY): Promise<void> {
  if (running) return running;
  if (!repo) return Promise.resolve();
  const before = saved();
  // Note the attempt first: a failure (offline, rate limit) is not retried before tomorrow.
  save({ version: before?.version ?? null, url: before?.url ?? null, checked_at: new Date(now).toISOString() });
  running = (async () => {
    try {
      const res = await fetcher(releasesApi(repo), {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "cockpit" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return;
      const body = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
      const version = String(body.tag_name ?? "").replace(/^v/, "");
      const url = String(body.html_url ?? "");
      if (!/^\d+\.\d+\.\d+$/.test(version) || !url.startsWith(releasePage(repo))) return;
      save({ version, url, checked_at: new Date(now).toISOString() });
    } catch {
      // offline or GitHub unreachable: stay quiet
    } finally {
      running = null;
    }
  })();
  return running;
}

/**
 * The latest release when it is newer than `current`, else null. Never waits for the network and
 * never throws (the root layout calls it): when the last check is a day old, missing or unreadable,
 * it starts one in the background, and its answer shows on a later render.
 */
export function availableUpdate(
  current: string,
  fetcher: Fetcher = fetch,
  now = Date.now(),
  repo: string | null = REPOSITORY,
): Update | null {
  try {
    if (!updateCheckOn(repo)) return null;
    const s = saved();
    const age = s ? now - Date.parse(s.checked_at) : NaN;
    if (!(age >= 0 && age < DAY_MS)) void checkNow(fetcher, now, repo).catch(() => {});
    return s?.version && s.url && isNewer(s.version, current) ? { version: s.version, url: s.url } : null;
  } catch {
    return null;
  }
}
