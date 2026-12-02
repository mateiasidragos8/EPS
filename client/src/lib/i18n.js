// Limbă + monedă de afișare.
//
// Traducerile folosesc textul românesc drept cheie (stil gettext): t('Adaugă în coș') → „Add to cart” în engleză.
// Ce nu e tradus rămâne în română, deci nicio pagină nu se strică. Interpolare: t('Doar {n} rămase', { n: 3 }).
// Moneda: prețurile se afișează convertite la cursul BNR; plata se face mereu în RON.
import en from '../i18n/en.js';

export const LANGS = [
  { id: 'ro', label: 'Română', short: 'RO', locale: 'ro-RO' },
  { id: 'en', label: 'English', short: 'EN', locale: 'en-GB' },
];
export const CURRENCY_LABELS = { RON: 'Lei (RON)', EUR: 'Euro (€)', USD: 'US dollar ($)', GBP: 'Pound (£)', HUF: 'Forint (Ft)', MDL: 'Leu moldovenesc (MDL)', UAH: 'Hryvnia (₴)' };
const DICTS = { en };

let current = { lang: 'ro', locale: 'ro-RO', currency: 'RON', rate: 1, fxDate: null, fxSource: null };

export const getLocale = () => current;

/** Setat de LocaleProvider înainte de randarea copiilor. */
export function setLocaleState(next) {
  current = { ...current, ...next };
  if (typeof document !== 'undefined' && document.documentElement.lang !== current.lang) document.documentElement.lang = current.lang;
}

export function t(ro, vars) {
  let s = current.lang === 'ro' ? ro : DICTS[current.lang]?.[ro] ?? ro;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return s;
}

export function detectLang(saved) {
  if (LANGS.some((l) => l.id === saved)) return saved;
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'ro';
  return /^ro\b/i.test(nav) ? 'ro' : 'en';
}
