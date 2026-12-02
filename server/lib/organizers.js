// Organizatori: conturi legate de magazinul lor (tenant) și evenimentele create din portal.
//
// • Membru = utilizator + magazin + rol: owner (tot), manager (evenimente, upgrade-uri, anulări, casă, statistici,
//   participanți), cashier (doar casa de bilete), scanner (doar check-in la porți). Cheia de administrator a platformei are acces la orice magazin (suport).
// • Evenimentele create de organizatori stau în `orgEvents` și intră în catalog ca orice eveniment;
//   biletele au stocul lor (capacitatea aleasă în ghid). Pe nibiru.ro apar doar dacă organizatorul bifează
//   „listează și în catalogul NIBIRU”; altfel doar în magazinul lui și prin link direct.
import { store } from './store.js';
import { readUser, ADMIN_KEY, DEMO_MODE } from './auth.js';
import { fail } from './http.js';
import { uid } from './http.js';
import { eventSeatmap } from './seatmaps.js';

export const ORG_CATEGORIES = { concert: 'Concert', festival: 'Festival', teatru: 'Teatru', standup: 'Stand-up', conferinta: 'Conferință', club: 'Club', sport: 'Sport' };
export const ROLES = { owner: 'Proprietar', manager: 'Manager', cashier: 'Casier', scanner: 'Control acces' };
const RANK = { scanner: 1, cashier: 1, manager: 2, owner: 3 };

export const membership = (tenant, user) => (user ? store.find('orgMembers', (m) => m.tenant === tenant && (m.userId === user.id || m.email === user.email)) : null);
export const myOrgs = (user) => store.filter('orgMembers', (m) => m.userId === user.id || m.email === user.email);

/** Middleware: utilizator membru al magazinului din `:slug`, cu rolul minim cerut (sau unul din lista dată). */
export const requireOrg = (minRole = 'cashier') => (req, res, next) => {
  const allowed = (role) => (Array.isArray(minRole) ? minRole.includes(role) : RANK[role] >= RANK[minRole]);
  const tenant = store.find('tenants', (t) => t.slug === req.params.slug);
  if (!tenant) return fail(res, 404, 'Organizatorul nu există.');
  if (req.headers['x-admin-key'] === ADMIN_KEY) {
    Object.assign(req, { tenant, orgRole: 'owner', user: readUser(req) });
    return next();
  }
  const user = readUser(req);
  if (!user) return fail(res, 401, 'Trebuie să fii autentificat.');
  const m = membership(tenant.slug, user);
  if (!m) return fail(res, 403, 'Nu faci parte din echipa acestui organizator.');
  if (!allowed(m.role)) return fail(res, 403, `Rolul tău (${ROLES[m.role]}) nu are acces la această acțiune.`);
  if (!m.userId) m.userId = user.id; // invitație acceptată la prima autentificare
  Object.assign(req, { tenant, orgRole: m.role, user });
  next();
};

/** Evenimentul organizatorului în forma folosită de catalog / coș / bilete. */
export function toCatalogEvent(e) {
  // la sălile cu locuri numerotate prețul „de la” vine din categoriile hărții
  const map = e.tiers.length ? null : eventSeatmap(e.slug);
  const prices = map ? map.categories.map((c) => c.price) : e.tiers.map((t) => t.price);
  return {
    slug: e.slug,
    title: e.title,
    short: e.title,
    subtitle: `${e.venueName}${e.city ? ` · ${e.city}` : ''}`,
    city: e.city || '',
    category: e.category,
    venue: null,
    start: e.start,
    end: e.end || e.start,
    time: e.time,
    priceFrom: prices.length ? Math.min(...prices) : null,
    palette: e.palette,
    description: e.description,
    lineup: e.lineup || [],
    tiers: e.tiers.map((t) => ({ id: t.id, name: t.name, price: t.price, perks: t.perks || [] })),
    installments: Boolean(e.installments),
    seated: Boolean(e.seated),
    org: e.tenant,
    orgOnly: !e.marketplace,
    series: e.seriesSlug || null,
    hallId: e.hallId || null,
  };
}

export const publishedOrgEvents = () => store.filter('orgEvents', (e) => e.status === 'published').map(toCatalogEvent);

/** Demo: contul de test e proprietarul magazinului Galaxia, ca portalul să poată fi încercat imediat. */
export function seedOrgDemo() {
  if (!DEMO_MODE || store.all('orgMembers').length) return;
  const u = store.find('users', (x) => x.email === 'test@nibiru.test');
  if (u && store.find('tenants', (t) => t.slug === 'galaxia')) store.insert('orgMembers', { id: uid(), tenant: 'galaxia', userId: u.id, email: u.email, role: 'owner', createdAt: new Date().toISOString() });
}
