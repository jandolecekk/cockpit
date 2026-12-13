"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { Dict, Key } from "@/lib/i18n";

const Ctx = createContext<{ dict: Dict; locale: string; today: string; timezone: string } | null>(null);

export function I18nProvider({
  dict,
  locale,
  today: serverToday,
  timezone,
  children,
}: {
  dict: Dict;
  locale: string;
  today: string;
  timezone: string;
  children: React.ReactNode;
}) {
  // A tab left open overnight must not keep yesterday's "today".
  const [today, setToday] = useState(serverToday);
  useEffect(() => {
    const tick = () => setToday(new Date().toLocaleDateString("sv-SE", { timeZone: timezone }));
    tick();
    const t = setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", tick);
    };
  }, [timezone]);
  return <Ctx.Provider value={{ dict, locale, today, timezone }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error("I18nProvider missing");
  return { t: (k: Key) => c.dict[k], locale: c.locale, today: c.today, timezone: c.timezone };
}
