"use client";

import { createContext, useContext } from "react";
import type { Dict, Key } from "@/lib/i18n";

const Ctx = createContext<{ dict: Dict; locale: string; today: string } | null>(null);

export function I18nProvider({
  dict,
  locale,
  today,
  children,
}: {
  dict: Dict;
  locale: string;
  today: string;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={{ dict, locale, today }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error("I18nProvider missing");
  return { t: (k: Key) => c.dict[k], locale: c.locale, today: c.today };
}
