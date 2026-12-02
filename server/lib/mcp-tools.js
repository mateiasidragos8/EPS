// Instrumentele asistentului AI al organizatorului, expuse prin MCP.
//
// Modelul rulează la organizator (Claude, ChatGPT, Cursor… cu abonamentul lui); NIBIRU doar răspunde la
// apelurile de instrumente, limitate la magazinul lui. Principii:
//  • Date agregate: niciun email, telefon sau nume de cumpărător nu pleacă spre furnizorul de AI.
//  • Scriere doar ca ciornă: evenimente / turnee nepublicate, campanii netrimise. Publicarea, trimiterea
//    mesajelor, anulările și rambursările le face un om din portal.
//  • Fiecare apel se înregistrează (jurnal vizibil în portal).
import { store } from './store.js';
import { uid } from './http.js';
import { inventory } from './pricing.js';
import { eventSeatmap } from './seatmaps.js';
import { phasesConfig, savePhases, parsePhases, activePhase } from './pricephases.js';
import { audience, RULES } from './marketing.js';
import { normCode } from './promo.js';
import { hallsFor, hallView, findHall, mapFromHall } from './halls.js';
import { buildSettlement, lineSlug } from './settlement.js';
import { ORG_CATEGORIES } from './organizers.js';
import { parseEvent, insertEvent } from '../routes/organizer.js';
import { createSeries, seriesView, showStats } from '../routes/series.js';

const r2 = (n) => Math.round(n * 100) / 100;
const DAY = 86_400_000;
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : r2((s[m - 1] + s[m]) / 2);
};
export class ToolError extends Error {}

const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const portalLink = (path) => `${APP_URL}${path}`;

// ------------------------------------------------------------------ date ajutătoare
function ownEvents(c) {
  return c.tenant.eventSlugs
    .map((slug) => {
      const live = c.events().find((e) => e.slug === slug);
      const doc = store.find('orgEvents', (e) => e.slug === slug);
      if (!live && !doc) return null;
      return { slug, live, doc, title: live?.title || doc.title, start: live?.start || doc.start, time: live?.time || doc.time, city: live?.city || doc.city, venue: doc?.venueName || live?.subtitle || '' };
    })
    .filter(Boolean);
}
function ownEvent(c, slug) {
  const e = ownEvents(c).find((x) => x.slug === slug);
  if (!e) throw new ToolError(`Evenimentul „${slug}” nu există în magazinul tău. Folosește list_events ca să vezi codurile.`);
  return e;
}
const statusOf = (e) => (e.live?.cancelled ? 'anulat' : e.live?.postponed ? 'amânat' : e.doc?.status === 'draft' ? 'ciornă' : 'în vânzare');

function tierState(e) {
  const map = eventSeatmap(e.slug);
  if (map) return { seated: true, categories: map.categories.map((x) => ({ name: x.name, price: x.price })) };
  const cfg = phasesConfig(e.slug);
  const tiers = (e.live?.tiers || e.doc?.tiers || []).map((t) => {
    const inv = inventory(e.live || { slug: e.slug, category: e.doc?.category }, t.id);
    const phases = cfg[t.id] || [];
    const ph = phases.length ? activePhase(phases, inv.sold) : null;
    return { id: t.id, name: t.name, price: t.price, basePrice: t.basePrice ?? t.price, capacity: inv.capacity, sold: inv.sold, phase: ph ? { name: ph.name, index: ph.index + 1, of: ph.total, endsOn: ph.endsOn, ticketsLeft: ph.ticketsLeft, nextPrice: ph.nextPrice } : null };
  });
  return { seated: false, tiers };
}

