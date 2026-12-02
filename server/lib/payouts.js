// Încasări împărțite automat (marketplace) + plăți programate către organizatori.
//
// La fiecare comandă plătită, banii se împart în registru (`ledger`) pe beneficiari:
//   • organizatorul evenimentului (magazinul white label care îl deține) sau NIBIRU, dacă evenimentul e al casei;
//   • comisionul platformei (procent + sumă fixă per bilet, configurabil per organizator);
//   • taxa procesatorului de card (estimată, suportată de organizator sau de platformă);
//   • comisionul ambasadorului care a adus vânzarea.
// Creditul cashless și revânzările nu intră (cashless-ul e o datorie față de client, revânzarea merge la vânzător).
//
// Banii organizatorului devin disponibili după regula de rezervă din contul lui:
//   • `after_event` (implicit): după eveniment + N zile (risc de anulare/chargeback), opțional cu un avans X%
//     disponibil la N zile după vânzare;
//   • `rolling`: la N zile după fiecare vânzare (organizatori de încredere).
// Disponibilul se plătește programat (zilnic / săptămânal / lunar) sau manual, prin transfer bancar, cu decont
// pe evenimente. Comisionul reținut se facturează automat organizatorului prin Încasăm (factura platformei).
import { store } from './store.js';
import { uid, shortCode } from './http.js';
import { COMMISSION_RATE } from './pricing.js';
import { getConfig, tool } from './invoicing.js';

const DAY = 86_400_000;
const r2 = (n) => Math.round(n * 100) / 100;
const r4 = (n) => Math.round(n * 10_000) / 10_000;
export const HOUSE = 'platform'; // evenimentele proprii NIBIRU (nu se plătesc către nimeni)
let eventsProvider = () => [];
export const setEventsProvider = (fn) => (eventsProvider = fn);
export const PAYOUT_MODE = process.env.PAYOUT_MODE === 'export' ? 'export' : 'simulated';

const SETTINGS_ID = 'payout-settings';
export const SETTINGS_DEFAULTS = {
  feePercent: 3, // comisionul platformei, % din valoarea vândută
  feeFixed: 1, // + RON per bilet de acces
  cardFeePercent: 1.4, // estimarea taxei procesatorului
  cardFeeFixed: 0, // RON per comandă
  cardFeePayer: 'organizer', // 'organizer' | 'platform'
  feeVatRate: 21, // TVA pe factura de comision
  invoiceFees: true, // factura de comision prin Încasăm la fiecare plată
};
export const ACCOUNT_DEFAULTS = {
  legalName: '',
  cui: '',
  iban: '',
  email: '',
  verified: false,
  schedule: 'weekly', // daily | weekly | monthly | manual
  payoutWeekday: 1, // luni
  minPayout: 100,
  feePercent: null, // null = valoarea implicită a platformei
  feeFixed: null,
  holdMode: 'after_event',
  advancePercent: 0,
  rollingDays: 7,
  holdDaysAfterEvent: 3,
};

// ------------------------------------------------------------------ setări și conturi
export function settings() {
  return { ...SETTINGS_DEFAULTS, ...(store.find('integrations', (x) => x.id === SETTINGS_ID) || {}) };
}
export function saveSettings(patch) {
  let s = store.find('integrations', (x) => x.id === SETTINGS_ID);
  if (!s) s = store.insert('integrations', { id: SETTINGS_ID });
  Object.assign(s, patch);
  store.touch();
  return settings();
}

export function payees() {
  return [{ id: HOUSE, name: 'NIBIRU (evenimente proprii)', house: true }, ...store.all('tenants').map((t) => ({ id: t.slug, name: t.name, eventSlugs: t.eventSlugs || [] }))];
}

export function account(payee) {
  return { ...ACCOUNT_DEFAULTS, ...(store.find('payoutAccounts', (a) => a.id === payee) || {}), id: payee };
}
export function saveAccount(payee, patch) {
  let a = store.find('payoutAccounts', (x) => x.id === payee);
  if (!a) a = store.insert('payoutAccounts', { id: payee, createdAt: new Date().toISOString() });
  Object.assign(a, patch, { updatedAt: new Date().toISOString() });
  store.touch();
  return account(payee);
}

