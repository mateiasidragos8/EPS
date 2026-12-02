// Casa de bilete pe telefon (ecran complet): tură → bilete → plată (Tap to Pay / numerar / terminal) → bilet.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, Nfc, Banknote, CreditCard, Printer, Smartphone, Mail, CheckCircle2, Plus, Minus, LogOut, RotateCcw, User } from 'lucide-react';
import { api, storage } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { moneyRON as money, num } from '../../lib/format.js';

const PAY = [
  ['tap', 'Tap to Pay', Nfc],
  ['cash', 'Numerar', Banknote],
  ['terminal', 'Terminal', CreditCard],
];

function PrintedTicket({ t, org }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    QRCode.toDataURL(t.print, { margin: 1, width: 360, errorCorrectionLevel: 'M' }).then(setUrl);
  }, [t.print]);
  return (
    <div className="bo-ticket">
      <strong>{t.title}</strong>
      <span>{t.tierName}</span>
      <span className="small">
        {t.start} · {t.time}
      </span>
      {url && <img src={url} alt={`QR ${t.code}`} width={180} height={180} />}
      <span className="mono small">{t.code}</span>
      <span className="small">{org}</span>
    </div>
  );
}

export default function BoxOffice() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const org = params.get('org') || storage.get('nb_org');
  const [d, setD] = useState(null);
  const [eventSlug, setEventSlug] = useState(params.get('event') || '');
  const [opts, setOpts] = useState(null);
  const [qty, setQty] = useState({});
  const [float, setFloat] = useState('200');
  const [customer, setCustomer] = useState({ name: '', phone: '', email: '' });
  const [showCustomer, setShowCustomer] = useState(false);
  const [delivery, setDelivery] = useState('print');
  const [pay, setPay] = useState(null); // tap | cash | terminal (overlay)
  const [received, setReceived] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [report, setReport] = useState(null);
  const [counted, setCounted] = useState('');
  const [closing, setClosing] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (ready && !user) navigate(`/auth?next=${encodeURIComponent(`/organizator/casa${window.location.search}`)}`, { replace: true });
  }, [ready, user, navigate]);
  const load = useCallback(() => {
    if (!org) return;
    api(`/org/${org}/box`)
      .then((x) => {
        setD(x);
        if (!eventSlug && x.events[0]) setEventSlug(x.events[0].slug);
      })
      .catch((e) => setMsg(e.message));
  }, [org, eventSlug]);
  useEffect(() => {
    if (user) load();
  }, [user, load]);
  const loadOpts = useCallback(() => {
    if (org && eventSlug) api(`/org/${org}/box/events/${eventSlug}`).then(setOpts).catch((e) => setMsg(e.message));
  }, [org, eventSlug]);
  useEffect(() => {
    setQty({});
    loadOpts();
  }, [loadOpts]);

  const lines = useMemo(() => (opts?.options || []).filter((o) => qty[o.id] > 0).map((o) => ({ ...o, qty: qty[o.id] })), [opts, qty]);
  const total = lines.reduce((s, o) => s + o.price * o.qty, 0);
  const count = lines.reduce((s, o) => s + o.qty, 0);
  const change = pay === 'cash' && Number(received) >= total ? Math.round((Number(received) - total) * 100) / 100 : null;

  if (!org) return <div className="bo"><p className="bo-empty">Alege un organizator din <Link to="/organizator">portal</Link>.</p></div>;
  if (!d) return <div className="bo"><p className="bo-empty">{msg || 'Se încarcă…'}</p></div>;

  const openShift = async () => {
    setMsg(null);
    try {
      await api(`/org/${org}/box/shifts`, { method: 'POST', body: { float: Number(float) || 0 } });
      load();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const sell = async (method) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/org/${org}/box/sale`, {
        method: 'POST',
        body: { shiftId: d.shift.id, eventSlug, items: lines.map((l) => ({ id: l.id, qty: l.qty })), payment: method, cashReceived: method === 'cash' ? Number(received) : undefined, customer, delivery },
      });
      setDone(r);
      setPay(null);
      setQty({});
      setReceived('');
      setCustomer({ name: '', phone: '', email: '' });
      setShowCustomer(false);
      setD((x) => ({ ...x, shift: r.shift }));
      loadOpts();
    } catch (e) {
      setMsg(e.message);
      setPay(null);
    } finally {
      setBusy(false);
    }
  };
  const startPay = (method) => {
    setMsg(null);
    setPay(method);
    // Tap to Pay: în producție, SDK-ul procesatorului (SoftPOS) citește cardul prin NFC; aici simulăm citirea
    if (method === 'tap') setTimeout(() => sell('tap'), 1800);
  };
  const closeShift = async () => {
    const r = await api(`/org/${org}/box/shifts/${d.shift.id}/close`, { method: 'POST', body: { countedCash: Number(counted) || 0 } });
    setReport(r);
    setClosing(false);
    setCounted('');
    load();
  };

  return (
    <div className="bo">
      <header className="bo-head">
        <Link to={`/organizator?org=${org}`} className="icon-btn" aria-label="Înapoi la portal">
          <ArrowLeft size={18} />
        </Link>
        <div className="bo-title">
          <strong>Casa · {d.tenant.name}</strong>
          {d.shift && (
            <span className="small dim">
              {d.shift.operator} · {d.shift.sales} vânzări · {money(d.shift.total)}
            </span>
          )}
        </div>
        <select
          value={eventSlug}
          onChange={(e) => {
            setEventSlug(e.target.value);
            setParams({ org, event: e.target.value });
          }}
          aria-label="Eveniment"
        >
          {d.events.map((e) => (
            <option key={e.slug} value={e.slug}>
              {e.title}
            </option>
          ))}
        </select>
      </header>

      {report ? (
        <div className="bo-body">
          <div className="bo-card">
            <h2 className="h3">Raport tură</h2>
            <dl className="forecast-facts">
              <div>
                <dt className="dim small">Vânzări</dt>
                <dd>
                  {report.sales} · {num(report.tickets)} bilete
                </dd>
              </div>
              <div>
                <dt className="dim small">Total</dt>
                <dd>{money(report.total)}</dd>
              </div>
              {report.byMethod.map((m) => (
                <div key={m.method}>
                  <dt className="dim small">{m.label}</dt>
                  <dd>
                    {money(m.total)} <span className="dim small">({m.count})</span>
                  </dd>
                </div>
              ))}
              <div>
                <dt className="dim small">Numerar așteptat</dt>
                <dd>{money(report.expectedCash)}</dd>
              </div>
              <div>
                <dt className="dim small">Numărat</dt>
                <dd>{money(report.countedCash)}</dd>
              </div>
              <div>
                <dt className="dim small">Diferență</dt>
                <dd className={report.difference === 0 ? 'ok-text' : 'bad-text'}>{money(report.difference)}</dd>
              </div>
            </dl>
            <p className="dim small">{report.receiptsNote}</p>
            <button type="button" className="btn btn-primary btn-block" onClick={() => setReport(null)}>
              <RotateCcw size={16} /> Tură nouă
            </button>
          </div>
        </div>
      ) : !d.shift ? (
        <div className="bo-body">
          <div className="bo-card">
            <h2 className="h3">Deschide tura</h2>
            <label className="field">
              <span className="field-label">Fond de numerar în sertar (RON)</span>
              <input type="number" min="0" value={float} onChange={(e) => setFloat(e.target.value)} inputMode="decimal" />
            </label>
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={openShift}>
              Începe vânzarea
            </button>
            {msg && <p className="form-error small">{msg}</p>}
          </div>
        </div>
      ) : done ? (
        <div className="bo-body">
          <div className="bo-card bo-done">
            <CheckCircle2 size={56} className="ok-text" />
            <h2 className="h3">Plătit · {money(done.order.total)}</h2>
            {done.order.change !== null && done.order.change !== undefined && <p className="bo-change">Rest: {money(done.order.change)}</p>}
            {done.sent.length > 0 && <p className="dim">Trimis pe {done.sent.join(' + ')}</p>}
            <div className="bo-tickets print-area">
              {done.tickets.map((t) => (
                <PrintedTicket key={t.id} t={t} org={d.tenant.name} />
              ))}
            </div>
            <div className="btn-row no-print">
              <button type="button" className="btn btn-glass" onClick={() => window.print()}>
                <Printer size={16} /> Tipărește
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setDone(null)}>
                Vânzare nouă
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="bo-body">
            {opts?.options.map((o) => {
              const q = qty[o.id] || 0;
              const max = o.available ?? 99;
              return (
                <div key={o.id} className={`bo-opt ${q ? 'is-on' : ''}`} style={o.color ? { '--c': o.color } : undefined}>
                  <span className="bo-opt-main">
                    <strong>{o.name}</strong>
                    <span className="small dim">
                      {money(o.price)} · {o.available === null ? '—' : `${num(o.available)} libere`}
                    </span>
                  </span>
                  <span className="bo-stepper">
                    <button type="button" onClick={() => setQty((x) => ({ ...x, [o.id]: Math.max(0, q - 1) }))} disabled={!q} aria-label={`Mai puține ${o.name}`}>
                      <Minus size={20} />
                    </button>
                    <output>{q}</output>
                    <button type="button" onClick={() => setQty((x) => ({ ...x, [o.id]: Math.min(max, q + 1, 10) }))} disabled={q >= Math.min(max, 10)} aria-label={`Mai multe ${o.name}`}>
                      <Plus size={20} />
                    </button>
                  </span>
                </div>
              );
            })}
            <button type="button" className="linklike with-icon small bo-customer-toggle" onClick={() => setShowCustomer((x) => !x)}>
              <User size={14} /> {showCustomer ? 'Ascunde datele clientului' : 'Date client (opțional: bilet pe SMS / email, factură)'}
            </button>
            {showCustomer && (
              <div className="bo-customer">
                <input value={customer.name} onChange={(e) => setCustomer((c) => ({ ...c, name: e.target.value }))} placeholder="Nume" aria-label="Nume" />
                <input value={customer.phone} onChange={(e) => setCustomer((c) => ({ ...c, phone: e.target.value }))} placeholder="Telefon" inputMode="tel" aria-label="Telefon" />
                <input value={customer.email} onChange={(e) => setCustomer((c) => ({ ...c, email: e.target.value }))} placeholder="Email (pentru factură)" inputMode="email" aria-label="Email" />
              </div>
            )}
            <div className="seg-toggle bo-delivery" role="radiogroup" aria-label="Livrare bilet">
              {[
                ['print', 'Tipărit', Printer],
                ['sms', 'SMS', Smartphone],
                ['email', 'Email', Mail],
              ].map(([v, l, I]) => (
                <button key={v} type="button" role="radio" aria-checked={delivery === v} className={delivery === v ? 'is-active' : ''} onClick={() => setDelivery(v)} disabled={(v === 'sms' && !customer.phone) || (v === 'email' && !customer.email)}>
                  <I size={14} /> {l}
                </button>
              ))}
            </div>
            {msg && <p className="form-error">{msg}</p>}
          </div>

          <footer className="bo-foot">
            <div className="row-between">
              <span className="dim">{count ? `${count} bilete` : 'Alege biletele'}</span>
              <strong className="bo-total">{money(total)}</strong>
            </div>
            <div className="bo-pay">
              {PAY.map(([k, l, I]) => (
                <button key={k} type="button" className={`bo-pay-btn is-${k}`} disabled={!count || busy} onClick={() => startPay(k)}>
                  <I size={22} /> {l}
                </button>
              ))}
            </div>
            <button type="button" className="linklike small with-icon bo-close" onClick={() => setClosing(true)}>
              <LogOut size={13} /> Închide tura
            </button>
          </footer>
        </>
      )}

      {pay && (
        <div className="bo-overlay" role="dialog" aria-label="Plată">
          <div className="bo-card">
            {pay === 'tap' && (
              <>
                <div className="bo-nfc" aria-hidden="true">
                  <Nfc size={48} />
                </div>
                <h2 className="h3">Apropie cardul sau telefonul</h2>
                <p className="bo-amount">{money(total)}</p>
                <p className="dim small">Demo: citirea cardului e simulată. În producție, plata se face prin SDK-ul Tap to Pay al procesatorului (SoftPOS), direct pe acest telefon.</p>
              </>
            )}
            {pay === 'cash' && (
              <>
                <h2 className="h3">Numerar · {money(total)}</h2>
                <label className="field">
                  <span className="field-label">Primit de la client</span>
                  <input type="number" min="0" value={received} onChange={(e) => setReceived(e.target.value)} inputMode="decimal" autoFocus />
                </label>
                <div className="bo-quick">
                  {[total, 50, 100, 200, 500].filter((v, i, a) => v >= total && a.indexOf(v) === i).map((v) => (
                    <button key={v} type="button" className="btn btn-ghost btn-sm" onClick={() => setReceived(String(v))}>
                      {v === total ? 'Exact' : `${v} RON`}
                    </button>
                  ))}
                </div>
                <p className="bo-change">{change !== null ? `Rest: ${money(change)}` : ' '}</p>
                <button type="button" className="btn btn-primary btn-lg btn-block" disabled={change === null || busy} onClick={() => sell('cash')}>
                  Încasat
                </button>
              </>
            )}
            {pay === 'terminal' && (
              <>
                <h2 className="h3">Terminal POS · {money(total)}</h2>
                <p className="dim">Încasează suma pe terminalul tău, apoi confirmă.</p>
                <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => sell('terminal')}>
                  Plata a trecut
                </button>
              </>
            )}
            {pay !== 'tap' && (
              <button type="button" className="btn btn-ghost btn-block" onClick={() => setPay(null)}>
                Renunță
              </button>
            )}
          </div>
        </div>
      )}

      {closing && (
        <div className="bo-overlay" role="dialog" aria-label="Închide tura">
          <div className="bo-card">
            <h2 className="h3">Închide tura</h2>
            <p className="dim small">
              Numerar așteptat în sertar: {money(d.shift.expectedCash)} (fond {money(d.shift.float)} + vânzări cash)
            </p>
            <label className="field">
              <span className="field-label">Numerar numărat (RON)</span>
              <input type="number" min="0" value={counted} onChange={(e) => setCounted(e.target.value)} inputMode="decimal" autoFocus />
            </label>
            <button type="button" className="btn btn-primary btn-block" onClick={closeShift}>
              Închide și vezi raportul
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => setClosing(false)}>
              Renunță
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
