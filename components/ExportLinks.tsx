"use client";

import clsx from "clsx";
import { Download } from "lucide-react";
import type { Key } from "@/lib/i18n";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";

// The formats of lib/export.ts (a client component cannot import it: it reads the database).
const FORMATS: { format: "json" | "csv" | "md"; label: Key; hint: Key }[] = [
  { format: "json", label: "setExportJson", hint: "setExportJsonHint" },
  { format: "csv", label: "setExportCsv", hint: "setExportCsvHint" },
  { format: "md", label: "setExportMd", hint: "setExportMdHint" },
];

/** Settings → Export: one download link per format (app/api/export/route.ts names the file). */
export function ExportLinks() {
  const { t } = useI18n();
  return (
    <ul className="flex flex-col gap-3 sm:gap-2">
      {FORMATS.map((f) => (
        <li key={f.format} className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
          <a href={`/api/export?format=${f.format}`} download aria-describedby={`export-${f.format}-hint`} className={clsx(quietButton, "shrink-0 sm:w-36")}>
            <Download className="size-3.5 shrink-0 text-ink-2" aria-hidden />
            {t(f.label)}
            <span className="ml-auto pl-1 font-normal text-ink-3">.{f.format}</span>
          </a>
          <p id={`export-${f.format}-hint`} className="text-[12px] leading-[18px] text-ink-3">
            {t(f.hint)}
          </p>
        </li>
      ))}
    </ul>
  );
}
