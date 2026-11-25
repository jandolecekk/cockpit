"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { CheckSquare, CornerDownLeft, FolderKanban, Hash, Plus, Search, User } from "lucide-react";
import { quickAdd, search } from "@/app/actions";
import type { SearchHit } from "@/lib/db";
import { parseQuickAdd } from "@/lib/parse";
import { useI18n } from "./I18n";
import { ParsedChips } from "./QuickAdd";

const ICON = { task: CheckSquare, project: FolderKanban, person: User, topic: Hash };
const GO: Record<string, string> = { d: "/", t: "/tasks", p: "/projects", w: "/review", l: "/people", f: "/graph", h: "/timeline" };

type Item = { kind: "create"; label: string } | { kind: "hit"; hit: SearchHit };

export function CommandPalette({ projects }: { projects: { slug: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const { t, today } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const gPressed = useRef(0);

  // Global shortcuts: ⌘K / Ctrl+K / "/" search, "c" create, "g" + letter navigate.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "c") {
        e.preventDefault();
        setQ("");
        setOpen(true);
      } else if (e.key === "g") {
        gPressed.current = Date.now();
      } else if (Date.now() - gPressed.current < 1000 && GO[e.key]) {
        gPressed.current = 0;
        router.push(GO[e.key]);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("cockpit:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("cockpit:palette", onOpen);
    };
  }, [router]);

  useEffect(() => {
    if (!open) return;
    setSel(0);
    const handle = setTimeout(() => search(q).then(setHits), q ? 90 : 0);
    return () => clearTimeout(handle);
  }, [q, open]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0);
    else setQ("");
  }, [open]);

  const parsed = useMemo(() => parseQuickAdd(q, projects, today), [q, projects, today]);
  const items: Item[] = useMemo(() => {
    const list: Item[] = hits.map((hit) => ({ kind: "hit", hit }));
    // Enter opens the best match; creating is the fallback (or Cmd/Ctrl+Enter).
    if (q.trim().length >= 2) list.push({ kind: "create", label: q.trim() });
    return list;
  }, [hits, q]);

  const run = async (item: Item | undefined) => {
    if (!item) return;
    if (item.kind === "create") {
      const task = await quickAdd(item.label);
      setOpen(false);
      if (task) router.push(`${path}?task=${task.id}`, { scroll: false });
      return;
    }
    setOpen(false);
    const href = item.hit.href;
    router.push(href.startsWith("?") ? `${path}${href}` : href, { scroll: !href.startsWith("?") });
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--scrim)] px-4 pt-[12vh]" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("searchAndAdd")}
        className="w-full max-w-xl overflow-hidden rounded-panel border border-line bg-panel shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-4 shrink-0 text-ink-3" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("palettePlaceholder")}
            aria-label={t("palettePlaceholder")}
            className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-ink-3"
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
          <kbd className="rounded-md border border-line px-1.5 py-0.5 font-sans text-[11px] text-ink-3">esc</kbd>
        </div>

        <ul className="max-h-[50vh] overflow-y-auto p-1.5">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">{t("noResults")}</li>}
          {items.map((item, i) => {
            const active = i === sel;
            if (item.kind === "create") {
              return (
                <li key="create">
                  <button
                    onMouseEnter={() => setSel(i)}
                    onClick={() => run(item)}
                    className={clsx(
                      "relative flex w-full flex-col gap-1 rounded-md px-3 py-2 text-left",
                      active ? "bg-panel-3 before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-accent" : "hover:bg-panel-2",
                    )}
                  >
                    <span className="flex items-center gap-2 text-[13.5px]">
                      <Plus className="size-4 text-ink" />
                      <span className="text-ink-3">{t("createTask")}:</span>
                      <span className="truncate font-medium">{parsed.title || item.label}</span>
                      {active && <CornerDownLeft className="ml-auto size-3.5 text-ink-3" />}
                    </span>
                    <ParsedChips parsed={parsed} projects={projects} className="pl-6" />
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
                    "relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-left",
                    active ? "bg-panel-3 before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-accent" : "hover:bg-panel-2",
                  )}
                >
                  <Icon className={clsx("size-4 shrink-0", "text-ink-3")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{item.hit.title}</span>
                    {item.hit.subtitle && <span className="block truncate text-[11.5px] text-ink-3">{item.hit.subtitle}</span>}
                  </span>
                  {active && <CornerDownLeft className="size-3.5 shrink-0 text-ink-3" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-line px-4 py-2 text-[11px] text-ink-3">{t("shortcutsHint")}</div>
      </div>
    </div>
  );
}
