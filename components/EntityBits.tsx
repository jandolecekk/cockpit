import Link from "next/link";
import clsx from "clsx";
import { Hash } from "lucide-react";
import { avatarColor } from "@/lib/ui-format";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white",
        size === "sm" && "size-5 text-[9px]",
        size === "md" && "size-9 text-xs",
        size === "lg" && "size-14 text-lg",
      )}
      style={{ background: avatarColor(name) }}
    >
      {initials(name)}
    </span>
  );
}

export function EntityChip({ id, kind, name }: { id: number; kind: string; name: string }) {
  return (
    <Link
      href={`/people/${id}`}
      className={clsx(
        "inline-flex items-center gap-1 rounded-full bg-panel-2 py-0.5 pr-2 text-[11px] font-medium text-ink-2 transition hover:text-ink",
        kind === "topic" ? "pl-1.5" : "pl-0.5",
      )}
    >
      {kind === "topic" ? <Hash className="size-3 text-ink-3" /> : <Avatar name={name} size="sm" />}
      {name}
    </Link>
  );
}
