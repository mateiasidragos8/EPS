import { Link } from 'react-router-dom';
import { ArrowRight, Dices, Mail, Ticket, Crown, History, Timer } from 'lucide-react';
import { useApi, api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Countdown, Loader, SectionHead } from '../../components/ui.jsx';
import { money, num } from '../../lib/format.js';

const PHASE = { registration: 'Înscrieri deschise', scheduled: 'Programat', waiting: 'Sala de așteptare', open: 'LIVE', soldout: 'Sold out', closed: 'Încheiat' };
const AUD = { general: 'Pentru toată lumea', presale: 'Doar înscriși', community: 'Community early access' };

export default function Presale() {
  const { data, loading } = useApi('/drops');
  const { user, refresh } = useAuth();

  const toggleNewsletter = async () => {
    await api('/me', { method: 'PATCH', body: { newsletter: !user.newsletter } });
    refresh();
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Presale & drop-uri</span>
          <h1 className="display-lg">
            Fără „primul venit”. <span className="grad-text">Tragere la sorți.</span>
          </h1>
          <p className="lead">Te înscrii înainte, iar la start ordinea în coadă se trage la sorți. Boții care apasă la milisecundă nu mai câștigă. Cine a fost aici și anul trecut intră primul.</p>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          <div className="how-grid">
            {[
              [Mail, 'Înscrie-te', 'La presale te înscrii din timp; doar cei înscriși intră în coadă.'],
              [Dices, 'Tragere la sorți', 'La deschidere, toată sala de așteptare primește o poziție aleatoare.'],
              [Timer, '15 minute', 'Până la 1.000 de oameni cumpără simultan; când unul termină, intră următorul. Ai 15 minute, apoi locul trece mai departe.'],
              [Ticket, 'Preț corect', 'Biletele rămase nevândute ajung la lista de așteptare, nu la speculanți.'],
            ].map(([I, t, d], i) => (
              <div key={t} className="how-step">
                <span className="how-n">{i + 1}</span>
                <I size={22} />
                <strong>{t}</strong>
                <span className="muted small">{d}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          <SectionHead eyebrow="Acum și în curând" title="Vânzări" />
          {loading ? (
            <Loader />
          ) : (
            <div className="drop-list">
              {data.map((d) => (
                <Link key={d.id} to={`/drop/${d.id}`} className="drop-card">
                  <Poster palette={d.palette} seed={d.id} className="drop-card-art">
                    <span className={`phase-chip is-${d.phase}`}>{PHASE[d.phase]}</span>
                  </Poster>
                  <div className="drop-card-body">
                    <span className="dim small upper">{AUD[d.audience]}</span>
                    <h3 className="h4">{d.title}</h3>
                    <div className="drop-card-meta">
                      <span>{money(d.price)}</span>
                      <span className="dot" />
                      <span>
                        {num(d.sold)}/{num(d.stock)} vândute
                      </span>
                      {d.waiting > 0 && (
                        <>
                          <span className="dot" />
                          <span>{num(d.waiting)} în coadă</span>
                        </>
                      )}
                    </div>
                    {['registration', 'scheduled', 'waiting'].includes(d.phase) && (
                      <div className="drop-card-cd">
                        <span className="dim small">{d.phase === 'registration' ? 'Coada se deschide în' : 'Start în'}</span>
                        <Countdown to={d.phase === 'registration' ? d.waitingRoomAt : d.opensAt} compact />
                      </div>
                    )}
                    <span className="link-arrow">
                      {d.phase === 'registration' ? 'Înscrie-te' : d.phase === 'open' || d.phase === 'waiting' ? 'Intră în coadă' : 'Detalii'} <ArrowRight size={16} />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          <div className="community-access">
            <div>
              <span className="eyebrow">
                <Crown size={14} /> Community early access
              </span>
              <h2 className="h2">Cine a fost aici, intră primul.</h2>
              <p className="muted">Acces timpuriu la drop-uri pentru participanții la edițiile anterioare, abonații la newsletter și posesorii NIBIRU Annual Pass.</p>
            </div>
            <div className="access-list">
              <div className={`access-item ${user?.pastAttendee ? 'is-on' : ''}`}>
                <History size={20} />
                <span>
                  <strong>Participant la ediția 2026</strong>
                  <span className="dim small">{user?.pastAttendee ? 'Confirmat din lista participanților' : 'Se verifică automat după email'}</span>
                </span>
              </div>
              <div className={`access-item ${user?.newsletter ? 'is-on' : ''}`}>
                <Mail size={20} />
                <span>
                  <strong>Abonat la newsletter</strong>
                  <span className="dim small">{user ? (user.newsletter ? 'Activ' : 'Inactiv') : 'Intră în cont'}</span>
                </span>
                {user && (
                  <button className="btn btn-ghost btn-sm" onClick={toggleNewsletter}>
                    {user.newsletter ? 'Dezabonează' : 'Abonează-te'}
                  </button>
                )}
              </div>
              <div className={`access-item ${user?.annualPass ? 'is-on' : ''}`}>
                <Crown size={20} />
                <span>
                  <strong>NIBIRU Annual Pass</strong>
                  <span className="dim small">{user?.annualPass ? 'Activ' : 'Acces tot sezonul + early access'}</span>
                </span>
                {!user?.annualPass && (
                  <Link to="/extra#pass" className="btn btn-ghost btn-sm">
                    Vezi pass-ul
                  </Link>
                )}
              </div>
              {user?.presalePriority && <p className="ok-line">Ai și prioritate din pass-ul viu / Bring the Artist.</p>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
