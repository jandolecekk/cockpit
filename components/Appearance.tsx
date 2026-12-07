"use client";

import { useState } from "react";
import clsx from "clsx";
import { Monitor, Moon, Sun } from "lucide-react";
import { THEME_COOKIE, type Theme } from "@/lib/theme";
import { useI18n } from "./I18n";

/**
 * System / Light / Dark. System is the default and follows macOS; a choice is kept in a cookie,
 * so the server renders the right appearance on the next load (data-theme on <html>).
 */
export function Appearance({ initial }: { initial: Theme }) {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(initial);
  const choose = (next: Theme) => {
    setTheme(next);
    const html = document.documentElement;
    if (next === "system") delete html.dataset.theme;
    else html.dataset.theme = next;
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  const options = [
    { value: "system" as const, label: t("appearanceSystem"), Icon: Monitor },
    { value: "light" as const, label: t("appearanceLight"), Icon: Sun },
    { value: "dark" as const, label: t("appearanceDark"), Icon: Moon },
  ];
  return (
    <div role="radiogroup" aria-label={t("appearance")} className="flex rounded-md bg-ink/[0.06] p-0.5">
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          title={label}
          onClick={() => choose(value)}
          className={clsx(
            "flex h-6 flex-1 items-center justify-center gap-1 rounded-[5px] text-[11px] font-medium transition-colors",
            theme === value ? "bg-segment text-ink shadow-btn" : "text-ink-3 hover:text-ink",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
