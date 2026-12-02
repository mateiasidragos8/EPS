// Acreditări: staff, presă, voluntari, artiști, furnizori, securitate, medical.
//
// • Fiecare eveniment are zone (acces general, backstage, presă, VIP, producție…) și categorii de acreditare,
//   fiecare categorie cu zonele ei implicite. Organizatorul le poate edita.
// • Acreditarea folosește același QR dinamic ca biletele (TOTP la 15 s, calculat offline în telefon,
//   payload NB1:<id>:<pas>:<cod>), deci o captură de ecran nu ține și o acreditare revocată se oprește la
//   următoarea scanare.
// • Presa / voluntarii / furnizorii cer acreditare dintr-un formular public; organizatorul aprobă (și poate
//   schimba zonele), importă liste sau emite manual.
// • La poartă, scannerul alege zona: acreditarea intră doar în zonele ei; biletele dau acces general (+ VIP
//   pentru biletele VIP). Fiecare scanare (permisă sau refuzată) intră în jurnalul de acces.
import crypto from 'node:crypto';
import { store } from './store.js';
import { uid, shortCode } from './http.js';
import { DEMO_MODE } from './auth.js';
import { totp, currentStep, scanPayload, scanPrinted } from './tickets.js';

export const DEFAULT_ZONES = [
  { id: 'general', name: 'Acces general', color: '#d7ff3a' },
  { id: 'vip', name: 'VIP', color: '#ffd166' },
  { id: 'backstage', name: 'Backstage', color: '#ff2e88' },
  { id: 'press', name: 'Media center', color: '#ff6a3d' },
  { id: 'production', name: 'Producție / FOH', color: '#22d3ee' },
  { id: 'artist', name: 'Zona artiști', color: '#a78bfa' },
  { id: 'parking', name: 'Parcare staff', color: '#94a3b8' },
];
const ALL = DEFAULT_ZONES.map((z) => z.id);
export const DEFAULT_CATEGORIES = [
  { id: 'staff', name: 'Staff', color: '#22d3ee', zones: ['general', 'backstage', 'production', 'parking'], open: false },
  { id: 'press', name: 'Presă', color: '#ff6a3d', zones: ['general', 'press'], open: true },
  { id: 'volunteer', name: 'Voluntar', color: '#3df5c2', zones: ['general'], open: true },
  { id: 'artist', name: 'Artist & crew', color: '#ff2e88', zones: ['general', 'vip', 'backstage', 'artist'], open: false },
  { id: 'vendor', name: 'Furnizor', color: '#d7ff3a', zones: ['general', 'production', 'parking'], open: true },
  { id: 'security', name: 'Securitate', color: '#7c5cff', zones: ALL, open: false },
  { id: 'medical', name: 'Medical', color: '#ff5470', zones: ALL, open: false },
];

const cfgId = (slug) => `acc-config:${slug}`;
export function accConfig(slug) {
  const c = store.find('integrations', (x) => x.id === cfgId(slug));
  return { zones: c?.zones || DEFAULT_ZONES, categories: c?.categories || DEFAULT_CATEGORIES };
}
export function saveAccConfig(slug, { zones, categories }) {
  let c = store.find('integrations', (x) => x.id === cfgId(slug));
  if (!c) c = store.insert('integrations', { id: cfgId(slug) });
  Object.assign(c, { zones, categories, updatedAt: new Date().toISOString() });
  store.touch();
  return accConfig(slug);
}

const accCode = () => `AC-${shortCode(4)}-${shortCode(4)}`;

export function issueAccreditation({ event, category, zones, name, email, organization = '', role = '', validFrom, validTo, source = 'manual', requestId = null, userId = null }) {
  const cfg = accConfig(event.slug);
  const cat = cfg.categories.find((c) => c.id === category);
  if (!cat) throw new Error('Categorie de acreditare necunoscută.');
  const zoneIds = new Set(cfg.zones.map((z) => z.id));
  const acc = store.insert('accreditations', {
    id: uid(),
    code: accCode(),
    secret: crypto.randomBytes(20).toString('hex'),
    eventSlug: event.slug,
    eventTitle: event.title,
    category,
    zones: (zones?.length ? zones : cat.zones).filter((z) => zoneIds.has(z)),
    name,
    email: String(email).toLowerCase(),
    userId,
    organization,
    role,
    validFrom: validFrom || event.start,
    validTo: validTo || event.end || event.start,
    status: 'active',
    source,
    requestId,
    createdAt: new Date().toISOString(),
  });
  store.insert('notifications', { id: uid(), userId, email: acc.email, title: `Acreditare ${cat.name} aprobată`, body: `${event.title}: acreditarea ta e în cont, cu QR dinamic. Zone: ${acc.zones.map((z) => cfg.zones.find((x) => x.id === z)?.name || z).join(', ')}.`, link: '/profil#acreditari', read: false, at: new Date().toISOString() });
  return acc;
}

