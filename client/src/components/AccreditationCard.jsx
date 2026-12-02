import { BadgeCheck, Ban } from 'lucide-react';
import { DynamicQR } from './TicketCard.jsx';
import { fmtRange } from '../lib/format.js';
import { t } from '../lib/i18n.js';

/** Acreditarea în cont: badge digital cu culoarea categoriei, zonele permise și același QR dinamic ca biletele. */
export default function AccreditationCard({ acc }) {
  const revoked = acc.status !== 'active';
  return (
    <div className={`acc-card ${revoked ? 'is-revoked' : ''}`} style={{ '--acc': acc.color }}>
      <div className="acc-band">
        <span className="acc-kind">
          <BadgeCheck size={14} /> {t('Acreditare')}
        </span>
        <strong className="acc-cat">{t(acc.categoryName)}</strong>
        <span className="acc-event">{acc.title}</span>
      </div>
      <div className="acc-body">
        <strong className="acc-name">{acc.name}</strong>
        {(acc.organization || acc.role) && <span className="dim small">{[acc.organization, acc.role].filter(Boolean).join(' · ')}</span>}
        <ul className="acc-zones" aria-label={t('Zone permise')}>
          {acc.zones.map((z) => (
            <li key={z.id}>
              <i style={{ background: z.color }} /> {t(z.name)}
            </li>
          ))}
        </ul>
        <span className="dim small">
          {t('Valabilă')} {fmtRange(acc.validFrom, acc.validTo)}
        </span>
        {revoked ? (
          <p className="acc-revoked">
            <Ban size={16} /> {t('Acreditare revocată. Contactează organizatorul.')}
          </p>
        ) : (
          <div className="ticket-qr">
            <DynamicQR ticket={acc} size={176} />
            <span className="ticket-code">
              {t('Cod')} <b>{acc.code}</b>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
