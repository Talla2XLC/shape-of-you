import { uiText, type MessageKey } from "~/lib/ui-text";
import { russianMessages } from "~/lib/messages";
import type { Language } from "~/lib/locale";

/** Resolves presentation language without collecting browser or profile identifiers. */
export function useLanguage() {
  const language = useState<Language>("language", () => navigator.language?.split("-")[0]?.toLowerCase() === "ru" ? "ru" : "en");
  const locale = computed(() => language.value === "ru" ? "ru-RU" : "en-US");
  function t(key: MessageKey): string { return uiText[key][language.value]; }
  function number(value: number) { return value.toLocaleString(locale.value); }
  function date(value: string, options: Intl.DateTimeFormatOptions = { dateStyle: "long" }) {
    return new Date(value + "T12:00:00Z").toLocaleDateString(locale.value, { ...options, timeZone: "UTC" });
  }
  function timestamp(value: string, timeZone?: string) {
    return new Date(value).toLocaleString(locale.value, { dateStyle: "medium", timeStyle: "short", timeZone });
  }
  function translate(en: string) { return language.value === "ru" ? russianMessages.get(en) ?? en : en; }
  return { language, locale, translate, t, number, date, timestamp };
}
