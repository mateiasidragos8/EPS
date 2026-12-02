// Marketing: audiență (clienți din comenzi), segmente pe reguli, campanii email/SMS/WhatsApp,
// recuperarea coșurilor abandonate, coduri unice, pixeli de reclame și Meta Conversions API.
//
// GDPR: mesajele de marketing pleacă DOAR către cei care și-au dat acordul (bifa de la checkout sau
// newsletter) și nu s-au dezabonat. Fiecare mesaj are link de dezabonare semnat.
//
// Trimitere: în acest mediu mesajele se scriu în outbox (mktMessages) cu stare „simulat”. Pentru trimitere
// reală se conectează un furnizor (ex. SMTP / Brevo pentru email, Twilio pentru SMS, WhatsApp Business API)
// în funcția `deliver` — restul fluxului (segmente, consimțământ, dezabonare, statistici) rămâne la fel.
import crypto from 'node:crypto';
import { store } from './store.js';
import { uid, shortCode } from './http.js';
import { JWT_SECRET } from './auth.js';

const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');

// ------------------------------------------------------------------ dezabonare
const sign = (s) => crypto.createHmac('sha256', JWT_SECRET).update(`unsub:${s}`).digest('base64url').slice(0, 22);
export const unsubscribeToken = (email) => `${Buffer.from(email).toString('base64url')}.${sign(email)}`;
export function emailFromUnsubscribeToken(token) {
  const [b, sig] = String(token || '').split('.');
  if (!b || !sig) return null;
  const email = Buffer.from(b, 'base64url').toString('utf8');
  return sign(email) === sig ? email : null;
}
export const isUnsubscribed = (email) => Boolean(store.find('unsubscribes', (u) => u.email === email));

// ------------------------------------------------------------------ audiență
/** Clienții (după email), din comenzile plătite + conturi, cu indicatori pentru segmentare. */
export function audience({ slugs = null } = {}) {
  const scope = slugs ? new Set(slugs) : null;
  const inScope = (o) => !scope || o.lines.some((l) => scope.has(l.slug || l.quote?.festivalSlug));
  const people = new Map();
  const get = (email) => {
    if (!people.has(email)) people.set(email, { email, name: '', city: '', county: '', orders: 0, spent: 0, events: new Set(), categories: new Set(), firstOrderAt: null, lastOrderAt: null, consent: false, newsletter: false, abandoned: 0, sources: new Set() });
    return people.get(email);
  };
  const paidAfter = new Map();
  for (const o of store.all('orders')) {
    if (['loadtest', 'seed'].includes(o.source) || !o.customer?.email || /\.nibiru\.local$/.test(o.customer.email) || !inScope(o)) continue;
    const p = get(o.customer.email);
    if (o.status === 'paid') {
      p.name = `${o.customer.firstName || ''} ${o.customer.lastName || ''}`.trim() || p.name;
      p.city = o.customer.city || p.city;
      p.county = o.customer.county || p.county;
      p.orders++;
      p.spent += scope ? o.lines.filter((l) => scope.has(l.slug || l.quote?.festivalSlug)).reduce((s, l) => s + l.total, 0) : o.total;
      if (!p.firstOrderAt || o.createdAt < p.firstOrderAt) p.firstOrderAt = o.createdAt;
      if (!p.lastOrderAt || o.createdAt > p.lastOrderAt) p.lastOrderAt = o.createdAt;
      if (o.marketing) p.consent = true;
      for (const l of o.lines) {
        if (l.slug) p.events.add(l.slug);
        if (l.quote?.festivalSlug) p.events.add(l.quote.festivalSlug);
        p.categories.add(l.type);
      }
      if (o.attribution?.source) p.sources.add(o.attribution.source);
      paidAfter.set(o.customer.email, o.createdAt > (paidAfter.get(o.customer.email) || '') ? o.createdAt : paidAfter.get(o.customer.email));
    } else if (o.status === 'expired') {
      if (o.marketing) p.consent = true;
      p.lastAbandonedAt = o.createdAt > (p.lastAbandonedAt || '') ? o.createdAt : p.lastAbandonedAt;
    }
  }
  // newsletterul NIBIRU nu e acord pentru organizatori
  for (const u of scope ? [] : store.all('users')) {
    if (u.demo) continue;
    const p = get(u.email);
    p.name = p.name || `${u.firstName} ${u.lastName}`;
    if (u.newsletter) {
      p.newsletter = true;
      p.consent = true;
    }
  }
  return [...people.values()].map((p) => ({
    ...p,
    spent: Math.round(p.spent * 100) / 100,
    events: [...p.events],
    categories: [...p.categories],
    sources: [...p.sources],
    abandoned: p.lastAbandonedAt && (!paidAfter.get(p.email) || paidAfter.get(p.email) < p.lastAbandonedAt) ? 1 : 0,
    unsubscribed: isUnsubscribed(p.email),
  }));
}

