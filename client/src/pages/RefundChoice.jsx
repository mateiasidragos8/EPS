// Alegerea clientului la anularea / amânarea unui eveniment: păstrează biletul, banii înapoi sau voucher.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, CalendarClock, Ticket, RotateCcw, Gift, CheckCircle2, Copy } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { Loader, ErrorState } from '../components/ui.jsx';
import { moneyRON } from '../lib/format.js';
import { t, getLocale } from '../lib/i18n.js';

export default function RefundChoice() {
  const { token } = useParams();
  const { data, loading, error, setData } = useApi(`/refund-cases/${token}`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [copied, setCopied] = useState(false);
  if (loading) return <Loader />;
  if (error) return <div className="page container"><ErrorState error={error} /></div>;
  const c = data;
  const fmt = (iso) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(getLocale().locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const choose = async (choice) => {
    setBusy(true);
    setMsg(null);
    try {
      setData(await api(`/refund-cases/${token}`, { method: 'POST', body: { choice } }));
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const OPTIONS = {
    keep: [Ticket, t('Păstrez biletul'), t('Biletele rămân valabile la data nouă. Nu trebuie să faci nimic.')],
    refund: [RotateCcw, t('Banii înapoi'), t('{p} pe cardul folosit la plată, în 3–5 zile lucrătoare.', { p: moneyRON(c.amount) })],
    voucher: [Gift, t('Voucher de {p}', { p: moneyRON(c.voucherValue) }), t('Cu {b}% mai mult, valabil 12 luni la evenimentele organizatorului.', { b: c.voucherBonus })],
  };

  return (
    <div className="page container narrow">
      <div className="confirm-card refund-card">
        {c.type === 'cancel' ? <Ban size={40} /> : <CalendarClock size={40} />}
        <h1 className="h2">{c.type === 'cancel' ? t('{e} a fost anulat', { e: c.event }) : t('{e} a fost amânat', { e: c.event })}</h1>
        {c.type === 'postpone' && <p className="lead">{t('Data nouă: {d}{h}', { d: fmt(c.newStart), h: c.newTime ? `, ${c.newTime}` : '' })}</p>}
        {c.message && <p className="muted">„{c.message}”</p>}
        <p className="dim small">{t('Comanda {n} · {k} bilete · {p}', { n: c.orderNumber, k: c.tickets, p: moneyRON(c.amount) })}</p>

        {c.status === 'pending' ? (
          <>
            <div className="refund-options">
              {c.options.map((o) => {
                const [I, title, desc] = OPTIONS[o];
                return (
                  <button key={o} type="button" className="refund-opt" onClick={() => choose(o)} disabled={busy}>
                    <I size={22} />
                    <span>
                      <strong>{title}</strong>
                      <span className="dim small">{desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="dim small">
              {t('Ai timp până pe {d}. Dacă nu alegi, {x}.', { d: fmt(c.deadline), x: c.defaultAction === 'refund' ? t('primești automat banii înapoi') : t('păstrezi biletul pentru data nouă') })}
            </p>
          </>
        ) : (
          <div className="success-box">
            <CheckCircle2 size={26} />
            <div>
              {c.status === 'refunded' && (
                <>
                  <strong>{t('Rambursare trimisă: {p}', { p: moneyRON(c.refund.amount) })}</strong>
                  <p className="muted small">{t('Ajunge pe card în 3–5 zile lucrătoare. Referință: {r}. Biletele au fost anulate.', { r: c.refund.ref })}</p>
                </>
              )}
              {c.status === 'voucher' && (
                <>
                  <strong>{t('Voucherul tău: {p}', { p: moneyRON(c.voucher.value) })}</strong>
                  <p className="voucher-code mono">
                    {c.voucher.code}
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(c.voucher.code);
                        setCopied(true);
                      }}
                      aria-label={t('Copiază codul')}
                    >
                      <Copy size={14} />
                    </button>
                  </p>
                  <p className="muted small">
                    {copied ? t('Copiat!') : t('Îl introduci la checkout, în câmpul „Cod promoțional”. Valabil până pe {d}.', { d: fmt(c.voucher.validTo) })}
                  </p>
                </>
              )}
              {c.status === 'kept' && <strong>{t('Biletele tale rămân valabile la data nouă. Ne vedem acolo!')}</strong>}
            </div>
          </div>
        )}
        {msg && <p className="form-error">{msg}</p>}
        <Link to="/profil" className="btn btn-glass">
          {t('Biletele mele')}
        </Link>
      </div>
    </div>
  );
}
