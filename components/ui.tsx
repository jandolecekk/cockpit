import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import clsx from "clsx";
import {
  Flag,
  GitCommitHorizontal,
  Info,
  Mail,
  MessageSquare,
  Scale,
  StickyNote,
  SquareTerminal,
  Users,
  type LucideIcon,
} from "lucide-react";
import { projectColor } from "@/lib/ui-format";

/** High priority: a small red flag before the title. The label is read out and shown as a tooltip. */
export function PriorityFlag({ label, className }: { label: string; className?: string }) {
  return (
    <span role="img" aria-label={label} title={label} className={clsx("mr-1.5 inline-block align-[-2px] text-danger", className)}>
      <Flag className="size-3.5 fill-current" strokeWidth={2} aria-hidden />
    </span>
  );
}

/** A task Claude created that has not been triaged yet: the accent dot, explained to pointer and screen reader. */
export function NewDot({ label, className }: { label: string; className?: string }) {
  return <span role="img" aria-label={label} title={label} className={clsx("size-2 shrink-0 rounded-full bg-accent", className)} />;
}

/** Small count next to a title or tab. */
export function Counter({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "accent" }) {
  return (
    <span
      className={clsx(
        "inline-block min-w-5 rounded-full px-1.5 text-center text-[12px] leading-5 font-medium tabular-nums",
        tone === "muted" ? "bg-panel-2 text-ink-3" : "bg-accent-fill text-accent-ink",
      )}
    >
      {children}
    </span>
  );
}

/** Section heading: 17px semibold (macOS Title 2), the count in secondary text after it. */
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
    <Tag className={clsx("flex items-baseline gap-2 text-[17px] leading-[22px] font-semibold tracking-[-0.01em] text-ink", className)}>
      {children}
      {count !== undefined && count > 0 && <span className="text-[15px] font-normal text-ink-3 tabular-nums">{count}</span>}
    </Tag>
  );
}

/** A section: a title row and its content on the window background, no box (as in Reminders). */
export function Card({
  title,
  count,
  info,
  action,
  children,
  className,
}: {
  title?: string;
  /** Kept for call-site compatibility; headers carry no icons. */
  icon?: LucideIcon;
  count?: number;
  /** An explanation that is not worth a permanent line: an info button after the title (`InfoTip`). */
  info?: { id: string; label: string; text: string };
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("min-w-0", className)}>
      {title && (
        <header className="flex min-h-8 flex-wrap items-baseline gap-x-2 gap-y-0.5 pb-1">
          <SectionTitle count={count} className="whitespace-nowrap">
            {title}
          </SectionTitle>
          {info && <InfoTip {...info} />}
          {/* In a narrow column the action drops under the title instead of squeezing it. */}
          {action && <div className="ml-auto whitespace-nowrap">{action}</div>}
        </header>
      )}
      <div>{children}</div>
    </section>
  );
}

/**
 * A small info button that shows a short explanation: the text is its tooltip on hover and a
 * popover on click, tap or Enter (native `popover`, light dismiss, Esc closes), placed under the
 * button with CSS anchor positioning. `label` names the button for screen readers.
 */
export function InfoTip({ id, label, text }: { id: string; label: string; text: string }) {
  const anchor = `--${id}`;
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={label}
        title={text}
        style={{ anchorName: anchor }}
        className="grid size-5 shrink-0 place-items-center self-center rounded-full text-ink-3 transition-colors hover:text-ink pointer-coarse:-my-2 pointer-coarse:size-9"
      >
        <Info className="size-3.5" aria-hidden />
      </button>
      <div
        id={id}
        popover="auto"
        style={{ positionAnchor: anchor }}
        className="info-tip max-w-64 rounded-md bg-tip px-2.5 py-1.5 text-[12px] leading-4 text-tip-ink shadow-float"
      >
        {text}
      </div>
    </>
  );
}

/**
 * The one-line keyboard hint under a list (`shortcutHint`): 11px secondary, never wrapping (cut
 * with an ellipsis, the whole line in the tooltip), and only with a mouse or trackpad.
 */
export function KeyHint({ children, className }: { children: string; className?: string }) {
  return (
    <p title={children} className={clsx("hidden truncate pt-1.5 text-[11px] text-ink-3 pointer-fine:block", className)}>
      {children}
    </p>
  );
}

export function ProjectDot({ slug, className }: { slug: string; className?: string }) {
  return <span aria-hidden className={clsx("size-2 shrink-0 rounded-full", className)} style={{ background: projectColor(slug) }} />;
}

export function ProjectChip({ slug, name, link = true }: { slug: string; name?: string; link?: boolean }) {
  const inner = (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs">
      <ProjectDot slug={slug} />
      <span className="truncate">{name || slug}</span>
    </span>
  );
  return link ? (
    <Link href={`/projects/${slug}`} className="min-w-0 text-ink-2 hover:text-accent">
      {inner}
    </Link>
  ) : (
    <span className="min-w-0 text-ink-2">{inner}</span>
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
        "inline-flex items-center gap-1 rounded-full px-2 text-[12px] leading-5 font-medium whitespace-nowrap",
        tone === "muted" && "bg-panel-2 text-ink-3",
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
  return <p className="py-2.5 text-[13px] text-ink-3">{children}</p>;
}

/** Page title: 26px bold with tight tracking, as a macOS large title. */
export function PageTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h1 className={clsx("text-[26px] leading-8 font-bold tracking-[-0.02em] text-ink", className)}>{children}</h1>;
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
