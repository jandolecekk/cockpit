"use client";

import clsx from "clsx";
import { useI18n } from "./I18n";

export type VersionInfo = { current: string; update: { version: string; url: string } | null };

/** "Cockpit 0.4.0", quiet; with a newer release, a link to its notes. Sidebar foot on desktop, page foot on phones. */
export function Version({ current, update, className }: VersionInfo & { className?: string }) {
  const { t } = useI18n();
  return (
    <p className={clsx("text-[11px] leading-4 text-ink-3 tabular-nums", className)}>
      <span title={`${t("version")} ${current}`}>Cockpit {current}</span>
      {update && (
        <>
          <span aria-hidden> · </span>
          <a href={update.url} target="_blank" rel="noreferrer" title={t("versionUpdateHint")} className="text-accent hover:underline">
            {update.version} {t("versionAvailable")}
          </a>
        </>
      )}
    </p>
  );
}
