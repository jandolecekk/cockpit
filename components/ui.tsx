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
import { projectColor } from "@/lib/ui-format";

/** Section heading in the condensed voice. Sentence case, no icon, count in quiet ink. */
export function SectionTitle({
  children,
  count,
  as: Tag = "h2",
  className,
}: {
  children: React.ReactNode;
  count?: number;
  as?: "h2" | "h3";
  className?: string;
}) {
  return (
    <Tag className={clsx("display flex items-baseline gap-2 text-[16px] leading-tight text-ink", className)}>
      {children}
      {count !== undefined && count > 0 && (
        <span className="font-sans text-[13px] font-normal text-ink-3 tabular-nums [font-stretch:100%]">{count}</span>
      )}
    </Tag>
  );
}

export function Card({
  title,
  count,
  action,
  children,
  className,
}: {
  title?: string;
  /** Kept for call-site compatibility; section headings carry no icons in this design. */
  icon?: LucideIcon;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("rounded-panel border border-line bg-panel", className)}>
      {title && (
        <header className="flex items-center gap-2 px-4 pt-3.5 pb-1 sm:px-5">
          <SectionTitle count={count}>{title}</SectionTitle>
          <div className="ml-auto">{action}</div>
        </header>
      )}
      <div className="px-4 pt-1.5 pb-3.5 sm:px-5">{children}</div>
    </section>
  );
}

export function ProjectDot({ slug, className }: { slug: string; className?: string }) {
  return <span aria-hidden className={clsx("size-2 shrink-0 rounded-full", className)} style={{ background: projectColor(slug) }} />;
}

export function ProjectChip({ slug, name, link = true }: { slug: string; name?: string; link?: boolean }) {
  const inner = (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
      <ProjectDot slug={slug} />
      <span className="truncate">{name || slug}</span>
    </span>
  );
  return link ? (
    <Link href={`/projects/${slug}`} className="min-w-0 hover:text-ink">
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
        "inline-flex items-center gap-1 rounded px-1.5 py-px text-[11px] font-medium whitespace-nowrap",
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

/** Page title in the condensed voice. */
export function PageTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h1 className={clsx("display text-[28px] leading-[1.1] text-ink sm:text-[32px]", className)}>{children}</h1>;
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
