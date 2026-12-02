import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { storage } from '../lib/api.js';
import { LANGS, detectLang, setLocaleState } from '../lib/i18n.js';

const LocaleContext = createContext(null);

export function LocaleProvider({ children }) {
  const [lang, setLangState] = useState(() => detectLang(storage.get('nb_lang')));
  const [currency, setCurrencyState] = useState(() => storage.get('nb_currency') || (lang === 'ro' ? 'RON' : 'EUR'));
  const [fx, setFx] = useState(() => storage.get('nb_fx'));

  // cursul BNR (cache local, ca prețurile să se afișeze imediat și offline)
  useEffect(() => {
    fetch('/api/fx')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.rates) {
          setFx(d);
          storage.set('nb_fx', d);
        }
      })
      .catch(() => {});
  }, []);

  const rate = currency === 'RON' ? 1 : fx?.rates?.[currency] || null;
  const effective = rate ? currency : 'RON';
  const locale = LANGS.find((l) => l.id === lang)?.locale || 'ro-RO';
  // starea globală (folosită de t() și money()) se actualizează înainte ca vreun copil să se randeze
  setLocaleState({ lang, locale, currency: effective, rate: rate || 1, fxDate: fx?.date || null, fxSource: fx?.source || null });

  const setLang = useCallback((l) => {
    storage.set('nb_lang', l);
    setLangState(l);
  }, []);
  const setCurrency = useCallback((c) => {
    storage.set('nb_currency', c);
    setCurrencyState(c);
  }, []);

  const value = useMemo(
    () => ({ lang, locale, currency: effective, rate: rate || 1, currencies: fx?.currencies || ['RON', 'EUR'], fxDate: fx?.date || null, fxSource: fx?.source || null, setLang, setCurrency }),
    [lang, locale, effective, rate, fx, setLang, setCurrency]
  );
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export const useLocale = () => useContext(LocaleContext);
