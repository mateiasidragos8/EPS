// Panou → Decontări: împărțirea automată a încasărilor, conturile de plată ale organizatorilor, plăți și deconturi.
import { useCallback, useEffect, useState } from 'react';
import { Banknote, Download, Play, Settings2, ShieldCheck, ShieldAlert, Printer, ExternalLink, RotateCcw, ArrowLeft, Plus, Building2 } from 'lucide-react';
import { Field, Check, Modal } from '../../../components/ui.jsx';
import { moneyRON as money, num } from '../../../lib/format.js';
import { BarList, ChartCard } from '../../../components/charts.jsx';

const SCHEDULE = { daily: 'Zilnic', weekly: 'Săptămânal', monthly: 'Lunar (pe 1)', manual: 'Manual' };
const WEEKDAYS = ['duminica', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
const STATUS = { processing: ['În procesare', 'is-wait'], paid: ['Plătită', 'is-ok'], failed: ['Eșuată', 'is-bad'] };
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function Tile({ label, value, hint }) {
  return (
    <div className="viz-tile">
      <span className="dim small">{label}</span>
      <strong>{value}</strong>
      {hint && <span className="dim small">{hint}</span>}
    </div>
  );
}

function Statement({ p, payee, onClose }) {
  if (!p) return null;
  return (
    <Modal open onClose={onClose} title={`Decont ${p.number}`} size="lg">
      <div className="statement">
        <div className="row-between statement-head">
          <div>
            <strong>{p.holder || payee}</strong>
            <span className="dim small d-block">
              CUI {p.cui || '—'} · {p.iban} {p.bank ? `· ${p.bank}` : ''}
            </span>
          </div>
          <div className="statement-meta">
            <span className="dim small">Creat {fmtDate(p.createdAt)}</span>
            <span className={`tag ${STATUS[p.status]?.[1] || ''}`}>{STATUS[p.status]?.[0] || p.status}</span>
          </div>
        </div>
        <div className="viz-table">
          <table>
            <thead>
              <tr>
                <th>Eveniment</th>
                <th>Vândut</th>
                <th>Rețineri</th>
                <th>Net total</th>
                <th>Eliberat acum</th>
              </tr>
            </thead>
            <tbody>
              {p.lines.map((l) => (
                <tr key={l.eventSlug || l.title}>
                  <td>
                    {l.title}
                    <span className="dim small d-block">{num(l.tickets)} bilete</span>
                  </td>
                  <td>{money(l.gross)}</td>
                  <td>
                    −{money(l.fee + l.cardFee + l.commission)}
                    <span className="dim small d-block">
                      comision {money(l.fee)} · card {money(l.cardFee)}
                      {l.commission > 0 ? ` · ambasadori ${money(l.commission)}` : ''}
                    </span>
                  </td>
                  <td>{money(l.net)}</td>
                  <td>
                    <strong>{money(l.released)}</strong>
                  </td>
                </tr>
              ))}
              {p.adjustments.map((a) => (
                <tr key={a.id}>
                  <td colSpan={4}>Ajustare: {a.reason}</td>
                  <td>
                    <strong>{money(a.amount)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row-between statement-total">
          <span>Total transferat</span>
          <strong className="h3">{money(p.amount)}</strong>
        </div>
        <p className="dim small">
          Comisionul și taxa de procesare reținute în această plată: {money(p.feeTotal)} (cu TVA).{' '}
          {p.feeInvoice?.status === 'issued' ? (
            <>
              Factura {p.feeInvoice.number} emisă prin Încasăm{p.feeInvoice.linkPublic && <> · <a href={p.feeInvoice.linkPublic} target="_blank" rel="noreferrer">vezi factura</a></>}.
            </>
          ) : (
            p.feeInvoice?.reason || p.feeInvoice?.error || ''
          )}
        </p>
        <button type="button" className="btn btn-glass btn-sm no-print" onClick={() => window.print()}>
          <Printer size={15} /> Tipărește / PDF
        </button>
      </div>
    </Modal>
  );
}

function AccountForm({ id, account, call, onSaved }) {
  const [f, setF] = useState(() => ({ ...account, feePercent: account.feePercent ?? '', feeFixed: account.feeFixed ?? '' }));
  const [err, setErr] = useState({});
  const [msg, setMsg] = useState(null);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = async (e) => {
    e.preventDefault();
    setErr({});
    setMsg(null);
    try {
      await call(`/admin/payouts/${id}/account`, { method: 'PUT', body: f });
      setMsg('Salvat.');
      onSaved();
    } catch (x) {
      setErr(x.fields || {});
      setMsg(x.message);
    }
  };
  return (
    <form className="form-card admin-form" onSubmit={save}>
      <div className="row-between">
        <h3 className="h4 with-icon">
          <Building2 size={18} /> Cont de plată
        </h3>
        <span className={`tag ${account.verified ? 'is-ok' : 'is-warn'}`}>{account.verified ? 'verificat' : 'neverificat'}</span>
      </div>
      <div className="form-grid">
        <Field label="Denumire firmă" className="span-2">
          <input value={f.legalName} onChange={(e) => set({ legalName: e.target.value })} placeholder="Organizator Events SRL" />
        </Field>
        <Field label="CUI" error={err.cui}>
          <input value={f.cui} onChange={(e) => set({ cui: e.target.value })} placeholder="RO12345678" />
        </Field>
        <Field label="Email financiar">
          <input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label="IBAN" error={err.iban} className="span-2" hint={account.ibanValid ? `${account.bank || 'IBAN valid'}` : 'Verificăm cifrele de control (mod 97).'}>
          <input value={f.iban} onChange={(e) => set({ iban: e.target.value })} placeholder="RO49 AAAA 1B31 0075 9384 0000" className="mono" />
        </Field>
      </div>
      <Check checked={f.verified} onChange={(v) => set({ verified: v })} error={err.verified}>
        Firmă verificată (KYC: act constitutiv, extras de cont pe numele firmei) — doar conturile verificate primesc plăți
      </Check>

      <fieldset className="fieldset">
        <legend className="dim small">Când primește banii</legend>
        <div className="seg-toggle" role="radiogroup" aria-label="Regula de rezervă">
          {[
            ['after_event', 'După eveniment'],
            ['rolling', 'La N zile după vânzare'],
          ].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={f.holdMode === v} className={f.holdMode === v ? 'is-active' : ''} onClick={() => set({ holdMode: v })}>
              {l}
            </button>
          ))}
        </div>
        <div className="form-grid sm-grid3">
          {f.holdMode === 'after_event' ? (
            <>
              <Field label="Zile după eveniment" hint="Risc de anulare / chargeback">
                <input type="number" min="0" max="60" value={f.holdDaysAfterEvent} onChange={(e) => set({ holdDaysAfterEvent: e.target.value })} />
              </Field>
              <Field label="Avans înainte (%)" hint="Disponibil înainte de eveniment">
                <input type="number" min="0" max="80" value={f.advancePercent} onChange={(e) => set({ advancePercent: e.target.value })} />
              </Field>
              <Field label="Avansul după (zile)" hint="de la vânzare">
                <input type="number" min="0" max="60" value={f.rollingDays} onChange={(e) => set({ rollingDays: e.target.value })} />
              </Field>
            </>
          ) : (
            <Field label="Zile după vânzare" hint="Pentru organizatori de încredere">
              <input type="number" min="0" max="60" value={f.rollingDays} onChange={(e) => set({ rollingDays: e.target.value })} />
            </Field>
          )}
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="dim small">Plăți și comision</legend>
        <div className="form-grid sm-grid3">
          <Field label="Program">
            <select value={f.schedule} onChange={(e) => set({ schedule: e.target.value })}>
              {Object.entries(SCHEDULE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          {f.schedule === 'weekly' && (
            <Field label="Ziua">
              <select value={f.payoutWeekday} onChange={(e) => set({ payoutWeekday: Number(e.target.value) })}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Prag minim (RON)">
            <input type="number" min="0" value={f.minPayout} onChange={(e) => set({ minPayout: e.target.value })} />
          </Field>
          <Field label="Comision (%)" hint="Gol = implicit">
            <input type="number" min="0" max="30" step="0.1" value={f.feePercent} onChange={(e) => set({ feePercent: e.target.value })} />
          </Field>
          <Field label="+ RON / bilet" hint="Gol = implicit">
            <input type="number" min="0" max="50" step="0.5" value={f.feeFixed} onChange={(e) => set({ feeFixed: e.target.value })} />
          </Field>
        </div>
      </fieldset>
      <button className="btn btn-primary">Salvează contul</button>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

function Detail({ id, call, onBack }) {
  const [d, setD] = useState(null);
  const [stmt, setStmt] = useState(null);
  const [adj, setAdj] = useState({ amount: '', reason: '' });
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => call(`/admin/payouts/${id}`).then(setD).catch((e) => setMsg(e.message)), [call, id]);
  useEffect(() => {
    load();
  }, [load]);
  // plățile în procesare se confirmă în câteva secunde (demo): reîmprospătăm
  useEffect(() => {
    if (!d?.payouts.some((p) => p.status === 'processing' || p.feeInvoice?.status === 'processing')) return undefined;
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [d, load]);
  if (!d) return msg ? <p className="form-error">{msg}</p> : null;
  const b = d.balance;
  const payNow = async () => {
    setMsg(null);
    try {
      const p = await call(`/admin/payouts/${id}/run`, { method: 'POST' });
      setMsg(`Plata ${p.number} (${money(p.amount)}) a pornit spre ${p.iban}.`);
      load();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const addAdj = async (e) => {
    e.preventDefault();
    try {
      await call(`/admin/payouts/${id}/adjust`, { method: 'POST', body: { amount: Number(adj.amount), reason: adj.reason } });
      setAdj({ amount: '', reason: '' });
      load();
    } catch (x) {
      setMsg(x.message);
    }
  };
  const mark = async (p, status) => {
    const reason = status === 'failed' ? window.prompt('Motivul (apare în istoric):', 'IBAN respins de bancă') : null;
    if (status === 'failed' && reason === null) return;
    await call(`/admin/payout/${p.id}/mark`, { method: 'POST', body: { status, reason } });
    load();
  };
  const retryInvoice = async (p) => {
    await call(`/admin/payout/${p.id}/fee-invoice`, { method: 'POST' });
    load();
  };

  return (
    <div className="dash">
      <div className="row-between">
        <button type="button" className="link-arrow is-back linklike" onClick={onBack}>
          <ArrowLeft size={16} /> Toți organizatorii
        </button>
        {!d.payee.house && (
          <button type="button" className="btn btn-primary btn-sm" onClick={payNow} disabled={b.available <= 0 || !d.account.verified}>
            <Banknote size={15} /> Plătește acum {money(Math.max(0, b.available))}
          </button>
        )}
      </div>
      <div className="dash-top">
        <div className="viz-hero">
          <span className="dim small">{d.payee.name} · disponibil pentru plată</span>
          <strong>{money(Math.max(0, b.available))}</strong>
          <span className="dim small">{d.nextPayout ? `Următoarea plată automată: ${fmtDate(d.nextPayout)}` : d.payee.house ? 'Evenimente proprii (nu se plătesc)' : d.account.verified ? 'Plăți manuale' : 'Contul trebuie verificat'}</span>
        </div>
        <div className="viz-tiles">
          <Tile label="Vândut brut" value={money(b.gross)} hint={`${num(b.tickets)} bilete · ${num(b.orders)} vânzări`} />
          <Tile label="Comision platformă" value={money(b.fee)} />
          <Tile label="Taxe card" value={money(b.cardFee)} hint="estimate" />
          <Tile label="Rezervat" value={money(b.pending)} hint="se eliberează după regulă" />
          <Tile label="Plătit" value={money(b.paidOut)} hint={b.inFlight ? `+ ${money(b.inFlight)} în curs` : null} />
        </div>
      </div>
      {msg && <p className="notice small">{msg}</p>}

      <div className="dash-grid dash-grid-2">
        <div className="dash-stack">
          <ChartCard title="Pe evenimente" subtitle="net = vândut − comision − taxă card − ambasadori" table={{ rows: b.events, columns: [{ key: 'title', label: 'Eveniment' }, { key: 'gross', label: 'Vândut', format: money }, { key: 'net', label: 'Net', format: money }, { key: 'released', label: 'Eliberat', format: money }] }}>
            <BarList items={b.events.map((e) => ({ label: e.title, value: e.net, sub: `eliberat ${money(e.released)}` }))} format={money} empty="Nicio vânzare încă." />
          </ChartCard>
          <ChartCard title="Eliberări viitoare" subtitle="când devin disponibili banii rezervați" table={{ rows: b.upcoming, columns: [{ key: 'day', label: 'Data' }, { key: 'amount', label: 'Suma', format: money }] }}>
            <BarList items={b.upcoming.map((u) => ({ label: fmtDate(u.day), value: u.amount }))} format={money} empty="Nimic rezervat." />
          </ChartCard>
          <section className="viz-card">
            <header className="viz-head">
              <h3 className="h4">Plăți</h3>
            </header>
            {!d.payouts.length && <p className="dim small">Nicio plată încă.</p>}
            <ul className="inv-list">
              {d.payouts.map((p) => (
                <li key={p.id}>
                  <div className="row-between">
                    <span>
                      <strong>{p.number}</strong>
                      <span className="dim small">
                        {' '}
                        · {fmtDate(p.createdAt)} · {p.iban}
                      </span>
                    </span>
                    <span className="row-actions">
                      <strong>{money(p.amount)}</strong>
                      <span className={`tag ${STATUS[p.status]?.[1] || ''}`}>{STATUS[p.status]?.[0]}</span>
                    </span>
                  </div>
                  <div className="row-between small">
                    <span className="dim">
                      {p.bankRef ? `Ref. ${p.bankRef}` : p.failReason || (p.mode === 'export' ? 'Așteaptă confirmarea băncii' : 'Transfer în curs')}
                      {p.feeInvoice?.status === 'issued' && ` · factură comision ${p.feeInvoice.number}`}
                    </span>
                    <span className="row-actions">
                      <button type="button" className="linklike" onClick={() => setStmt(p)}>
                        Decont
                      </button>
                      {p.feeInvoice?.linkPublic && (
                        <a className="linklike with-icon" href={p.feeInvoice.linkPublic} target="_blank" rel="noreferrer">
                          <ExternalLink size={12} /> Factura
                        </a>
                      )}
                      {p.feeInvoice?.status === 'error' && (
                        <button type="button" className="linklike with-icon" onClick={() => retryInvoice(p)}>
                          <RotateCcw size={12} /> Factura
                        </button>
                      )}
                      {p.status === 'processing' && p.mode === 'export' && (
                        <>
                          <button type="button" className="linklike" onClick={() => mark(p, 'paid')}>
                            Confirmă plătită
                          </button>
                          <button type="button" className="linklike" onClick={() => mark(p, 'failed')}>
                            Eșuată
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                  {p.feeInvoice?.status === 'error' && <p className="form-error small">Factura de comision: {p.feeInvoice.error}</p>}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="dash-stack">
          {!d.payee.house && <AccountForm key={d.account.updatedAt || 'new'} id={id} account={d.account} call={call} onSaved={load} />}
          {!d.payee.house && (
            <form className="form-card admin-form" onSubmit={addAdj}>
              <h3 className="h4">Ajustare</h3>
              <p className="dim small">Rambursări, penalități, bonusuri. Intră în următoarea plată și apare în decont.</p>
              <div className="input-group">
                <input type="number" step="0.01" value={adj.amount} onChange={(e) => setAdj((a) => ({ ...a, amount: e.target.value }))} placeholder="−25" aria-label="Suma (RON)" />
                <input value={adj.reason} onChange={(e) => setAdj((a) => ({ ...a, reason: e.target.value }))} placeholder="Motiv" aria-label="Motiv" />
                <button className="btn btn-glass btn-sm">
                  <Plus size={14} /> Adaugă
                </button>
              </div>
            </form>
          )}
          <section className="viz-card">
            <header className="viz-head">
              <h3 className="h4">Registru</h3>
            </header>
            <ul className="inv-list ledger">
              {d.ledger.map((r) => (
                <li key={r.id}>
                  {r.type === 'adjustment' ? (
                    <div className="row-between small">
                      <span>Ajustare · {r.reason}</span>
                      <strong>{money(r.amount)}</strong>
                    </div>
                  ) : (
                    <div className="row-between small">
                      <span>
                        {r.orderNumber} · {r.eventTitle}
                        <span className="dim">
                          {' '}
                          · {money(r.gross)} − {money(r.fee + r.cardFee + r.commission)}
                        </span>
                      </span>
                      <strong>{money(r.net)}</strong>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <Statement p={stmt} payee={d.payee.name} onClose={() => setStmt(null)} />
    </div>
  );
}

function SettingsForm({ s, call, onSaved }) {
  const [f, setF] = useState(s);
  const [msg, setMsg] = useState(null);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = async (e) => {
    e.preventDefault();
    await call('/admin/payouts-settings', { method: 'PUT', body: f });
    setMsg('Salvat. Se aplică vânzărilor de acum înainte.');
    onSaved();
  };
  return (
    <form className="form-card admin-form" onSubmit={save}>
      <h3 className="h4 with-icon">
        <Settings2 size={18} /> Comisionul platformei (implicit)
      </h3>
      <div className="form-grid sm-grid3">
        <Field label="Comision (%)">
          <input type="number" step="0.1" min="0" max="30" value={f.feePercent} onChange={(e) => set({ feePercent: e.target.value })} />
        </Field>
        <Field label="+ RON / bilet">
          <input type="number" step="0.5" min="0" max="50" value={f.feeFixed} onChange={(e) => set({ feeFixed: e.target.value })} />
        </Field>
        <Field label="TVA factură comision (%)">
          <input type="number" min="0" max="25" value={f.feeVatRate} onChange={(e) => set({ feeVatRate: e.target.value })} />
        </Field>
        <Field label="Taxă card estimată (%)">
          <input type="number" step="0.05" min="0" max="5" value={f.cardFeePercent} onChange={(e) => set({ cardFeePercent: e.target.value })} />
        </Field>
        <Field label="+ RON / comandă">
          <input type="number" step="0.05" min="0" max="5" value={f.cardFeeFixed} onChange={(e) => set({ cardFeeFixed: e.target.value })} />
        </Field>
        <Field label="Taxa cardului o plătește">
          <select value={f.cardFeePayer} onChange={(e) => set({ cardFeePayer: e.target.value })}>
            <option value="organizer">organizatorul</option>
            <option value="platform">platforma (inclusă în comision)</option>
          </select>
        </Field>
      </div>
      <Check checked={f.invoiceFees} onChange={(v) => set({ invoiceFees: v })}>
        Emite automat factura de comision prin Încasăm la fiecare plată (necesită Facturare → NIBIRU conectat)
      </Check>
      <button className="btn btn-primary">Salvează</button>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

export default function Payouts({ call }) {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => call('/admin/payouts').then(setD).catch((e) => setMsg(e.message)), [call]);
  useEffect(() => {
    if (!open) load();
  }, [load, open]);

  if (open) return <Detail id={open} call={call} onBack={() => setOpen(null)} />;
  if (!d) return msg ? <p className="form-error">{msg}</p> : null;
  const o = d.overview;
  const runAll = async () => {
    const r = await call('/admin/payouts-run', { method: 'POST' });
    setMsg(`${r.made.length} plăți pornite (${money(r.made.reduce((s, p) => s + p.amount, 0))}).${r.errors.length ? ` Sărite: ${r.errors.map((e) => `${e.payee} — ${e.error}`).join(' · ')}` : ''}`);
    load();
  };
  const exportCsv = async () => {
    const res = await fetch('/api/admin/payouts-export.csv', { headers: { 'x-admin-key': sessionStorage.getItem('nb_admin') || '' } });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `plati-organizatori-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="dash">
      <div className="dash-filters">
        <button type="button" className="btn btn-primary btn-sm" onClick={runAll}>
          <Play size={15} /> Rulează plățile acum
        </button>
        <button type="button" className="btn btn-glass btn-sm" onClick={exportCsv}>
          <Download size={15} /> Fișier plăți (CSV)
        </button>
        <button type="button" className={`viz-toggle ${showSettings ? 'is-on' : ''}`} onClick={() => setShowSettings((x) => !x)} aria-pressed={showSettings}>
          <Settings2 size={14} /> Comision: {d.settings.feePercent}% + {d.settings.feeFixed} RON/bilet
        </button>
        <p className="dim small">
          {d.mode === 'export' ? 'Mod export: descarci fișierul, îl încarci în internet banking și confirmi plățile.' : 'Demo: transferurile bancare sunt simulate și se confirmă în câteva secunde.'}
        </p>
      </div>
      {msg && <p className="notice small">{msg}</p>}
      {showSettings && <SettingsForm s={d.settings} call={call} onSaved={load} />}

      <div className="dash-top">
        <div className="viz-hero">
          <span className="dim small">De plătit organizatorilor acum</span>
          <strong>{money(o.owedAvailable)}</strong>
          <span className="dim small">+ {money(o.owedPending)} rezervați până după evenimente</span>
        </div>
        <div className="viz-tiles">
          <Tile label="Vânzări brute" value={money(o.gross)} hint="fără cashless și revânzări" />
          <Tile label="Comisioane platformă" value={money(o.platformFees)} />
          <Tile label="Taxe card (estim.)" value={money(o.cardFees)} />
          <Tile label="Ambasadori" value={money(o.commissions)} />
          <Tile label="Plătit organizatorilor" value={money(o.paidOut)} hint={o.inFlight ? `+ ${money(o.inFlight)} în curs` : null} />
        </div>
      </div>

      <section className="viz-card">
        <header className="viz-head">
          <div>
            <h3 className="h4">Organizatori</h3>
            <p className="dim small">Fiecare vânzare se împarte automat: organizatorul primește netul, platforma comisionul.</p>
          </div>
        </header>
        <div className="viz-table payees">
          <table>
            <thead>
              <tr>
                <th>Organizator</th>
                <th>Vândut</th>
                <th>Net</th>
                <th>Disponibil</th>
                <th>Rezervat</th>
                <th>Plătit</th>
                <th>Următoarea plată</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.payees.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <span className="d-block small">
                      {p.house ? (
                        <span className="dim">casa (evenimente proprii)</span>
                      ) : p.verified ? (
                        <span className="ok-text with-icon">
                          <ShieldCheck size={12} /> {p.bank || 'verificat'} · {SCHEDULE[p.schedule]}
                        </span>
                      ) : (
                        <span className="with-icon warn-text">
                          <ShieldAlert size={12} /> date de plată lipsă
                        </span>
                      )}
                    </span>
                  </td>
                  <td>{money(p.gross)}</td>
                  <td>{money(p.net)}</td>
                  <td>
                    <strong>{p.house ? '—' : money(Math.max(0, p.available))}</strong>
                  </td>
                  <td>{p.house ? '—' : money(p.pending)}</td>
                  <td>{p.house ? '—' : money(p.paidOut + p.inFlight)}</td>
                  <td>{p.nextPayout ? fmtDate(p.nextPayout) : '—'}</td>
                  <td>
                    <button type="button" className="btn btn-glass btn-sm" onClick={() => setOpen(p.id)}>
                      Detalii
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {d.recent.length > 0 && (
        <section className="viz-card">
          <header className="viz-head">
            <h3 className="h4">Ultimele plăți</h3>
          </header>
          <ul className="inv-list">
            {d.recent.map((p) => (
              <li key={p.id}>
                <div className="row-between">
                  <span>
                    <strong>{p.number}</strong>
                    <span className="dim small">
                      {' '}
                      · {d.payees.find((x) => x.id === p.payee)?.name || p.payee} · {fmtDate(p.createdAt)} · {p.iban}
                    </span>
                  </span>
                  <span className="row-actions">
                    <strong>{money(p.amount)}</strong>
                    <span className={`tag ${STATUS[p.status]?.[1] || ''}`}>{STATUS[p.status]?.[0]}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
