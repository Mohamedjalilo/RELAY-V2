import { useSyncExternalStore } from "react";

/**
 * Interface language (English or Arabic). It changes only the app's own labels. The paramedic's words, the locked
 * transcript and the rule texts that fired are never translated, so nothing clinical changes meaning.
 */
export type Lang = "en" | "ar";
const KEY = "relay.v2.lang";
const listeners = new Set<() => void>();
let lang: Lang = (() => { try { return localStorage.getItem(KEY) === "ar" ? "ar" : "en"; } catch { return "en"; } })();

function apply() {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
}
apply();

export function setLang(l: Lang) {
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  apply();
  listeners.forEach((f) => f());
}

export function useLang() {
  const l = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => lang, () => "en" as Lang);
  return { lang: l, ar: l === "ar", tr: (en: string, ar: string) => (l === "ar" ? ar : en) };
}
