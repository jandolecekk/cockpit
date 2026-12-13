import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { PageTitle } from "@/components/ui";

export function generateMetadata(): Metadata {
  return { title: t("notFoundTitle") };
}

/** Unknown page, project, person or topic: stay in the app's look and offer the way back. */
export default function NotFound() {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-[13px] text-ink-3 tabular-nums">404</p>
      <PageTitle className="-mt-2">{t("notFound")}</PageTitle>
      <Link href="/" className="-ml-1 inline-flex items-center gap-0.5 rounded text-[14px] text-accent hover:underline">
        <ChevronLeft className="size-4" aria-hidden />
        {t("backToToday")}
      </Link>
    </div>
  );
}
