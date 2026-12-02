// Acțiuni pe bilet în cont: mutarea pe altă dată a turneului și biletul gratuit de însoțitor.
import { useEffect, useState } from 'react';
import { CalendarClock, Accessibility, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { Modal, Field, Check } from './ui.jsx';
import { money, fmtLong } from '../lib/format.js';
import { t } from '../lib/i18n.js';

export function ExchangeModal({ ticket, onClose, onDone }) {
  const [info, setInfo] = useState(null);
  const [pick, setPick] = useState(null);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/tickets/${ticket.id}/exchange`).then(setInfo).catch((e) => setErr(e.message));
  }, [ticket.id]);
  const opt = info?.options?.find((o) => o.slug === pick);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      setDone(await api(`/tickets/${ticket.id}/exchange`, { method: 'POST', body: { to: pick } }));
      onDone();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('Schimbă data')}>
      {done ? (
        <div className="center dash-stack">
          <CheckCircle2 size={34} className="ok-text" />
          <p>
            {t('Biletul e mutat pe {d}, {c}. Biletul nou (cu QR nou) e în cont; cel vechi nu mai e valabil.', { d: fmtLong(done.to.start), c: done.to.city })}
          </p>
          {done.charged > 0 && <p className="dim small">{t('Plătit: {p}', { p: money(done.charged) })}</p>}
          <button className="btn btn-primary" onClick={onClose}>
            {t('Gata')}
          </button>
        </div>
      ) : !info ? (
        err ? <p className="form-error">{err}</p> : null
      ) : !info.allowed ? (
        <p className="muted">{t(info.reason)}</p>
      ) : (
        <>
          <p className="muted small">
            {ticket.title} · {t(ticket.tierName || '')}
          </p>
          {!info.options.length && <p className="muted">{t('Nu mai sunt alte date cu locuri libere la această categorie.')}</p>}
          <div className="exchange-list">
            {info.options.map((o) => (
              <label key={o.slug} className={`pay-option ${pick === o.slug ? 'is-on' : ''} ${o.available < 1 ? 'is-disabled' : ''}`}>
                <input type="radio" name="exchange" checked={pick === o.slug} disabled={o.available < 1} onChange={() => setPick(o.slug)} />
                <span>
                  <strong>
                    {fmtLong(o.start)} · {o.time}
                  </strong>
                  <span className="dim small">
                    {o.city} · {o.venue}
                  </span>
                </span>
                <span className="exchange-price">{o.available < 1 ? t('Sold out') : o.total > 0 ? `+${money(o.total)}` : t('Gratuit')}</span>
              </label>
            ))}
          </div>
          {opt && (
            <p className="dim small">
              {opt.diff > 0 ? t('Diferența de preț: {d}.', { d: money(opt.diff) }) : t('Fără diferență de preț.')} {opt.fee > 0 ? t('Taxa de schimb: {f}.', { f: money(opt.fee) }) : ''}{' '}
              {t('Dacă noua dată e mai ieftină, diferența nu se returnează.')}
            </p>
          )}
          {err && <p className="form-error">{err}</p>}
          <button className="btn btn-primary btn-block" disabled={!opt || busy} onClick={submit}>
            {busy ? t('Se procesează…') : opt ? (opt.total > 0 ? t('Mută biletul · plătește {p}', { p: money(opt.total) }) : t('Mută biletul')) : t('Alege data')}
          </button>
          <p className="dim small">{t('Schimbul e posibil până cu {h} ore înainte de reprezentație.', { h: info.rules.untilHours })}</p>
        </>
      )}
    </Modal>
  );
}

export function CompanionModal({ ticket, onClose, onDone }) {
  const mode = ticket.companion?.mode;
  const [f, setF] = useState({ declaration: false, certificate: '', validUntil: '' });
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const submit = async () => {
    setErr(null);
    try {
      setDone(await api(`/tickets/${ticket.id}/companion`, { method: 'POST', body: f }));
      onDone();
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('Bilet gratuit pentru însoțitor')}>
      {done ? (
        <div className="center dash-stack">
          <CheckCircle2 size={34} className="ok-text" />
          <p>{done.status === 'issued' ? t('Biletul de însoțitor e în cont ({s}). Intrați împreună; la intrare arăți certificatul.', { s: done.seat || done.code }) : t('Cererea a ajuns la organizator. Primești o notificare când e aprobată.')}</p>
          <button className="btn btn-primary" onClick={onClose}>
            {t('Gata')}
          </button>
        </div>
      ) : (
        <>
          <p className="muted small">
            {ticket.title} · {t(ticket.tierName || '')}
          </p>
          <p className="small">{t('Persoanele cu certificat de încadrare în grad de handicap pot veni cu un însoțitor, gratuit. Însoțitorul intră doar împreună cu tine; la locurile numerotate primește locul de lângă tine.')}</p>
          {mode === 'review' && (
            <div className="form-grid">
              <Field label={t('Numărul certificatului')}>
                <input value={f.certificate} onChange={(e) => setF((x) => ({ ...x, certificate: e.target.value }))} />
              </Field>
              <Field label={t('Valabil până la')}>
                <input type="date" value={f.validUntil} onChange={(e) => setF((x) => ({ ...x, validUntil: e.target.value }))} />
              </Field>
            </div>
          )}
          <Check checked={f.declaration} onChange={(v) => setF((x) => ({ ...x, declaration: v }))}>
            {t('Declar că am certificat de încadrare în grad de handicap valabil și îl prezint la intrare.')}
          </Check>
          <p className="dim small">{mode === 'review' ? t('Datele certificatului le vede doar organizatorul și se șterg automat la 7 zile după eveniment.') : t('Nu încărcăm documente online: certificatul se verifică la intrare.')}</p>
          {err && <p className="form-error">{err}</p>}
          <button className="btn btn-primary btn-block" disabled={!f.declaration} onClick={submit}>
            {mode === 'review' ? t('Trimite cererea') : t('Primește biletul de însoțitor')}
          </button>
        </>
      )}
    </Modal>
  );
}

export function TicketExtraButtons({ ticket: tk, onExchange, onCompanion }) {
  const c = tk.companion;
  return (
    <>
      {tk.exchangeable && (
        <button className="btn btn-ghost btn-sm" onClick={() => onExchange(tk)}>
          <CalendarClock size={14} /> {t('Schimbă data')}
        </button>
      )}
      {c?.status === 'available' && (
        <button className="btn btn-ghost btn-sm" onClick={() => onCompanion(tk)}>
          <Accessibility size={14} /> {t('Bilet însoțitor')}
        </button>
      )}
      {c?.status === 'pending' && <span className="tag is-small">{t('Însoțitor: cerere în analiză')}</span>}
      {c?.status === 'rejected' && <span className="tag is-small is-warn">{t('Însoțitor: cerere respinsă')}</span>}
      {c?.status === 'issued' && <span className="tag is-small is-ok">{t('Cu însoțitor')}</span>}
    </>
  );
}
