// The text of the "Undo this sync" confirmation. Pure functions on plain data (no database, no
// config), shared by the Today page and the tests. What an undo does is in lib/db.ts (undoSync).

/** What an undo would change (lib/db.ts SyncUndoCounts). */
export type UndoCounts = { drops: number; reopens: number; hides: number; kept: number; others: number };

/**
 * Pick the form for a count from "one|many" (English) or "one|few|many" (Czech: 1, 2 to 4, the
 * rest), and put the count in for {n}.
 */
export function pluralForm(forms: string, n: number): string {
  const list = forms.split("|");
  const i = n === 1 ? 0 : list.length > 2 && n >= 2 && n <= 4 ? 1 : list.length - 1;
  return list[Math.min(i, list.length - 1)].replace("{n}", String(n));
}

/**
 * The confirmation's sentence, e.g. "Drops 12 tasks Claude created, reopens 3 it closed, hides 18
 * context items. 2 tasks you already changed stay." then the run's other changes to existing tasks
 * (which stay), followed by what is left alone. Parts with a
 * count of zero are left out. `text` holds the dictionary's forms (lib/i18n.ts, syncUndo…).
 */
export function syncUndoQuestion(
  counts: UndoCounts,
  text: { drops: string; reopens: string; hides: string; kept: string; others: string; leaves: string },
): string {
  const parts = [
    counts.drops > 0 ? pluralForm(text.drops, counts.drops) : null,
    counts.reopens > 0 ? pluralForm(text.reopens, counts.reopens) : null,
    counts.hides > 0 ? pluralForm(text.hides, counts.hides) : null,
  ].filter((p): p is string => !!p);
  const what = parts.join(", ");
  return [
    what ? `${what.charAt(0).toUpperCase()}${what.slice(1)}.` : null,
    counts.kept > 0 ? pluralForm(text.kept, counts.kept) : null,
    counts.others > 0 ? pluralForm(text.others, counts.others) : null,
    text.leaves,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * What an undo did, for the card of the undone run, with the numbers counted when it ran:
 * "Dropped 3 tasks, reopened 1, hid 17 context items. 2 tasks you had changed were kept." `none`
 * stands in when it dropped, reopened and hid nothing.
 */
export function syncUndoneText(
  counts: UndoCounts,
  text: { drops: string; reopens: string; hides: string; kept: string; others: string; none: string },
): string {
  const parts = [
    counts.drops > 0 ? pluralForm(text.drops, counts.drops) : null,
    counts.reopens > 0 ? pluralForm(text.reopens, counts.reopens) : null,
    counts.hides > 0 ? pluralForm(text.hides, counts.hides) : null,
  ].filter((p): p is string => !!p);
  const what = parts.join(", ");
  return [
    what ? `${what.charAt(0).toUpperCase()}${what.slice(1)}.` : text.none,
    counts.kept > 0 ? pluralForm(text.kept, counts.kept) : null,
    counts.others > 0 ? pluralForm(text.others, counts.others) : null,
  ]
    .filter(Boolean)
    .join(" ");
}
