// Portalul organizatorului: înscriere în 10 minute (magazin + eveniment + bilete + încasări), panou,
// evenimente, echipă, upgrade-uri și anulări / amânări.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid, EMAIL_RE } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { validSlug, tenantView, BASE_DOMAIN } from '../lib/tenants.js';
import { inventory, availableOf } from '../lib/pricing.js';
import { ORG_CATEGORIES, ROLES, requireOrg, myOrgs, toCatalogEvent } from '../lib/organizers.js';
import { account, saveAccount, validIban, bankOf, maskIban, balance } from '../lib/payouts.js';
import { saveConfig, publicConfig } from '../lib/invoicing.js';
import { eventSeatmap, expandSeats, seatStatus, rowLabel } from '../lib/seatmaps.js';
import { upgradeConfig, saveUpgradeConfig, createAuction, settleAuction, upgradeStats, UpgradeError } from '../lib/upgrades.js';
import { startCancellation, announce, processAll, cancellationSummary, CancelError } from '../lib/cancellations.js';

const HEX = /^#[0-9a-f]{6}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CUI_RE = /^(RO)?\d{2,10}$/i;
const r2 = (n) => Math.round(n * 100) / 100;
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Validează evenimentul + biletele din ghid. Întoarce { event, errors }. */
export function parseEvent(b, tenant) {
  const errors = {};
  const title = str(b.title, 100);
  if (title.length < 3) errors.title = 'Numele evenimentului (minim 3 caractere)';
  if (!DATE.test(b.start || '')) errors.start = 'Data de început';
  else if (b.start < new Date().toISOString().slice(0, 10)) errors.start = 'Data trebuie să fie în viitor';
  const end = DATE.test(b.end || '') && b.end >= b.start ? b.end : b.start;
  if (!str(b.venueName, 80)) errors.venueName = 'Locația (ex. Sala Palatului)';
  if (!str(b.city, 60)) errors.city = 'Orașul';
  const seated = Boolean(b.seated);
  const tiers = (Array.isArray(b.tiers) ? b.tiers : []).slice(0, 12).map((t, i) => ({
    id: slugify(t.name).slice(0, 24) || `bilet-${i + 1}`,
    name: str(t.name, 50),
    price: Math.max(0, Math.round(Number(t.price) * 100) / 100),
    capacity: Math.max(1, Math.min(200_000, Math.floor(Number(t.capacity) || 0))),
    perks: (Array.isArray(t.perks) ? t.perks : String(t.perks || '').split('\n')).map((p) => str(p, 80)).filter(Boolean).slice(0, 6),
  }));
  if (!seated) {
    if (!tiers.length) errors.tiers = 'Adaugă cel puțin un tip de bilet';
    if (tiers.some((t) => !t.name)) errors.tiers = 'Fiecare bilet are nevoie de un nume';
    if (tiers.some((t) => !(t.capacity > 0))) errors.tiers = 'Fiecare bilet are nevoie de un număr de locuri';
    const ids = tiers.map((t) => t.id);
    tiers.forEach((t, i) => {
      if (ids.indexOf(t.id) !== i) t.id = `${t.id}-${i + 1}`;
    });
  }
  const palette = (Array.isArray(b.palette) ? b.palette : tenant?.palette || []).filter((c) => HEX.test(c)).slice(0, 3);
  return {
    errors,
    event: {
      title, start: b.start, end, time: str(b.time, 20) || '20:00', venueName: str(b.venueName, 80), city: str(b.city, 60),
      category: ORG_CATEGORIES[b.category] ? b.category : 'concert', description: str(b.description, 2000), lineup: (Array.isArray(b.lineup) ? b.lineup : String(b.lineup || '').split(',')).map((x) => str(x, 60)).filter(Boolean).slice(0, 30),
      palette: palette.length === 3 ? palette : ['#ff6a3d', '#ff2e88', '#7c5cff'], seated, seatTemplate: seated ? { rows: Math.max(2, Math.min(40, Number(b.seatRows) || 10)), perRow: Math.max(4, Math.min(60, Number(b.seatsPerRow) || 16)), prices: (Array.isArray(b.seatPrices) ? b.seatPrices : []).map(Number).filter((x) => x >= 0).slice(0, 3) } : null,
      tiers: seated ? [] : tiers, marketplace: Boolean(b.marketplace), installments: Boolean(b.installments),
    },
  };
}

