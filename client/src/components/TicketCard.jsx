import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Lock, ShieldCheck, Sparkles, WifiOff, Award, Gift } from 'lucide-react';
import Poster from './Poster.jsx';
import { fmtDay, fmtLong } from '../lib/format.js';
import { qrPayload } from '../lib/totp.js';
import { t, getLocale } from '../lib/i18n.js';

/** QR dinamic: se recalculează local la fiecare 15 secunde (fără internet), deci o captură de ecran expiră. */
export function DynamicQR({ ticket, size = 220 }) {
  const [state, setState] = useState({ url: null, expiresIn: ticket.qr?.step || 15 });
  const last = useRef(null);

  useEffect(() => {
    if (!ticket.qr) return undefined;
    let alive = true;
    const tick = async () => {
      try {
        const { payload, expiresIn } = await qrPayload(ticket.id, ticket.qr.secret, ticket.qr.step);
        if (!alive) return;
        if (payload !== last.current) {
          last.current = payload;
          const url = await QRCode.toDataURL(payload, { margin: 1, width: size * 2, errorCorrectionLevel: 'M', color: { dark: '#0b0717', light: '#ffffff' } });
          if (alive) setState({ url, expiresIn, payload });
        } else setState((s) => ({ ...s, expiresIn }));
      } catch {
        /* WebCrypto indisponibil (ex. http fără localhost) */
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [ticket.id, ticket.qr, size]);

  const pct = (state.expiresIn / (ticket.qr?.step || 15)) * 100;
  return (
    <div className="dqr">
      <div className="dqr-frame" style={{ '--pct': `${pct}%` }}>
        {state.url ? <img src={state.url} alt={`${t('Cod QR bilet')} ${ticket.code}`} width={size} height={size} /> : <div className="dqr-placeholder" style={{ width: size, height: size }} />}
        <span className="dqr-scan" aria-hidden="true" />
      </div>
      <div className="dqr-meta">
        <span className="with-icon small">
          <ShieldCheck size={14} /> {t('Se schimbă în {n}s', { n: state.expiresIn })}
        </span>
        <span className="with-icon dim small">
          <WifiOff size={13} /> {t('Funcționează și offline')}
        </span>
      </div>
    </div>
  );
}

const STATUS = {
  listed: { label: 'Listat la revânzare', tone: 'warn' },
  resold: { label: 'Revândut', tone: 'muted' },
  voided: { label: 'Anulat', tone: 'muted' },
  refunded: { label: 'Rambursat', tone: 'muted' },
};

export default function TicketCard({ ticket, palette, children, showQr = true }) {
  const scanned = ticket.scans?.length > 0;
  const st = STATUS[ticket.status];
  return (
    <div className={`ticket ${scanned ? 'is-live' : ''}`}>
      <Poster palette={palette || ['#ff8a5b', '#ff3d77', '#5b2cff']} seed={ticket.eventSlug || ticket.title} className="ticket-art" horizon={false}>
        <div className="ticket-art-top">
          <span className="ticket-kind">{ticket.kind === 'event' ? t('Bilet') : ticket.kind === 'promenada' ? t('Promenadă') : ticket.kind === 'experience' ? t('Experiență') : 'Voucher'}</span>
          {scanned && (
            <span className="ticket-live">
              <Sparkles size={12} /> {t('Pass viu')}
            </span>
          )}
          {st && <span className={`ticket-status is-${st.tone}`}>{t(st.label)}</span>}
          {ticket.companionOf && <span className="ticket-status is-ok">{t('Însoțitor')}</span>}
        </div>
        <strong className="ticket-title">{ticket.title}</strong>
      </Poster>
      <div className="ticket-body">
        <span className="ticket-tier">{t(ticket.tierName || ticket.label || '')}</span>
        {ticket.dates?.length > 0 ? <span className="dim small">{ticket.dates.map(fmtDay).join(' · ')}</span> : ticket.start ? <span className="dim small">{fmtLong(ticket.start)}</span> : null}

        {showQr && ticket.status === 'valid' && (
          <div className="ticket-qr">
            {ticket.qr ? (
              <DynamicQR ticket={ticket} size={176} />
            ) : (
              <div className="qr-locked">
                <Lock size={22} />
                <span>
                  <strong>{t('QR-ul apare cu 48h înainte')}</strong>
                  <span className="dim small">{ticket.revealAt ? `${t('din')} ${new Date(ticket.revealAt).toLocaleString(getLocale().locale, { dateStyle: 'medium', timeStyle: 'short' })}` : t('înainte de eveniment')}. {t('Așa o captură de ecran nu are valoare.')}</span>
                </span>
              </div>
            )}
            <span className="ticket-code">
              {t('Cod')} <b>{ticket.code}</b>
            </span>
          </div>
        )}

        {ticket.livePass && (
          <div className="live-pass">
            <span className="eyebrow">
              <Sparkles size={13} /> {t('Beneficii deblocate')}
            </span>
            <ul>
              {ticket.livePass.perks.map((p) => (
                <li key={p.id}>
                  <Gift size={14} />
                  <span>
                    <strong>{t(p.label)}</strong>
                    {p.value && <span className="dim small"> · {t(p.value)}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {ticket.livePass.badges?.length > 0 && (
              <div className="badges">
                {ticket.livePass.badges.map((b) => (
                  <span key={b.id} className="badge-chip" title={t(b.desc)}>
                    <Award size={13} /> {t(b.label)}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
