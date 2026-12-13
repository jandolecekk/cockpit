// Leaving a page with unsaved changes. A form that has some puts a guard here; the app's own ways
// of navigating (the sidebar and tab bar links, the command palette, the "g + letter" keys) ask
// `leaveBlocked(href)` before they go, and the form then asks the person in its own place. No
// patched router and no click listener on the document: what does not ask (the browser's Back, a
// link typed into the address bar) is not held; closing or reloading the tab is the form's own
// `beforeunload`. No DOM or React here, so it is plain to test.

export type LeaveGuard = {
  /** The page the form is on ("/settings"). A navigation that stays on it is not held. */
  path: string;
  /** Called with where the navigation was going; the form shows its question. */
  ask: (href: string) => void;
};

let guard: LeaveGuard | null = null;

/** Put a guard on (one at a time, the newest wins). Returns the function that takes it off. */
export function setLeaveGuard(next: LeaveGuard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

/** True when a guard holds this navigation back; the caller then does not navigate. */
export function leaveBlocked(href: string): boolean {
  if (!guard) return false;
  const path = href.split(/[?#]/)[0];
  if (!path || path === guard.path) return false;
  guard.ask(href);
  return true;
}