// ------------------------------------------------------------------ segmente
export const RULES = {
  bought_event: { label: 'A cumpărat la evenimentul', input: 'event' },
  bought_category: { label: 'A cumpărat tipul de produs', input: 'category' },
  spent_gte: { label: 'A cheltuit cel puțin (RON)', input: 'number' },
  orders_gte: { label: 'Număr de comenzi cel puțin', input: 'number' },
  city: { label: 'Orașul / județul', input: 'text' },
  last_order_within_days: { label: 'A cumpărat în ultimele N zile', input: 'number' },
  last_order_older_days: { label: 'Nu a mai cumpărat de N zile', input: 'number' },
  abandoned_cart: { label: 'Are coș abandonat', input: null },
  newsletter: { label: 'Abonat la newsletter', input: null },
  utm_source: { label: 'A venit din sursa (utm_source)', input: 'text' },
};

const days = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : Infinity);
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function matches(p, rule) {
  const v = rule.value;
  switch (rule.type) {
    case 'bought_event': return p.events.includes(v);
    case 'bought_category': return p.categories.includes(v);
    case 'spent_gte': return p.spent >= Number(v);
    case 'orders_gte': return p.orders >= Number(v);
    case 'city': return norm(p.city).includes(norm(v)) || norm(p.county).includes(norm(v));
    case 'last_order_within_days': return days(p.lastOrderAt) <= Number(v);
    case 'last_order_older_days': return p.orders > 0 && days(p.lastOrderAt) > Number(v);
    case 'abandoned_cart': return p.abandoned > 0;
    case 'newsletter': return p.newsletter;
    case 'utm_source': return p.sources.some((s) => norm(s) === norm(v));
    default: return false;
  }
}

/** Evaluează regulile (toate trebuie îndeplinite). `reachable` = cu acord de marketing și nedezabonați. */
export function evaluateSegment(rules = [], scope = {}) {
  const all = audience(scope).filter((p) => rules.every((r) => matches(p, r)));
  const reachable = all.filter((p) => p.consent && !p.unsubscribed);
  return { all, reachable };
}

// ------------------------------------------------------------------ mesaje
export function render(template, p, extra = {}) {
  const first = (p.name || '').split(' ')[0] || 'prietene';
  return String(template || '')
    .replaceAll('{prenume}', first)
    .replaceAll('{nume}', p.name || '')
    .replaceAll('{oras}', p.city || 'orașul tău')
    .replaceAll('{cod}', extra.code || '')
    .replaceAll('{link}', extra.link || APP_URL);
}

/** Furnizorul de trimitere. Aici: simulare (outbox). Înlocuiește cu SMTP / Brevo / Twilio / WhatsApp Business. */
async function deliver(msg) {
  return { status: 'simulated', provider: 'outbox' };
}

export async function queueMessage({ campaignId, channel, to, name, subject, body, link, transactional = false }) {
  const unsub = `${APP_URL}/dezabonare/${unsubscribeToken(to)}`;
  const msg = store.insert('mktMessages', {
    id: uid(),
    campaignId,
    channel,
    to,
    name,
    subject: subject || null,
    body: transactional ? body : channel === 'email' ? `${body}\n\n—\nPrimești acest mesaj pentru că ți-ai dat acordul. Dezabonare: ${unsub}` : `${body} Dezabonare: ${unsub}`,
    transactional,
    link,
    status: 'queued',
    createdAt: new Date().toISOString(),
  });
  const r = await deliver(msg);
  Object.assign(msg, r, { sentAt: new Date().toISOString() });
  store.touch();
  return msg;
}

/** Link cu parametri UTM, ca vânzările să fie atribuite campaniei în statistici. */
export function trackedLink(path, campaignId, channel) {
  const u = new URL(path.startsWith('http') ? path : `${APP_URL}${path.startsWith('/') ? '' : '/'}${path}`);
  u.searchParams.set('utm_source', 'nibiru');
  u.searchParams.set('utm_medium', channel);
  u.searchParams.set('utm_campaign', campaignId);
  return u.toString();
}

// ------------------------------------------------------------------ coș abandonat
const AUTOMATION_ID = 'automation:abandoned-cart';
const AUTOMATION_DEFAULTS = { enabled: true, delayMinutes: 30, channel: 'email', discountPercent: 10, subject: 'Ți-au rămas biletele în coș, {prenume}', body: 'Salut {prenume}! Biletele tale te așteaptă. Finalizează comanda aici: {link}{cod}' };

export function automationConfig() {
  const c = store.find('integrations', (x) => x.id === AUTOMATION_ID);
  return { ...AUTOMATION_DEFAULTS, ...(c || {}) };
}
export function saveAutomation(patch) {
  let c = store.find('integrations', (x) => x.id === AUTOMATION_ID);
  if (!c) c = store.insert('integrations', { id: AUTOMATION_ID });
  Object.assign(c, patch);
  store.touch();
  return automationConfig();
}

