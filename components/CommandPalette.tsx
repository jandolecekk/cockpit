"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { CheckSquare, Clock, CornerDownLeft, FolderKanban, Hash, History, Keyboard, Plus, Search, Settings, Sunset, User } from "lucide-react";
import { quickAdd, search } from "@/app/actions";
import type { SearchHit } from "@/lib/db";
import { parseQuickAdd } from "@/lib/parse";
import { PALETTE_MODAL, endGoPrefix, globalKeyBlocked, goPending, openModals, startGoPrefix } from "@/lib/keys";
import { leaveBlocked } from "@/lib/leave-guard";
import { GO_KEYS, paletteHint } from "@/lib/shortcuts";
import { PALETTE_GROUP_LABEL, groupItems } from "@/lib/palette-groups";
import { SHORTCUTS_EVENT } from "./ShortcutsSheet";
import { taskSubtitle } from "@/lib/ui-format";
import { useI18n } from "./I18n";
import { ParsedChips } from "./QuickAdd";
import { useOpenTask } from "./TaskOpen";

const ICON = { task: CheckSquare, project: FolderKanban, person: User, topic: Hash, context: History };

type Item =
  | { kind: "create"; label: string }
  | { kind: "hit"; hit: SearchHit }
  // A command: a page to open, or (no href) the shortcuts sheet.
  | { kind: "go"; label: string; href?: string };

