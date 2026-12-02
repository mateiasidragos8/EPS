// Panou → Decontări: împărțirea încasărilor, conturile de plată ale organizatorilor, plăți și deconturi.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str } from '../lib/http.js';
import { requireAdmin, DEMO_MODE } from '../lib/auth.js';
import {
  HOUSE, PAYOUT_MODE, PayoutError, account, saveAccount, settings, saveSettings, payees, balance, validIban, bankOf, maskIban,
  nextPayoutDate, createPayout, adjust, markPayout, issueFeeInvoice, payoutsCsv, runScheduled,
} from '../lib/payouts.js';

const CUI_RE = /^(RO)?\d{2,10}$/i;
const num = (v, min, max, d) => {
  if (v === '' || v === null || v === undefined) return d;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};
const publicPayout = (p) => ({ ...p, iban: maskIban(p.iban) });

/** Conturi demo: un organizator verificat cu avans, unul cu eliberare la 7 zile, unul neverificat. */
function ibanRO(bank, account) {
  const bban = `${bank}${account}`;
  let rem = 0;
  for (const ch of `${bban}RO00`) for (const d of /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch) rem = (rem * 10 + Number(d)) % 97;
  return `RO${String(98 - rem).padStart(2, '0')}${bban}`;
}
export function seedPayoutAccounts() {
  if (!DEMO_MODE || store.all('payoutAccounts').length) return;
  const demo = {
    galaxia: { legalName: 'Galaxia Events SRL', cui: 'RO12345678', iban: ibanRO('BTRL', '0000GALAXIA00001'), email: 'financiar@galaxia.test', verified: true, schedule: 'weekly', holdMode: 'after_event', advancePercent: 40, rollingDays: 0, holdDaysAfterEvent: 3 },
    rockdays: { legalName: 'Rock Days Productions SRL', cui: 'RO45454545', iban: ibanRO('INGB', '0000ROCKDAYS0001'), email: 'plati@rockdays.test', verified: true, schedule: 'daily', holdMode: 'rolling', rollingDays: 7 },
    kpop: { legalName: 'K-Pop Days Romania SRL', cui: '', iban: '', verified: false },
  };
  for (const [id, a] of Object.entries(demo)) if (store.find('tenants', (t) => t.slug === id)) saveAccount(id, a);
}

