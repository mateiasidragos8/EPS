// Partea clientului după cumpărare: upgrade-uri (+ licitații), alegerea la anulare / amânare, bilet public (casa).
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { ownerView, ticketFromPublicToken } from '../lib/tickets.js';
import { offersFor, performUpgrade, placeBid, UpgradeError } from '../lib/upgrades.js';
import { caseFromToken, resolveCase, CancelError } from '../lib/cancellations.js';

export default function aftersale() {
  const r = Router();
  const myTicket = (req, res) => {
    const t = store.find('tickets', (x) => x.id === req.params.id && (x.ownerUserId === req.user.id || x.ownerEmail === req.user.email));
    if (!t) fail(res, 404, 'Biletul nu a fost găsit.');
    return t;
  };

  // ------------------------------------------------------------------ upgrade
  r.get('/tickets/:id/upgrades', requireUser, (req, res) => {
    const t = myTicket(req, res);
    if (t) res.json({ ...offersFor(t), savedCard: req.user.savedCard ? `${req.user.savedCard.brand} •••• ${req.user.savedCard.last4}` : null });
  });

  r.post('/tickets/:id/upgrade', requireUser, (req, res) => {
    const t = myTicket(req, res);
    if (!t) return;
    try {
      const { order, ticket } = performUpgrade({ ticket: t, to: req.body?.to, categoryId: req.body?.categoryId, user: req.user, paymentMethod: req.user.savedCard ? 'saved-card' : 'card-demo' });
      res.status(201).json({ order: { id: order.id, number: order.number, total: order.total }, ticket: ownerView(ticket) });
    } catch (e) {
      if (e instanceof UpgradeError || e.status) return fail(res, e.status || 409, e.message);
      throw e;
    }
  });

  r.post('/upgrade-auctions/:id/bid', requireUser, (req, res) => {
    const a = store.find('upgradeAuctions', (x) => x.id === req.params.id);
    const t = store.find('tickets', (x) => x.id === req.body?.ticketId && (x.ownerUserId === req.user.id || x.ownerEmail === req.user.email));
    if (!a || !t) return fail(res, 404, 'Licitația sau biletul nu există.');
    try {
      res.json(placeBid({ auction: a, ticket: t, user: req.user, amount: req.body?.amount }));
    } catch (e) {
      if (e instanceof UpgradeError) return fail(res, 422, e.message);
      throw e;
    }
  });

  // ------------------------------------------------------------------ anulare / amânare
  const caseView = (c) => {
    const st = store.find('eventStatus', (s) => s.id === c.statusId);
    return {
      event: c.eventTitle, eventSlug: c.eventSlug, type: st.type, message: st.message, newStart: st.newStart, newTime: st.newTime, originalStart: st.originalStart,
      amount: c.amount, tickets: c.tickets, orderNumber: c.orderNumber, deadline: c.deadline, status: c.status, defaultAction: c.defaultAction,
      options: st.type === 'cancel' ? ['refund', ...(st.voucher ? ['voucher'] : [])] : ['keep', 'refund', ...(st.voucher ? ['voucher'] : [])],
      voucherBonus: st.voucherBonus, voucherValue: Math.round(c.amount * (1 + (st.voucherBonus || 0) / 100) * 100) / 100,
      refund: c.refund || null, voucher: c.voucher || null,
    };
  };
  r.get('/refund-cases/:token', (req, res) => {
    const c = caseFromToken(req.params.token);
    if (!c) return fail(res, 404, 'Link invalid sau expirat.');
    res.json(caseView(c));
  });
  r.post('/refund-cases/:token', async (req, res) => {
    const c = caseFromToken(req.params.token);
    if (!c) return fail(res, 404, 'Link invalid sau expirat.');
    try {
      await resolveCase(c, req.body?.choice, 'client');
      res.json(caseView(c));
    } catch (e) {
      if (e instanceof CancelError) return fail(res, 409, e.message);
      throw e;
    }
  });

  // ------------------------------------------------------------------ bilet public (cumpărat la casă, trimis pe SMS)
  r.get('/tickets/public/:token', (req, res) => {
    const t = ticketFromPublicToken(req.params.token);
    if (!t) return fail(res, 404, 'Biletul nu a fost găsit.');
    res.json(ownerView(t));
  });

  return r;
}
