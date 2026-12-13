// The running app's version and repository, from package.json at build time (so they match the
// build, not the checkout).
import pkg from "../package.json" with { type: "json" };

export const VERSION: string = pkg.version;

/** "owner/name" of the GitHub repository in package.json, or null when it is not a GitHub repository. */
export function githubRepo(repository: unknown): string | null {
  const raw = typeof repository === "string" ? repository : (repository as { url?: unknown } | null)?.url;
  if (typeof raw !== "string") return null;
  const m =
    /^(?:github:)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/.exec(raw) ||
    /^(?:git\+)?(?:https?|ssh|git):\/\/(?:git@)?github\.com[/:]([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(raw);
  return m ? `${m[1]}/${m[2]}` : null;
}

export const REPOSITORY: string | null = githubRepo((pkg as { repository?: unknown }).repository);
