// Turnee: celelalte date ale spectacolului (pe pagina evenimentului) și informațiile de acces.
import { Link } from 'react-router-dom';
import { Route, Accessibility, ArrowRight } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { money, fmtDay } from '../lib/format.js';
import { t } from '../lib/i18n.js';

export function SeriesDates({ ev }) {
  const { data: s } = useApi(ev.series ? `/series/${ev.series}` : null);
  if (!s || s.performances.length < 2) return null;
  return (
    <div className="side-card series-dates">
      <div className="row-between">
        <h3 className="h5 with-icon">
          <Route size={16} /> {t('Turneu · {n} date', { n: s.performances.length })}
        </h3>
        <Link to={`/serie/${s.slug}`} className="small">
          {t('Toate datele')}
        </Link>
      </div>
      <div className="series-chips">
        {s.performances.map((p) => {
          const cur = p.slug === ev.slug;
          const inner = (
            <>
              <strong>{fmtDay(p.start)}</strong>
              <span>
                {p.city}
                {p.time ? ` · ${p.time}` : ''}
              </span>
              <small>{p.status === 'cancelled' ? t('Anulat') : p.soldOut ? t('Sold out') : p.priceFrom != null ? `${t('de la')} ${money(p.priceFrom)}` : ''}</small>
            </>
          );
          return cur ? (
            <span key={p.slug} className="series-chip is-current" aria-current="true">
              {inner}
            </span>
          ) : (
            <Link key={p.slug} to={`/event/${p.slug}`} className={`series-chip ${p.soldOut || p.status === 'cancelled' ? 'is-out' : ''}`}>
              {inner}
            </Link>
          );
        })}
      </div>
      {s.exchange?.enabled && <p className="dim small">{s.exchange.fee > 0 ? t('Poți muta biletul pe altă dată din cont (taxă {f}).', { f: money(s.exchange.fee) }) : t('Poți muta biletul pe altă dată din cont, fără taxă.')}</p>}
    </div>
  );
}

export function AccessInfo({ access }) {
  if (!access) return null;
  return (
    <section className="block access-block">
      <h2 className="h3 with-icon">
        <Accessibility size={22} /> {t('Accesibilitate')}
      </h2>
      {access.info && <p className="muted pre-line">{access.info}</p>}
      {access.companion && (
        <p className="notice small">
          {access.available
            ? access.mode === 'gate'
              ? t('Ai certificat de încadrare în grad de handicap? Însoțitorul tău intră gratuit. După ce cumperi biletul, cere biletul de însoțitor din Contul meu; certificatul se arată la intrare.')
              : t('Ai certificat de încadrare în grad de handicap? Însoțitorul tău intră gratuit. După ce cumperi biletul, trimite cererea din Contul meu; organizatorul o aprobă.')
            : t('Biletele gratuite pentru însoțitor s-au epuizat. Contactează organizatorul.')}
        </p>
      )}
    </section>
  );
}

export default function SeriesPageLink({ slug }) {
  return (
    <Link to={`/serie/${slug}`} className="tier-alt">
      <Route size={16} /> {t('Vezi toate datele turneului')} <ArrowRight size={14} />
    </Link>
  );
}
