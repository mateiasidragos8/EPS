// Portalul organizatorului, partea a doua: faze de preț programate, marketing pe audiența proprie,
// raportul final de decont pe eveniment, exportul contabil (CSV) și fidelizarea cumpărătorilor.
// (Coada virtuală, hărțile de locuri și acreditările își au rutele de organizator în fișierele lor.)
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { readUser } from '../lib/auth.js';
import { requireOrg } from '../lib/organizers.js';
import { resolveTenant, tenantView } from '../lib/tenants.js';
import { phasesConfig, savePhases, parsePhases, activePhase } from '../lib/pricephases.js';
import { RULES, audience, evaluateSegment, render, queueMessage, pixelsConfig, savePixels } from '../lib/marketing.js';
import { normCode } from '../lib/promo.js';
import { account as payAccount, balance, maskIban, bankOf } from '../lib/payouts.js';
import { buildSettlement, vatCfg, lineSlug, CHANNEL, METHOD, TICKET_TYPES } from '../lib/settlement.js';
import { account as loyaltyAccount, recommendations, LEVELS, POINT_VALUE, MAX_SHARE, CHECKIN_BONUS } from '../lib/loyalty.js';

const r2 = (n) => Math.round(n * 100) / 100;
const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');

export default function orgplus(ctx) {
  const r = Router();
  const MANAGER = requireOrg('manager');

  const ownSlug = (req, res) => {
    if (!req.tenant.eventSlugs.includes(req.params.ev)) {
      fail(res, 404, 'Evenimentul nu aparține organizatorului.');
      return null;
    }
    return req.params.ev;
  };
  // evenimentul din portal (și ca ciornă), cu categoriile lui de bilete
  const orgEvent = (slug) => store.find('orgEvents', (e) => e.slug === slug) || ctx.events.find((e) => e.slug === slug) || null;

  // ------------------------------------------------------------------ faze de preț
  r.get('/org/:slug/events/:ev/phases', MANAGER, (req, res) => {
    const slug = ownSlug(req, res);
    if (!slug) return;
    const ev = orgEvent(slug);
    const cfg = phasesConfig(slug);
    res.json({
      tiers: (ev?.tiers || []).map((t) => {
        const sold = store.find('inventory', (i) => i.id === `${slug}:${t.id}`)?.sold || 0;
        const phases = cfg[t.id] || [];
        return { id: t.id, name: t.name, basePrice: t.price, sold, phases, active: activePhase(phases, sold) };
      }),
    });
  });
  r.put('/org/:slug/events/:ev/phases', MANAGER, (req, res) => {
    const slug = ownSlug(req, res);
    if (!slug) return;
    const ev = orgEvent(slug);
    const ids = (ev?.tiers || []).map((t) => t.id);
    const tiers = parsePhases(req.body?.tiers, ids);
    // ordinea contează: datele de final trebuie să crească de la o fază la alta
    for (const [id, list] of Object.entries(tiers)) {
      const dates = list.slice(0, -1).map((p) => p.until).filter(Boolean);
      if (dates.some((d, i) => i && d < dates[i - 1])) return fail(res, 422, 'Datele de final ale fazelor trebuie să fie în ordine cronologică.', { tier: id });
      if (list.slice(0, -1).some((p) => !p.until && !p.untilSold)) return fail(res, 422, 'Fiecare fază (în afară de ultima) are nevoie de o dată de final sau de un număr de bilete.', { tier: id });
    }
    savePhases(slug, tiers);
    res.json({ ok: true, tiers });
  });

  // ------------------------------------------------------------------ marketing pe audiența proprie
  // Doar cumpărătorii care au dat acordul pe o comandă la evenimentele organizatorului (newsletterul NIBIRU nu contează).
  const scopeOf = (req) => ({ slugs: req.tenant.eventSlugs });
  const orgRules = Object.fromEntries(Object.entries(RULES).filter(([k]) => k !== 'newsletter'));
  const cleanRules = (rules) => (Array.isArray(rules) ? rules : []).filter((x) => orgRules[x?.type]).map((x) => ({ type: x.type, value: x.value ?? null }));
  const campaignStats = (c) => {
    const msgs = store.filter('mktMessages', (m) => m.campaignId === c.id);
    const orders = store.filter('orders', (o) => o.status === 'paid' && o.attribution?.campaign === c.id);
    return { recipients: msgs.length, sent: msgs.filter((m) => ['simulated', 'sent'].includes(m.status)).length, conversions: orders.length, revenue: r2(orders.reduce((s, o) => s + o.total, 0)) };
  };
  // linkul din mesaj duce în magazinul organizatorului (domeniul lui sau subdomeniul; local: ?tenant=)
  const storeLink = (tenant, path) => {
    const prod = process.env.NODE_ENV === 'production';
    const origin = prod ? `https://${tenantView(tenant).primaryDomain}` : APP_URL;
    const u = new URL(/^https?:/.test(path) ? path : `${origin}${path.startsWith('/') ? '' : '/'}${path}`);
    if (!prod) u.searchParams.set('tenant', tenant.slug);
    return u;
  };
  async function sendCampaign(tenant, c) {
    const { reachable } = evaluateSegment(c.rules, { slugs: tenant.eventSlugs });
    const u = storeLink(tenant, c.linkPath);
    u.searchParams.set('utm_source', tenant.slug);
    u.searchParams.set('utm_medium', c.channel);
    u.searchParams.set('utm_campaign', c.id);
    const link = u.toString();
    for (const p of reachable) {
      await queueMessage({ campaignId: c.id, channel: c.channel, to: p.email, name: p.name, subject: c.subject ? render(c.subject, p, { code: c.promoCode }) : null, body: render(c.body, p, { code: c.promoCode, link }), link });
    }
    c.sentAt = new Date().toISOString();
    store.touch();
  }

  r.get('/org/:slug/marketing/meta', MANAGER, (req, res) => {
    res.json({
      rules: orgRules,
      events: req.tenant.eventSlugs.map((s) => orgEvent(s)).filter(Boolean).map((e) => ({ slug: e.slug, title: e.title })),
      categories: [['event', 'Bilete eveniment'], ['seats', 'Locuri numerotate'], ['addon', 'Extra']],
    });
  });
  r.get('/org/:slug/audience', MANAGER, (req, res) => {
    const list = audience(scopeOf(req));
    res.json({
      total: list.length,
      consented: list.filter((p) => p.consent && !p.unsubscribed).length,
      unsubscribed: list.filter((p) => p.unsubscribed).length,
      abandoned: list.filter((p) => p.abandoned).length,
      top: list.sort((a, b) => b.spent - a.spent).slice(0, 15).map((p) => ({ email: p.email, name: p.name, city: p.city, orders: p.orders, spent: r2(p.spent), consent: p.consent && !p.unsubscribed })),
    });
  });
  r.post('/org/:slug/segments/preview', MANAGER, (req, res) => {
    const { all, reachable } = evaluateSegment(cleanRules(req.body?.rules), scopeOf(req));
    res.json({ matching: all.length, reachable: reachable.length, sample: reachable.slice(0, 5).map((p) => ({ name: p.name, email: p.email.replace(/^(.{2}).*(@.*)$/, '$1•••$2'), city: p.city, spent: r2(p.spent) })) });
  });
  r.get('/org/:slug/segments', MANAGER, (req, res) => {
    res.json(store.filter('segments', (s) => s.tenant === req.tenant.slug).map((s) => ({ ...s, size: evaluateSegment(s.rules, scopeOf(req)).reachable.length })));
  });
  r.post('/org/:slug/segments', MANAGER, (req, res) => {
    const name = str(req.body?.name, 60);
    if (!name) return fail(res, 422, 'Dă un nume segmentului.', { name: 'Obligatoriu' });
    res.status(201).json(store.insert('segments', { id: uid(), tenant: req.tenant.slug, name, rules: cleanRules(req.body?.rules), createdAt: new Date().toISOString() }));
  });
  r.get('/org/:slug/campaigns', MANAGER, (req, res) => {
    res.json(store.filter('mktCampaigns', (c) => c.tenant === req.tenant.slug).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => ({ ...c, stats: campaignStats(c) })));
  });
  r.post('/org/:slug/campaigns', MANAGER, async (req, res) => {
    const b = req.body || {};
    const channel = ['email', 'sms', 'whatsapp'].includes(b.channel) ? b.channel : 'email';
    const name = str(b.name, 80);
    const body = str(b.body, channel === 'sms' ? 300 : 3000);
    if (!name || !body) return fail(res, 422, 'Completează numele și mesajul.');
    if (channel === 'email' && !str(b.subject, 150)) return fail(res, 422, 'Emailul are nevoie de subiect.', { subject: 'Obligatoriu' });
    const segment = b.segmentId ? store.find('segments', (s) => s.id === b.segmentId && s.tenant === req.tenant.slug) : null;
    const rules = segment ? segment.rules : cleanRules(b.rules);
    // doar codurile organizatorului
    const promo = b.promoCode ? store.find('promoCodes', (p) => p.code === normCode(b.promoCode) && p.active && p.tenant === req.tenant.slug) : null;
    if (b.promoCode && !promo) return fail(res, 422, 'Codul promoțional nu există sau nu e al tău.', { promoCode: 'Cod invalid' });
    const c = store.insert('mktCampaigns', { id: uid(), tenant: req.tenant.slug, name, channel, subject: str(b.subject, 150) || null, body, linkPath: str(b.linkPath, 200) || '/', segmentId: segment?.id || null, segmentName: segment?.name || 'Toți cei cu acord', rules, promoCode: promo?.code || null, status: b.draft ? 'ciornă' : 'trimisă', source: b.source === 'ai' ? 'ai' : 'portal', createdAt: new Date().toISOString() });
    if (!b.draft) await sendCampaign(req.tenant, c);
    store.touch();
    res.status(201).json({ ...c, stats: campaignStats(c) });
  });
  // o ciornă (de ex. pregătită de asistentul AI prin MCP) pleacă doar când o trimite un om din portal
  r.post('/org/:slug/campaigns/:id/send', MANAGER, async (req, res) => {
    const c = store.find('mktCampaigns', (x) => x.id === req.params.id && x.tenant === req.tenant.slug);
    if (!c) return fail(res, 404, 'Campania nu există.');
    if (c.status !== 'ciornă') return fail(res, 409, 'Campania a fost deja trimisă.');
    c.status = 'trimisă';
    c.sentBy = req.user?.email || null;
    await sendCampaign(req.tenant, c);
    res.json({ ...c, stats: campaignStats(c) });
  });
  r.get('/org/:slug/campaigns/:id/messages', MANAGER, (req, res) => {
    const c = store.find('mktCampaigns', (x) => x.id === req.params.id && x.tenant === req.tenant.slug);
    if (!c) return fail(res, 404, 'Campania nu există.');
    res.json(store.filter('mktMessages', (m) => m.campaignId === c.id).slice(-50).reverse().map(({ body, ...m }) => ({ ...m, preview: body.slice(0, 220) })));
  });
  r.get('/org/:slug/pixels', MANAGER, (req, res) => {
    const { metaCapiToken, ...rest } = pixelsConfig(req.tenant.slug);
    res.json({ ...rest, hasCapiToken: Boolean(metaCapiToken) });
  });
  r.put('/org/:slug/pixels', requireOrg('owner'), (req, res) => {
    const b = req.body || {};
    const clean = (v, re) => (v && re.test(String(v).trim()) ? String(v).trim() : '');
    savePixels({ metaPixelId: clean(b.metaPixelId, /^\d{6,20}$/), tiktokPixelId: clean(b.tiktokPixelId, /^[A-Z0-9]{10,30}$/i), ga4Id: clean(b.ga4Id, /^G-[A-Z0-9]{4,20}$/i), metaCapiToken: str(b.metaCapiToken, 400) || undefined, metaApiVersion: clean(b.metaApiVersion, /^v\d{2}\.\d$/) || 'v21.0' }, req.tenant.slug);
    const { metaCapiToken, ...rest } = pixelsConfig(req.tenant.slug);
    res.json({ ...rest, hasCapiToken: Boolean(metaCapiToken) });
  });

  // ------------------------------------------------------------------ raport final de decont (lib/settlement.js)
  const settlement = (req, slug) => buildSettlement(req.tenant, slug, orgEvent);

  r.get('/org/:slug/events/:ev/settlement', MANAGER, (req, res) => {
    const slug = ownSlug(req, res);
    if (slug) res.json(settlement(req, slug));
  });
  r.get('/org/:slug/reports', MANAGER, (req, res) => {
    // lista evenimentelor cu un rezumat scurt, pentru alegerea raportului
    const bal = balance(req.tenant.slug);
    res.json({
      events: req.tenant.eventSlugs.map((s) => orgEvent(s)).filter(Boolean).map((e) => {
        const b = bal.events.find((x) => x.eventSlug === e.slug);
        return { slug: e.slug, title: e.title, start: e.start, end: e.end || e.start, status: e.status || 'published', gross: b?.gross || 0, net: b?.net || 0, tickets: b?.tickets || 0 };
      }).sort((a, b) => b.start.localeCompare(a.start)),
      balance: { gross: bal.gross, net: bal.net, available: bal.available, paidOut: bal.paidOut, pending: bal.pending },
    });
  });

  // ------------------------------------------------------------------ export contabil (CSV)
  // „excel-ro”: separator „;”, zecimale cu virgulă, UTF-8 cu BOM — se deschide direct în Excel cu setări românești
  // și se importă în Saga / SmartBill / WinMentor ca „import din Excel/CSV”. Declarația SAF-T (D406) o generează
  // programul de contabilitate din aceste înregistrări; nu o produce platforma.
  r.get('/org/:slug/accounting.csv', MANAGER, (req, res) => {
    const kind = req.query.kind === 'payouts' ? 'payouts' : 'sales';
    const ro = req.query.format === 'excel-ro';
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : '0000-00-00';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : '9999-12-31';
    const inRange = (iso) => {
      const d = String(iso || '').slice(0, 10);
      return d >= from && d <= to;
    };
    const sep = ro ? ';' : ',';
    const num = (n) => (ro ? r2(n).toFixed(2).replace('.', ',') : r2(n).toFixed(2));
    const esc = (v) => (typeof v === 'number' ? num(v) : /[",;\n\r]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
    const slugs = new Set(req.tenant.eventSlugs);
    const vat = vatCfg(req.tenant.slug);
    let head;
    const rows = [];
    if (kind === 'sales') {
      head = ['Data', 'Tip', 'Comanda', 'Factura', 'Client', 'Email', 'CUI client', 'Eveniment', 'Categorie', 'Cantitate', 'Valoare cu TVA', 'Cota TVA', 'Baza', 'TVA', 'Reducere', 'Metoda de plata', 'Incasat de', 'Canal'];
      for (const o of store.filter('orders', (x) => x.status === 'paid' && !['loadtest', 'seed'].includes(x.source) && inRange(x.paidAt))) {
        const disc = new Map((o.discount?.perLine || []).map((d) => [d.line, d.amount]));
        o.lines.forEach((l, i) => {
          if (!slugs.has(lineSlug(l))) return;
          const net = r2(l.total - (disc.get(i) || 0));
          const rate = TICKET_TYPES.has(l.type) ? vat.ticketRate : vat.extraRate;
          const base = r2(net / (1 + rate / 100));
          const name = o.billing?.company || `${o.customer?.firstName || ''} ${o.customer?.lastName || ''}`.trim();
          rows.push([o.paidAt.slice(0, 10), 'Vânzare', o.number, o.invoice?.number || '', name, o.customer?.email?.endsWith('.nibiru.local') ? '' : o.customer?.email || '', o.billing?.cui || '', l.title, l.tierName || '', l.qty || l.persons || 1, net, rate, base, r2(net - base), disc.get(i) || 0, METHOD[o.paymentMethod] || o.paymentMethod || '', ['cash', 'terminal'].includes(o.paymentMethod) ? 'Organizator' : 'NIBIRU', CHANNEL[o.source] || o.source || '']);
        });
      }
      for (const x of store.filter('ledger', (y) => y.type === 'refund' && y.payee === req.tenant.slug && inRange(y.paidAt))) {
        const o = store.find('orders', (y) => y.id === x.orderId);
        const base = r2(x.gross / (1 + vat.ticketRate / 100));
        rows.push([x.paidAt.slice(0, 10), 'Rambursare', x.orderNumber, o?.invoice?.number ? `storno ${o.invoice.number}` : '', `${o?.customer?.firstName || ''} ${o?.customer?.lastName || ''}`.trim(), '', '', x.eventTitle, '', '', x.gross, vat.ticketRate, base, r2(x.gross - base), 0, METHOD[o?.paymentMethod] || '', x.collected === 'organizer' ? 'Organizator' : 'NIBIRU', '']);
      }
      rows.sort((a, b) => a[0].localeCompare(b[0]));
    } else {
      head = ['Data', 'Numar decont', 'Stare', 'Suma virata', 'Comision NIBIRU', 'Factura comision', 'Beneficiar', 'CUI', 'IBAN', 'Banca', 'Evenimente'];
      for (const p of store.filter('payouts', (x) => x.payee === req.tenant.slug && inRange(x.createdAt))) {
        rows.push([p.createdAt.slice(0, 10), p.number, { paid: 'Plătit', processing: 'În curs', failed: 'Eșuat' }[p.status] || p.status, p.amount, p.feeTotal || 0, p.feeInvoice?.number || '', p.holder || '', p.cui || '', maskIban(p.iban), p.bank || '', (p.lines || []).map((l) => l.title).join(' | ')]);
      }
    }
    const csv = [head, ...rows].map((row) => row.map(esc).join(sep)).join('\r\n');
    res.type('text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="${req.tenant.slug}-${kind === 'sales' ? 'vanzari' : 'deconturi'}-${from === '0000-00-00' ? 'toate' : from}${to === '9999-12-31' ? '' : `_${to}`}.csv"`).send(`﻿${csv}`);
  });

  // ------------------------------------------------------------------ fidelizare (cumpărători)
  r.get('/loyalty/program', (_req, res) => res.json({ levels: LEVELS, pointValue: POINT_VALUE, maxShare: MAX_SHARE, checkinBonus: CHECKIN_BONUS }));
  r.get('/me/loyalty', (req, res) => {
    const u = readUser(req);
    if (!u) return fail(res, 401, 'Intră în cont.');
    const a = loyaltyAccount(u.email);
    const orgs = new Set(store.filter('orders', (o) => o.status === 'paid' && o.customer?.email === u.email).flatMap((o) => o.lines.map((l) => ctx.events.find((e) => e.slug === lineSlug(l))?.org || 'nibiru')));
    res.json({ ...a, organizers: orgs.size, program: { pointValue: POINT_VALUE, maxShare: MAX_SHARE, checkinBonus: CHECKIN_BONUS, levels: LEVELS } });
  });
  r.get('/me/recommendations', (req, res) => {
    const u = readUser(req);
    const t = resolveTenant(req);
    // în magazinul unui organizator recomandăm doar evenimentele lui
    const pool = t ? ctx.events.filter((e) => t.eventSlugs.includes(e.slug)) : ctx.events;
    const limit = Math.max(1, Math.min(12, Number(req.query.limit) || 6));
    res.json(recommendations(pool, u?.email || null, limit).map(({ x, reason }) => ({ ...ctx.summary(x), reason })));
  });

  return r;
}
