import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, validate, str } from '../lib/http.js';
import { readUser, requireUser, requireAdmin, DEMO_MODE } from '../lib/auth.js';
import { priceCart } from '../lib/pricing.js';
import { createPendingOrder, fulfil } from '../lib/orders.js';
import { ownerView } from '../lib/tickets.js';
import { offersFor } from '../lib/upgrades.js';
import { redeemable, holdPoints } from '../lib/loyalty.js';
import { companionState } from '../lib/access.js';

const EXPRESS = { 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay' };
/** Folosirea punctelor de fidelitate pe un quote (doar cont autentificat, nu și la plata în rate). */
function applyPoints(quote, user, use, installments) {
  if (!use || !user || installments) return quote;
  const r = redeemable(user.email, quote.total);
  if (r.points > 0) {
    quote.total = Math.round((quote.total - r.value) * 100) / 100;
    quote.points = { points: r.points, value: r.value };
  }
  return quote;
}
import { resolveTenant } from '../lib/tenants.js';

export default function orders(ctx) {
  const r = Router();

  r.post('/cart/quote', (req, res, next) => {
    try {
      const user = readUser(req);
      const { holds, seatHolds, ...quote } = applyPoints(priceCart(req.body?.items, { ...ctx, events: ctx.events, promoCode: str(req.body?.promoCode, 40) || null }), user, req.body?.usePoints, req.body?.installments);
      if (user) quote.loyalty = redeemable(user.email, quote.total + (quote.points?.value || 0));
      res.json(quote);
    } catch (e) {
      next(e);
    }
  });

  const CUI_RE = /^(RO)?\d{2,10}$/i;
  const cleanAttribution = (a) => {
    if (!a || typeof a !== 'object') return null;
    const out = {};
    for (const k of ['source', 'medium', 'campaign', 'content', 'term', 'landing', 'referrer', 'visitor']) if (a[k]) out[k] = str(String(a[k]), 200);
    return Object.keys(out).length ? out : null;
  };

  r.post('/orders', (req, res, next) => {
    try {
      const b = req.body || {};
      const c = b.customer || {};
      const express = EXPRESS[b.express] ? b.express : null;
      const fields = validate(c, express
        ? { email: { required: true, email: true }, firstName: { required: true, min: 2 }, lastName: { required: true, min: 2 } }
        : {
            email: { required: true, email: true },
            firstName: { required: true, min: 2 },
            lastName: { required: true, min: 2 },
            phone: { required: true, min: 6, msg: 'Număr de telefon invalid' },
            country: { required: true },
            city: { required: true, min: 2 },
            county: { required: true, min: 2 },
          });
      const consents = b.consents || {};
      const cf = {};
      if (!consents.terms) cf.terms = 'Trebuie să accepți Regulamentul și Politica de confidențialitate';
      if (!consents.operator) cf.operator = 'Trebuie să accepți termenii operatorului de ticketing';
      if (!consents.nonRefundable) cf.nonRefundable = 'Confirmă că ai luat la cunoștință politica de returnare';
      const billing = b.billing?.type === 'company' ? { type: 'company', cif: str(b.billing.cif, 14).replace(/\s+/g, '').toUpperCase() } : { type: 'person' };
      if (billing.type === 'company' && !CUI_RE.test(billing.cif)) cf.cif = 'CUI invalid (ex. RO12345678 sau 12345678)';
      if (fields || Object.keys(cf).length) return fail(res, 422, 'Verifică câmpurile marcate.', { ...fields, ...cf });

      const user = readUser(req);
      const quote = applyPoints(priceCart(b.items, { ...ctx, events: ctx.events, promoCode: str(b.promoCode, 40) || null, email: str(c.email, 160).toLowerCase() }), user, b.usePoints, b.installments);
      if (express) quote.express = express;
      const order = createPendingOrder({
        quote,
        user,
        consents,
        installments: b.installments,
        ref: str(b.ref, 40) || null,
        billing,
        attribution: cleanAttribution(b.attribution),
        tenant: resolveTenant(req)?.slug,
        customer: {
          email: str(c.email, 160).toLowerCase(),
          firstName: str(c.firstName, 60),
          lastName: str(c.lastName, 60),
          phone: `${str(c.dial, 8)} ${str(c.phone, 30)}`.trim(),
          country: str(c.country, 60) || 'România',
          city: str(c.city, 80),
          county: str(c.county, 80),
        },
      });
      if (order.points) holdPoints(order, user.email, order.points.points);
      res.status(201).json(order);
    } catch (e) {
      next(e);
    }
  });

  const withTickets = (o) => ({ ...o, tickets: (o.ticketIds || []).map((id) => store.find('tickets', (t) => t.id === id)).filter(Boolean).map((t) => ownerView(t)) });

  r.get('/orders/:id', (req, res) => {
    const order = store.find('orders', (o) => o.id === req.params.id);
    if (!order) return fail(res, 404, 'Comanda nu a fost găsită.');
    res.json(withTickets(order));
  });

  // Plată simulată. În producție: redirect către procesator (ex. BT iPay) și confirmare prin callback.
  r.post('/orders/:id/pay', (req, res) => {
    const order = store.find('orders', (o) => o.id === req.params.id);
    if (!order) return fail(res, 404, 'Comanda nu a fost găsită.');
    if (order.status === 'paid') return res.json(withTickets(order));
    if (order.status === 'expired' || new Date(order.expiresAt) < new Date()) return fail(res, 410, 'Rezervarea a expirat. Reia comanda.');
    // metoda: card (redirect la procesator) sau portofel (Apple Pay / Google Pay, token de la procesator)
    const method = EXPRESS[req.body?.method] ? req.body.method : order.express || 'card-demo';
    res.json(withTickets(fulfil(order, { paymentMethod: method })));
  });

  r.get('/me/orders', requireUser, (req, res) => {
    const list = store
      .filter('orders', (o) => o.status === 'paid' && (o.userId === req.user.id || o.customer.email === req.user.email))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(list.map(withTickets));
  });

  /** Biletele utilizatorului. `?demo=1` afișează QR-ul înainte de fereastra de 48h (doar în mediul demo). */
  r.get('/me/tickets', requireUser, (req, res) => {
    const demo = req.query.demo === '1';
    const list = store
      .filter('tickets', (t) => (t.ownerUserId === req.user.id || t.ownerEmail === req.user.email) && !['resold', 'upgraded', 'exchanged'].includes(t.status))
      .sort((a, b) => String(a.start).localeCompare(String(b.start)));
    res.json({
      demoAvailable: DEMO_MODE,
      tickets: list.map((t) => {
        const o = t.status === 'valid' && t.kind === 'event' ? offersFor(t) : null;
        const doc = t.kind === 'event' && !t.seatId && t.status === 'valid' ? store.find('orgEvents', (e) => e.slug === t.eventSlug && e.seriesSlug) : null;
        return { ...ownerView(t, { demo }), upgradable: Boolean(o && (o.tiers.length || o.seats.length || o.auctions.length)), exchangeable: Boolean(doc && !t.companionOf && !t.scans?.length), companion: companionState(t), companionOf: t.companionOf || null };
      }),
    });
  });

  // Scanarea la porți (bilete + acreditări, pe zone) e în routes/accreditations.js

  // Wallet nativ: necesită certificatele / contul de emitent. Biletul funcționează oricum offline în aplicație (PWA).
  r.get('/tickets/:id/wallet/:provider', requireUser, (req, res) => {
    const configured = req.params.provider === 'apple' ? process.env.APPLE_PASS_TYPE_ID && process.env.APPLE_PASS_CERT : process.env.GOOGLE_WALLET_ISSUER_ID && process.env.GOOGLE_SA_KEY;
    if (!configured) {
      return fail(res, 501, req.params.provider === 'apple'
        ? 'Apple Wallet necesită un Pass Type ID și certificatul de semnare (APPLE_PASS_TYPE_ID, APPLE_PASS_CERT). Până atunci, biletul e salvat offline în aplicație.'
        : 'Google Wallet necesită un cont de emitent și o cheie de service account (GOOGLE_WALLET_ISSUER_ID, GOOGLE_SA_KEY). Până atunci, biletul e salvat offline în aplicație.');
    }
    return fail(res, 501, 'Integrarea Wallet este configurată, dar generarea pass-ului nu este încă implementată.');
  });

  return r;
}
