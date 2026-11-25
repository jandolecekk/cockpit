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
        "inline-flex items-center gap-1 rounded-full py-0.5 pr-2.5 text-[12px] font-medium transition-colors",
        kind === "topic" ? "bg-accent-soft pl-2 text-accent hover:bg-accent hover:text-accent-ink" : "bg-panel-3 pl-0.5 text-ink hover:text-accent",
      )}
    >
      {kind === "topic" ? <Hash className="size-3" /> : <Avatar name={name} size="sm" />}
      {name}
    </Link>
  );
}
