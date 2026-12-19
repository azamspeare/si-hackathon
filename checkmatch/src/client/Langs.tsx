import { useEffect, useState } from "react";
import { loadLang, saveLang } from "./storage.ts";
import { type Lang, texts } from "./texts.ts";

const NAMES: Record<Lang, string> = { uz: "O‘z", ru: "Ру", en: "En" };

export function useLang() {
  const [lang, setLang] = useState<Lang>(loadLang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  function change(next: Lang) {
    setLang(next);
    saveLang(next);
  }
  return { t: texts[lang], lang, setLang: change };
}

export const Langs = ({ lang, onChange }: { lang: Lang; onChange(lang: Lang): void }) => (
  <div className="langs">
    {(Object.keys(NAMES) as Lang[]).map((code) => (
      <button key={code} type="button" lang={code} aria-pressed={code === lang} onClick={() => onChange(code)}>
        {NAMES[code]}
      </button>
    ))}
  </div>
);
