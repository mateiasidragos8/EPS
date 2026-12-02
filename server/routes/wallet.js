// Portofel cashless (brățara): sold, plăți (demo POS), retur automat după festival.
// Regulile de retur (prag minim = taxa procesatorului) sunt în lib/cashless.js.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str } from '../lib/http.js';
import { requireUser, requireAdmin } from '../lib/auth.js';
import { walletTx } from '../lib/orders.js';
import { REFUND_POLICY, refundWallet, getWallet } from '../lib/cashless.js';

export default function wallet(ctx) {
  const r = Router();

  const lastFestivalEnd = (email) => {
    const slugs = new Set(store.filter('tickets', (t) => t.ownerEmail === email && t.kind === 'event').map((t) => t.eventSlug));
    const ends = ctx.events.filter((e) => slugs.has(e.slug) && e.category === 'festival').map((e) => e.end).sort();
    return ends.at(-1) || null;
  };

  // Retur automat: periodic, pentru portofelele cu sold ale căror festivaluri s-au terminat.
  setInterval(() => {
    const today = new Date().toISOString().slice(0, 10);
    for (const w of store.all('wallets')) {
      const end = w.balance > 0 && lastFestivalEnd(w.email);
      if (end && end < today) refundWallet(w);
    }
  }, 6 * 3600_000).unref();

  r.get('/wallet', requireUser, (req, res) => {
    const w = getWallet({ userId: req.user.id, email: req.user.email });
    const tx = store.filter('walletTx', (t) => t.walletId === w.id).sort((a, b) => b.at.localeCompare(a.at));
    const end = lastFestivalEnd(req.user.email);
    res.json({
      balance: w.balance,
      refunded: w.refunded,
      tx,
      policy: REFUND_POLICY,
      belowMinimum: w.balance > 0 && w.balance < REFUND_POLICY.minimum,
      autoRefundOn: end ? new Date(new Date(`${end}T12:00:00`).getTime() + 86_400_000).toISOString().slice(0, 10) : null,
    });
  });

  // Demo POS: în realitate plățile vin de la terminalele comercianților (NFC pe brățară).
  r.post('/wallet/spend', requireUser, (req, res) => {
    const w = getWallet({ userId: req.user.id, email: req.user.email });
    const amount = Math.round(Number(req.body?.amount) * 100) / 100;
    if (!(amount > 0)) return fail(res, 422, 'Sumă invalidă.');
    if (amount > w.balance) return fail(res, 409, 'Sold insuficient. Încarcă brățara din coș.');
    walletTx(w, 'spend', amount, str(req.body?.merchant, 60) || 'Bar Promenadă');
    res.json({ balance: w.balance });
  });

  // Demo: simulează finalul festivalului pentru a vedea returul automat.
  r.post('/wallet/simulate-end', requireUser, (req, res) => {
    const w = getWallet({ userId: req.user.id, email: req.user.email });
    if (w.balance <= 0) return fail(res, 409, 'Nu ai sold de returnat.');
    if (w.balance < REFUND_POLICY.minimum) {
      refundWallet(w); // trimite notificarea „rămâne în cont”
      return fail(res, 409, `Soldul de ${w.balance} RON e sub pragul minim de retur de ${REFUND_POLICY.minimum} RON (taxa procesatorului). Suma ${REFUND_POLICY.belowMinimum}.`, { belowMinimum: true });
    }
    const amount = refundWallet(w, 'Retur automat (simulare final de festival)');
    res.json({ refunded: amount, balance: w.balance });
  });

  r.post('/admin/wallet-refunds/run', requireAdmin, (_req, res) => {
    let count = 0;
    let total = 0;
    let below = 0;
    for (const w of store.all('wallets')) {
      if (w.balance > 0 && w.balance < REFUND_POLICY.minimum) below++;
      const a = refundWallet(w, 'Retur automat după festival');
      if (a > 0) {
        count++;
        total += a;
      }
    }
    res.json({ wallets: count, total: Math.round(total * 100) / 100, belowMinimum: below, minimum: REFUND_POLICY.minimum });
  });

  return r;
}
