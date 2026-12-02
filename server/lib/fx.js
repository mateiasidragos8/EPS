// Cursuri valutare BNR pentru afișarea prețurilor în alte monede (turiști).
// Plata rămâne în RON: suma în valută e orientativă, banca clientului face conversia.
// Feed public BNR (fără cheie): https://curs.bnr.ro/nbrfxrates.xml (adresa veche www.bnr.ro/nbrfxrates.xml
// redirecționează acum spre prima pagină) — se actualizează în zilele lucrătoare ~13:00.
import { store } from './store.js';

export const CURRENCIES = ['RON', 'EUR', 'USD', 'GBP', 'HUF', 'MDL', 'UAH'];
// Valori de rezervă (RON pentru 1 unitate), folosite doar dacă BNR nu răspunde și nu există un curs salvat.
const FALLBACK = { EUR: 5.3434, USD: 4.8743, GBP: 6.3985, HUF: 0.014442, MDL: 0.2654, UAH: 0.1083 }; // BNR, 27.11.2026
const URLS = ['https://curs.bnr.ro/nbrfxrates.xml', 'https://www.bnr.ro/nbrfxrates.xml'];
const FX_ID = 'fx-rates';

let cache = null;

const invert = (ronPerUnit) => Object.fromEntries(Object.entries(ronPerUnit).map(([k, v]) => [k, Math.round((1 / v) * 1e6) / 1e6]));

export function parseBnr(xml) {
  const date = /<Cube date="(\d{4}-\d{2}-\d{2})"/.exec(xml)?.[1];
  const out = {};
  for (const m of xml.matchAll(/<Rate currency="([A-Z]{3})"(?: multiplier="(\d+)")?>([\d.]+)<\/Rate>/g)) {
    const [, cur, mult, val] = m;
    if (CURRENCIES.includes(cur)) out[cur] = Number(val) / Number(mult || 1);
  }
  return date && Object.keys(out).length ? { date, ronPerUnit: out } : null;
}

async function refresh() {
  for (const url of URLS) try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const parsed = res.ok ? parseBnr(await res.text()) : null;
    if (parsed) {
      cache = { base: 'RON', date: parsed.date, source: 'BNR', fetchedAt: Date.now(), rates: invert(parsed.ronPerUnit) };
      let doc = store.find('integrations', (x) => x.id === FX_ID);
      if (!doc) doc = store.insert('integrations', { id: FX_ID });
      Object.assign(doc, cache);
      store.touch();
      return cache;
    }
  } catch {
    /* fără conexiune: folosim cursul salvat sau valorile de rezervă */
  }
  const saved = store.find('integrations', (x) => x.id === FX_ID);
  cache = saved?.rates ? { ...saved, source: 'BNR', stale: true, fetchedAt: Date.now() } : { base: 'RON', date: null, source: 'orientativ', fetchedAt: Date.now(), rates: invert(FALLBACK) };
  return cache;
}

/** Cursul curent (reîmprospătat cel mult o dată la 3 ore). */
export async function rates() {
  if (!cache || Date.now() - cache.fetchedAt > 3 * 3_600_000) await refresh();
  const { fetchedAt, ...rest } = cache; // eslint-disable-line no-unused-vars
  return { ...rest, rates: { RON: 1, ...rest.rates }, currencies: CURRENCIES };
}