function dailySales(slug, days) {
  const from = Date.now() - days * DAY;
  const byDay = new Map();
  for (const o of store.filter('orders', (x) => x.status === 'paid' && !['loadtest', 'seed'].includes(x.source) && Date.parse(x.paidAt) >= from)) {
    for (const l of o.lines) {
      if (lineSlug(l) !== slug) continue;
      const d = o.paidAt.slice(0, 10);
      const x = byDay.get(d) || { day: d, tickets: 0, gross: 0, orders: new Set() };
      if (['event', 'seats'].includes(l.type)) x.tickets += l.qty || l.seats?.length || 0;
      x.gross += l.total;
      x.orders.add(o.id);
      byDay.set(d, x);
    }
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map((x) => ({ day: x.day, tickets: x.tickets, orders: x.orders.size, gross: r2(x.gross) }));
}

// ------------------------------------------------------------------ instrumente
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const num = (description, extra = {}) => ({ type: 'number', description, ...extra });
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const DRAFT = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

const tierSchema = { type: 'array', items: obj({ name: str('Numele categoriei (ex. General, VIP)'), price: num('Preț în RON', { minimum: 0 }), capacity: int('Număr de bilete', { minimum: 1 }) }, ['name', 'price', 'capacity']) };

export const TOOLS = [
  {
    name: 'list_events',
    title: 'Evenimentele mele',
    description: 'Lista evenimentelor organizatorului: cod (slug), dată, oraș, sală, stare, serie/turneu, bilete vândute din capacitate și încasări brute. Primul pas pentru orice analiză.',
    inputSchema: obj({ when: str('upcoming (implicit), past sau all', { enum: ['upcoming', 'past', 'all'] }) }),
    annotations: READ,
    run(c, a) {
      const today = new Date().toISOString().slice(0, 10);
      const when = a.when || 'upcoming';
      const list = ownEvents(c)
        .filter((e) => when === 'all' || (when === 'past' ? e.start < today : e.start >= today))
        .sort((x, y) => x.start.localeCompare(y.start))
        .map((e) => ({ slug: e.slug, title: e.title, date: e.start, time: e.time, city: e.city, venue: e.venue, status: statusOf(e), series: e.doc?.seriesSlug || null, ...showStats(e.slug), daysUntil: Math.ceil((Date.parse(`${e.start}T00:00:00Z`) - Date.now()) / DAY) }));
      return { organizer: c.tenant.name, today, events: list };
    },
  },
  {
    name: 'get_event_sales',
    title: 'Vânzările unui eveniment',
    description: 'Vânzări detaliate pentru un eveniment: pe categorii (preț curent, faza de preț, vândute, capacitate), vânzări pe zile, ritmul din ultimele 7 zile, zile rămase până la eveniment. Folosește-l pentru prognoze și recomandări de preț.',
    inputSchema: obj({ event: str('Codul evenimentului (slug) din list_events'), days: int('Câte zile în urmă pentru seria zilnică (implicit 30)', { minimum: 1, maximum: 365 }) }, ['event']),
    annotations: READ,
    run(c, a) {
      const e = ownEvent(c, a.event);
      const series = dailySales(e.slug, a.days || 30);
      const last7 = series.filter((x) => Date.parse(x.day) >= Date.now() - 7 * DAY);
      const st = showStats(e.slug);
      return {
        event: { slug: e.slug, title: e.title, date: e.start, time: e.time, city: e.city, venue: e.venue, status: statusOf(e) },
        daysUntil: Math.ceil((Date.parse(`${e.start}T00:00:00Z`) - Date.now()) / DAY),
        totals: { ...st, sellThrough: st.capacity ? r2((st.sold / st.capacity) * 100) : null },
        last7Days: { tickets: last7.reduce((s, x) => s + x.tickets, 0), gross: r2(last7.reduce((s, x) => s + x.gross, 0)) },
        ...tierState(e),
        daily: series,
      };
    },
  },
  {
    name: 'get_benchmarks',
    title: 'Repere din piață',
    description: 'Repere anonime de pe toată platforma pentru evenimente de același tip (și opțional același oraș): prețul median „de la” și procentul mediu vândut în funcție de câte zile mai sunt până la eveniment. Nu conține nume de evenimente sau organizatori; un reper apare doar dacă se bazează pe minim 3 evenimente.',
    inputSchema: obj({ category: str(`Tipul evenimentului: ${Object.keys(ORG_CATEGORIES).join(', ')}`), city: str('Orașul (opțional)') }, ['category']),
    annotations: READ,
    run(c, a) {
      const today = Date.now();
      const pool = c.events().filter((e) => e.category === a.category && (!a.city || (e.city || '').toLowerCase() === String(a.city).toLowerCase()) && !e.cancelled && e.tiers?.length);
      const rows = pool.map((e) => {
        let sold = 0;
        let cap = 0;
        for (const t of e.tiers) {
          const inv = inventory(e, t.id);
          sold += inv.sold;
          cap += inv.capacity;
        }
        return { price: e.priceFrom, share: cap ? sold / cap : 0, days: Math.ceil((Date.parse(`${e.start}T00:00:00Z`) - today) / DAY) };
      });
      const BUCKETS = [['peste 60 de zile', 61, Infinity], ['30–60 de zile', 30, 60], ['14–29 de zile', 14, 29], ['7–13 zile', 7, 13], ['sub 7 zile', 0, 6], ['după eveniment (final)', -Infinity, -1]];
      const curve = BUCKETS.map(([label, lo, hi]) => {
        const g = rows.filter((x) => x.days >= lo && x.days <= hi);
        return g.length >= 3 ? { daysBeforeEvent: label, events: g.length, medianSoldPercent: r2(median(g.map((x) => x.share)) * 100) } : { daysBeforeEvent: label, events: g.length, medianSoldPercent: null };
      });
      const prices = rows.map((x) => x.price).filter((x) => x != null);
      return {
        category: a.category,
        city: a.city || 'toate orașele',
        comparableEvents: rows.length,
        medianPriceFrom: prices.length >= 3 ? median(prices) : null,
        sellThroughByDaysBeforeEvent: curve,
        note: rows.length < 3 ? 'Prea puține evenimente comparabile pentru repere sigure.' : 'Instantaneu din vânzările curente ale platformei; folosește-l orientativ, nu ca prognoză exactă.',
      };
    },
  },
  {
    name: 'get_settlement',
    title: 'Decontul unui eveniment',
    description: 'Raportul de decont: încasări pe categorii, canale și metode de plată, reduceri, rambursări, comisioane, TVA, plăți virate și suma rămasă de primit.',
    inputSchema: obj({ event: str('Codul evenimentului (slug)') }, ['event']),
    annotations: READ,
    run(c, a) {
      const e = ownEvent(c, a.event);
      const s = buildSettlement(c.tenant, e.slug, (slug) => store.find('orgEvents', (x) => x.slug === slug) || c.events().find((x) => x.slug === slug));
      const { organizer, ...rest } = s; // fără IBAN / CUI către furnizorul de AI
      return { organizer: organizer.name, ...rest };
    },
  },
  {
    name: 'get_audience_summary',
    title: 'Audiența mea (agregat)',
    description: 'Rezumat agregat al cumpărătorilor organizatorului: total, câți au acord de marketing, clienți fideli (2+ comenzi), cheltuiala medie, top orașe. Fără date personale.',
    inputSchema: obj({}),
    annotations: READ,
    run(c) {
      const list = audience({ slugs: c.tenant.eventSlugs });
      const cities = new Map();
      for (const p of list) if (p.city) cities.set(p.city, (cities.get(p.city) || 0) + 1);
      return {
        buyers: list.length,
        marketingConsent: list.filter((p) => p.consent && !p.unsubscribed).length,
        repeatBuyers: list.filter((p) => p.orders >= 2).length,
        averageSpend: list.length ? r2(list.reduce((s, p) => s + p.spent, 0) / list.length) : 0,
        topCities: [...cities.entries()].sort((x, y) => y[1] - x[1]).slice(0, 10).map(([city, buyers]) => ({ city, buyers })),
        segmentRules: Object.fromEntries(Object.entries(RULES).filter(([k]) => k !== 'newsletter').map(([k, v]) => [k, v.label])),
      };
    },
  },
  {
    name: 'list_halls',
    title: 'Săli disponibile',
    description: 'Biblioteca de săli (publice + ale organizatorului): id, nume, oraș, capacitate, dacă are plan de locuri numerotate. Folosește id-ul la crearea evenimentelor sau a turneelor.',
    inputSchema: obj({ city: str('Filtrează după oraș (opțional)') }),
    annotations: READ,
    run(c, a) {
      const list = hallsFor(c.tenant.slug).map(hallView).filter((h) => !a.city || h.city.toLowerCase() === String(a.city).toLowerCase() || h.city === 'Oricare');
      return { halls: list.map((h) => ({ id: h.id, name: h.name, city: h.city, capacity: h.capacity.total, seats: h.capacity.seats, standing: h.capacity.standing, hasSeatPlan: h.hasPlan, own: h.owner === c.tenant.slug, note: h.note })) };
    },
  },
  {
    name: 'list_series',
    title: 'Serii și turnee',
    description: 'Seriile și turneele organizatorului, cu fiecare reprezentație (dată, oraș, sală, vândute, încasări).',
    inputSchema: obj({}),
    annotations: READ,
    run(c) {
      return { series: store.filter('orgSeries', (s) => s.tenant === c.tenant.slug).map(seriesView).map((s) => ({ slug: s.slug, title: s.title, category: s.category, exchange: s.exchange, totals: s.totals, performances: s.performances.map((p) => ({ slug: p.slug, date: p.start, time: p.time, city: p.city, venue: p.venueName, status: p.status, sold: p.sold, capacity: p.capacity, gross: p.gross })) })) };
    },
  },
  {
    name: 'list_campaigns',
    title: 'Campaniile mele',
    description: 'Campaniile de marketing (inclusiv ciornele): canal, segment, câți au primit mesajul, comenzi și încasări atribuite.',
    inputSchema: obj({}),
    annotations: READ,
    run(c) {
      return {
        campaigns: store.filter('mktCampaigns', (x) => x.tenant === c.tenant.slug).map((x) => {
          const orders = store.filter('orders', (o) => o.status === 'paid' && o.attribution?.campaign === x.id);
          return { id: x.id, name: x.name, channel: x.channel, status: x.status, segment: x.segmentName, createdAt: x.createdAt, sentAt: x.sentAt || null, recipients: store.filter('mktMessages', (m) => m.campaignId === x.id).length, conversions: orders.length, revenue: r2(orders.reduce((s, o) => s + o.total, 0)) };
        }),
      };
    },
  },

  // ---------------------------------------------------------------- scriere (doar ciorne)
  {
    name: 'create_event_draft',
    title: 'Pregătește un eveniment (ciornă)',
    description: 'Creează un eveniment NEPUBLICAT (ciornă) în portal. Organizatorul îl verifică și îl publică el. Poți folosi o sală din list_halls (hallId) în loc de venueName/city.',
    inputSchema: obj(
      {
        title: str('Numele evenimentului'),
        category: str(`Tipul: ${Object.keys(ORG_CATEGORIES).join(', ')}`, { enum: Object.keys(ORG_CATEGORIES) }),
        date: str('Data, YYYY-MM-DD'),
        time: str('Ora, HH:MM'),
        venueName: str('Locația (dacă nu folosești hallId)'),
        city: str('Orașul (dacă nu folosești hallId)'),
        hallId: str('Id-ul sălii din list_halls (opțional)'),
        description: str('Descrierea pentru pagina evenimentului'),
        lineup: { type: 'array', items: { type: 'string' }, description: 'Artiști / distribuție' },
        tiers: tierSchema,
      },
      ['title', 'category', 'date', 'tiers'],
    ),
    annotations: DRAFT,
    write: true,
    run(c, a) {
      const hall = a.hallId ? findHall(a.hallId, c.tenant.slug) : null;
      if (a.hallId && !hall) throw new ToolError('Sala nu există. Folosește list_halls.');
      const template = hall && /^Șablon/.test(hall.name);
      const { event, errors } = parseEvent({ title: a.title, category: a.category, start: a.date, time: a.time, venueName: a.venueName || (hall && !template ? hall.name : ''), city: a.city || (hall && hall.city !== 'Oricare' ? hall.city : ''), description: a.description, lineup: a.lineup, tiers: a.tiers }, c.tenant);
      if (Object.keys(errors).length) throw new ToolError(`Date invalide: ${Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join('; ')}`);
      const doc = insertEvent(c.tenant, { ...event, tenant: c.tenant.slug, hallId: hall?.id || null, source: 'ai' }, false);
      return { created: { slug: doc.slug, status: 'ciornă (nepublicat)' }, reviewInPortal: portalLink(`/organizator/eveniment/${c.tenant.slug}/${doc.slug}`), note: 'Evenimentul nu e vizibil cumpărătorilor până nu îl publică organizatorul din portal (Setări → Stare).' };
    },
  },
  {
    name: 'create_series_draft',
    title: 'Pregătește un turneu / o serie (ciornă)',
    description: 'Creează un turneu sau o serie de reprezentații NEPUBLICATE: aceleași bilete și descriere, date și săli diferite. Pentru o sală din list_halls cu plan de locuri, pune seated: true ca vânzarea să fie pe hartă.',
    inputSchema: obj(
      {
        title: str('Numele spectacolului'),
        category: str('Tipul', { enum: Object.keys(ORG_CATEGORIES) }),
        description: str('Descrierea comună'),
        lineup: { type: 'array', items: { type: 'string' } },
        tiers: tierSchema,
        exchangeFee: num('Taxa pentru mutarea biletului pe altă dată, RON (implicit 0)', { minimum: 0 }),
        performances: {
          type: 'array',
          items: obj({ date: str('YYYY-MM-DD'), time: str('HH:MM'), city: str('Orașul'), venueName: str('Locația'), hallId: str('Id sală din list_halls'), seated: { type: 'boolean', description: 'Vânzare pe hartă de locuri (sala trebuie să aibă plan)' } }, ['date']),
        },
      },
      ['title', 'category', 'tiers', 'performances'],
    ),
    annotations: DRAFT,
    write: true,
    run(c, a) {
      try {
        const { series, created, failed } = createSeries(c.tenant, { ...a, source: 'ai', exchange: { enabled: true, fee: a.exchangeFee || 0 }, performances: (a.performances || []).map((p) => ({ ...p, start: p.date })) }, { publish: false });
        return { created: { series: series.slug, performances: created.length, status: 'ciornă (nepublicat)' }, failed: failed.map((f) => ({ performance: f.index + 1, error: f.error, fields: f.fields })), reviewInPortal: portalLink(`/organizator/serie/${c.tenant.slug}/${series.slug}`) };
      } catch (e) {
        throw new ToolError(`${e.message}${e.fields ? ` ${JSON.stringify(e.fields)}` : ''}`);
      }
    },
  },
  {
    name: 'set_price_phases',
    title: 'Programează fazele de preț',
    description: 'Setează fazele de preț pentru o categorie de bilete (ex. Early Bird → Standard → Ultima șansă). Fiecare fază, în afară de ultima, se termină la o dată (until, YYYY-MM-DD) sau după un număr de bilete vândute (untilSold). Înlocuiește fazele existente ale categoriei. Cere confirmarea organizatorului înainte.',
    inputSchema: obj(
      {
        event: str('Codul evenimentului'),
        tier: str('Id-ul categoriei (din get_event_sales)'),
        phases: { type: 'array', minItems: 1, maxItems: 6, items: obj({ name: str('Numele fazei'), price: num('Preț RON', { minimum: 0 }), until: str('Data de final YYYY-MM-DD'), untilSold: int('Se termină după N bilete vândute în categorie', { minimum: 1 }) }, ['name', 'price']) },
      },
      ['event', 'tier', 'phases'],
    ),
    annotations: { ...DRAFT, idempotentHint: true },
    write: true,
    run(c, a) {
      const e = ownEvent(c, a.event);
      const ids = (e.doc?.tiers || e.live?.tiers || []).map((t) => t.id);
      if (!ids.includes(a.tier)) throw new ToolError(`Categoria „${a.tier}” nu există. Categorii: ${ids.join(', ') || 'niciuna (eveniment cu hartă de locuri)'}.`);
      const parsed = parsePhases({ [a.tier]: a.phases }, ids)[a.tier];
      if (!parsed) throw new ToolError('Faze invalide.');
      if (parsed.slice(0, -1).some((p) => !p.until && !p.untilSold)) throw new ToolError('Fiecare fază în afară de ultima are nevoie de until sau untilSold.');
      const dates = parsed.slice(0, -1).map((p) => p.until).filter(Boolean);
      if (dates.some((d, i) => i && d < dates[i - 1])) throw new ToolError('Datele de final trebuie să fie în ordine cronologică.');
      const cfg = phasesConfig(e.slug);
      savePhases(e.slug, { ...cfg, [a.tier]: parsed });
      const inv = inventory(e.live || { slug: e.slug }, a.tier);
      const now = activePhase(parsed, inv.sold);
      return { saved: parsed, activeNow: { name: now.name, price: now.price }, reviewInPortal: portalLink(`/organizator/eveniment/${c.tenant.slug}/${e.slug}`) };
    },
  },
  {
    name: 'create_promo_code',
    title: 'Creează un cod promoțional',
    description: 'Creează un cod de reducere valabil doar la evenimentele organizatorului.',
    inputSchema: obj(
      { code: str('Codul (3–30: litere, cifre, - și _)'), type: str('percent sau fixed', { enum: ['percent', 'fixed'] }), value: num('Procent sau sumă RON', { exclusiveMinimum: 0 }), events: { type: 'array', items: { type: 'string' }, description: 'Doar la aceste evenimente (gol = toate ale organizatorului)' }, maxUses: int('Număr maxim de folosiri (0 = nelimitat)', { minimum: 0 }), validTo: str('Valabil până la YYYY-MM-DD') },
      ['code', 'type', 'value'],
    ),
    annotations: DRAFT,
    write: true,
    run(c, a) {
      const code = normCode(a.code);
      if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new ToolError('Codul are 3–30 caractere: litere, cifre, - și _.');
      if (store.find('promoCodes', (p) => p.code === code)) throw new ToolError('Codul există deja (codurile sunt unice în toată platforma). Alege altul.');
      const value = Number(a.value);
      if (!(value > 0) || (a.type === 'percent' && value > 100)) throw new ToolError('Valoare invalidă.');
      const p = store.insert('promoCodes', {
        id: uid(), code, type: a.type === 'fixed' ? 'fixed' : 'percent', value, tenant: c.tenant.slug, eventSlugs: (a.events || []).filter((s) => c.tenant.eventSlugs.includes(s)),
        minOrder: 0, maxUses: Math.max(0, Math.floor(Number(a.maxUses) || 0)), perCustomer: 1, validFrom: null, validTo: /^\d{4}-\d{2}-\d{2}$/.test(a.validTo || '') ? a.validTo : null, active: true, uses: 0, revenue: 0, source: 'ai', createdAt: new Date().toISOString(),
      });
      store.touch();
      return { created: { code: p.code, type: p.type, value: p.value, events: p.eventSlugs.length ? p.eventSlugs : 'toate evenimentele organizatorului', maxUses: p.maxUses || 'nelimitat', validTo: p.validTo } };
    },
  },
  {
    name: 'draft_campaign',
    title: 'Pregătește o campanie (ciornă)',
    description: 'Pregătește o campanie de email/SMS/WhatsApp ca CIORNĂ, către cumpărătorii organizatorului care au acord de marketing. NU se trimite: organizatorul o verifică și apasă „Trimite” în portal. Variabile: {prenume} {nume} {oras} {link} {cod}.',
    inputSchema: obj(
      {
        name: str('Nume intern'),
        channel: str('email, sms sau whatsapp', { enum: ['email', 'sms', 'whatsapp'] }),
        subject: str('Subiect (obligatoriu la email)'),
        body: str('Mesajul'),
        linkEvent: str('Codul evenimentului spre care duce {link} (opțional)'),
        promoCode: str('Un cod existent al organizatorului (opțional)'),
        rules: { type: 'array', description: 'Reguli de segment (vezi segmentRules din get_audience_summary), ex. [{"type":"spent_gte","value":200}]', items: obj({ type: str('Tipul regulii'), value: { description: 'Valoarea regulii' } }, ['type']) },
      },
      ['name', 'channel', 'body'],
    ),
    annotations: DRAFT,
    write: true,
    run(c, a) {
      if (a.channel === 'email' && !a.subject) throw new ToolError('Emailul are nevoie de subiect.');
      const promo = a.promoCode ? store.find('promoCodes', (p) => p.code === normCode(a.promoCode) && p.active && p.tenant === c.tenant.slug) : null;
      if (a.promoCode && !promo) throw new ToolError('Codul promoțional nu există sau nu e al organizatorului.');
      if (a.linkEvent) ownEvent(c, a.linkEvent);
      const rules = (Array.isArray(a.rules) ? a.rules : []).filter((x) => RULES[x?.type] && x.type !== 'newsletter').map((x) => ({ type: x.type, value: x.value ?? null }));
      const camp = store.insert('mktCampaigns', { id: uid(), tenant: c.tenant.slug, name: String(a.name).slice(0, 80), channel: a.channel, subject: a.subject ? String(a.subject).slice(0, 150) : null, body: String(a.body).slice(0, a.channel === 'sms' ? 300 : 3000), linkPath: a.linkEvent ? `/event/${a.linkEvent}` : '/', segmentId: null, segmentName: rules.length ? 'Segment propus de asistent' : 'Toți cei cu acord', rules, promoCode: promo?.code || null, status: 'ciornă', source: 'ai', createdAt: new Date().toISOString() });
      store.touch();
      return { created: { id: camp.id, status: 'ciornă — netrimisă' }, reviewInPortal: portalLink(`/organizator?org=${c.tenant.slug}&view=marketing`), note: 'Mesajele pleacă doar după ce organizatorul apasă „Trimite” în portal.' };
    },
  },
  {
    name: 'update_event_text',
    title: 'Actualizează descrierea',
    description: 'Actualizează descrierea și/sau lista de artiști a unui eveniment creat din portal. Nu schimbă prețuri, date sau starea.',
    inputSchema: obj({ event: str('Codul evenimentului'), description: str('Descrierea nouă'), lineup: { type: 'array', items: { type: 'string' } } }, ['event']),
    annotations: { ...DRAFT, idempotentHint: true },
    write: true,
    run(c, a) {
      const e = ownEvent(c, a.event);
      if (!e.doc) throw new ToolError('Evenimentul a fost creat de platformă; textele se modifică din panoul NIBIRU.');
      if (a.description !== undefined) e.doc.description = String(a.description).slice(0, 2000);
      if (Array.isArray(a.lineup)) e.doc.lineup = a.lineup.map((x) => String(x).slice(0, 60)).filter(Boolean).slice(0, 30);
      store.touch();
      return { updated: e.slug, description: e.doc.description, lineup: e.doc.lineup };
    },
  },
];

export const PROMPTS = [
  {
    name: 'raport_saptamanal',
    title: 'Raport săptămânal de vânzări',
    description: 'Analizează vânzările evenimentelor viitoare și propune acțiuni.',
    arguments: [],
    text: () => 'Folosește list_events și get_event_sales pentru evenimentele mele viitoare. Fă-mi un raport scurt: ce s-a vândut în ultimele 7 zile, ce evenimente sunt sub ritm față de get_benchmarks și 3 acțiuni concrete (faze de preț, cod promo sau campanie). Nu crea și nu schimba nimic fără confirmarea mea.',
  },
  {
    name: 'plan_preturi',
    title: 'Plan de prețuri pentru un eveniment',
    description: 'Propune faze de preț pe baza vânzărilor și a reperelor din piață.',
    arguments: [{ name: 'event', description: 'Codul evenimentului (slug)', required: true }],
    text: (a) => `Analizează evenimentul ${a.event} cu get_event_sales și get_benchmarks (același tip și oraș). Propune faze de preț pentru fiecare categorie (nume, preț, până la ce dată sau câte bilete), cu motivarea pe scurt. Aplică-le cu set_price_phases doar după ce îți confirm.`,
  },
  {
    name: 'lanseaza_turneu',
    title: 'Pregătește un turneu',
    description: 'Transformă o listă de date și orașe într-un turneu (ciornă).',
    arguments: [{ name: 'detalii', description: 'Spectacolul, prețurile și lista de date / orașe / săli', required: true }],
    text: (a) => `Vreau să pregătesc un turneu: ${a.detalii}\nCaută sălile cu list_halls, propune-mi structura (categorii de bilete, reprezentații, sală și dacă se vinde pe hartă de locuri) și, după confirmare, creează-l cu create_series_draft. Rămâne ciornă până îl public eu.`,
  },
];

/** Execută un instrument (cu verificarea dreptului de scriere și jurnalizare). */
export function callTool(c, name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool || (tool.write && c.scope !== 'write')) return null;
  const at = new Date().toISOString();
  try {
    const data = tool.run(c, args && typeof args === 'object' ? args : {});
    store.insert('mcpCalls', { id: uid(), tenant: c.tenant.slug, tokenId: c.tokenId, via: c.via, tool: name, ok: true, at });
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: false };
  } catch (e) {
    const known = e instanceof ToolError;
    if (!known) console.error('mcp tool', name, e);
    store.insert('mcpCalls', { id: uid(), tenant: c.tenant.slug, tokenId: c.tokenId, via: c.via, tool: name, ok: false, error: known ? e.message : 'eroare internă', at });
    return { content: [{ type: 'text', text: known ? e.message : 'Eroare internă la executarea instrumentului. Încearcă din nou.' }], isError: true };
  }
}

export const toolsFor = (scope) => TOOLS.filter((t) => !t.write || scope === 'write').map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