/** Vederea pentru titular: cu secretul QR (acreditarea e activă de la emitere — staff-ul vine la montaj). */
export function holderView(a) {
  const cfg = accConfig(a.eventSlug);
  const cat = cfg.categories.find((c) => c.id === a.category);
  return {
    id: a.id,
    code: a.code,
    kind: 'accreditation',
    eventSlug: a.eventSlug,
    title: a.eventTitle,
    category: a.category,
    categoryName: cat?.name || a.category,
    color: cat?.color || '#7c5cff',
    zones: a.zones.map((z) => cfg.zones.find((x) => x.id === z) || { id: z, name: z, color: '#888' }),
    name: a.name,
    organization: a.organization,
    role: a.role,
    validFrom: a.validFrom,
    validTo: a.validTo,
    status: a.status,
    qr: a.status === 'active' ? { secret: a.secret, step: 15 } : null,
  };
}

const ticketZones = (t) => ['general', ...(/vip/i.test(`${t.tierId} ${t.tierName}`) ? ['vip'] : [])];

function log(entry) {
  const list = store.all('accScans');
  if (list.length > 20_000) list.splice(0, list.length - 20_000);
  store.insert('accScans', { id: uid(), at: new Date().toISOString(), ...entry });
}

/** Scanare la poartă pentru bilete și acreditări, cu verificarea zonei. */
export function scanAny(payload, { gate = 'Intrare principală', zone = 'general' } = {}) {
  const printed = /^NBP:([0-9a-f-]{36}):/.exec(String(payload || '').trim());
  const m = printed || /^NB1:([0-9a-f-]{36}):(\d+):(\d{8})$/.exec(String(payload || '').trim());
  if (!m) return { ok: false, reason: 'format', message: 'Cod QR invalid.' };
  const [, id, stepStr, code] = m; // eslint-disable-line no-unused-vars

  const t = store.find('tickets', (x) => x.id === id);
  if (t) {
    if (!ticketZones(t).includes(zone)) {
      log({ kind: 'ticket', refId: t.id, name: t.ownerName, zone, gate, ok: false, reason: 'zone' });
      return { ok: false, reason: 'zone', message: `Biletul nu dă acces în zona „${zoneName(t.eventSlug, zone)}”.`, ticket: { title: t.title, tierName: t.tierName, ownerName: t.ownerName } };
    }
    const r = printed ? scanPrinted(payload, { gate }) : scanPayload(payload, { gate });
    log({ kind: 'ticket', refId: t.id, eventSlug: t.eventSlug, name: t.ownerName, zone, gate, ok: r.ok, reason: r.reason || null });
    return r;
  }

  const a = !printed && store.find('accreditations', (x) => x.id === id);
  if (!a) return { ok: false, reason: 'unknown', message: 'Cod necunoscut.' };
  const view = holderView(a);
  const info = { name: a.name, organization: a.organization, role: a.role, category: view.categoryName, color: view.color, zones: view.zones.map((z) => z.name), code: a.code, event: a.eventTitle };
  const deny = (reason, message) => {
    log({ kind: 'accreditation', refId: a.id, eventSlug: a.eventSlug, name: a.name, category: a.category, zone, gate, ok: false, reason });
    return { ok: false, reason, message, accreditation: info };
  };
  if (a.status !== 'active') return deny('revoked', `Acreditare revocată${a.revokedReason ? `: ${a.revokedReason}` : ''}.`);
  const step = Number(stepStr);
  if (Math.abs(step - currentStep()) > 1) return deny('expired', 'Cod expirat — pare o captură de ecran. Cere deschiderea acreditării în aplicație.');
  if (!crypto.timingSafeEqual(Buffer.from(totp(a.secret, step)), Buffer.from(code))) return deny('mismatch', 'Cod QR invalid.');
  const today = new Date().toISOString().slice(0, 10);
  if (!DEMO_MODE && (today < a.validFrom || today > a.validTo)) return deny('date', `Acreditarea e valabilă ${a.validFrom} – ${a.validTo}.`);
  if (!a.zones.includes(zone)) return deny('zone', `Fără acces în zona „${zoneName(a.eventSlug, zone)}”. Zone permise: ${info.zones.join(', ')}.`);
  log({ kind: 'accreditation', refId: a.id, eventSlug: a.eventSlug, name: a.name, category: a.category, zone, gate, ok: true });
  store.touch();
  return { ok: true, message: `Acces permis · ${zoneName(a.eventSlug, zone)}`, accreditation: info };
}

function zoneName(slug, zone) {
  return (slug && accConfig(slug).zones.find((z) => z.id === zone)?.name) || DEFAULT_ZONES.find((z) => z.id === zone)?.name || zone;
}

/** Toate zonele cunoscute (pentru selectorul din scanner). */
export function allZones() {
  const map = new Map(DEFAULT_ZONES.map((z) => [z.id, z]));
  for (const c of store.filter('integrations', (x) => x.id.startsWith('acc-config:'))) for (const z of c.zones || []) if (!map.has(z.id)) map.set(z.id, z);
  return [...map.values()];
}