/** IBAN valid (cifră de control mod 97). Întoarce IBAN-ul normalizat sau null. */
export function validIban(s) {
  const v = String(s || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return null;
  if (v.startsWith('RO') && v.length !== 24) return null;
  let rem = 0;
  for (const ch of v.slice(4) + v.slice(0, 4)) {
    const digits = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1 ? v : null;
}

const BANKS = { BTRL: 'Banca Transilvania', RNCB: 'BCR', BRDE: 'BRD', INGB: 'ING Bank', RZBR: 'Raiffeisen Bank', CECE: 'CEC Bank', BACX: 'UniCredit Bank', OTPV: 'OTP Bank', TREZ: 'Trezoreria Statului', PIRB: 'First Bank', UGBI: 'Garanti BBVA', LIBR: 'Libra Internet Bank', BREL: 'Banca Românească', EGNA: 'Vista Bank', REVO: 'Revolut', WBAN: 'Intesa Sanpaolo', CRCO: 'Banca Centrală Cooperatistă', BITR: 'BCR (fost Bancpost)' };
export const bankOf = (iban) => (iban?.startsWith('RO') ? BANKS[iban.slice(4, 8)] || null : null);
export const maskIban = (iban) => (iban ? `${iban.slice(0, 4)} •••• ${iban.slice(-4)}` : null);

// ------------------------------------------------------------------ împărțirea unei comenzi
function payeeForLine(line, tenants) {
  if (line.type === 'resale') return null; // banii merg la vânzător
  if (line.type === 'addon' && line.addonId === 'wallet-topup') return null; // cashless: datorie față de client
  const slug = line.type === 'package' ? line.quote?.festivalSlug : line.slug;
  const t = slug && tenants.find((x) => (x.eventSlugs || []).includes(slug));
  return t ? t.slug : HOUSE;
}
const admissions = (l) => (['event', 'seats'].includes(l.type) ? l.qty || 0 : ['promenada', 'package'].includes(l.type) ? l.persons ?? l.quote?.persons ?? 0 : 0);

/** Înregistrează împărțirea unei comenzi plătite. Idempotent. */
export function recordSplit(order, events = eventsProvider()) {
  if (order.split || order.status !== 'paid' || order.source === 'loadtest') return;
  const tenants = store.all('tenants');
  const s = settings();
  const discountFor = new Map((order.discount?.perLine || []).map((d) => [d.line, d.amount]));
  const referral = store.find('referrals', (r) => r.orderId === order.id);
  const collectedByOrganizer = ['cash', 'terminal'].includes(order.paymentMethod);
  const cardFeeTotal = order.total > 0 && !collectedByOrganizer ? s.cardFeePercent / 100 * order.total + s.cardFeeFixed : 0;
  const groups = new Map();
  order.lines.forEach((l, i) => {
    const payee = payeeForLine(l, tenants);
    const net = r2(l.total - (discountFor.get(i) || 0));
    if (!payee || net <= 0) return;
    const eventSlug = (l.type === 'package' ? l.quote?.festivalSlug : l.slug) || null;
    const k = `${payee}|${eventSlug}`;
    const acc = account(payee);
    const ev = eventSlug && events.find((e) => e.slug === eventSlug);
    const g = groups.get(k) || { payee, eventSlug, eventTitle: ev?.title || l.title, eventEnd: ev ? `${ev.end || ev.start}T23:59:59` : null, gross: 0, fee: 0, cardFee: 0, commission: 0, tickets: 0 };
    g.gross += net;
    if (payee !== HOUSE) g.fee += net * (acc.feePercent ?? s.feePercent) / 100 + admissions(l) * (acc.feeFixed ?? s.feeFixed);
    if (s.cardFeePayer === 'organizer' || payee === HOUSE) g.cardFee += cardFeeTotal * (net / order.total);
    if (referral && l.commissionable && referral.base > 0) g.commission += referral.commission * (l.total / referral.base);
    g.tickets += admissions(l);
    groups.set(k, g);
  });
  // plata în rate: organizatorul primește doar partea deja încasată de la client (restul, pe măsură ce se încasează ratele)
  const collectedRatio = order.installments && order.total > 0 ? Math.min(1, (order.dueNow || 0) / order.total) : 1;
  const rows = [...groups.values()].map((g) => {
    const row = { ...g, gross: r2(g.gross), fee: r2(g.fee), cardFee: r2(g.cardFee), commission: r2(g.commission), ...(collectedRatio < 1 ? { collectedRatio } : {}) };
    row.net = r2(row.gross - row.fee - row.cardFee - row.commission);
    if (collectedByOrganizer) {
      // organizatorul a încasat deja brutul (numerar / terminalul lui): din plăți se reține doar comisionul
      row.collected = 'organizer';
      row.net = r2(-(row.fee + row.commission));
    }
    return store.insert('ledger', { id: uid(), type: 'sale', orderId: order.id, orderNumber: order.number, paidAt: order.paidAt, ...row });
  });
  // reducerea din puncte de fidelitate e plătită de platformă (organizatorul primește prețul întreg)
  if (order.points?.value > 0) store.insert('ledger', { id: uid(), type: 'loyalty', orderId: order.id, orderNumber: order.number, paidAt: order.paidAt, payee: HOUSE, eventSlug: null, eventTitle: 'Puncte de fidelitate', gross: 0, fee: 0, cardFee: 0, commission: 0, net: -order.points.value, tickets: 0 });
  order.split = rows.map(({ payee, gross, fee, cardFee, commission, net }) => ({ payee, gross, fee, cardFee, commission, net }));
  store.touch();
}

/** Completează registrul pentru comenzile plătite înainte de activarea împărțirii (pornire server). */
export function backfillLedger(events = eventsProvider()) {
  let n = 0;
  for (const o of store.all('orders')) {
    if (o.status === 'paid' && !o.split && o.source !== 'loadtest') {
      recordSplit(o, events);
      n++;
    }
  }
  return n;
}

// ------------------------------------------------------------------ disponibilitatea banilor
/** Ce parte din rândul de vânzare e eliberată acum, după regula de rezervă a contului. */
function releasedShare(row, acc, now) {
  if (row.type === 'refund' || row.type === 'loyalty' || row.collected === 'organizer') return 1;
  return timeShare(row, acc, now) * (row.collectedRatio ?? 1);
}
function timeShare(row, acc, now) {
  const rolling = Date.parse(row.paidAt) + acc.rollingDays * DAY;
  if (acc.holdMode === 'rolling' || !row.eventEnd) return now >= rolling ? 1 : 0;
  if (now >= Date.parse(row.eventEnd) + acc.holdDaysAfterEvent * DAY) return 1;
  return now >= rolling ? Math.min(100, acc.advancePercent || 0) / 100 : 0;
}
/** Datele la care se eliberează părțile încă rezervate. */
function releaseSchedule(row, acc, now) {
  if (row.type === 'refund' || row.type === 'loyalty' || row.collected === 'organizer') return [];
  return timeSchedule(row, acc, now).map((p) => ({ ...p, share: p.share * (row.collectedRatio ?? 1) }));
}
function timeSchedule(row, acc, now) {
  const rolling = Date.parse(row.paidAt) + acc.rollingDays * DAY;
  if (acc.holdMode === 'rolling' || !row.eventEnd) return now >= rolling ? [] : [{ at: rolling, share: 1 }];
  const end = Date.parse(row.eventEnd) + acc.holdDaysAfterEvent * DAY;
  if (now >= end) return [];
  const adv = Math.min(100, acc.advancePercent || 0) / 100;
  if (adv > 0 && now < rolling && rolling < end) return [{ at: rolling, share: adv }, { at: end, share: 1 - adv }];
  return [{ at: end, share: 1 - (now >= rolling ? adv : 0) }];
}

const activePayouts = (payee) => store.filter('payouts', (p) => p.payee === payee && p.status !== 'failed');

/** Soldul unui beneficiar + defalcarea pe evenimente. */
export function balance(payee, now = Date.now()) {
  const acc = account(payee);
  const rows = store.filter('ledger', (r) => r.payee === payee);
  const byEvent = new Map();
  const upcoming = new Map();
  const t = { gross: 0, fee: 0, cardFee: 0, commission: 0, net: 0, released: 0, releasedFee: 0, tickets: 0, orders: 0 };
  let adjustments = 0;
  for (const r of rows) {
    if (r.type === 'adjustment') {
      adjustments += r.amount;
      continue;
    }
    const sh = releasedShare(r, acc, now);
    const k = r.eventSlug || '—';
    const e = byEvent.get(k) || { eventSlug: r.eventSlug, title: r.eventTitle, eventEnd: r.eventEnd, gross: 0, fee: 0, cardFee: 0, commission: 0, net: 0, released: 0, releasedFee: 0, tickets: 0, orders: 0 };
    for (const o of [e, t]) {
      o.gross += r.gross;
      o.fee += r.fee;
      o.cardFee += r.cardFee;
      o.commission += r.commission;
      o.net += r.net;
      o.released += r.net * sh;
      o.releasedFee += (r.fee + r.cardFee) * sh;
      o.tickets += r.tickets;
      o.orders += 1;
    }
    byEvent.set(k, e);
    for (const p of releaseSchedule(r, acc, now)) {
      const day = new Date(p.at).toISOString().slice(0, 10);
      upcoming.set(day, (upcoming.get(day) || 0) + r.net * p.share);
    }
  }
  const payouts = activePayouts(payee);
  const paidOut = payouts.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const inFlight = payouts.filter((p) => p.status === 'processing').reduce((s, p) => s + p.amount, 0);
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v]));
  return {
    ...round(t),
    adjustments: r2(adjustments),
    pending: r2(t.net - t.released),
    paidOut: r2(paidOut),
    inFlight: r2(inFlight),
    available: r2(t.released + adjustments - paidOut - inFlight),
    events: [...byEvent.values()].map(round).sort((a, b) => b.gross - a.gross),
    upcoming: [...upcoming.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, amount]) => ({ day, amount: r2(amount) })).filter((u) => u.amount > 0.009),
  };
}

