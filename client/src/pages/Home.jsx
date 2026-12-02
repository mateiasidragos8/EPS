import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Infinity as InfinityIcon,
  MapPin,
  Navigation,
  ShieldCheck,
  Sparkles,
  Train,
  Car,
  Bus,
  Plane,
  UtensilsCrossed,
  FerrisWheel,
  Play,
  Smartphone,
  GraduationCap,
} from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useMeta } from '../lib/useMeta.js';
import { fmtRange, fmtRangeYear, money, fmtDay } from '../lib/format.js';
import { SectionHead, Countdown, Marquee, Accordion } from '../components/ui.jsx';
import Poster from '../components/Poster.jsx';
import EventCard from '../components/EventCard.jsx';
import { Recommendations } from '../components/Loyalty.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { PriceTimeline } from '../components/Promenada.jsx';
import { t } from '../lib/i18n.js';

const PARTNERS = ['Banca Transilvania', 'Coca-Cola', 'eMAG', 'Lidl', 'URSUS', 'Takis', 'Jägermeister', 'OPPO', 'Mastercard', 'Orange'];
const MEDIA = ['VOYO', 'Kiss FM', 'ELLE', 'Libertatea', 'Ringier', 'Mediafax', 'Cancan', 'Adevărul', 'Profit.ro'];

export function FestivalCard({ ev }) {
  const [tab, setTab] = useState('2027');
  const { plan } = ev;
  return (
    <article className="fest-card">
      <Poster palette={ev.palette} seed={ev.slug} className="fest-poster">
        <div className="fest-poster-top">
          <span className="glass-chip">{ev.genre}</span>
          <span className="glass-chip">{fmtRange(ev.start, ev.end)}</span>
        </div>
        <h3 className="fest-name">{ev.short}</h3>
      </Poster>
      <div className="fest-body">
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === '2027'} className={tab === '2027' ? 'is-on' : ''} onClick={() => setTab('2027')}>
            {t('Pre-sale 2027')}
          </button>
          <button role="tab" aria-selected={tab === '2026'} className={tab === '2026' ? 'is-on' : ''} onClick={() => setTab('2026')}>
            {t('Cum a fost 2026')}
          </button>
        </div>
        {tab === '2027' ? (
          <div className="fest-tab">
            <div className="fest-facts">
              <span>
                <CalendarDays size={15} /> {fmtRangeYear(ev.start, ev.end)}
              </span>
              <span>
                <MapPin size={15} /> NIBIRU Arena
              </span>
            </div>
            <div className="fest-price">
              <span className="dim small">{t('de la')}</span>
              <strong>{money(ev.priceFrom)}</strong>
            </div>
            {plan && (
              <p className="installment-pill">
                {t('În rate:')} <b>{t('{p} acum', { p: money(10) })}</b>, {t('apoi')} {plan.months} × {money(plan.rate)}/{t('lună')}
              </p>
            )}
          </div>
        ) : (
          <div className="fest-tab">
            <div className="fest-facts">
              <span>
                <CalendarDays size={15} /> {fmtRangeYear(ev.recap.start, ev.recap.end)}
              </span>
              <span>
                <Sparkles size={15} /> {ev.recap.attendance} {t('participanți')}
              </span>
            </div>
            <p className="lineup-line">{ev.recap.lineup.slice(0, 6).join(' · ')}</p>
          </div>
        )}
        <Link to={`/event/${ev.slug}`} className="btn btn-primary btn-block">
          {t('Cumpără bilet')} <ArrowRight size={18} />
        </Link>
      </div>
    </article>
  );
}