const recoverSig = (id) => crypto.createHmac('sha256', JWT_SECRET).update(`recover:${id}`).digest('base64url').slice(0, 16);
export const recoveryToken = (orderId) => `${orderId}.${recoverSig(orderId)}`;
export function orderFromRecoveryToken(token) {
  const [id, sig] = String(token || '').split('.');
  return id && sig === recoverSig(id) ? store.find('orders', (o) => o.id === id) : null;
}

/** Comenzi neplătite expirate, cu acord de marketing, fără o comandă plătită ulterior → mesaj de recuperare. */
export async function abandonedCartTick(now = Date.now(), { ignoreDelay = false } = {}) {
  const cfg = automationConfig();
  if (!cfg.enabled) return 0;
  let sent = 0;
  const cutoff = ignoreDelay ? now : now - cfg.delayMinutes * 60_000;
  for (const o of store.all('orders')) {
    if (o.status !== 'expired' || o.recovery || !o.marketing || ['loadtest', 'seed'].includes(o.source)) continue;
    const expiredAt = new Date(o.expiresAt).getTime();
    if (expiredAt > cutoff || now - expiredAt > 48 * 3600_000) continue;
    const email = o.customer.email;
    if (isUnsubscribed(email)) continue;
    const later = store.find('orders', (x) => x.status === 'paid' && x.customer?.email === email && x.createdAt > o.createdAt);
    if (later) {
      o.recovery = { skipped: 'paid-later' };
      continue;
    }
    let code = null;
    if (cfg.discountPercent > 0) {
      code = `REVINO-${shortCode(5)}`;
      store.insert('promoCodes', { id: uid(), code, type: 'percent', value: cfg.discountPercent, eventSlugs: [], maxUses: 1, perCustomer: 1, validFrom: null, validTo: new Date(now + 3 * 86_400_000).toISOString().slice(0, 10), active: true, uses: 0, source: 'abandoned-cart', createdAt: new Date().toISOString() });
    }
    const link = trackedLink(`/checkout?recover=${recoveryToken(o.id)}`, 'abandoned-cart', cfg.channel);
    const p = { name: `${o.customer.firstName} ${o.customer.lastName}`.trim(), city: o.customer.city };
    await queueMessage({ campaignId: 'abandoned-cart', channel: cfg.channel, to: email, name: p.name, subject: render(cfg.subject, p), body: render(cfg.body, p, { link, code: code ? ` Cu codul ${code} ai -${cfg.discountPercent}% (valabil 3 zile).` : '' }), link });
    o.recovery = { sentAt: new Date().toISOString(), code };
    sent++;
  }
  if (sent) store.touch();
  return sent;
}

// ------------------------------------------------------------------ pixeli + Conversions API
const PIXELS_ID = 'marketing:pixels';
const pixelsId = (tenant) => (tenant ? `${PIXELS_ID}:${tenant}` : PIXELS_ID);
export function pixelsConfig(tenant = null) {
  return { metaPixelId: '', tiktokPixelId: '', ga4Id: '', metaCapiToken: '', metaApiVersion: 'v21.0', ...(store.find('integrations', (x) => x.id === pixelsId(tenant)) || {}) };
}
export function savePixels(patch, tenant = null) {
  let c = store.find('integrations', (x) => x.id === pixelsId(tenant));
  if (!c) c = store.insert('integrations', { id: pixelsId(tenant) });
  if (!patch.metaCapiToken) delete patch.metaCapiToken;
  Object.assign(c, patch);
  store.touch();
  return pixelsConfig(tenant);
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s).trim().toLowerCase()).digest('hex');

/** Trimite evenimentul Purchase la Meta Conversions API (doar dacă e configurat pixel + token). Nu blochează comanda. */
export function sendServerPurchase(order) {
  const own = order.tenant ? pixelsConfig(order.tenant) : null;
  const cfg = own?.metaPixelId ? own : pixelsConfig();
  if (!cfg.metaPixelId || !cfg.metaCapiToken || ['loadtest', 'seed'].includes(order.source)) return;
  const body = {
    data: [
      {
        event_name: 'Purchase',
        event_time: Math.floor(Date.now() / 1000),
        event_id: order.id, // același id ca evenimentul din browser → Meta deduplică
        action_source: 'website',
        event_source_url: `${APP_URL}/comanda/${order.id}`,
        user_data: { em: [sha256(order.customer.email)], ...(order.customer.phone ? { ph: [sha256(order.customer.phone.replace(/\D/g, ''))] } : {}) },
        custom_data: { currency: 'RON', value: order.total, num_items: order.lines.reduce((s, l) => s + (l.qty || 1), 0) },
      },
    ],
  };
  fetch(`https://graph.facebook.com/${cfg.metaApiVersion}/${cfg.metaPixelId}/events?access_token=${encodeURIComponent(cfg.metaCapiToken)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    .then((r) => {
      if (!r.ok) console.warn('Meta CAPI:', r.status);
    })
    .catch((e) => console.warn('Meta CAPI:', e.message));
}
