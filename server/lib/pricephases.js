// Faze de preț programate pe categorii de bilete: Early Bird → Standard → Ultima șansă.
// O fază se încheie la o dată (inclusiv ziua respectivă) sau după un număr de bilete vândute în categorie
// (cumulat de la început); atunci începe automat următoarea. Ultima fază nu are limită.
// Prețul curent se aplică peste catalog, deci coșul, casa de bilete, coada virtuală și pagina evenimentului
// folosesc același preț, fără altă logică.
import { store } from './store.js';

const cfgId = (slug) => `phases:${slug}`;
const today = () => new Date().toISOString().slice(0, 10);

export function phasesConfig(slug) {
  return store.find('integrations', (x) => x.id === cfgId(slug))?.tiers || {};
}

export function savePhases(slug, tiers) {
  let c = store.find('integrations', (x) => x.id === cfgId(slug));
  if (!c) c = store.insert('integrations', { id: cfgId(slug) });
  c.tiers = tiers;
  c.updatedAt = new Date().toISOString();
  store.touch();
  return c.tiers;
}

/** Faza activă pentru o categorie, după vânzări și dată. */
export function activePhase(phases, sold, day = today()) {
  if (!phases?.length) return null;
  let i = 0;
  while (i < phases.length - 1) {
    const p = phases[i];
    const byDate = p.until && day > p.until;
    const bySold = p.untilSold && sold >= p.untilSold;
    if (byDate || bySold) i++;
    else break;
  }
  const p = phases[i];
  const next = phases[i + 1] || null;
  return {
    index: i,
    total: phases.length,
    name: p.name,
    price: p.price,
    endsOn: next ? p.until || null : null,
    ticketsLeft: next && p.untilSold ? Math.max(0, p.untilSold - sold) : null,
    nextName: next?.name || null,
    nextPrice: next?.price ?? null,
  };
}

/** Aplică fazele peste lista de evenimente (prețul curent pe fiecare categorie + „de la”). */
export function applyPricePhases(list) {
  const all = store.filter('integrations', (x) => x.id.startsWith('phases:') && x.tiers && Object.keys(x.tiers).length);
  if (!all.length) return list;
  const by = new Map(all.map((c) => [c.id.slice(7), c.tiers]));
  const day = today();
  return list.map((e) => {
    const cfg = by.get(e.slug);
    if (!cfg || !e.tiers?.length) return e;
    const tiers = e.tiers.map((t) => {
      const ph = cfg[t.id];
      if (!ph?.length) return t;
      const sold = store.find('inventory', (i) => i.id === `${e.slug}:${t.id}`)?.sold || 0;
      const phase = activePhase(ph, sold, day);
      return { ...t, basePrice: t.price, price: phase.price, phase };
    });
    return { ...e, tiers, priceFrom: Math.min(...tiers.map((t) => t.price)) };
  });
}

/** Validează fazele trimise din portal: { tierId: [{ name, price, until?, untilSold? }] } */
export function parsePhases(body, tierIds) {
  const out = {};
  for (const [tierId, list] of Object.entries(body || {})) {
    if (!tierIds.includes(tierId) || !Array.isArray(list)) continue;
    const phases = list
      .slice(0, 6)
      .map((p) => ({
        name: String(p.name || '').trim().slice(0, 40) || 'Fază',
        price: Math.max(0, Math.round(Number(p.price) * 100) / 100),
        until: /^\d{4}-\d{2}-\d{2}$/.test(p.until || '') ? p.until : null,
        untilSold: Number(p.untilSold) > 0 ? Math.floor(Number(p.untilSold)) : null,
      }))
      .filter((p) => Number.isFinite(p.price));
    if (phases.length) out[tierId] = phases;
  }
  return out;
}
