"use client";

/**
 * Announced when a task is dropped anywhere in the app (triage, the drawer, close the day), so the
 * UndoToast can ask why. The drop itself never waits for the answer. Drops that can be undone
 * announce themselves with their own events (StaleDrop, FollowUpActions).
 */
export const DROPPED_EVENT = "cockpit:dropped";
export type DroppedDetail = { ids: number[]; title?: string };

export function announceDrop(detail: DroppedDetail) {
  if (detail.ids.length) window.dispatchEvent(new CustomEvent(DROPPED_EVENT, { detail }));
}

/** A form whose server action drops one task: submitting it also announces the drop. `fields` are extra hidden inputs. */
export function DropForm({
  action,
  id,
  title,
  fields,
  children,
}: {
  action: (fd: FormData) => Promise<void>;
  id: number;
  title: string;
  fields?: Record<string, string>;
  children: React.ReactNode;
}) {
  return (
    <form action={action} onSubmit={() => announceDrop({ ids: [id], title })}>
      <input type="hidden" name="id" value={id} />
      {Object.entries(fields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
    </form>
  );
}
