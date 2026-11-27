"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { LOCALES, MESSAGES, fill, isLocale, matchLocale, type Locale, type Messages } from "@/lib/i18n";

const KEY = "ulgs-locale";

interface Ctx {
  locale: Locale;
  bcp: string;
  m: Messages;
  setLocale: (l: Locale) => void;
  f: typeof fill;
}

const I18nCtx = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  // Server render and first client render are English, then we switch to the saved or browser language.
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {}
    setLocaleState(isLocale(saved) ? saved : matchLocale(navigator.languages ?? [navigator.language]));
  }, []);

  useEffect(() => {
    document.documentElement.lang = LOCALES.find((l) => l.id === locale)!.bcp;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {}
  }, []);

  const value = useMemo(
    () => ({ locale, bcp: LOCALES.find((l) => l.id === locale)!.bcp, m: MESSAGES[locale], setLocale, f: fill }),
    [locale, setLocale],
  );
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18nCtx);
  if (!c) throw new Error("useI18n outside I18nProvider");
  return c;
}
