// White label: fiecare organizator are un magazin pe subdomeniul nostru (galaxia.nibiru.ro) și, opțional,
// pe domeniul lui (bilete.galaxiafestival.ro).
//
// Domeniu propriu:
//   1. organizatorul adaugă două înregistrări DNS:
//        CNAME  bilete.galaxiafestival.ro        → tenants.nibiru.ro   (trimite traficul la noi)
//        TXT    _nibiru-verify.bilete.galaxia…   = nibiru-verify=<token> (dovedește că domeniul e al lui)
//   2. „Verifică DNS” citește înregistrările; după verificare, domeniul devine principal.
//   3. SSL: certificatul se emite automat la prima cerere (ex. Caddy `on_demand_tls` cu `ask` → /api/tls/allowed,
//      sau Cloudflare for SaaS). Endpoint-ul răspunde 200 doar pentru domeniile verificate, ca să nu se emită
//      certificate pentru domenii străine.
import dns from 'node:dns/promises';
import crypto from 'node:crypto';
import { store } from './store.js';
import { TENANTS } from '../data/platform.js';

export const BASE_DOMAIN = (process.env.BASE_DOMAIN || 'nibiru.ro').toLowerCase();
export const CNAME_TARGET = (process.env.TENANT_CNAME_TARGET || `tenants.${BASE_DOMAIN}`).toLowerCase();
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'tenants', 'mail', 'static', 'cdn', 'presa', 'studenti']);

const HOSTNAME_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const normalizeHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');

export function validateCustomDomain(domain) {
  const d = normalizeHost(domain);
  if (!HOSTNAME_RE.test(d)) return 'Domeniu invalid. Exemplu: bilete.festivalultau.ro';
  if (d === BASE_DOMAIN || d.endsWith(`.${BASE_DOMAIN}`)) return `Pentru ${BASE_DOMAIN} folosește subdomeniul inclus.`;
  if (store.all('tenants').some((t) => t.customDomain === d)) return 'Domeniul este folosit deja de alt magazin.';
  return null;
}

export const validSlug = (s) => /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(s) && !RESERVED.has(s);

/** Magazinele predefinite sunt copiate în baza de date ca să poată primi domeniu propriu din panou. */
export function seedTenants() {
  for (const t of TENANTS) {
    if (!store.find('tenants', (x) => x.slug === t.slug)) {
      store.insert('tenants', { slug: t.slug, name: t.name, tagline: t.tagline, eventSlugs: t.eventSlugs, palette: t.palette, customDomain: null, domainStatus: null, verifyToken: null, createdAt: new Date().toISOString(), builtin: true });
    }
  }
}

export const allTenants = () => store.all('tenants');

export function tenantView(t) {
  const subdomain = `${t.slug}.${BASE_DOMAIN}`;
  const verified = t.customDomain && t.domainStatus === 'verified';
  return {
    ...t,
    subdomain,
    primaryDomain: verified ? t.customDomain : subdomain,
    dns: t.customDomain
      ? [
          { type: 'CNAME', host: t.customDomain, value: CNAME_TARGET, purpose: 'trimite traficul către NIBIRU' },
          { type: 'TXT', host: `_nibiru-verify.${t.customDomain}`, value: `nibiru-verify=${t.verifyToken}`, purpose: 'dovedește că domeniul îți aparține' },
        ]
      : [],
  };
}

export function setCustomDomain(t, domain) {
  if (!domain) {
    Object.assign(t, { customDomain: null, domainStatus: null, verifyToken: null, verifiedAt: null });
  } else {
    Object.assign(t, { customDomain: normalizeHost(domain), domainStatus: 'pending', verifyToken: crypto.randomBytes(12).toString('hex'), verifiedAt: null, lastCheck: null });
  }
  store.touch();
  return t;
}

/** Verificare DNS reală: TXT obligatoriu; CNAME (sau A) informativ, pentru diagnoză. */
export async function verifyDomain(t) {
  const checks = { txt: false, cname: null, details: {} };
  try {
    const records = (await dns.resolveTxt(`_nibiru-verify.${t.customDomain}`)).map((r) => r.join(''));
    checks.details.txt = records;
    checks.txt = records.includes(`nibiru-verify=${t.verifyToken}`);
  } catch (e) {
    checks.details.txt = e.code || e.message;
  }
  try {
    const cn = (await dns.resolveCname(t.customDomain)).map((c) => c.toLowerCase().replace(/\.$/, ''));
    checks.details.cname = cn;
    checks.cname = cn.includes(CNAME_TARGET);
  } catch (e) {
    checks.details.cname = e.code || e.message;
    checks.cname = false;
  }
  t.lastCheck = { at: new Date().toISOString(), ...checks };
  if (checks.txt) {
    t.domainStatus = 'verified';
    t.verifiedAt = new Date().toISOString();
  }
  store.touch();
  return checks;
}

/** Tenantul cererii: header `x-tenant` (test), domeniu propriu verificat sau subdomeniu (nostru / .localhost în dezvoltare). */
export function resolveTenant(req) {
  const list = allTenants();
  const explicit = req.headers['x-tenant'];
  if (explicit) return list.find((t) => t.slug === explicit) || null;
  const host = normalizeHost(req.headers['x-forwarded-host'] || req.headers.host);
  if (!host || host === BASE_DOMAIN || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
  const custom = list.find((t) => t.customDomain === host && t.domainStatus === 'verified');
  if (custom) return custom;
  for (const suffix of [`.${BASE_DOMAIN}`, '.localhost']) {
    if (host.endsWith(suffix)) {
      const label = host.slice(0, -suffix.length);
      if (!label.includes('.')) return list.find((t) => t.slug === label) || null;
    }
  }
  return null;
}

/** Pentru emiterea automată de certificate: e acest domeniu servit de noi? */
export function isServedDomain(domain) {
  const d = normalizeHost(domain);
  if (allTenants().some((t) => t.customDomain === d && t.domainStatus === 'verified')) return true;
  if (d.endsWith(`.${BASE_DOMAIN}`)) {
    const label = d.slice(0, -BASE_DOMAIN.length - 1);
    return !label.includes('.') && allTenants().some((t) => t.slug === label);
  }
  return false;
}
