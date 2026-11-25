import Link from "next/link";
import clsx from "clsx";
import { Hash } from "lucide-react";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white",
        size === "sm" && "size-5 text-[9px]",
        size === "md" && "size-9 text-xs",
        size === "lg" && "size-14 text-lg",
      )}
      style={{ background: `hsl(${h} 35% 48%)` }}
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
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition",
        kind === "topic" ? "bg-accent-soft text-accent hover:brightness-95" : "bg-panel-2 text-ink-2 hover:text-ink",
      )}
    >
      {kind === "topic" ? <Hash className="size-3" /> : <Avatar name={name} size="sm" />}
      {name}
    </Link>
  );
}
