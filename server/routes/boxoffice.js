// Casa de bilete pe telefon: vânzare la intrare cu Tap to Pay (card pe telefon), numerar sau terminalul
// organizatorului, sincronizată cu stocul online (același coș, aceeași rezervare atomică). Biletul se tipărește
// (QR static, valabil o singură intrare) sau pleacă pe SMS / email ca link cu QR dinamic. Tura de casă are
// fond de numerar la deschidere și raport la închidere (vânzări pe metode, numerar așteptat vs. numărat).
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid, EMAIL_RE } from '../lib/http.js';
import { requireOrg } from '../lib/organizers.js';
import { priceCart } from '../lib/pricing.js';
import { createPaidOrder } from '../lib/orders.js';
import { printPayload, publicToken } from '../lib/tickets.js';
import { eventSeatmap, expandSeats, seatStatus, bestSeats } from '../lib/seatmaps.js';
import { queueMessage } from '../lib/marketing.js';

const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const r2 = (n) => Math.round(n * 100) / 100;
const METHODS = { tap: 'Tap to Pay', cash: 'Numerar', terminal: 'Terminal POS' };

/** Locuri pentru casă: întâi un bloc alăturat în categorie, altfel cele mai bune locuri libere din categorie. */
function pickSeats(slug, map, categoryId, count) {
  const cat = map.categories.find((c) => c.id === categoryId);
  if (!cat) return null;
  const block = bestSeats(slug, map, count, { maxPrice: cat.price }).filter((s) => s.categoryId === categoryId);
  if (block.length === count) return block;
  const { taken } = seatStatus(slug, map);
  const free = expandSeats(map).filter((s) => s.categoryId === categoryId && !s.blocked && !taken.has(s.id)).sort((a, b) => a.rowIndex - b.rowIndex || a.n - b.n);
  return free.length >= count ? free.slice(0, count) : null;
}

function shiftReport(shift) {
  const orders = store.filter('orders', (o) => o.boxShiftId === shift.id && o.status === 'paid');
  const by = Object.fromEntries(Object.keys(METHODS).map((k) => [k, { count: 0, total: 0, tickets: 0 }]));
  for (const o of orders) {
    const m = by[o.paymentMethod] || (by[o.paymentMethod] = { count: 0, total: 0, tickets: 0 });
    m.count++;
    m.total = r2(m.total + o.total);
    m.tickets += o.ticketIds?.length || 0;
  }
  const expectedCash = r2(shift.float + by.cash.total);
  return {
    ...shift,
    sales: orders.length,
    tickets: orders.reduce((s, o) => s + (o.ticketIds?.length || 0), 0),
    total: r2(orders.reduce((s, o) => s + o.total, 0)),
    byMethod: Object.entries(by).map(([k, v]) => ({ method: k, label: METHODS[k] || k, ...v })),
    expectedCash,
    difference: shift.countedCash !== undefined && shift.countedCash !== null ? r2(shift.countedCash - expectedCash) : null,
    receiptsNote: 'Vânzările fără email se înregistrează cu bon fiscal la casa de marcat (AMEF).',
  };
}

