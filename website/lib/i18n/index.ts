import de from "./de";
import en, { type Messages } from "./en";
import es from "./es";
import fr from "./fr";
import ja from "./ja";
import ko from "./ko";
import pt from "./pt";
import th from "./th";
import vi from "./vi";
import zh from "./zh";
import id from "./id";
import ms from "./ms";
import hi from "./hi";
import ru from "./ru";
import it from "./it";
import nl from "./nl";
import pl from "./pl";
import tr from "./tr";
import uk from "./uk";
import tw from "./tw";
import sv from "./sv";
import fil from "./fil";

export type { Messages };

export const LOCALES = [
  { id: "en", label: "English", short: "EN", bcp: "en-US" },
  { id: "th", label: "ไทย", short: "TH", bcp: "th-TH" },
  { id: "ja", label: "日本語", short: "JP", bcp: "ja-JP" },
  { id: "zh", label: "简体中文", short: "CN", bcp: "zh-CN" },
  { id: "ko", label: "한국어", short: "KR", bcp: "ko-KR" },
  { id: "es", label: "Español", short: "ES", bcp: "es-ES" },
  { id: "de", label: "Deutsch", short: "DE", bcp: "de-DE" },
  { id: "fr", label: "Français", short: "FR", bcp: "fr-FR" },
  { id: "pt", label: "Português", short: "PT", bcp: "pt-BR" },
  { id: "vi", label: "Tiếng Việt", short: "VI", bcp: "vi-VN" },
  { id: "id", label: "Bahasa Indonesia", short: "ID", bcp: "id-ID" },
  { id: "ms", label: "Bahasa Melayu", short: "MY", bcp: "ms-MY" },
  { id: "hi", label: "हिन्दी", short: "IN", bcp: "hi-IN" },
  { id: "tw", label: "繁體中文", short: "TW", bcp: "zh-TW" },
  { id: "fil", label: "Filipino", short: "PH", bcp: "fil-PH" },
  { id: "ru", label: "Русский", short: "RU", bcp: "ru-RU" },
  { id: "uk", label: "Українська", short: "UA", bcp: "uk-UA" },
  { id: "it", label: "Italiano", short: "IT", bcp: "it-IT" },
  { id: "nl", label: "Nederlands", short: "NL", bcp: "nl-NL" },
  { id: "pl", label: "Polski", short: "PL", bcp: "pl-PL" },
  { id: "tr", label: "Türkçe", short: "TR", bcp: "tr-TR" },
  { id: "sv", label: "Svenska", short: "SE", bcp: "sv-SE" },
] as const;

export type Locale = (typeof LOCALES)[number]["id"];

export const MESSAGES: Record<Locale, Messages> = { en, th, ja, zh, ko, es, de, fr, pt, vi, id, ms, hi, tw, fil, ru, uk, it, nl, pl, tr, sv };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && v in MESSAGES;
}

/** Pick a supported locale from navigator.languages-style tags. */
export function matchLocale(tags: readonly string[]): Locale {
  for (const t of tags) {
    const tag = t.toLowerCase();
    if (/^zh-(tw|hk|mo|hant)/.test(tag)) return "tw";
    const base = tag.split("-")[0];
    if (base === "tl") return "fil";
    if (base !== "tw" && isLocale(base)) return base;
  }
  return "en";
}

export function fill(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
