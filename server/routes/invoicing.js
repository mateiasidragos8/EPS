// Panou → Facturare: conectarea fiecărei firme (platforma + organizatorii white label) la Încasăm.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str } from '../lib/http.js';
import { requireAdmin, DEMO_MODE } from '../lib/auth.js';
import { getConfig, publicConfig, saveConfig, testConnection, retryInvoice, queueInvoice, issuerFor } from '../lib/invoicing.js';
import { mockInvoiceHtml } from '../lib/incasam-mock.js';

export default function invoicing() {
  const r = Router();

  const issuers = () => [{ id: 'platform', name: 'NIBIRU (platforma)' }, ...store.all('tenants').map((t) => ({ id: t.slug, name: t.name }))];
  const validIssuer = (id) => issuers().some((i) => i.id === id);

  r.get('/admin/invoicing', requireAdmin, (req, res) => {
    const issuer = validIssuer(req.query.issuer) ? req.query.issuer : 'platform';
    const orders = store.filter('orders', (o) => o.invoice && o.invoice.issuer === issuer);
    const stats = { queued: 0, processing: 0, retry: 0, issued: 0, draft: 0, error: 0, skipped: 0 };
    for (const o of orders) stats[o.invoice.status] = (stats[o.invoice.status] || 0) + 1;
    const uninvoiced = store.filter('orders', (o) => o.status === 'paid' && !o.invoice && !['loadtest', 'seed'].includes(o.source) && issuerFor(o) === issuer).length;
    res.json({
      issuers: issuers(),
      issuer,
      config: publicConfig(issuer),
      demo: DEMO_MODE,
      stats,
      uninvoiced,
      recent: orders
        .sort((a, b) => String(b.invoice.queuedAt).localeCompare(String(a.invoice.queuedAt)))
        .slice(0, 25)
        .map((o) => ({ orderId: o.id, number: o.number, customer: `${o.customer.firstName} ${o.customer.lastName}`.trim(), email: o.customer.email, company: o.billing?.type === 'company' ? o.billing.cif : null, total: o.total, invoice: o.invoice })),
    });
  });

  r.put('/admin/invoicing/:issuer', requireAdmin, (req, res) => {
    if (!validIssuer(req.params.issuer)) return fail(res, 404, 'Firmă necunoscută.');
    const b = req.body || {};
    const url = b.mode === 'mock' ? 'mock' : str(b.url, 200) || 'https://incasam.ro';
    if (url !== 'mock' && !/^https?:\/\/[^\s/]+/.test(url)) return fail(res, 422, 'Adresa Încasăm trebuie să înceapă cu https://', { url: 'URL invalid' });
    if (b.token && !/^inc_[A-Za-z0-9_-]{8,}$/.test(String(b.token).trim())) return fail(res, 422, 'Tokenul Încasăm începe cu „inc_” (îl creezi în Încasăm → Setări → AI și MCP).', { token: 'Token invalid' });
    // cotele lipsă din cerere rămân cele salvate (sau implicite) — nu devin 0
    const current = getConfig(req.params.issuer)?.vatRates || publicConfig(req.params.issuer).vatRates;
    const vat = (v, keep) => (v === undefined || v === null ? keep : v === '' ? 0 : Math.max(0, Math.min(25, Number(v) || 0)));
    res.json(
      saveConfig(req.params.issuer, {
        enabled: Boolean(b.enabled),
        url,
        token: b.token ? String(b.token).trim() : undefined,
        autoIssue: b.autoIssue !== false,
        autoSpv: Boolean(b.autoSpv),
        sendEmail: Boolean(b.sendEmail),
        vatPayer: b.vatPayer !== false,
        vatRates: { bilete: vat(b.vatRates?.bilete, current.bilete), extra: vat(b.vatRates?.extra, current.extra) },
        excludeWalletTopup: b.excludeWalletTopup !== false,
      })
    );
  });

  r.post('/admin/invoicing/:issuer/test', requireAdmin, async (req, res) => {
    const cfg = getConfig(req.params.issuer);
    if (!cfg) return fail(res, 404, 'Salvează întâi configurarea.');
    try {
      const out = await testConnection(cfg);
      cfg.lastTest = { at: new Date().toISOString(), ok: true, company: out.company };
      store.touch();
      res.json(out);
    } catch (e) {
      cfg.lastTest = { at: new Date().toISOString(), ok: false, error: e.message };
      store.touch();
      fail(res, 400, e.message);
    }
  });

  r.post('/admin/invoicing/orders/:id/retry', requireAdmin, (req, res) => {
    const o = store.find('orders', (x) => x.id === req.params.id && x.status === 'paid');
    if (!o) return fail(res, 404, 'Comanda nu a fost găsită.');
    retryInvoice(o);
    res.json({ ok: true, invoice: o.invoice || null });
  });

  // Facturează comenzile plătite înainte de conectarea la Încasăm
  r.post('/admin/invoicing/:issuer/backfill', requireAdmin, (req, res) => {
    const cfg = getConfig(req.params.issuer);
    if (!cfg?.enabled) return fail(res, 409, 'Activează întâi facturarea pentru această firmă.');
    const list = store.filter('orders', (o) => o.status === 'paid' && !o.invoice && !['loadtest', 'seed'].includes(o.source) && issuerFor(o) === req.params.issuer);
    for (const o of list) queueInvoice(o);
    res.json({ queued: list.length });
  });

  // Pagina publică a facturilor din simulator (doar în mediul demo)
  r.get('/dev/incasam-mock/p/:token', (req, res) => {
    if (!DEMO_MODE) return fail(res, 404, 'Indisponibil.');
    const html = mockInvoiceHtml(req.params.token);
    if (!html) return fail(res, 404, 'Factura nu există.');
    res.type('html').send(html);
  });

  return r;
}
