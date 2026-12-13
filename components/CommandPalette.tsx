"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { CheckSquare, CornerDownLeft, FolderKanban, Hash, History, Keyboard, Plus, Search, Settings, Sunset, User } from "lucide-react";
import { quickAdd, search } from "@/app/actions";
import type { SearchHit } from "@/lib/db";
import { parseQuickAdd } from "@/lib/parse";
import { PALETTE_MODAL, endGoPrefix, globalKeyBlocked, goPending, openModals, startGoPrefix } from "@/lib/keys";
import { leaveBlocked } from "@/lib/leave-guard";
import { GO_KEYS, paletteHint } from "@/lib/shortcuts";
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
    if (!needle) list.unshift(closeDay, shortcuts, settings);
    else for (const cmd of [closeDay, shortcuts, settings]) if (cmd.label.toLowerCase().includes(needle)) list.push(cmd);
    // Enter opens the best match; creating is the fallback (or Cmd/Ctrl+Enter).
    if (q.trim().length >= 2) list.push({ kind: "create", label: q.trim() });
    return list;
  }, [hits, q, t]);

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
            className="h-12 w-full bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-3"
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(items.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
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

        <ul className="max-h-[50vh] overflow-y-auto p-1.5">
          {items.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-ink-3">{t("noResults")}</li>}
          {items.map((item, i) => {
            const active = i === sel;
            if (item.kind === "create") {
              return (
                <li key="create">
                  <button
                    onMouseEnter={() => setSel(i)}
                    onClick={() => run(item)}
                    className={clsx(
                      "flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left",
                      active ? "bg-accent-fill text-accent-ink" : "text-ink",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2 text-[14px] leading-5">
                      <Plus className={clsx("size-4 shrink-0", active ? "text-accent-ink" : "text-ink-3")} aria-hidden />
                      <span className={clsx("shrink-0", active ? "text-accent-ink/90" : "text-ink-3")}>{t("createTask")}:</span>
                      <span className="truncate font-medium">{parsed.title || item.label}</span>
                      {active && <CornerDownLeft className="ml-auto size-3.5 shrink-0 text-accent-ink/90" aria-hidden />}
                    </span>
                    <ParsedChips parsed={parsed} projects={projects} onAccent={active} className="pl-6" />
                  </button>
                </li>
              );
            }
            if (item.kind === "go") {
              return (
                <li key={item.href ?? "shortcuts"}>
                  <button
                    onMouseEnter={() => setSel(i)}
                    onClick={() => run(item)}
                    className={clsx(
                      "flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left",
                      active ? "bg-accent-fill text-accent-ink" : "text-ink",
                    )}
                  >
                    {item.href === "/settings" ? (
                      <Settings className={clsx("size-4 shrink-0", active ? "text-accent-ink" : "text-ink-3")} aria-hidden />
                    ) : item.href ? (
                      <Sunset className={clsx("size-4 shrink-0", active ? "text-accent-ink" : "text-ink-3")} aria-hidden />
                    ) : (
                      <Keyboard className={clsx("size-4 shrink-0", active ? "text-accent-ink" : "text-ink-3")} aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate text-[14px] leading-5">{item.label}</span>
                    {active && <CornerDownLeft className="size-3.5 shrink-0 text-accent-ink/90" aria-hidden />}
                  </button>
                </li>
              );
            }
            const Icon = ICON[item.hit.type];
            return (
              <li key={item.hit.id}>
                <button
                  onMouseEnter={() => setSel(i)}
                  onClick={() => run(item)}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left",
                    active ? "bg-accent-fill text-accent-ink" : "text-ink",
                  )}
                >
                  <Icon className={clsx("size-4 shrink-0", active ? "text-accent-ink" : "text-ink-3")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] leading-5">{item.hit.title}</span>
                    {item.hit.subtitle && (
                      <span className={clsx("block truncate text-[12px] leading-4", active ? "text-accent-ink/90" : "text-ink-3")}>
                        {subtitle(item.hit)}
                      </span>
                    )}
                  </span>
                  {active && <CornerDownLeft className="size-3.5 shrink-0 text-accent-ink/90" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-line px-4 py-2 text-[11px] leading-[14px] text-ink-3">{paletteHint(t)}</div>
      </div>
    </div>
  );
}