export default function payoutsRoutes() {
  const r = Router();
  seedPayoutAccounts();

  r.get('/admin/payouts', requireAdmin, (_req, res) => {
    const list = payees().map((p) => {
      const acc = account(p.id);
      const b = balance(p.id);
      return { id: p.id, name: p.name, house: Boolean(p.house), verified: acc.verified, schedule: acc.schedule, holdMode: acc.holdMode, advancePercent: acc.advancePercent, iban: maskIban(validIban(acc.iban)), bank: bankOf(validIban(acc.iban)), nextPayout: p.house || !acc.verified ? null : nextPayoutDate(acc), gross: b.gross, fee: b.fee, cardFee: b.cardFee, commission: b.commission, net: b.net, available: b.available, pending: b.pending, paidOut: b.paidOut, inFlight: b.inFlight, tickets: b.tickets, orders: b.orders };
    });
    const orgs = list.filter((x) => !x.house);
    const house = list.find((x) => x.house);
    const sum = (arr, k) => Math.round(arr.reduce((s, x) => s + x[k], 0) * 100) / 100;
    res.json({
      mode: PAYOUT_MODE,
      settings: settings(),
      overview: {
        gross: sum(list, 'gross'),
        platformFees: sum(orgs, 'fee'),
        cardFees: sum(list, 'cardFee'),
        commissions: sum(list, 'commission'),
        houseNet: house?.net || 0,
        owedAvailable: sum(orgs, 'available'),
        owedPending: sum(orgs, 'pending'),
        paidOut: sum(orgs, 'paidOut'),
        inFlight: sum(orgs, 'inFlight'),
      },
      payees: list,
      recent: store.all('payouts').slice(-25).reverse().map(publicPayout),
    });
  });

  r.get('/admin/payouts/:payee', requireAdmin, (req, res) => {
    const p = payees().find((x) => x.id === req.params.payee);
    if (!p) return fail(res, 404, 'Beneficiar necunoscut.');
    const acc = account(p.id);
    res.json({
      payee: p,
      account: { ...acc, ibanValid: Boolean(validIban(acc.iban)), bank: bankOf(validIban(acc.iban)) },
      nextPayout: p.house || !acc.verified ? null : nextPayoutDate(acc),
      balance: balance(p.id),
      payouts: store.filter('payouts', (x) => x.payee === p.id).reverse().map(publicPayout),
      ledger: store.filter('ledger', (x) => x.payee === p.id).slice(-40).reverse(),
    });
  });

  r.put('/admin/payouts/:payee/account', requireAdmin, (req, res) => {
    const p = payees().find((x) => x.id === req.params.payee);
    if (!p || p.house) return fail(res, 404, 'Beneficiar necunoscut.');
    const b = req.body || {};
    const cui = str(b.cui, 14).replace(/\s+/g, '').toUpperCase();
    const ibanRaw = str(b.iban, 40);
    const iban = ibanRaw ? validIban(ibanRaw) : '';
    const fields = {};
    if (cui && !CUI_RE.test(cui)) fields.cui = 'CUI invalid';
    if (ibanRaw && !iban) fields.iban = 'IBAN invalid (verifică cifrele de control)';
    if (b.verified && (!str(b.legalName, 120) || !cui || !iban)) fields.verified = 'Pentru verificare: denumire, CUI și IBAN valid';
    if (Object.keys(fields).length) return fail(res, 422, Object.values(fields)[0], fields);
    const pct = (v) => (v === '' || v === null || v === undefined ? null : num(v, 0, 30, null));
    const fix = (v) => (v === '' || v === null || v === undefined ? null : num(v, 0, 50, null));
    const acc = saveAccount(p.id, {
      legalName: str(b.legalName, 120),
      cui,
      iban: iban || '',
      email: str(b.email, 120),
      verified: Boolean(b.verified),
      schedule: ['daily', 'weekly', 'monthly', 'manual'].includes(b.schedule) ? b.schedule : 'weekly',
      payoutWeekday: num(b.payoutWeekday, 0, 6, 1),
      minPayout: num(b.minPayout, 0, 100_000, 100),
      feePercent: pct(b.feePercent),
      feeFixed: fix(b.feeFixed),
      holdMode: b.holdMode === 'rolling' ? 'rolling' : 'after_event',
      advancePercent: num(b.advancePercent, 0, 80, 0),
      rollingDays: num(b.rollingDays, 0, 60, 7),
      holdDaysAfterEvent: num(b.holdDaysAfterEvent, 0, 60, 3),
    });
    res.json({ ...acc, ibanValid: Boolean(validIban(acc.iban)), bank: bankOf(validIban(acc.iban)) });
  });

  r.put('/admin/payouts-settings', requireAdmin, (req, res) => {
    const b = req.body || {};
    res.json(
      saveSettings({
        feePercent: num(b.feePercent, 0, 30, 3),
        feeFixed: num(b.feeFixed, 0, 50, 1),
        cardFeePercent: num(b.cardFeePercent, 0, 5, 1.4),
        cardFeeFixed: num(b.cardFeeFixed, 0, 5, 0),
        cardFeePayer: b.cardFeePayer === 'platform' ? 'platform' : 'organizer',
        feeVatRate: num(b.feeVatRate, 0, 25, 21),
        invoiceFees: b.invoiceFees !== false,
      })
    );
  });

  r.post('/admin/payouts/:payee/run', requireAdmin, (req, res) => {
    try {
      res.status(201).json(publicPayout(createPayout(req.params.payee, { manual: true })));
    } catch (e) {
      if (e instanceof PayoutError) return fail(res, 409, e.message);
      throw e;
    }
  });

  r.post('/admin/payouts/:payee/adjust', requireAdmin, (req, res) => {
    const p = payees().find((x) => x.id === req.params.payee);
    const amount = Number(req.body?.amount);
    const reason = str(req.body?.reason, 200);
    if (!p || p.id === HOUSE) return fail(res, 404, 'Beneficiar necunoscut.');
    if (!amount || Math.abs(amount) > 1_000_000) return fail(res, 422, 'Sumă invalidă.', { amount: 'Invalid' });
    if (!reason) return fail(res, 422, 'Scrie motivul ajustării (apare în decont).', { reason: 'Obligatoriu' });
    res.status(201).json(adjust(p.id, amount, reason));
  });

  // Demo: rulează acum plățile programate pentru toți organizatorii verificați (ignoră ziua din program)
  r.post('/admin/payouts-run', requireAdmin, (_req, res) => {
    const made = [];
    const errors = [];
    for (const p of payees()) {
      if (p.house || account(p.id).schedule === 'manual') continue;
      try {
        made.push(publicPayout(createPayout(p.id)));
      } catch (e) {
        errors.push({ payee: p.name, error: e.message });
      }
    }
    res.json({ made, errors, scheduled: runScheduled().length });
  });

  r.post('/admin/payout/:id/mark', requireAdmin, (req, res) => {
    const p = store.find('payouts', (x) => x.id === req.params.id);
    if (!p) return fail(res, 404, 'Plata nu există.');
    try {
      markPayout(p, req.body?.status === 'failed' ? 'failed' : 'paid', str(req.body?.reason, 200));
      res.json(publicPayout(p));
    } catch (e) {
      fail(res, 409, e.message);
    }
  });

  r.post('/admin/payout/:id/fee-invoice', requireAdmin, async (req, res) => {
    const p = store.find('payouts', (x) => x.id === req.params.id);
    if (!p) return fail(res, 404, 'Plata nu există.');
    await issueFeeInvoice(p);
    res.json(publicPayout(p));
  });

  r.get('/admin/payouts-export.csv', requireAdmin, (_req, res) => {
    res.type('text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="plati-organizatori-${new Date().toISOString().slice(0, 10)}.csv"`).send(`﻿${payoutsCsv()}`);
  });

  return r;
}