export default function boxoffice(ctx) {
  const r = Router();
  const orgEventsOf = (tenant) => tenant.eventSlugs.map((s) => ctx.events.find((e) => e.slug === s)).filter((e) => e && !e.cancelled);

  r.get('/org/:slug/box', requireOrg(['cashier', 'manager', 'owner']), (req, res) => {
    const shift = store.find('boxShifts', (s) => s.tenant === req.tenant.slug && s.status === 'open' && s.userKey === (req.user?.id || 'admin'));
    res.json({
      tenant: { slug: req.tenant.slug, name: req.tenant.name, palette: req.tenant.palette },
      events: orgEventsOf(req.tenant).map((e) => ({ slug: e.slug, title: e.title, start: e.start, time: e.time, seated: Boolean(eventSeatmap(e.slug)) })),
      shift: shift ? shiftReport(shift) : null,
      methods: METHODS,
    });
  });

  r.get('/org/:slug/box/events/:ev', requireOrg(['cashier', 'manager', 'owner']), (req, res) => {
    const ev = orgEventsOf(req.tenant).find((e) => e.slug === req.params.ev);
    if (!ev) return fail(res, 404, 'Evenimentul nu e disponibil la casă.');
    const map = eventSeatmap(ev.slug);
    if (map) {
      const { taken } = seatStatus(ev.slug, map);
      const seats = expandSeats(map).filter((s) => !s.blocked && !taken.has(s.id));
      return res.json({ slug: ev.slug, title: ev.title, seated: true, options: map.categories.map((c) => ({ id: c.id, name: c.name, price: c.price, color: c.color, available: seats.filter((s) => s.categoryId === c.id).length })) });
    }
    const d = ctx.events.find((e) => e.slug === ev.slug);
    res.json({
      slug: ev.slug, title: ev.title, seated: false,
      options: d.tiers.map((t) => {
        const inv = store.find('inventory', (i) => i.id === `${ev.slug}:${t.id}`);
        return { id: t.id, name: t.name, price: t.price, available: inv ? Math.max(0, inv.capacity - inv.sold - inv.held) : null };
      }),
    });
  });

  r.post('/org/:slug/box/shifts', requireOrg(['cashier', 'manager', 'owner']), (req, res) => {
    const key = req.user?.id || 'admin';
    if (store.find('boxShifts', (s) => s.tenant === req.tenant.slug && s.status === 'open' && s.userKey === key)) return fail(res, 409, 'Ai deja o tură deschisă.');
    const shift = store.insert('boxShifts', { id: uid(), tenant: req.tenant.slug, userKey: key, operator: req.user ? `${req.user.firstName} ${req.user.lastName}`.trim() : 'Administrator', float: Math.max(0, r2(Number(req.body?.float) || 0)), status: 'open', openedAt: new Date().toISOString() });
    res.status(201).json(shiftReport(shift));
  });

  r.post('/org/:slug/box/shifts/:id/close', requireOrg(['cashier', 'manager', 'owner']), (req, res) => {
    const shift = store.find('boxShifts', (s) => s.id === req.params.id && s.tenant === req.tenant.slug);
    if (!shift) return fail(res, 404, 'Tura nu există.');
    if (shift.status !== 'open') return fail(res, 409, 'Tura e deja închisă.');
    Object.assign(shift, { status: 'closed', closedAt: new Date().toISOString(), countedCash: r2(Number(req.body?.countedCash) || 0), note: str(req.body?.note, 300) });
    store.touch();
    res.json(shiftReport(shift));
  });

  r.get('/org/:slug/box/shifts/:id', requireOrg(['cashier', 'manager', 'owner']), (req, res) => {
    const shift = store.find('boxShifts', (s) => s.id === req.params.id && s.tenant === req.tenant.slug);
    if (!shift) return fail(res, 404, 'Tura nu există.');
    res.json(shiftReport(shift));
  });

  r.post('/org/:slug/box/sale', requireOrg(['cashier', 'manager', 'owner']), async (req, res, next) => {
    try {
      const b = req.body || {};
      const shift = store.find('boxShifts', (s) => s.id === b.shiftId && s.tenant === req.tenant.slug && s.status === 'open');
      if (!shift) return fail(res, 409, 'Deschide o tură de casă înainte de vânzare.');
      if (!METHODS[b.payment]) return fail(res, 422, 'Alege metoda de plată.');
      const ev = orgEventsOf(req.tenant).find((e) => e.slug === b.eventSlug);
      if (!ev) return fail(res, 404, 'Evenimentul nu e disponibil la casă.');
      const items = (Array.isArray(b.items) ? b.items : []).filter((i) => Number(i.qty) > 0);
      if (!items.length) return fail(res, 422, 'Alege cel puțin un bilet.');

      let cart;
      const map = eventSeatmap(ev.slug);
      if (map) {
        const seats = [];
        for (const i of items) {
          const picked = pickSeats(ev.slug, map, i.id, Number(i.qty));
          if (!picked) return fail(res, 409, 'Nu mai sunt destule locuri libere în categoria aleasă.');
          seats.push(...picked.map((s) => s.id));
        }
        cart = [{ type: 'seats', slug: ev.slug, seats }];
      } else cart = items.map((i) => ({ type: 'event', slug: ev.slug, tierId: i.id, qty: Number(i.qty) }));
      const quote = priceCart(cart, { events: ctx.events, drops: ctx.drops });

      const c = b.customer || {};
      const email = EMAIL_RE.test(str(c.email, 120)) ? str(c.email, 120).toLowerCase() : null;
      const phone = str(c.phone, 30).replace(/[^\d+]/g, '');
      const name = str(c.name, 80);
      const received = b.payment === 'cash' ? r2(Number(b.cashReceived) || 0) : null;
      if (b.payment === 'cash' && received < quote.total) return fail(res, 422, `Suma primită e mai mică decât totalul (${quote.total} RON).`);

      const order = createPaidOrder({
        lines: quote.lines,
        holds: quote.holds,
        seatHolds: quote.seatHolds,
        customer: { email: email || `casa+${Date.now().toString(36)}@${req.tenant.slug}.nibiru.local`, firstName: name.split(' ')[0] || 'Client', lastName: name.split(' ').slice(1).join(' ') || 'casă', phone, country: 'România', city: '', county: '' },
        user: null,
        source: 'box-office',
        paymentMethod: b.payment,
        extra: { tenant: req.tenant.slug, boxShiftId: shift.id, cashier: shift.operator, noInvoice: !email, cashReceived: received, change: received !== null ? r2(received - quote.total) : null },
      });
      const tickets = order.ticketIds.map((id) => store.find('tickets', (t) => t.id === id));
      for (const t of tickets) t.alwaysReveal = true; // evenimentul e acum: QR-ul dinamic e vizibil imediat

      const links = tickets.map((t) => `${APP_URL}/bilet/${publicToken(t)}`);
      const sent = [];
      if (b.delivery === 'sms' && phone) {
        await queueMessage({ campaignId: 'box-office', channel: 'sms', to: phone, name, body: `${ev.title}: ${tickets.length === 1 ? 'biletul tău' : `cele ${tickets.length} bilete`} → ${links.join(' ')}`, link: links[0], transactional: true });
        sent.push('sms');
      }
      if (email && (b.delivery === 'email' || b.delivery === 'sms')) {
        await queueMessage({ campaignId: 'box-office', channel: 'email', to: email, name, subject: `Biletele tale — ${ev.title}`, body: `Mulțumim! Biletele tale (cu QR dinamic):\n${links.join('\n')}`, link: links[0], transactional: true });
        sent.push('email');
      }
      res.status(201).json({
        order: { id: order.id, number: order.number, total: order.total, paymentMethod: order.paymentMethod, change: order.change, invoice: order.invoice ? 'în lucru' : null },
        tickets: tickets.map((t) => ({ id: t.id, code: t.code, title: t.title, tierName: t.tierName, start: t.start, time: t.time, faceValue: t.faceValue, print: printPayload(t), link: `/bilet/${publicToken(t)}` })),
        sent,
        shift: shiftReport(shift),
      });
    } catch (e) {
      if (e.status && e.status < 500) return fail(res, e.status, e.message, e.fields);
      next(e);
    }
  });

  return r;
}