/** Sală din șablon: rândurile din față categoria 1, mijlocul 2, spatele 3. */
function createSeatmap(slug, ev) {
  const { rows, perRow, prices } = ev.seatTemplate;
  const p = prices.length ? prices : [150, 100, 70];
  const names = ['Față', 'Mijloc', 'Spate'];
  const colors = ['#ff2e88', '#7c5cff', '#22d3ee'];
  const categories = p.map((price, i) => ({ id: `cat-${i + 1}`, name: names[i] || `Categoria ${i + 1}`, price, color: colors[i] }));
  const seats = {};
  for (let r = 0; r < rows; r++) {
    const cat = categories[Math.min(categories.length - 1, Math.floor((r / rows) * categories.length))].id;
    for (let n = 1; n <= perRow; n++) seats[`${rowLabel('A', r)}${n}`] = { cat };
  }
  const width = Math.max(800, perRow * 26 + 200);
  const map = store.insert('seatmaps', {
    id: uid(), name: `${ev.title} — sală`, width, height: rows * 28 + 260,
    stage: { x: width / 2 - 200, y: 40, w: 400, h: 60, label: 'SCENA' }, categories,
    sections: [{ id: 'sala', name: 'Sala', kind: 'seated', x: Math.round((width - perRow * 26) / 2), y: 150, rotation: 0, rows, seatsPerRow: perRow, rowStart: 'A', defaultCategory: categories.at(-1).id, seats }],
    createdAt: new Date().toISOString(), tenant: ev.tenant,
  });
  store.insert('eventSeatmaps', { eventSlug: slug, seatmapId: map.id });
}

export function insertEvent(tenant, ev, publish) {
  let slug = slugify(`${ev.title}-${ev.start}`).slice(0, 60);
  while (store.find('orgEvents', (e) => e.slug === slug) || slug === '') slug = `${slug}-${Math.random().toString(36).slice(2, 5)}`;
  const doc = store.insert('orgEvents', { ...ev, slug, tenant: tenant.slug, status: publish ? 'published' : 'draft', createdAt: new Date().toISOString(), publishedAt: publish ? new Date().toISOString() : null });
  for (const t of doc.tiers) store.insert('inventory', { id: `${slug}:${t.id}`, capacity: t.capacity, sold: 0, held: 0 });
  if (doc.seated) createSeatmap(slug, doc);
  if (!tenant.eventSlugs.includes(slug)) tenant.eventSlugs.push(slug);
  store.touch();
  return doc;
}