export function nextPayoutDate(acc, now = new Date()) {
  if (acc.schedule === 'manual') return null;
  const d = new Date(now);
  d.setHours(9, 0, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  if (acc.schedule === 'weekly') while (d.getDay() !== Number(acc.payoutWeekday)) d.setDate(d.getDate() + 1);
  if (acc.schedule === 'monthly') while (d.getDate() !== 1) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

// ------------------------------------------------------------------ plăți
export class PayoutError extends Error {}

export function createPayout(payee, { manual = false, now = Date.now() } = {}) {
  if (payee === HOUSE) throw new PayoutError('Evenimentele proprii NIBIRU nu au plăți către organizator.');
  const acc = account(payee);
  if (!acc.verified) throw new PayoutError('Contul de plată nu este verificat încă (date firmă + IBAN).');
  const iban = validIban(acc.iban);
  if (!iban) throw new PayoutError('IBAN lipsă sau invalid.');
  const b = balance(payee, now);
  const amount = Math.floor(b.available * 100) / 100;
  if (amount <= 0) throw new PayoutError('Nu există bani disponibili de plătit acum.');
  if (!manual && amount < acc.minPayout) throw new PayoutError(`Disponibilul (${amount} RON) e sub pragul minim de ${acc.minPayout} RON.`);

  // decontul: ce s-a eliberat pe fiecare eveniment de la plata anterioară
  const prev = new Map();
  for (const p of activePayouts(payee)) for (const l of p.lines || []) {
    const x = prev.get(l.eventSlug || '—') || { released: 0, releasedFee: 0 };
    x.released += l.released;
    x.releasedFee += l.releasedFee;
    prev.set(l.eventSlug || '—', x);
  }
  const lines = b.events
    .map((e) => {
      const p = prev.get(e.eventSlug || '—') || { released: 0, releasedFee: 0 };
      return { eventSlug: e.eventSlug, title: e.title, tickets: e.tickets, gross: e.gross, fee: e.fee, cardFee: e.cardFee, commission: e.commission, net: e.net, released: r2(e.released - p.released), releasedFee: r2(e.releasedFee - p.releasedFee) };
    })
    .filter((l) => Math.abs(l.released) >= 0.01);
  const adj = store.filter('ledger', (r) => r.payee === payee && r.type === 'adjustment' && !r.payoutId);
  const year = new Date(now).getFullYear();
  const number = `PO-${year}-${String(store.filter('payouts', (p) => p.number?.startsWith(`PO-${year}-`)).length + 1).padStart(4, '0')}`;
  const payout = store.insert('payouts', {
    id: uid(),
    number,
    payee,
    amount,
    status: 'processing',
    mode: PAYOUT_MODE,
    holder: acc.legalName,
    cui: acc.cui,
    iban, // păstrat pentru fișierul de plăți; în interfață apare mascat
    bank: bankOf(iban),
    lines,
    adjustments: adj.map((a) => ({ id: a.id, amount: a.amount, reason: a.reason, at: a.at })),
    feeTotal: r2(lines.reduce((s, l) => s + l.releasedFee, 0)),
    manual,
    createdAt: new Date(now).toISOString(),
    feeInvoice: null,
  });
  for (const a of adj) a.payoutId = payout.id;
  store.touch();
  setImmediate(() => issueFeeInvoice(payout).catch(() => {}));
  return payout;
}

/** Rambursare (eveniment anulat / amânat): rând negativ proporțional cu partea rambursată din vânzare.
 *  Taxa cardului nu se recuperează de la procesator, deci rămâne cost al organizatorului. */
export function recordRefund(order, eventSlug, amount) {
  // vânzarea inițială + biletele mutate pe această reprezentație la un schimb de dată
  const sales = store.filter('ledger', (r) => (r.type === 'sale' || (r.type === 'transfer' && r.gross > 0)) && r.orderId === order.id && (!eventSlug || r.eventSlug === eventSlug));
  const gross = sales.reduce((t, r) => t + r.gross, 0);
  if (!gross || amount <= 0) return [];
  const k = Math.min(1, amount / gross);
  return sales.map((r) => {
    const fee = r2(r.fee * k);
    const commission = r2(r.commission * k);
    const g = r2(r.gross * k);
    // vânzare încasată de organizator (numerar): el dă banii înapoi, platforma îi restituie comisionul
    const net = r.collected === 'organizer' ? r2(fee + commission) : r2(-(g - fee - commission));
    return store.insert('ledger', { id: uid(), type: 'refund', orderId: order.id, orderNumber: order.number, paidAt: new Date().toISOString(), payee: r.payee, eventSlug: r.eventSlug, eventTitle: r.eventTitle, eventEnd: r.eventEnd, gross: -g, fee: -fee, cardFee: 0, commission: -commission, net, tickets: 0, collected: r.collected });
  });
}

export function adjust(payee, amount, reason) {
  return store.insert('ledger', { id: uid(), type: 'adjustment', payee, amount: r2(amount), reason, at: new Date().toISOString(), payoutId: null });
}

export function markPayout(payout, status, reason = null) {
  if (payout.status !== 'processing') throw new PayoutError('Plata nu mai este în procesare.');
  if (status === 'paid') Object.assign(payout, { status: 'paid', paidAt: new Date().toISOString(), bankRef: payout.bankRef || `OP-${shortCode(8)}` });
  else {
    Object.assign(payout, { status: 'failed', failedAt: new Date().toISOString(), failReason: reason || 'Respinsă de bancă' });
    // ajustările incluse se eliberează pentru următoarea plată
    for (const r of store.filter('ledger', (x) => x.payoutId === payout.id)) r.payoutId = null;
  }
  store.touch();
}

/** Factura de comision a platformei către organizator, prin Încasăm (compensată din decont). */
export async function issueFeeInvoice(payout) {
  const s = settings();
  const cfg = getConfig(HOUSE);
  if (!s.invoiceFees) return (payout.feeInvoice = { status: 'skipped', reason: 'Facturarea comisioanelor e dezactivată.' });
  if (!cfg?.enabled) return (payout.feeInvoice = { status: 'skipped', reason: 'Conectează Încasăm pentru platformă (Facturare) ca să emiți automat factura de comision.' });
  if (!payout.cui) return (payout.feeInvoice = { status: 'skipped', reason: 'Organizatorul nu are CUI în contul de plată.' });
  if (payout.feeTotal <= 0) return (payout.feeInvoice = { status: 'skipped', reason: 'Niciun comision în această plată.' });
  payout.feeInvoice = { status: 'processing' };
  try {
    const client = await tool(cfg, 'adauga_client', { cif: payout.cui });
    const rate = Number(s.feeVatRate) || 0;
    const inv = await tool(cfg, 'creeaza_factura', {
      client_id: client.client_id,
      linii: [{ denumire: `Servicii ticketing: comision platformă și procesare plăți card — decont ${payout.number}`, cantitate: 1, pret_unitar: r4(payout.feeTotal / (1 + rate / 100)), cota_tva: rate }],
      emite: true,
      mentiuni: `Suma a fost reținută din încasările vândute prin platformă (decont ${payout.number}, plătit ${payout.amount} RON).`,
    });
    await tool(cfg, 'inregistreaza_incasare', { factura_id: inv.factura_id, metoda: 'altele', referinta: `Reținut din ${payout.number}` });
    if (cfg.autoSpv) await tool(cfg, 'trimite_spv', { factura_id: inv.factura_id }).catch(() => {});
    payout.feeInvoice = { status: 'issued', number: inv.numar, total: inv.total, linkPublic: inv.link_public || null };
  } catch (e) {
    payout.feeInvoice = { status: 'error', error: e.message };
  }
  store.touch();
  return payout.feeInvoice;
}

/** Fișier de plăți (CSV) pentru încărcare în internet banking — plățile aflate în procesare. */
export function payoutsCsv() {
  const rows = store.filter('payouts', (p) => p.status === 'processing');
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['Beneficiar,CUI,IBAN,Banca,Suma,Moneda,Detalii', ...rows.map((p) => [p.holder, p.cui, p.iban, p.bank || '', p.amount.toFixed(2), 'RON', `Decont ${p.number} NIBIRU Ticketing`].map(esc).join(','))].join('\r\n');
}

// ------------------------------------------------------------------ programare
export function runScheduled(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const made = [];
  for (const p of payees()) {
    if (p.house) continue;
    const acc = account(p.id);
    if (!acc.verified || acc.schedule === 'manual' || acc.lastAutoPayoutDay === day) continue;
    const due = acc.schedule === 'daily' || (acc.schedule === 'weekly' && now.getDay() === Number(acc.payoutWeekday)) || (acc.schedule === 'monthly' && now.getDate() === 1);
    if (!due || now.getHours() < 9) continue;
    saveAccount(p.id, { lastAutoPayoutDay: day });
    try {
      made.push(createPayout(p.id, { now: now.getTime() }));
    } catch {
      /* sub prag sau nimic disponibil */
    }
  }
  return made;
}

/** Demo: transferul bancar simulat se confirmă după câteva secunde. În modul `export`, plata se confirmă manual. */
function settleSimulated(now = Date.now()) {
  for (const p of store.filter('payouts', (x) => x.status === 'processing' && x.mode === 'simulated' && now - Date.parse(x.createdAt) > 3000)) markPayout(p, 'paid');
}

export function startPayoutWorker(ctx) {
  setEventsProvider(() => ctx.events);
  backfillLedger();
  setInterval(() => settleSimulated(), 2000).unref();
  setInterval(() => runScheduled(), 10 * 60_000).unref();
}
