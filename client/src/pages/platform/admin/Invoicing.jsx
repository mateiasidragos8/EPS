// Panou → Facturare: legătura cu Încasăm (facturi + e-Factura) pentru platformă și fiecare organizator white label.
import { useCallback, useEffect, useState } from 'react';
import { PlugZap, RotateCcw, CheckCircle2, AlertTriangle, Loader2, FileText, ExternalLink, History } from 'lucide-react';
import { Field, Check } from '../../../components/ui.jsx';
import { moneyRON as money, num } from '../../../lib/format.js';

const STATUS = {
  queued: ['În coadă', 'is-wait'],
  processing: ['Se emite', 'is-wait'],
  retry: ['Reîncercare', 'is-warn'],
  issued: ['Emisă', 'is-ok'],
  draft: ['Ciornă', 'is-wait'],
  error: ['Eroare', 'is-bad'],
  skipped: ['Nefacturat', ''],
};

function StatusTag({ s }) {
  const [label, cls] = STATUS[s] || [s, ''];
  return <span className={`tag ${cls}`}>{label}</span>;
}

export default function Invoicing({ call }) {
  const [issuer, setIssuer] = useState('platform');
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState(null);
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      call(`/admin/invoicing?issuer=${encodeURIComponent(issuer)}`).then((x) => {
        setD(x);
        const c = x.config;
        setF((prev) =>
          prev && prev.issuer === issuer
            ? prev
            : { issuer, enabled: c.enabled, mode: c.mock ? 'mock' : 'live', url: c.mock ? 'https://incasam.ro' : c.url, token: '', autoIssue: c.autoIssue, autoSpv: c.autoSpv, sendEmail: c.sendEmail, vatPayer: c.vatPayer, vatRates: { ...c.vatRates }, excludeWalletTopup: c.excludeWalletTopup }
        );
      }),
    [call, issuer]
  );
  useEffect(() => {
    setF(null);
    setTest(null);
    setMsg(null);
    load().catch((e) => setMsg(e.message));
  }, [load]);
  // cât timp sunt facturi în lucru, reîmprospătăm lista
  useEffect(() => {
    if (!d || !(d.stats.queued + d.stats.processing + d.stats.retry)) return undefined;
    const t = setTimeout(() => load().catch(() => {}), 2500);
    return () => clearTimeout(t);
  }, [d, load]);

  if (!d || !f) return msg ? <p className="form-error">{msg}</p> : null;
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const c = d.config;

  const save = async (e) => {
    e?.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      await call(`/admin/invoicing/${issuer}`, { method: 'PUT', body: { ...f, url: f.mode === 'mock' ? undefined : f.url, token: f.token || undefined } });
      setF(null);
      await load();
      setMsg('Salvat.');
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };
  const runTest = async () => {
    setTest({ busy: true });
    try {
      setTest(await call(`/admin/invoicing/${issuer}/test`, { method: 'POST' }));
    } catch (err) {
      setTest({ error: err.message });
    }
    load().catch(() => {});
  };
  const backfill = async () => {
    const r = await call(`/admin/invoicing/${issuer}/backfill`, { method: 'POST' });
    setMsg(`${r.queued} comenzi trimise la facturare.`);
    load();
  };
  const retry = async (id) => {
    await call(`/admin/invoicing/orders/${id}/retry`, { method: 'POST' });
    load();
  };

  const tested = test && !test.busy ? test : c.lastTest ? { ok: c.lastTest.ok, company: c.lastTest.company, error: c.lastTest.error, at: c.lastTest.at } : null;

  return (
    <div className="inv">
      <div className="dash-filters">
        <label className="field-inline">
          <span className="dim small">Firma care facturează</span>
          <select value={issuer} onChange={(e) => setIssuer(e.target.value)}>
            {d.issuers.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <p className="dim small">Fiecare organizator white label își conectează propriul cont Încasăm: facturile ies pe firma lui, cu seria lui. Comenzile magazinelor neconectate se facturează pe platformă.</p>
      </div>

      <div className="inv-layout">
        <form className="form-card admin-form" onSubmit={save}>
          <div className="row-between">
            <h3 className="h4 with-icon">
              <FileText size={18} /> Conexiunea Încasăm
            </h3>
            <span className={`tag ${c.enabled ? 'is-ok' : ''}`}>{c.enabled ? 'activă' : 'oprită'}</span>
          </div>
          <Check checked={f.enabled} onChange={(v) => set({ enabled: v })}>
            Emite automat factură pentru fiecare comandă plătită
          </Check>

          <div className="seg-toggle" role="radiogroup" aria-label="Mediu">
            {[
              ['live', 'Cont Încasăm'],
              ['mock', 'Simulator (demo)'],
            ].map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={f.mode === v} className={f.mode === v ? 'is-active' : ''} onClick={() => set({ mode: v })}>
                {l}
              </button>
            ))}
          </div>
          {f.mode === 'live' && (
            <Field label="Adresa Încasăm" hint="https://incasam.ro sau adresa instanței voastre">
              <input value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://incasam.ro" />
            </Field>
          )}
          <Field label="Token MCP" hint={c.hasToken ? `Salvat: ${c.tokenHint}. Lasă gol ca să-l păstrezi.` : 'În Încasăm: Setări → AI și MCP → Creează token. Începe cu inc_.'}>
            <input type="password" autoComplete="off" value={f.token} onChange={(e) => set({ token: e.target.value })} placeholder={f.mode === 'mock' ? 'inc_demo_orice_text' : 'inc_…'} />
          </Field>

          <fieldset className="fieldset">
            <legend className="dim small">Fiscal</legend>
            <Check checked={f.vatPayer} onChange={(v) => set({ vatPayer: v })}>
              Firma e plătitoare de TVA
            </Check>
            {f.vatPayer && (
              <div className="form-grid">
                <Field label="TVA bilete (%)" hint="Prețurile din magazin includ TVA; trimitem la Încasăm prețul fără TVA.">
                  <input type="number" min="0" max="25" value={f.vatRates.bilete} onChange={(e) => set({ vatRates: { ...f.vatRates, bilete: e.target.value } })} />
                </Field>
                <Field label="TVA extra (%)" hint="Parcare, transport, merch, experiențe.">
                  <input type="number" min="0" max="25" value={f.vatRates.extra} onChange={(e) => set({ vatRates: { ...f.vatRates, extra: e.target.value } })} />
                </Field>
              </div>
            )}
            <Check checked={f.excludeWalletTopup} onChange={(v) => set({ excludeWalletTopup: v })}>
              Nu factura creditul cashless (se facturează consumul, la bar)
            </Check>
          </fieldset>

          <fieldset className="fieldset">
            <legend className="dim small">Ce face automat</legend>
            <Check checked={f.autoIssue} onChange={(v) => set({ autoIssue: v })}>
              Emite factura (altfel rămâne ciornă în Încasăm) și înregistrează încasarea cu cardul
            </Check>
            <Check checked={f.autoSpv} onChange={(v) => set({ autoSpv: v })}>
              Trimite în SPV (e-Factura ANAF)
            </Check>
            <Check checked={f.sendEmail} onChange={(v) => set({ sendEmail: v })}>
              Trimite factura pe email din Încasăm (pe lângă linkul din confirmarea comenzii)
            </Check>
          </fieldset>

          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy}>
              Salvează
            </button>
            <button type="button" className="btn btn-glass" onClick={runTest} disabled={!c.hasToken || test?.busy}>
              {test?.busy ? <Loader2 size={16} className="spin" /> : <PlugZap size={16} />} Testează conexiunea
            </button>
          </div>
          {msg && <p className="dim small">{msg}</p>}
          {tested && (
            <div className={`invoice-box ${tested.ok ? '' : 'is-error'}`}>
              {tested.ok ? <CheckCircle2 size={18} className="ok-text" /> : <AlertTriangle size={18} />}
              <span>
                <strong>{tested.ok ? `Conectat${tested.company ? `: ${tested.company.name}` : ''}` : 'Conexiunea a eșuat'}</strong>
                <span className="dim small">
                  {tested.ok ? (tested.company ? `CIF ${tested.company.cif}` : 'Firma n-a putut fi citită din răspuns.') : tested.error}
                  {tested.missingTools?.length ? ` · Lipsesc unelte: ${tested.missingTools.join(', ')}` : ''}
                </span>
              </span>
            </div>
          )}
          <p className="dim small">
            Fiecare factură folosește 3–5 apeluri din limita zilnică MCP a contului Încasăm. La depășire, facturile rămân în coadă și pleacă automat a doua zi.
          </p>
        </form>

        <div className="dash-stack">
          <div className="viz-tiles inv-stats">
            <div className="viz-tile">
              <span className="dim small">Emise</span>
              <strong>{num(d.stats.issued + d.stats.draft)}</strong>
            </div>
            <div className="viz-tile">
              <span className="dim small">În lucru</span>
              <strong>{num(d.stats.queued + d.stats.processing + d.stats.retry)}</strong>
            </div>
            <div className="viz-tile">
              <span className="dim small">Erori</span>
              <strong>{num(d.stats.error)}</strong>
            </div>
          </div>
          {d.uninvoiced > 0 && (
            <div className="notice">
              <History size={18} />
              <span>
                {num(d.uninvoiced)} comenzi plătite fără factură (dinainte de conectare).{' '}
                <button type="button" className="linklike" onClick={backfill} disabled={!c.enabled}>
                  Facturează-le acum
                </button>
              </span>
            </div>
          )}
          <section className="viz-card">
            <header className="viz-head">
              <h3 className="h4">Ultimele facturi</h3>
            </header>
            {!d.recent.length && <p className="dim small">Încă nicio factură. Activează conexiunea și plasează o comandă de test.</p>}
            <ul className="inv-list">
              {d.recent.map((r) => (
                <li key={r.orderId}>
                  <div className="row-between">
                    <span>
                      <strong>{r.invoice.number || r.number}</strong>
                      <span className="dim small">
                        {' '}
                        · {r.company ? `CUI ${r.company}` : r.customer} · {money(r.total)}
                      </span>
                    </span>
                    <StatusTag s={r.invoice.status} />
                  </div>
                  <div className="row-between small">
                    <span className="dim">
                      Comanda {r.number}
                      {r.invoice.eFactura && ` · e-Factura: ${r.invoice.eFactura}`}
                      {r.invoice.attempts > 1 && ` · ${r.invoice.attempts} încercări`}
                    </span>
                    <span className="row-actions">
                      {r.invoice.linkPublic && (
                        <a href={r.invoice.linkPublic} target="_blank" rel="noreferrer" className="linklike with-icon">
                          <ExternalLink size={13} /> Factura
                        </a>
                      )}
                      {['error', 'retry', 'skipped'].includes(r.invoice.status) && (
                        <button type="button" className="linklike with-icon" onClick={() => retry(r.orderId)}>
                          <RotateCcw size={13} /> Reîncearcă
                        </button>
                      )}
                    </span>
                  </div>
                  {r.invoice.error && r.invoice.status !== 'issued' && <p className="form-error small">{r.invoice.error}</p>}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
