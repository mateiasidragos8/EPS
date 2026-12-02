import { getLocale, t } from './i18n.js';

export const MONTHS_SHORT = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTHS_LONG = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
export const WEEKDAYS = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
export const WEEKDAYS_SHORT = ['Du', 'Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ'];
const EN = {
  short: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  long: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  weekdaysShort: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
};
const en = () => getLocale().lang === 'en';
export const monthsShort = () => (en() ? EN.short : MONTHS_SHORT);
export const monthsLong = () => (en() ? EN.long : MONTHS_LONG);
export const weekdays = () => (en() ? EN.weekdays : WEEKDAYS);
export const weekdaysShort = () => (en() ? EN.weekdaysShort : WEEKDAYS_SHORT);

export const parseDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const toISO = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const addDays = (iso, n) => {
  const d = parseDate(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
};

export function eachDay(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function fmtDay(iso) {
  const d = parseDate(iso);
  return `${d.getDate()} ${monthsShort()[d.getMonth()]}`;
}

export function fmtRange(start, end) {
  if (!end || start === end) return fmtDay(start);
  const a = parseDate(start);
  const b = parseDate(end);
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} – ${b.getDate()} ${monthsShort()[b.getMonth()]}`;
  return `${fmtDay(start)} – ${fmtDay(end)}`;
}

export function fmtRangeYear(start, end) {
  return `${fmtRange(start, end)} ${parseDate(end || start).getFullYear()}`;
}

export function fmtLong(iso, withYear = true) {
  const d = parseDate(iso);
  return en()
    ? `${EN.weekdays[d.getDay()]}, ${d.getDate()} ${EN.long[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`
    : `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`;
}

export function dateChip(iso) {
  const d = parseDate(iso);
  return { day: d.getDate(), month: monthsShort()[d.getMonth()].toUpperCase(), weekday: weekdays()[d.getDay()] };
}

const nfCache = new Map();
const nf = (locale, opts = { maximumFractionDigits: 2 }) => {
  const k = `${locale}|${JSON.stringify(opts)}`;
  if (!nfCache.has(k)) nfCache.set(k, new Intl.NumberFormat(locale, opts));
  return nfCache.get(k);
};

/** Preț în moneda de afișare aleasă (convertit la cursul BNR). Plata se face în RON. */
export const money = (n) => {
  const { currency, rate, locale } = getLocale();
  if (currency === 'RON') return `${nf(locale).format(n)} RON`;
  const v = n * rate;
  const big = Math.abs(v) >= 100;
  return nf(locale, { style: 'currency', currency, minimumFractionDigits: big ? 0 : 2, maximumFractionDigits: big ? 0 : 2 }).format(v);
};
/** Mereu în RON (sume de plată, panoul organizatorului, contabilitate). */
export const moneyRON = (n) => `${nf(getLocale().locale).format(n)} RON`;
/** Suma în RON + echivalentul în moneda aleasă, dacă e alta. */
export const moneyBoth = (n) => (getLocale().currency === 'RON' ? moneyRON(n) : `${moneyRON(n)} (≈ ${money(n)})`);
export const num = (n) => nf(getLocale().locale).format(n);

export const plural = (n, one, many) => `${n} ${n === 1 ? t(one) : t(many)}`;
