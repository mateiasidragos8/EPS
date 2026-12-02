// Upgrade după cumpărare: categorie mai bună / loc mai bun (plătești diferența) sau licitație pentru ultimele locuri.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpCircle, Gavel, Check as CheckIcon, Clock } from 'lucide-react';
import { api } from '../lib/api.js';
import { Modal, Loader } from './ui.jsx';
import { money, moneyBoth } from '../lib/format.js';
import { t } from '../lib/i18n.js';

const left = (iso) => {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return t('s-a încheiat');
  const h = Math.floor(ms / 3_600_000);
  return h >= 48 ? t('{n} zile', { n: Math.floor(h / 24) }) : h >= 24 ? t('1 zi') : h >= 1 ? t('{n} h', { n: h }) : t('{n} min', { n: Math.max(1, Math.floor(ms / 60_000)) });
};

export default function UpgradeModal({ ticket, onClose, onDone }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [bid, setBid] = useState({});
  const [done, setDone] = useState(null);
  const load = () => api(`/tickets/${ticket.id}/upgrades`).then(setD).catch((e) => setMsg(e.message));
  useEffect(() => {
    load();
  }, [ticket.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const upgrade = async (body, price) => {
    if (!window.confirm(t('Plătești {p} pentru upgrade. Continui?', { p: moneyBoth(price) }))) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/tickets/${ticket.id}/upgrade`, { method: 'POST', body });
      setDone(r);
      onDone?.();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const placeBid = async (a) => {
    setMsg(null);
    try {
      await api(`/upgrade-auctions/${a.id}/bid`, { method: 'POST', body: { ticketId: ticket.id, amount: Number(bid[a.id]) } });
      load();
    } catch (e) {
      setMsg(e.message);
    }
  };

  return (
    <Modal open onClose={onClose} title={t('Upgrade bilet')}>
      {!d ? (
        <Loader />
      ) : done ? (
        <div className="success-box">
          <CheckIcon size={26} />
          <div>
            <strong>{t('Upgrade reușit: {n}', { n: done.ticket.tierName })}</strong>
            <p className="muted small">{t('Ai plătit {p}. Biletul nou, cu QR nou, e în cont; cel vechi nu mai e valabil.', { p: money(done.order.total) })}</p>
          </div>
        </div>
      ) : (
        <div className="upg">
          <p className="muted small">
            {ticket.title} · {t(ticket.tierName || '')}
          </p>
          {!d.enabled || (!d.tiers.length && !d.seats.length && !d.auctions.length) ? <p className="dim">{t('Momentan nu există upgrade-uri disponibile pentru acest bilet.')}</p> : null}
          {d.tiers.map((o) => (
            <div key={o.to} className="upg-offer">
              <span>
                <strong>{t(o.name)}</strong>
                {o.perks?.length > 0 && <span className="dim small d-block">{o.perks.map((p) => t(p)).join(' · ')}</span>}
                {o.available < 20 && <span className="tag is-warn">{t('Doar {n} rămase', { n: o.available })}</span>}
              </span>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => upgrade({ to: o.to }, o.price)}>
                <ArrowUpCircle size={15} /> +{money(o.price)}
              </button>
            </div>
          ))}
          {d.seats.map((o) => (
            <div key={o.categoryId} className="upg-offer">
              <span className="with-icon">
                <i className="seat-dot" style={{ background: o.color }} />
                <span>
                  <strong>{t(o.name)}</strong>
                  <span className="dim small d-block">{t('cel mai bun loc liber din categorie · {n} libere', { n: o.available })}</span>
                </span>
              </span>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => upgrade({ categoryId: o.categoryId }, o.price)}>
                <ArrowUpCircle size={15} /> +{money(o.price)}
              </button>
            </div>
          ))}
          {d.auctions.map((a) => (
            <div key={a.id} className="upg-auction">
              <div className="row-between">
                <strong className="with-icon">
                  <Gavel size={16} /> {t('Licitație: ultimele {n} locuri {x}', { n: a.slots, x: t(a.name) })}
                </strong>
                <span className="dim small with-icon">
                  <Clock size={13} /> {left(a.endsAt)}
                </span>
              </div>
              <span className="small">
                {a.myBid
                  ? a.winning
                    ? t('Oferta ta ({p}) e printre câștigătoare acum.', { p: money(a.myBid) })
                    : t('Oferta ta ({p}) a fost depășită.', { p: money(a.myBid) })
                  : t('{n} oferte până acum.', { n: a.bids })}{' '}
                {t('Ca să intri printre câștigători: cel puțin {p}.', { p: money(a.threshold) })}
              </span>
              {d.savedCard ? (
                <div className="input-group">
                  <input type="number" min={a.threshold} value={bid[a.id] ?? ''} onChange={(e) => setBid((b) => ({ ...b, [a.id]: e.target.value }))} placeholder={String(a.threshold)} aria-label={t('Oferta ta (RON)')} />
                  <button type="button" className="btn btn-glass btn-sm" onClick={() => placeBid(a)} disabled={!bid[a.id]}>
                    {a.myBid ? t('Crește oferta') : t('Licitează')}
                  </button>
                </div>
              ) : (
                <Link to="/profil#card" className="small" onClick={onClose}>
                  {t('Salvează un card ca să licitezi (se debitează doar dacă câștigi).')}
                </Link>
              )}
              {d.savedCard && <span className="dim small">{t('Plătești doar dacă câștigi, cu {c}.', { c: d.savedCard })}</span>}
            </div>
          ))}
          {msg && <p className="form-error small">{msg}</p>}
        </div>
      )}
    </Modal>
  );
}
