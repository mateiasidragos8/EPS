// Fan Ambassador Network: orice utilizator promovează prin link personal și primește 5% comision.
import { Router } from 'express';
import crypto from 'node:crypto';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { COMMISSION_RATE } from '../lib/pricing.js';
import { getWallet, walletTx } from '../lib/orders.js';

export default function ambassador() {
  const r = Router();

  r.post('/ambassador/click', (req, res) => {
    const code = str(req.body?.code, 40);
    if (!store.find('users', (u) => u.ambassadorCode === code)) return res.json({ ok: false });
    const visitor = str(req.body?.visitor, 64) || crypto.randomUUID();
    // un vizitator unic / cod / zi
    const day = new Date().toISOString().slice(0, 10);
    if (!store.find('clicks', (c) => c.code === code && c.visitor === visitor && c.day === day)) {
      store.insert('clicks', { id: uid(), code, visitor, day, path: str(req.body?.path, 200), at: new Date().toISOString() });
    }
    res.json({ ok: true });
  });

  r.get('/ambassador/me', requireUser, (req, res) => {
    const code = req.user.ambassadorCode;
    const refs = store.filter('referrals', (x) => x.code === code);
    const clicks = store.filter('clicks', (c) => c.code === code).length;
    const commission = refs.reduce((s, x) => s + x.commission, 0);
    const paidOut = refs.filter((x) => x.paidOut).reduce((s, x) => s + x.commission, 0);
    const byCode = new Map();
    for (const x of store.all('referrals')) byCode.set(x.code, (byCode.get(x.code) || 0) + x.tickets);
    const leaderboard = [...byCode.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([c, tickets], i) => {
        const u = store.find('users', (x) => x.ambassadorCode === c);
        return { rank: i + 1, name: u ? `${u.firstName} ${u.lastName[0]}.` : 'Fan', tickets, me: c === code };
      });
    res.json({
      code,
      rate: COMMISSION_RATE,
      clicks,
      orders: refs.length,
      tickets: refs.reduce((s, x) => s + x.tickets, 0),
      revenue: Math.round(refs.reduce((s, x) => s + x.base, 0) * 100) / 100,
      commission: Math.round(commission * 100) / 100,
      available: Math.round((commission - paidOut) * 100) / 100,
      conversion: clicks ? Math.round((refs.length / clicks) * 1000) / 10 : 0,
      recent: refs.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10).map((x) => ({ at: x.at, tickets: x.tickets, commission: x.commission })),
      leaderboard,
    });
  });

  // Comisionul se poate muta în portofel (fără sumă minimă) sau cere în cont bancar.
  r.post('/ambassador/payout', requireUser, (req, res) => {
    const refs = store.filter('referrals', (x) => x.code === req.user.ambassadorCode && !x.paidOut);
    const amount = Math.round(refs.reduce((s, x) => s + x.commission, 0) * 100) / 100;
    if (amount <= 0) return fail(res, 409, 'Nu ai comision disponibil.');
    const to = req.body?.to === 'bank' ? 'bank' : 'wallet';
    for (const x of refs) x.paidOut = new Date().toISOString();
    if (to === 'wallet') walletTx(getWallet({ userId: req.user.id, email: req.user.email }), 'topup', amount, 'Comision Fan Ambassador');
    store.touch();
    res.json({ ok: true, amount, to });
  });

  return r;
}
