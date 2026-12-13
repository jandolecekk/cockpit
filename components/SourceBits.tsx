import clsx from "clsx";
import { ExternalLink } from "lucide-react";
import { httpUrl, linkHost } from "@/lib/links";
import { CopyCommand } from "./CopyCommand";

/**
 * How to get back to where something came from: an "Open source" link (only for a safe http(s)
 * URL, opened in a new tab without a referrer, with the site it opens written next to it) and, for a Claude Code session, the command that
 * resumes it. Renders nothing when there is neither. Labels come from the caller, so it works in
 * server and client components.
 */
export function SourceActions({
  url,
  resume,
  labels,
  className,
}: {
  url?: string | null;
  resume?: string | null;
  labels: { open: string; resume: string; copied: string };
  className?: string;
}) {
  const href = httpUrl(url);
  if (!href && !resume) return null;
  return (
    <span className={clsx("inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5", className)}>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          title={href}
          className="inline-flex max-w-full min-w-0 items-center gap-1 rounded text-[12px] text-accent hover:underline pointer-coarse:min-h-9"
        >
          <span className="whitespace-nowrap">{labels.open}</span>
          <span className="max-w-48 truncate text-ink-3">· {linkHost(href)}</span>
          <ExternalLink className="size-3 shrink-0" aria-hidden />
        </a>
      )}
      {resume && <CopyCommand command={resume} label={labels.resume} copied={labels.copied} />}
    </span>
  );
}
