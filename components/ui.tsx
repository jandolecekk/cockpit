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

/** Primer "Counter": small rounded count next to a title or tab. */
export function Counter({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "accent" }) {
  return (
    <span
      className={clsx(
        "inline-block min-w-5 rounded-full px-1.5 text-center text-[12px] leading-5 font-medium tabular-nums",
        tone === "muted" ? "bg-panel-3 text-ink" : "bg-accent text-accent-ink",
      )}
    >
      {children}
    </span>
  );
}

/** Section heading, 14px semibold as in a GitHub Box header. */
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
    <Tag className={clsx("flex items-center gap-2 text-[14px] leading-5 font-semibold text-ink", className)}>
      {children}
      {count !== undefined && count > 0 && <Counter>{count}</Counter>}
    </Tag>
  );
}

/** Primer "Box": bordered panel with a grey header bar. */
export function Card({
  title,
  count,
  action,
  children,
  className,
}: {
  title?: string;
  /** Kept for call-site compatibility; headers carry no icons. */
  icon?: LucideIcon;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("overflow-hidden rounded-panel border border-line bg-panel", className)}>
      {title && (
        <header className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line bg-panel-2 px-4 py-2">
          <SectionTitle count={count} className="whitespace-nowrap">
            {title}
          </SectionTitle>
          {/* In a narrow column the action drops under the title instead of squeezing it. */}
          {action && <div className="ml-auto whitespace-nowrap">{action}</div>}
        </header>
      )}
      <div className="px-4 py-2">{children}</div>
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
    <Link href={`/projects/${slug}`} className="min-w-0 hover:text-accent">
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
        "inline-flex items-center gap-1 rounded-full border px-2 text-[12px] leading-[18px] font-medium whitespace-nowrap",
        tone === "muted" && "border-line text-ink-3",
        tone === "accent" && "border-accent text-accent",
        tone === "ok" && "border-ok text-ok",
        tone === "warn" && "border-warn text-warn",
        tone === "danger" && "border-danger text-danger",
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

/** Page title, GitHub-style: semibold, 24px. */
export function PageTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h1 className={clsx("text-[24px] leading-tight font-semibold text-ink", className)}>{children}</h1>;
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