export function CommandPalette({ projects }: { projects: { slug: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const { t, today, locale } = useI18n();
  const openTask = useOpenTask();
  const subtitle = (hit: SearchHit) => (hit.type === "task" ? taskSubtitle(hit.subtitle, locale) : hit.subtitle);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Every navigation from here asks first: a page with unsaved changes (Settings) may hold it back.
  const go = useCallback(
    (href: string, options?: { scroll: boolean }) => {
      if (!leaveBlocked(href)) router.push(href, options);
    },
    [router],
  );

  // Global shortcuts: ⌘K / Ctrl+K / "/" search, "c" create, "g" + letter navigate.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]");
      const modals = openModals(document);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        // Over a native dialog (the shortcuts, an editor) the palette would open behind it, out of
        // reach: ⌘K does nothing there and stays the browser's. The task drawer does not block.
        if (globalKeyBlocked("palette", modals)) return;
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      // The same for "/", and a dialog's buttons and radios are not a place for "c" or "g t" either.
      if (modals.includes("sheet")) return endGoPrefix();
      // A row shortcut (TriageKeys, which runs first) took this key: it is not a shortcut here.
      if (e.defaultPrevented) return endGoPrefix();
      if (e.key === "/") {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "c") {
        e.preventDefault();
        setQ("");
        setOpen(true);
      } else if (e.key === "g") {
        startGoPrefix();
      } else if (goPending() && GO_KEYS[e.key]) {
        endGoPrefix();
        go(GO_KEYS[e.key]);
      } else {
        endGoPrefix();
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("cockpit:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("cockpit:palette", onOpen);
    };
  }, [go]);

  useEffect(() => {
    if (!open) return;
    setSel(0);
    const handle = setTimeout(() => search(q).then(setHits), q ? 90 : 0);
    return () => clearTimeout(handle);
  }, [q, open]);

  // The input mounts with the palette and takes focus in the same commit (autoFocus), so keys typed
  // right after ⌘K land in it. A timer here used to lose the first ones.
  useEffect(() => {
    if (!open) setQ("");
  }, [open]);

  const parsed = useMemo(() => parseQuickAdd(q, projects, today), [q, projects, today]);
  const items: Item[] = useMemo(() => {
    const list: Item[] = hits.map((hit) => ({ kind: "hit", hit }));
    // Commands: closing the day is always here, whatever the hour (Today offers it only in the evening).
    // First with an empty query, where the palette is a menu; after the matches once you type.
    const needle = q.trim().toLowerCase();
    const closeDay: Item = { kind: "go", label: t("closeDay"), href: "/close" };
    const shortcuts: Item = { kind: "go", label: t("kbTitle") };
    const settings: Item = { kind: "go", label: t("settings"), href: "/settings" };
    const time: Item = { kind: "go", label: t("timeOpen"), href: "/time" };
    if (!needle) list.unshift(closeDay, time, shortcuts, settings);
    else for (const cmd of [closeDay, time, shortcuts, settings]) if (cmd.label.toLowerCase().includes(needle)) list.push(cmd);
    // Enter opens the best match; creating is the fallback (or Cmd/Ctrl+Enter).
    if (q.trim().length >= 2) list.push({ kind: "create", label: q.trim() });
    // Under group headers (Projects, Tasks, People & topics, Timeline, Commands), in the order of
    // each group's first item: the best match stays first. The flat list is what the arrows walk.
    return groupItems(list).flatMap((g) => g.items);
  }, [hits, q, t]);
  const groups = useMemo(() => {
    let i = 0;
    return groupItems(items).map((g) => ({ ...g, start: (i += g.items.length) - g.items.length }));
  }, [items]);

  // Keep the selected row in view while the arrows move through a long list (not when the pointer
  // selects: the list must not move under it). The first row of a group brings its header along.
  const arrowed = useRef(false);
  useEffect(() => {
    if (!open || !arrowed.current) return;
    arrowed.current = false;
    const first = groups.find((g) => g.start === sel);
    if (first) document.getElementById(`palette-group-${first.group}`)?.scrollIntoView({ block: "nearest" });
    document.getElementById(`palette-opt-${sel}`)?.scrollIntoView({ block: "nearest" });
  }, [sel, open, groups]);

  const run = async (item: Item | undefined) => {
    if (!item) return;
    if (item.kind === "create") {
      const task = await quickAdd(item.label);
      setOpen(false);
      if (task) openTask(task.id);
      return;
    }
    setOpen(false);
    if (item.kind === "go") {
      if (item.href) return go(item.href);
      // After the palette is gone, so the sheet takes the focus and gives it back to the page.
      return void setTimeout(() => window.dispatchEvent(new Event(SHORTCUTS_EVENT)), 0);
    }
    const href = item.hit.href;
    const taskId = /^\?task=(\d+)$/.exec(href)?.[1];
    if (taskId) openTask(Number(taskId));
    else go(href.startsWith("?") ? `${path}${href}` : href, { scroll: !href.startsWith("?") });
  };

  // One option: the selection follows the pointer, a click or tap runs it. A press does not take the
  // focus from the field, which keeps pointing at the selected option.
  const option = (i: number, className: string) => ({
    id: `palette-opt-${i}`,
    role: "option" as const,
    "aria-selected": i === sel,
    onMouseEnter: () => setSel(i),
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => run(items[i]),
    className: clsx(
      "flex w-full cursor-pointer rounded-lg px-3 text-left pointer-coarse:min-h-9",
      i === sel ? "bg-accent-fill text-accent-ink" : "text-ink",
      className,
    ),
  });
  const icon = (active: boolean) => clsx("size-4 shrink-0", active ? "text-accent-ink" : "text-ink-3");
  const row = (item: Item, i: number) => {
    const active = i === sel;
    if (item.kind === "create") {
      return (
        <li key="create" {...option(i, "flex-col gap-1 py-2")}>
          <span className="flex min-w-0 items-center gap-2 text-[14px] leading-5">
            <Plus className={icon(active)} aria-hidden />
            <span className={clsx("shrink-0", active ? "text-accent-ink/90" : "text-ink-3")}>{t("createTask")}:</span>
            <span className="truncate font-medium">{parsed.title || item.label}</span>
            {active && <CornerDownLeft className="ml-auto size-3.5 shrink-0 text-accent-ink/90" aria-hidden />}
          </span>
          <ParsedChips parsed={parsed} projects={projects} onAccent={active} className="pl-6" />
        </li>
      );
    }
    if (item.kind === "go") {
      const Icon = item.href === "/settings" ? Settings : item.href === "/time" ? Clock : item.href ? Sunset : Keyboard;
      return (
        <li key={item.href ?? "shortcuts"} {...option(i, "items-center gap-3 py-1.5")}>
          <Icon className={icon(active)} aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[14px] leading-5">{item.label}</span>
          {active && <CornerDownLeft className="size-3.5 shrink-0 text-accent-ink/90" aria-hidden />}
        </li>
      );
    }
    const Icon = ICON[item.hit.type];
    return (
      <li key={item.hit.id} {...option(i, "items-center gap-3 py-1.5")}>
        <Icon className={icon(active)} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] leading-5">{item.hit.title}</span>
          {item.hit.subtitle && (
            <span className={clsx("block truncate text-[12px] leading-4", active ? "text-accent-ink/90" : "text-ink-3")}>{subtitle(item.hit)}</span>
          )}
        </span>
        {active && <CornerDownLeft className="size-3.5 shrink-0 text-accent-ink/90" aria-hidden />}
      </li>
    );
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--scrim)] px-4 pt-[12vh]" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        data-modal={PALETTE_MODAL}
        aria-label={t("searchAndAdd")}
        className="glass w-full max-w-xl overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-[18px] shrink-0 text-ink-3" aria-hidden />
          <input
            ref={inputRef}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("palettePlaceholder")}
            aria-label={t("palettePlaceholder")}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={items[sel] ? `palette-opt-${sel}` : undefined}
            className="h-12 w-full bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-3"
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              // The field is the palette's only stop: Tab must not move the focus behind it, where the
              // page's own keys would answer.
              else if (e.key === "Tab") e.preventDefault();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                arrowed.current = true;
                setSel((s) => Math.min(items.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                arrowed.current = true;
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (e.metaKey || e.ctrlKey) run(items.find((x) => x.kind === "create"));
                else run(items[sel]);
              }
            }}
          />
          <kbd className="rounded-[5px] bg-ink/[0.06] px-1.5 py-0.5 font-sans text-[11px] leading-[14px] text-ink-3">esc</kbd>
        </div>

        {/* A listbox in groups (the ARIA grouped-listbox pattern): the input keeps the focus and points at
            the selected option; headers are not options, so the arrows never land on them. */}
        <div className="max-h-[50vh] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <p role="status" className="px-3 py-6 text-center text-[13px] text-ink-3">
              {t("noResults")}
            </p>
          ) : (
            <div id="palette-list" role="listbox" aria-label={t("paletteResults")}>
              {groups.map((g) => (
                <ul key={g.group} role="group" aria-labelledby={`palette-group-${g.group}`} className="not-first:mt-1.5">
                  <li role="presentation" id={`palette-group-${g.group}`} className="px-3 pt-1.5 pb-1 text-[12px] leading-4 font-semibold text-ink-3 select-none">
                    {t(PALETTE_GROUP_LABEL[g.group])}
                  </li>
                  {g.items.map((item, j) => row(item, g.start + j))}
                </ul>
              ))}
            </div>
          )}
        </div>
        <div className="border-t border-line px-4 py-2 text-[11px] leading-[14px] text-ink-3">{paletteHint(t)}</div>
      </div>
    </div>
  );
}
