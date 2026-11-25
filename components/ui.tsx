import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import clsx from "clsx";
import {
  GitCommitHorizontal,
  Mail,
  MessageSquare,
  Scale,
  StickyNote,
  SquareTerminal,
  Users,
  type LucideIcon,
} from "lucide-react";
import { projectHue } from "@/lib/format";

export function Card({
  title,
  icon: Icon,
  count,
  action,
  children,
  className,
}: {
  title?: string;
  icon?: LucideIcon;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("rounded-2xl border border-line bg-panel shadow-card", className)}>
      {title && (
        <header className="flex items-center gap-2 px-5 pt-4 pb-1">
          {Icon && <Icon className="size-4 text-ink-3" strokeWidth={2} />}
          <h2 className="text-[13px] font-semibold tracking-wide text-ink-2 uppercase">{title}</h2>
          {count !== undefined && count > 0 && (
            <span className="rounded-full bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-ink-2 tabular-nums">
              {count}
            </span>
          )}
          <div className="ml-auto">{action}</div>
        </header>
      )}
      <div className="px-5 pt-2 pb-4">{children}</div>
    </section>
  );
}

export function ProjectChip({ slug, name, link = true }: { slug: string; name?: string; link?: boolean }) {
  const hue = projectHue(slug);
  const inner = (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
      <span className="size-2 rounded-full" style={{ background: `hsl(${hue} 65% 55%)` }} />
      {name || slug}
    </span>
  );
  return link ? (
    <Link href={`/projects/${slug}`} className="hover:text-ink">
      {inner}
    </Link>
  ) : (
    inner
  );
}

export function Pill({
  children,
  tone = "muted",
}: {
  children: React.ReactNode;
  tone?: "muted" | "accent" | "ok" | "warn" | "danger";
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        tone === "muted" && "bg-panel-2 text-ink-2",
        tone === "accent" && "bg-accent-soft text-accent",
        tone === "ok" && "bg-ok-soft text-ok",
        tone === "warn" && "bg-warn-soft text-warn",
        tone === "danger" && "bg-danger-soft text-danger",
      )}
    >
      {children}
    </span>
  );
}

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={clsx("md text-[14px] text-ink-2", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-3 text-sm text-ink-3">{children}</p>;
}

export const KIND_ICON: Record<string, LucideIcon> = {
  session: SquareTerminal,
  meeting: Users,
  slack: MessageSquare,
  email: Mail,
  decision: Scale,
  note: StickyNote,
  commit: GitCommitHorizontal,
};