export default function Home() {
  const meta = useMeta();
  const { user } = useAuth();
  const festivals = useApi('/events?category=festival');
  const beer = useApi('/events?category=berarie&limit=8');
  const venues = useApi('/venues');
  const news = useApi('/articles?limit=3');
  const faq = useApi('/faq?category=general');

  return (
    <div className="home">
      {/* ------------------------------------------------ HERO */}
      <section className="hero">
        <div className="hero-sky" aria-hidden="true">
          <div className="stars" />
          <div className="hero-planet">
            <span className="ring" />
          </div>
          <div className="hero-sun" />
          <div className="hero-sea" />
        </div>
        <div className="container hero-inner">
          <span className="eyebrow eyebrow-glass">
            <Sparkles size={14} /> {t('Cea mai mare destinație de distracție din Europa')}
          </span>
          <h1 className="display-xl">
            {t('Prinde acum')}
            <br />
            <span className="grad-text">{t('bilete pentru 2027!')}</span>
          </h1>
          <p className="hero-sub">
            <CalendarDays size={18} /> {t('24 iun. – 5 sept. 2027')} <span className="dot" /> <MapPin size={18} /> Costinești
          </p>
          <div className="hero-ctas">
            <Link to="/events" className="btn btn-primary btn-lg">
              {t('Cumpără bilete')} <ArrowRight size={20} />
            </Link>
            <Link to="/promenada#rezerva" className="btn btn-glass btn-lg">
              {t('Promenada de la {p}', { p: money(10) })}
            </Link>
          </div>
          <div className="hero-bottom">
            <div className="hero-count">
              <span className="dim small">{t('Până începe vara')}</span>
              <Countdown to="2027-06-24T17:00:00" />
            </div>
            <div className="hero-stats">
              <div>
                <strong>74</strong>
                <span>{t('zile de entertainment')}</span>
              </div>
              <div>
                <strong>150+</strong>
                <span>{t('evenimente')}</span>
              </div>
              <div>
                <strong>6</strong>
                <span>{t('festivaluri')}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Marquee items={['Galaxia', 'Nebula X', 'Rock Days', 'K-Pop Days', 'STARDUST', 'Retrograde', 'Center Stage', 'Berăria NIBIRU', 'Hype Play']} className="marquee-hero" />

      {/* ------------------------------------------------ PROMENADA PRICING */}
      <section className="section">
        <div className="container">
          <SectionHead
            eyebrow={t('Promenada NIBIRU 2027')}
            title={
              <>
                {t('Mare, concerte, mâncare.')} <span className="grad-text">{t('De la {p}.', { p: money(10) })}</span>
              </>
            }
            desc={t('Vii pe malul mării, între concerte, mâncare și distracție. Alegi ziua sau iei un bilet pe care îl folosești în orice zi din sezon.')}
          />
          <div className="promo-grid">
            <Link to="/promenada#rezerva" className="price-card">
              <span className="price-icon">
                <CalendarDays size={22} />
              </span>
              <h3 className="h3">{t('Alegi ziua')}</h3>
              <p className="muted">{t('Alegi data din calendar. Ideal dacă știi deja când vii.')}</p>
              <div className="price-row">
                <strong className="price-big">{money(meta?.currentPhase.pick ?? 10)}</strong>
                <span className="dim">/ {t('zi')}</span>
                <s className="dim">{money(35)}</s>
              </div>
              <span className="link-arrow">
                {t('Alege ziua')} <ArrowRight size={16} />
              </span>
            </Link>
            <Link to="/promenada#rezerva" className="price-card is-hot">
              <span className="badge-hot">{t('Flexibil')}</span>
              <span className="price-icon">
                <InfinityIcon size={22} />
              </span>
              <h3 className="h3">Any-Day</h3>
              <p className="muted">{t('Îl folosești în orice zi din sezon, fără să alegi data acum.')}</p>
              <div className="price-row">
                <strong className="price-big">{money(meta?.currentPhase.any ?? 15)}</strong>
                <span className="dim">/ {t('zi')}</span>
                <s className="dim">{money(35)}</s>
              </div>
              <span className="link-arrow">
                {t('Ia Any-Day')} <ArrowRight size={16} />
              </span>
            </Link>
            <div className="promo-side">
              <PriceTimeline />
              <a href="https://studenti.nibiru.net" target="_blank" rel="noreferrer" className="student-banner">
                <GraduationCap size={22} />
                <span>
                  <strong>{t('Ești student în România?')}</strong>
                  <span className="dim small">{t('Acces gratuit pe Promenadă, fără consumație minimă.')}</span>
                </span>
                <ArrowUpRight size={18} />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ FESTIVALS */}
      <section className="section section-glow" id="presale-festivals">
        <div className="container">
          <SectionHead
            eyebrow={t('Festivaluri 2027')}
            title={t('Șase festivaluri. O singură vară.')}
            desc={t('Plătești {p} acum și blochezi prețul, restul în rate lunare.', { p: money(10) })}
            action={{ to: '/events?category=festival', label: t('Toate festivalurile') }}
          />
          <div className="fest-grid">
            {festivals.data?.items.map((ev) => (
              <FestivalCard key={ev.slug} ev={ev} />
            ))}
            {festivals.loading && Array.from({ length: 3 }, (_, i) => <div key={i} className="fest-card skeleton" style={{ minHeight: 480 }} />)}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ RECOMANDĂRI (cont) */}
      {user && (
        <section className="section">
          <Recommendations limit={8} />
        </section>
      )}

      {/* ------------------------------------------------ BERĂRIA */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow="Powered by URSUS" title={t('Evenimente Berăria NIBIRU')} action={{ to: '/events?category=berarie', label: t('Vezi toate evenimentele') }} />
        </div>
        <div className="h-scroll container-bleed">
          {beer.data?.items.map((ev) => (
            <EventCard key={ev.slug} ev={ev} />
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ UN LOC */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow={t('Un loc. Mii de experiențe.')} title={t('Alege-ți vara')} align="center" />
          <div className="split-cards">
            <Link to="/promenada" className="split-card">
              <Poster palette={['#ff8a5b', '#ff3d77', '#5b2cff']} seed="promenada-split" />
              <div className="split-content">
                <span className="glass-chip">{t('Zilnic de la 17:00')}</span>
                <h3 className="display-md">Promenada NIBIRU</h3>
                <p>{t('Concerte zilnice, 30+ restaurante, atracții și nopți tematice. Copiii sub 5 ani intră gratuit.')}</p>
                <span className="btn btn-light">
                  {t('Descoperă Promenada')} <ArrowUpRight size={18} />
                </span>
              </div>
            </Link>
            <Link to="/events" className="split-card">
              <Poster palette={['#21d4fd', '#7b5cff', '#ff4fd8']} seed="festivals-split" />
              <div className="split-content">
                <span className="glass-chip">150+ {t('evenimente')}</span>
                <h3 className="display-md">{t('Festivaluri și evenimente')}</h3>
                <p>{t('Galaxia, Nebula X, Rock Days, K-Pop Days, STARDUST, Retrograde și concerte în fiecare seară.')}</p>
                <span className="btn btn-light">
                  {t('Vezi evenimentele')} <ArrowUpRight size={18} />
                </span>
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ LOCATIONS BENTO */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow={t('6 locații. Un univers.')} title={t('Explorează locațiile noastre')} action={{ to: '/locations', label: t('Toate locațiile') }} />
          <div className="bento">
            {venues.data?.map((v, i) => (
              <Link key={v.slug} to={v.link || `/location/${v.slug}`} className={`bento-item bento-${i}`}>
                <Poster palette={v.palette} seed={v.slug} horizon={i % 2 === 0} />
                <div className="bento-content">
                  <span className="dim small upper">{v.tagline}</span>
                  <h3 className="h3">{v.name}</h3>
                  <p className="muted small">{v.short}</p>
                </div>
                <span className="arrow-btn">
                  <ArrowUpRight size={18} />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ FEATURES */}
      <section className="section">
        <div className="container">
          <div className="feature-strip">
            {[
              [Sparkles, 'Cea mai mare investiție privată', 'din industria de entertainment din România'],
              [UtensilsCrossed, '30+ restaurante', 'și cafenele pe Promenadă'],
              [FerrisWheel, 'Parc de distracții', 'roată gigant, zipline, Roller Rink, VR'],
              [Play, '74 de zile', 'de entertainment non-stop'],
              [ShieldCheck, 'Zonă sigură', 'complet împrejmuită și monitorizată 24/7'],
            ].map(([Icon, title, d]) => (
              <div key={title} className="feature">
                <Icon size={22} />
                <strong>{t(title)}</strong>
                <span className="muted small">{t(d)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ CUM AJUNGI */}
      <section className="section">
        <div className="container">
          <div className="getthere">
            <div>
              <span className="eyebrow">{t('Cum ajungi la NIBIRU')}</span>
              <h2 className="h2">{t('Între Costinești și Tuzla, pe malul Mării Negre.')}</h2>
              <p className="muted">{t('Acces direct din DN39 și din Costinești. Cam 3 ore de mers cu mașina din București.')}</p>
              <div className="transport-chips">
                {[
                  [Car, 'Mașină'],
                  [Train, 'Tren'],
                  [Bus, 'Autocar'],
                  [Plane, 'Avion'],
                ].map(([Icon, l]) => (
                  <Link key={l} to="/cum-ajungi" className="t-chip">
                    <Icon size={18} /> {t(l)}
                  </Link>
                ))}
              </div>
              <div className="btn-row">
                <a className="btn btn-glass" href="https://waze.com/ul/hsxu65fgpy" target="_blank" rel="noreferrer">
                  <Navigation size={18} /> Waze
                </a>
                <a className="btn btn-glass" href="https://maps.app.goo.gl/naiGK9dFFoncGNcJ6" target="_blank" rel="noreferrer">
                  <MapPin size={18} /> Google Maps
                </a>
                <Link to="/cum-ajungi" className="btn btn-primary">
                  {t('Ghidul complet')} <ArrowRight size={18} />
                </Link>
              </div>
            </div>
            <div className="mini-map" aria-hidden="true">
              <svg viewBox="0 0 300 300">
                <defs>
                  <linearGradient id="seaG" x1="0" x2="1">
                    <stop offset="0" stopColor="#7c5cff" stopOpacity="0" />
                    <stop offset="1" stopColor="#22d3ee" stopOpacity=".35" />
                  </linearGradient>
                </defs>
                <path d="M190 0 C 170 60, 205 110, 180 160 S 200 250, 185 300 L300 300 L300 0 Z" fill="url(#seaG)" />
                <path d="M190 0 C 170 60, 205 110, 180 160 S 200 250, 185 300" fill="none" stroke="rgba(255,255,255,.35)" strokeDasharray="4 6" />
                {[
                  ['Constanța', 165, 40],
                  ['Eforie', 160, 120],
                  ['Costinești', 150, 190],
                  ['Tuzla', 150, 150],
                  ['Mangalia', 160, 280],
                ].map(([n, x, y]) => (
                  <g key={n}>
                    <circle cx={x} cy={y} r="3" fill="#fff" opacity=".6" />
                    <text x={x - 8} y={y + 4} textAnchor="end" fill="rgba(255,255,255,.6)" fontSize="11">
                      {n}
                    </text>
                  </g>
                ))}
                <circle cx="168" cy="172" r="18" fill="#ff2e88" opacity=".25" className="ping" />
                <circle cx="168" cy="172" r="7" fill="#d7ff3a" />
                <text x="182" y="176" fill="#fff" fontSize="13" fontWeight="700">
                  NIBIRU
                </text>
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ APP */}
      <section className="section">
        <div className="container">
          <div className="app-promo">
            <div>
              <span className="eyebrow">{t('Aplicația NIBIRU este live')}</span>
              <h2 className="h2">{t('Biletele, harta și programul — în buzunar.')}</h2>
              <p className="muted">{t('Primești notificări pentru concertele tale preferate, îți vezi biletele offline și găsești rapid drumul pe Promenadă.')}</p>
              <div className="btn-row">
                <a className="store-btn" href="https://apps.apple.com/us/app/nibiru/id6787697821" target="_blank" rel="noreferrer">
                  <Smartphone size={20} />
                  <span>
                    <small>{t('Descarcă din')}</small>App Store
                  </span>
                </a>
                <a className="store-btn" href="https://play.google.com/store/apps/details?id=com.nibiru.nibiru" target="_blank" rel="noreferrer">
                  <Play size={20} />
                  <span>
                    <small>{t('Disponibil pe')}</small>Google Play
                  </span>
                </a>
              </div>
            </div>
            <div className="phone-mock" aria-hidden="true">
              <div className="phone-screen">
                <div className="phone-notch" />
                <span className="dim small">{t('Diseară pe Center Stage')}</span>
                <strong>Irina Rimes</strong>
                <span className="glass-chip">22:00 · 24 iun</span>
                <Poster palette={['#ff8a5b', '#ff3d77', '#5b2cff']} seed="app-mock" className="phone-poster" />
                <div className="phone-ticket">
                  <span>{t('Bilet Promenadă')}</span>
                  <b>NB-7F2A-19C4</b>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ FAQ */}
      <section className="section">
        <div className="container faq-home">
          <div>
            <span className="eyebrow">{t('Trebuie să știi')}</span>
            <h2 className="h2">{t('Întrebări frecvente')}</h2>
            <p className="muted">{t('Tot ce trebuie să știi înainte să vii la NIBIRU.')}</p>
            <Link to="/intrebari-frecvente" className="btn btn-glass">
              {t('Toate întrebările')} <ArrowRight size={18} />
            </Link>
          </div>
          {faq.data && <Accordion items={faq.data.slice(0, 5)} defaultOpen="g1" />}
        </div>
      </section>

      {/* ------------------------------------------------ NEWS */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow="Nibiru NEWS" title={t('Noutăți')} action={{ to: '/noutati', label: t('Toate articolele') }} />
          <div className="news-grid">
            {news.data?.map((a) => (
              <Link key={a.slug} to={`/article/${a.slug}`} className="news-card">
                <Poster palette={a.palette} seed={a.slug} className="news-poster" />
                <div className="news-body">
                  <span className="cat-chip is-inline">{a.category}</span>
                  <h3 className="h4">{a.title}</h3>
                  <span className="dim small">{fmtDay(a.date)} 2026</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ PARTNERS */}
      <section className="section partners">
        <div className="container">
          <p className="eyebrow center">{t('Parteneri NIBIRU')}</p>
        </div>
        <Marquee items={PARTNERS} speed={45} className="marquee-logos" />
        <div className="container">
          <p className="eyebrow center" style={{ marginTop: 36 }}>
            {t('Parteneri media')}
          </p>
        </div>
        <Marquee items={MEDIA} speed={50} className="marquee-logos is-reverse" />
      </section>
    </div>
  );
}
