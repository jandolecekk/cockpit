import Link from "next/link";
import { t } from "@/lib/i18n";
import { Card, PageTitle } from "@/components/ui";

/** Unknown page, project, person or topic: stay in the app's look and offer the way back. */
export default function NotFound() {
  return (
    <div className="flex flex-col gap-5">
      <header className="pt-1">
        <PageTitle>404</PageTitle>
      </header>
      <Card>
        <div className="flex flex-col items-start gap-3 py-3">
          <p className="text-sm text-ink-2">{t("notFound")}</p>
          <Link href="/" className="text-[13px] text-accent hover:underline">
            {t("backToToday")}
          </Link>
        </div>
      </Card>
    </div>
  );
}
