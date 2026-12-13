// The "g + letter" go-to prefix (components/CommandPalette.tsx), shared with the row keys
// (components/TriageKeys.tsx) so one key press never does both: while "g" is pending the next
// letter only navigates, and a key a row handled never completes a "g" prefix.
export const GO_PREFIX_MS = 1000;

let pressedAt = 0;

export function startGoPrefix(now = Date.now()) {
  pressedAt = now;
}

export function goPending(now = Date.now()): boolean {
  return now - pressedAt < GO_PREFIX_MS;
}

export function endGoPrefix() {
  pressedAt = 0;
}
