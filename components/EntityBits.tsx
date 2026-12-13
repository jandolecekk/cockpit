import Link from "next/link";
import clsx from "clsx";
import { Hash } from "lucide-react";
import { avatarColor } from "@/lib/ui-format";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Monogram avatar as in Contacts; the name always sits next to it, so it is hidden from screen readers. */
export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "grid shrink-0 place-items-center rounded-full font-semibold tracking-[-0.02em] text-white select-none",
        size === "sm" && "size-5 text-[11px] tracking-[-0.06em]",
        size === "md" && "size-9 text-[13px]",
        size === "lg" && "size-16 text-[24px]",
      )}
      style={{ background: avatarColor(name) }}
    >
      {initials(name)}
    </span>
  );
}

/** A person or topic as a neutral capsule (blue is kept for interaction and selection). */
export function EntityChip({ id, kind, name }: { id: number; kind: string; name: string }) {
  return (
    <Link
      href={`/people/${id}`}
      className={clsx(
        // 36px tall on touch; the left padding keeps the monogram concentric with the taller capsule.
        "inline-flex h-6 items-center gap-1 rounded-full bg-panel-2 pr-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:h-9 pointer-coarse:gap-1.5 pointer-coarse:pr-3.5 pointer-coarse:text-[13px]",
        kind === "topic" ? "pl-2 pointer-coarse:pl-3" : "pl-0.5 pointer-coarse:pl-2",
      )}
    >
      {kind === "topic" ? (
        <Hash className="size-3 text-ink-3" aria-hidden />
      ) : (
        <Avatar name={name} size="sm" />
      )}
      {name}
    </Link>
  );
}
