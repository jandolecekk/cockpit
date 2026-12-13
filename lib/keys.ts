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

// Which global keys stand aside while a modal is open. The app has three kinds of modal:
// - "sheet": a native <dialog> opened with showModal() (the shortcuts sheet, the project and
//   people editors). It sits in the browser's top layer and makes the rest of the page inert, so
//   anything opened "over" it lands behind it and cannot be used.
// - "palette": the command palette itself.
// - "drawer": the task drawer, a panel in the page. The palette and the shortcuts sheet open
//   above it and work, so it blocks neither.
export type OpenModal = "sheet" | "palette" | "drawer";

/** Every open modal: a native dialog, or an element marked as one. */
export const MODAL_SELECTOR = 'dialog[open], [role="dialog"][aria-modal="true"]';
/** `data-modal` of the command palette, which tells it from the task drawer. */
export const PALETTE_MODAL = "palette";

type ModalElement = { tagName: string; getAttribute(name: string): string | null };

/** The modals open right now, in document order. Pass `document`. */
export function openModals(doc: { querySelectorAll(selector: string): ArrayLike<ModalElement> }): OpenModal[] {
  return Array.from(doc.querySelectorAll(MODAL_SELECTOR), (el) =>
    el.tagName.toUpperCase() === "DIALOG" ? "sheet" : el.getAttribute("data-modal") === PALETTE_MODAL ? "palette" : "drawer",
  );
}

/**
 * Should a global key do nothing now? "palette" is ⌘K and "/", "shortcuts" is "?".
 * - ⌘K and "/" stand aside over a native dialog, unless the palette is the open one (⌘K closes it).
 * - "?" stands aside over a native dialog and over the palette: a sheet never opens on top of either.
 * A blocked key is left to the browser (no preventDefault).
 */
export function globalKeyBlocked(key: "palette" | "shortcuts", open: OpenModal[]): boolean {
  if (key === "palette") return open.includes("sheet") && !open.includes("palette");
  return open.includes("sheet") || open.includes("palette");
}
