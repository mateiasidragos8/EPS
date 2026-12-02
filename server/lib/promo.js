// Coduri promoționale: procent sau sumă fixă, pe toate evenimentele sau doar pe unele, cu perioadă de
// valabilitate, număr maxim de folosiri, limită per client și comandă minimă. Reducerea se distribuie
// proporțional pe liniile eligibile (apare corect și pe factura din Încasăm, ca reducere pe linie).
import { store } from './store.js';
import { HttpError } from './http.js';

const round2 = (n) => Math.round(n * 100) / 100;
export const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');

const bad = (msg) => new HttpError(422, msg, { promo: msg });

export function findPromo(code) {
  const c = normCode(code);
  return c ? store.find('promoCodes', (p) => p.code === c) : null;
}

export function usesBy(promo, email) {
  if (!email) return 0;
  return store.filter('orders', (o) => o.status === 'paid' && o.promo?.id === promo.id && o.customer?.email === email.toLowerCase()).length;
}

const eligibleLine = (promo, l) => {
  if (l.type === 'addon' && l.addonId === 'wallet-topup') return false; // creditul cashless nu se reduce
  const slug = l.slug || l.quote?.festivalSlug;
  // codurile organizatorilor (și voucherele de la anulări) merg doar la evenimentele lor, inclusiv cele viitoare
  if (promo.tenant) {
    const t = store.find('tenants', (x) => x.slug === promo.tenant);
    if (!slug || !t?.eventSlugs?.includes(slug)) return false;
  }
  if (!promo.eventSlugs?.length) return true;
  return Boolean(slug && promo.eventSlugs.includes(slug));
};

/**
 * Aplică un cod pe un quote (modifică liniile cu `discount`, totalul și adaugă `quote.discount`).
 * @param email opțional — dacă e dat, se verifică și limita per client
 */
export function applyPromo(quote, code, { email, now = new Date() } = {}) {
  const promo = findPromo(code);
  if (!promo || !promo.active) throw bad('Cod promoțional invalid.');
  const today = now.toISOString().slice(0, 10);
  if (promo.validFrom && today < promo.validFrom) throw bad('Codul nu este încă activ.');
  if (promo.validTo && today > promo.validTo) throw bad('Codul a expirat.');
  if (promo.maxUses && (promo.uses || 0) >= promo.maxUses) throw bad('Codul a fost folosit de numărul maxim de ori.');
  if (email && promo.perCustomer && usesBy(promo, email) >= promo.perCustomer) throw bad('Ai folosit deja acest cod.');
  // voucherele de la anulări sunt nominale
  if (promo.onlyEmail && email && promo.onlyEmail !== String(email).toLowerCase()) throw bad('Voucherul este nominal: folosește emailul cu care ai primit codul.');

  const eligible = quote.lines.map((l, i) => ({ l, i })).filter(({ l }) => eligibleLine(promo, l));
  const base = round2(eligible.reduce((s, { l }) => s + l.total, 0));
  if (!base) throw bad('Codul nu se aplică produselor din coș.');
  if (promo.minOrder && base < promo.minOrder) throw bad(`Codul se aplică la comenzi de minim ${promo.minOrder} RON.`);

  const amount = round2(promo.type === 'percent' ? (base * Math.min(100, promo.value)) / 100 : Math.min(promo.value, base));
  let left = amount;
  const perLine = eligible.map(({ l, i }, k) => {
    const share = k === eligible.length - 1 ? left : round2((amount * l.total) / base);
    left = round2(left - share);
    return { line: i, amount: share };
  });
  quote.total = round2(quote.total - amount);
  quote.discount = { code: promo.code, amount, perLine, label: promo.type === 'percent' ? `-${promo.value}%` : `-${promo.value} RON` };
  quote.promo = { id: promo.id, code: promo.code };
  return quote;
}

export function recordPromoUse(order) {
  const promo = store.find('promoCodes', (p) => p.id === order.promo.id);
  if (promo) {
    promo.uses = (promo.uses || 0) + 1;
    promo.revenue = round2((promo.revenue || 0) + order.total);
    store.touch();
  }
}
