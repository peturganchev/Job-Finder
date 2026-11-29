import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type Lang = 'en' | 'bg';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'bg', label: 'Български' },
];
export const LANG_KEY = 'jf_lang';

/** Current UI language outside React (api.ts sends it to the backend for AI output). */
export const getLang = (): Lang => {
  try {
    return localStorage.getItem(LANG_KEY) === 'bg' ? 'bg' : 'en';
  } catch {
    return 'en';
  }
};

/** Locale for dates and numbers. */
export const localeOf = (lang: Lang) => (lang === 'bg' ? 'bg-BG' : 'en-GB');

type Strings = Record<string, string>;
/** One namespace of UI strings; Bulgarian must define every English key. */
export const defineStrings = <E extends Strings>(d: { en: E; bg: { [K in keyof E]: string } }) => d;

const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(getLang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback((l: Lang) => {
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* not persisted */
    }
    setLangState(l);
  }, []);
  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
};

export const useLang = () => useContext(LangContext);

/** `const t = useT(jobsStrings); t('scan', { n: 3 })` — `{n}` placeholders are replaced. */
export function useT<E extends Strings>(dict: { en: E; bg: { [K in keyof E]: string } }) {
  const { lang } = useLang();
  return useCallback(
    (key: keyof E & string, vars?: Record<string, string | number>) => {
      let s: string = dict[lang][key] ?? dict.en[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
      return s;
    },
    [dict, lang],
  );
}
