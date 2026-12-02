// Fidelizare: contul de puncte (în profil) și recomandările personalizate (profil + prima pagină).
import { Sparkles, Gift, TrendingUp } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import EventCard from './EventCard.jsx';
import { SectionHead } from './ui.jsx';
import { money, num } from '../lib/format.js';
import { t, getLocale } from '../lib/i18n.js';

const TX = { earn: 'Comandă', checkin: 'Participare', redeem: 'Folosite', release: 'Returnate', reverse: 'Rambursare' };

export function LoyaltyCard() {
  const { data: a } = useApi('/me/loyalty');
  if (!a) return null;
  const pct = a.next ? Math.min(100, ((a.lifetime - a.level.min) / (a.next.min - a.level.min)) * 100) : 100;
  return (
    <div className={`side-card loyalty-card is-${a.level.id}`} id="puncte">
      <div className="row-between">
        <h3 className="h4 with-icon">
          <Sparkles size={18} /> {t('Puncte NIBIRU')}
        </h3>
        <span className="level-chip">{a.level.name}</span>
      </div>
      <div className="loyalty-balance">
        <b>{num(a.balance)}</b>
        <span className="dim">
          {t('puncte')} · {t('valorează {v}', { v: money(a.value) })}
        </span>
      </div>
      {a.next ? (
        <>
          <div className="loyalty-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${pct}%` }} />
          </div>
          <p className="dim small">{t('Încă {n} puncte până la {l}', { n: num(a.toNext), l: a.next.name })}</p>
        </>
      ) : (
        <p className="dim small">{t('Ai atins cel mai înalt nivel.')}</p>
      )}
      <ul className="perks small">
        {a.level.perks.map((p) => (
          <li key={p}>
            <TrendingUp size={13} /> {t(p)}
          </li>
        ))}
      </ul>
      <p className="dim small">
        {t('Câștigi la orice organizator de pe NIBIRU și folosești punctele la checkout: 1 punct = {v}, până la {s}% din comandă.', { v: money(a.program.pointValue), s: Math.round(a.program.maxShare * 100) })}
      </p>
      {a.history.length > 0 && (
        <div className="loyalty-history">
          {a.history.slice(0, 5).map((h) => (
            <div key={h.id} className="row-between small">
              <span className="dim">
                {new Date(h.at).toLocaleDateString(getLocale().locale, { day: 'numeric', month: 'short' })} · {t(TX[h.type] || h.type)}
              </span>
              <b className={h.points > 0 ? 'ok-text' : ''}>
                {h.points > 0 ? '+' : ''}
                {num(h.points)}
              </b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const why = (ev) => {
  const r = ev.reason || {};
  if (r.key === 'org') return t('Pentru că ai fost la {x}', { x: r.value });
  if (r.key === 'category') return t('Îți plac evenimentele: {x}', { x: t(ev.categoryLabel || r.value) });
  if (r.key === 'city') return t('Aproape de tine: {x}', { x: r.value });
  return t('Popular acum');
};

export function Recommendations({ limit = 6, heading = true, title = null }) {
  const { user } = useAuth();
  const { data } = useApi(`/me/recommendations?limit=${limit}${user ? `&u=${user.id}` : ''}`);
  if (!data?.length) return null;
  return (
    <div className="recs">
      {title && (
        <h2 className="h3 with-icon section-sub">
          <Sparkles size={20} /> {title}
        </h2>
      )}
      {heading && (
        <div className="container">
          <SectionHead eyebrow={user ? t('Doar pentru tine') : t('Recomandate')} title={user ? t('Ți-ar plăcea și astea') : t('Populare acum')} />
        </div>
      )}
      <div className={`h-scroll ${heading ? 'container-bleed' : 'recs-inline'}`}>
        {data.map((ev) => (
          <div key={ev.slug} className="rec-item">
            <EventCard ev={ev} />
            <span className="rec-why">
              <Gift size={13} /> {why(ev)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