export default function organizer(ctx) {
  const r = Router();
  const eventOf = (slug) => ctx.events.find((e) => e.slug === slug) || (() => {
    const d = store.find('orgEvents', (e) => e.slug === slug);
    return d ? toCatalogEvent(d) : null;
  })();

  function eventStats(slug) {
    const ev = eventOf(slug);
    const map = eventSeatmap(slug);
    let sold = 0;
    let capacity = 0;
    let tiers = [];
    if (map) {
      const seats = expandSeats(map).filter((s) => !s.blocked);
      const { taken } = seatStatus(slug, map);
      capacity = seats.length;
      sold = [...taken.values()].filter((s) => s === 'sold').length;
      tiers = map.categories.map((c) => ({ id: c.id, name: c.name, price: c.price, capacity: seats.filter((s) => s.categoryId === c.id).length, sold: seats.filter((s) => s.categoryId === c.id && taken.get(s.id) === 'sold').length }));
    } else if (ev) {
      tiers = ev.tiers.map((t) => {
        const inv = inventory(ev, t.id);
        return { id: t.id, name: t.name, price: t.price, capacity: inv.capacity, sold: inv.sold, available: availableOf(inv) };
      });
      sold = tiers.reduce((s, t) => s + t.sold, 0);
      capacity = tiers.reduce((s, t) => s + t.capacity, 0);
    }
    const rows = store.filter('ledger', (x) => x.eventSlug === slug);
    return { sold, capacity, tiers, revenue: r2(rows.reduce((s, x) => s + x.gross, 0)), net: r2(rows.reduce((s, x) => s + x.net, 0)) };
  }

  // ------------------------------------------------------------------ înscriere
  r.get('/org/slug-available', (req, res) => {
    const slug = str(req.query.slug, 30).toLowerCase();
    res.json({ slug, available: validSlug(slug) && !store.find('tenants', (t) => t.slug === slug), domain: `${slug}.${BASE_DOMAIN}` });
  });

  r.post('/org/onboard', requireUser, (req, res) => {
    const b = req.body || {};
    const o = b.org || {};
    const slug = str(o.slug, 30).toLowerCase();
    const errors = {};
    if (str(o.name, 60).length < 2) errors.orgName = 'Numele organizatorului';
    if (!validSlug(slug)) errors.slug = 'Subdomeniu invalid (litere mici, cifre, cratimă)';
    else if (store.find('tenants', (t) => t.slug === slug)) errors.slug = 'Subdomeniul e deja folosit';
    const { event, errors: evErrors } = parseEvent(b.event || {}, { palette: o.palette });
    Object.assign(errors, evErrors);
    const p = b.payout || {};
    const iban = p.iban ? validIban(p.iban) : '';
    if (p.iban && !iban) errors.iban = 'IBAN invalid (verifică cifrele de control)';
    if (p.cui && !CUI_RE.test(String(p.cui).replace(/\s+/g, ''))) errors.cui = 'CUI invalid';
    const inv = b.invoicing || {};
    if (inv.enabled && inv.mode !== 'mock' && !/^inc_[A-Za-z0-9_-]{8,}$/.test(String(inv.token || '').trim())) errors.token = 'Tokenul Încasăm începe cu „inc_”';
    if (Object.keys(errors).length) return fail(res, 422, 'Verifică pașii marcați.', errors);

    const palette = (Array.isArray(o.palette) ? o.palette : []).filter((c) => HEX.test(c)).slice(0, 3);
    const tenant = store.insert('tenants', { slug, name: str(o.name, 60), tagline: str(o.tagline, 120), eventSlugs: [], palette: palette.length === 3 ? palette : event.palette, customDomain: null, domainStatus: null, verifyToken: null, createdAt: new Date().toISOString(), selfService: true });
    store.insert('orgMembers', { id: uid(), tenant: slug, userId: req.user.id, email: req.user.email, role: 'owner', createdAt: new Date().toISOString() });
    const doc = insertEvent(tenant, { ...event, tenant: slug }, b.publish !== false);
    saveAccount(slug, { legalName: str(p.legalName, 120) || str(o.name, 60), cui: String(p.cui || '').replace(/\s+/g, '').toUpperCase(), iban: iban || '', email: str(p.email, 120) || req.user.email, verified: false });
    if (inv.enabled) saveConfig(slug, { enabled: true, url: inv.mode === 'mock' ? 'mock' : 'https://incasam.ro', token: String(inv.token || '').trim(), autoIssue: true, autoSpv: Boolean(inv.autoSpv), sendEmail: false, vatPayer: inv.vatPayer !== false, vatRates: { bilete: 21, extra: 21 }, excludeWalletTopup: true });
    res.status(201).json({ tenant: tenantView(tenant), event: { slug: doc.slug, status: doc.status }, shopUrl: `https://${slug}.${BASE_DOMAIN}`, localUrl: `/?tenant=${slug}` });
  });

  // ------------------------------------------------------------------ panou
  r.get('/org/me', requireUser, (req, res) => {
    res.json(myOrgs(req.user).map((m) => {
      const t = store.find('tenants', (x) => x.slug === m.tenant);
      return t ? { slug: t.slug, name: t.name, palette: t.palette, role: m.role, roleName: ROLES[m.role], subdomain: `${t.slug}.${BASE_DOMAIN}` } : null;
    }).filter(Boolean));
  });

  r.get('/org/:slug/dashboard', requireOrg('cashier'), (req, res) => {
    const t = req.tenant;
    const acc = account(t.slug);
    const events = t.eventSlugs.map((slug) => {
      const ev = eventOf(slug);
      const doc = store.find('orgEvents', (e) => e.slug === slug);
      if (!ev) return null;
      return { slug, title: ev.title, start: ev.start, end: ev.end, time: ev.time, city: ev.city, palette: ev.palette, status: doc?.status || 'published', own: Boolean(doc), series: doc?.seriesSlug || null, cancelled: Boolean(ev.cancelled), postponed: Boolean(ev.postponed), seated: Boolean(eventSeatmap(slug)), ...eventStats(slug) };
    }).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
    const b = balance(t.slug);
    res.json({
      tenant: tenantView(t),
      role: req.orgRole,
      events,
      payout: { verified: acc.verified, legalName: acc.legalName, cui: acc.cui, iban: maskIban(validIban(acc.iban)), bank: bankOf(validIban(acc.iban)), available: b.available, pending: b.pending, paidOut: b.paidOut },
      invoicing: (() => {
        const c = publicConfig(t.slug);
        return { enabled: c.enabled, mock: c.mock, tokenHint: c.tokenHint };
      })(),
      members: req.orgRole === 'cashier' ? [] : store.filter('orgMembers', (m) => m.tenant === t.slug).map((m) => ({ id: m.id, email: m.email, role: m.role, roleName: ROLES[m.role], joined: Boolean(m.userId) })),
      categories: ORG_CATEGORIES,
    });
  });

  // ------------------------------------------------------------------ evenimente
  r.post('/org/:slug/events', requireOrg('manager'), (req, res) => {
    const { event, errors } = parseEvent(req.body || {}, req.tenant);
    if (Object.keys(errors).length) return fail(res, 422, 'Verifică datele evenimentului.', errors);
    const doc = insertEvent(req.tenant, { ...event, tenant: req.tenant.slug }, req.body?.publish !== false);
    res.status(201).json({ slug: doc.slug, status: doc.status });
  });

  r.get('/org/:slug/events/:ev', requireOrg('cashier'), (req, res) => {
    if (!req.tenant.eventSlugs.includes(req.params.ev)) return fail(res, 404, 'Evenimentul nu aparține organizatorului.');
    const ev = eventOf(req.params.ev);
    const doc = store.find('orgEvents', (e) => e.slug === req.params.ev);
    if (!ev) return fail(res, 404, 'Evenimentul nu există.');
    const auctions = store.filter('upgradeAuctions', (a) => a.slug === ev.slug).reverse().map((a) => ({ ...a, bids: store.filter('upgradeBids', (b) => b.auctionId === a.id).sort((x, y) => y.amount - x.amount).map((b) => ({ amount: b.amount, status: b.status, at: b.at })) }));
    res.json({
      event: { ...ev, status: doc?.status || 'published', own: Boolean(doc), marketplace: doc ? doc.marketplace : true, installments: Boolean(doc ? doc.installments : ev.installments), description: doc?.description ?? ev.description, venueName: doc?.venueName, docTiers: doc?.tiers || null },
      stats: eventStats(ev.slug),
      upgrades: { config: upgradeConfig(ev.slug), stats: upgradeStats(ev.slug), auctions, seated: Boolean(eventSeatmap(ev.slug)) },
      cancellation: cancellationSummary(ev.slug),
      role: req.orgRole,
    });
  });

  r.put('/org/:slug/events/:ev', requireOrg('manager'), (req, res) => {
    const doc = store.find('orgEvents', (e) => e.slug === req.params.ev && e.tenant === req.tenant.slug);
    if (!doc) return fail(res, 404, 'Poți edita doar evenimentele create din portal.');
    const b = req.body || {};
    if (b.title !== undefined && str(b.title, 100).length >= 3) doc.title = str(b.title, 100);
    if (b.description !== undefined) doc.description = str(b.description, 2000);
    if (b.time !== undefined) doc.time = str(b.time, 20) || doc.time;
    if (b.marketplace !== undefined) doc.marketplace = Boolean(b.marketplace);
    if (b.installments !== undefined) doc.installments = Boolean(b.installments);
    if (b.status === 'published' || b.status === 'draft') {
      doc.status = b.status;
      if (b.status === 'published' && !doc.publishedAt) doc.publishedAt = new Date().toISOString();
    }
    if (Array.isArray(b.tiers) && !doc.seated) {
      for (const t of b.tiers) {
        const cur = doc.tiers.find((x) => x.id === t.id);
        const inv = store.find('inventory', (i) => i.id === `${doc.slug}:${t.id}`);
        if (cur) {
          if (Number(t.price) >= 0) cur.price = Math.round(Number(t.price) * 100) / 100;
          if (Number(t.capacity) > 0 && inv) {
            const cap = Math.max(inv.sold + inv.held, Math.floor(Number(t.capacity)));
            cur.capacity = cap;
            inv.capacity = cap;
          }
        } else if (str(t.name, 50) && Number(t.capacity) > 0) {
          const id = `${slugify(t.name).slice(0, 24) || 'bilet'}-${doc.tiers.length + 1}`;
          doc.tiers.push({ id, name: str(t.name, 50), price: Math.max(0, Number(t.price) || 0), capacity: Math.floor(Number(t.capacity)), perks: [] });
          store.insert('inventory', { id: `${doc.slug}:${id}`, capacity: Math.floor(Number(t.capacity)), sold: 0, held: 0 });
        }
      }
    }
    store.touch();
    res.json({ ok: true, status: doc.status });
  });

  // ------------------------------------------------------------------ încasări, facturare, echipă
  r.put('/org/:slug/payout-account', requireOrg('owner'), (req, res) => {
    const b = req.body || {};
    const cur = account(req.tenant.slug);
    const cui = str(b.cui, 14).replace(/\s+/g, '').toUpperCase();
    const iban = b.iban ? validIban(b.iban) : '';
    if (cui && !CUI_RE.test(cui)) return fail(res, 422, 'CUI invalid', { cui: 'CUI invalid' });
    if (b.iban && !iban) return fail(res, 422, 'IBAN invalid (verifică cifrele de control)', { iban: 'IBAN invalid' });
    // schimbarea firmei sau a IBAN-ului cere o nouă verificare din partea platformei (protecție la fraudă)
    const changed = (iban || '') !== (cur.iban || '') || cui !== (cur.cui || '');
    const acc = saveAccount(req.tenant.slug, { legalName: str(b.legalName, 120), cui, iban: iban || '', email: str(b.email, 120), ...(changed ? { verified: false } : {}) });
    res.json({ verified: acc.verified, iban: maskIban(validIban(acc.iban)), bank: bankOf(validIban(acc.iban)), reverify: changed && cur.verified });
  });

  r.put('/org/:slug/invoicing', requireOrg('owner'), (req, res) => {
    const b = req.body || {};
    if (b.enabled && b.mode !== 'mock' && b.token && !/^inc_[A-Za-z0-9_-]{8,}$/.test(String(b.token).trim())) return fail(res, 422, 'Tokenul Încasăm începe cu „inc_”.', { token: 'Token invalid' });
    const c = saveConfig(req.tenant.slug, { enabled: Boolean(b.enabled), url: b.mode === 'mock' ? 'mock' : 'https://incasam.ro', token: b.token ? String(b.token).trim() : undefined, autoIssue: true, autoSpv: Boolean(b.autoSpv), vatPayer: b.vatPayer !== false });
    res.json({ enabled: c.enabled, mock: c.mock, tokenHint: c.tokenHint });
  });

  r.post('/org/:slug/members', requireOrg('owner'), (req, res) => {
    const email = str(req.body?.email, 120).toLowerCase();
    const role = ROLES[req.body?.role] && req.body.role !== 'owner' ? req.body.role : 'cashier';
    if (!EMAIL_RE.test(email)) return fail(res, 422, 'Email invalid.', { email: 'Email invalid' });
    if (store.find('orgMembers', (m) => m.tenant === req.tenant.slug && m.email === email)) return fail(res, 409, 'Persoana face deja parte din echipă.');
    const u = store.find('users', (x) => x.email === email);
    const m = store.insert('orgMembers', { id: uid(), tenant: req.tenant.slug, userId: u?.id || null, email, role, invitedBy: req.user?.id || null, createdAt: new Date().toISOString() });
    store.insert('notifications', { id: uid(), userId: u?.id || null, email, title: `Ai fost adăugat în echipa ${req.tenant.name}`, body: `Rol: ${ROLES[role]}. Intră în portalul organizatorului.`, link: '/organizator', read: false, at: new Date().toISOString() });
    res.status(201).json({ id: m.id, email, role, roleName: ROLES[role], joined: Boolean(u) });
  });
  r.delete('/org/:slug/members/:id', requireOrg('owner'), (req, res) => {
    const m = store.find('orgMembers', (x) => x.id === req.params.id && x.tenant === req.tenant.slug);
    if (!m) return fail(res, 404, 'Membrul nu există.');
    if (m.role === 'owner') return fail(res, 409, 'Proprietarul nu poate fi eliminat.');
    store.remove('orgMembers', (x) => x.id === m.id);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ upgrade-uri
  const ownEvent = (req, res) => {
    if (!req.tenant.eventSlugs.includes(req.params.ev)) {
      fail(res, 404, 'Evenimentul nu aparține organizatorului.');
      return null;
    }
    const ev = eventOf(req.params.ev);
    if (!ev) fail(res, 404, 'Evenimentul nu există.');
    return ev;
  };

  r.put('/org/:slug/events/:ev/upgrades', requireOrg('manager'), (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    const b = req.body || {};
    const ids = new Set(ev.tiers.map((t) => t.id));
    const paths = (Array.isArray(b.paths) ? b.paths : []).filter((p) => ids.has(p.from) && ids.has(p.to) && p.from !== p.to).map((p) => ({ from: p.from, to: p.to, fee: Math.max(0, Math.min(1000, Number(p.fee) || 0)) }));
    res.json(saveUpgradeConfig(ev.slug, { enabled: Boolean(b.enabled), paths, seatUpgrades: Boolean(b.seatUpgrades), seatFee: Math.max(0, Math.min(1000, Number(b.seatFee) || 0)) }));
  });

  r.post('/org/:slug/events/:ev/auctions', requireOrg('manager'), (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    try {
      res.status(201).json(createAuction({ ev, toTier: req.body?.toTier, slots: req.body?.slots, minBid: req.body?.minBid, endsAt: req.body?.endsAt }));
    } catch (e) {
      if (e instanceof UpgradeError) return fail(res, 422, e.message);
      throw e;
    }
  });
  r.post('/org/:slug/events/:ev/auctions/:id/close', requireOrg('manager'), (req, res) => {
    const a = store.find('upgradeAuctions', (x) => x.id === req.params.id && x.slug === req.params.ev);
    if (!a || !req.tenant.eventSlugs.includes(a.slug)) return fail(res, 404, 'Licitația nu există.');
    res.json(settleAuction(a));
  });

  // ------------------------------------------------------------------ anulare / amânare
  r.post('/org/:slug/events/:ev/cancel', requireOrg('owner'), async (req, res) => {
    const ev = ownEvent(req, res);
    if (!ev) return;
    const b = req.body || {};
    try {
      const { status, cases, auto } = startCancellation({
        event: ev, type: b.type, newStart: b.newStart, newTime: b.newTime, voucher: Boolean(b.voucher), voucherBonus: b.voucherBonus, windowDays: b.windowDays, message: b.message,
        tenant: req.tenant.slug, by: req.user?.id || 'admin',
      });
      if (auto) await processAll(status.id, 'organizer');
      await announce(status, cases);
      res.status(201).json(cancellationSummary(ev.slug));
    } catch (e) {
      if (e instanceof CancelError) return fail(res, 422, e.message);
      throw e;
    }
  });

  return r;
}
