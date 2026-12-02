import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Megaphone, MousePointerClick, Ticket, Coins, Trophy, Wallet } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Loader } from '../../components/ui.jsx';
import { money, num } from '../../lib/format.js';

export default function Ambassador() {
  const { user } = useAuth();
  const { data, loading, reload } = useApi(user ? '/ambassador/me' : null);
  const [path, setPath] = useState('/events');
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState(null);

  if (!user)
    return (
      <div className="page">
        <section className="page-hero compact">
          <div className="container">
            <span className="eyebrow">Fan Ambassador Network</span>
            <h1 className="display-lg">
              Adu-ți prietenii. <span className="grad-text">Câștigă 5%.</span>
            </h1>
            <p className="lead">Orice fan poate promova evenimentele cu link personal și primește 5% comision din fiecare bilet vândut prin el. Fără prag minim de retragere.</p>
            <div className="btn-row">
              <Link to="/auth?mode=register&next=/ambasador" className="btn btn-primary btn-lg">
                Devino ambasador
              </Link>
            </div>
          </div>
        </section>
      </div>
    );
  if (loading || !data) return <Loader />;

  const link = `${window.location.origin}${path}${path.includes('?') ? '&' : '?'}ref=${data.code}`;
  const payout = async (to) => {
    setMsg(null);
    try {
      const r = await api('/ambassador/payout', { method: 'POST', body: { to } });
      setMsg(`${money(r.amount)} ${to === 'wallet' ? 'au ajuns în portofel' : 'vor ajunge în cont în 3–5 zile'}.`);
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Fan Ambassador Network</span>
          <h1 className="display-md">Linkul tău, comisionul tău.</h1>
          <div className="ref-box">
            <select value={path} onChange={(e) => setPath(e.target.value)} aria-label="Pagina promovată">
              <option value="/events">Toate evenimentele</option>
              <option value="/event/galaxia-2027">Galaxia 2027</option>
              <option value="/event/nebulax-2027">Nebula X 2027</option>
              <option value="/event/kpop-days-2027">K-Pop Days 2027</option>
              <option value="/promenada">Promenada</option>
              <option value="/pachete">Pachete Journey</option>
            </select>
            <code>{link}</code>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                navigator.clipboard?.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              <Copy size={15} /> {copied ? 'Copiat!' : 'Copiază'}
            </button>
          </div>
        </div>
      </section>
      <section className="section-tight">
        <div className="container">
          <div className="kpi-grid">
            {[
              [MousePointerClick, 'Click-uri unice', num(data.clicks)],
              [Ticket, 'Bilete vândute', num(data.tickets)],
              [Megaphone, 'Conversie', `${data.conversion}%`],
              [Coins, 'Comision total', money(data.commission)],
            ].map(([I, l, v]) => (
              <div key={l} className="kpi">
                <I size={20} />
                <strong>{v}</strong>
                <span className="dim small">{l}</span>
              </div>
            ))}
          </div>
          <div className="two-col" style={{ marginTop: 24 }}>
            <div className="glass-card">
              <h3 className="h4">Disponibil: {money(data.available)}</h3>
              <p className="muted small">Comisionul e {Math.round(data.rate * 100)}% din bilete (nu din extra-uri), confirmat la plată. Fără sumă minimă.</p>
              <div className="btn-row">
                <button className="btn btn-primary" onClick={() => payout('wallet')} disabled={!data.available}>
                  <Wallet size={16} /> În portofelul cashless
                </button>
                <button className="btn btn-ghost" onClick={() => payout('bank')} disabled={!data.available}>
                  În cont bancar
                </button>
              </div>
              {msg && <p className="ok-line">{msg}</p>}
              <h4 className="h4" style={{ marginTop: 16 }}>
                Ultimele vânzări
              </h4>
              {!data.recent.length && <p className="muted small">Încă nimic — trimite linkul în grupul de prieteni.</p>}
              {data.recent.map((r) => (
                <div key={r.at} className="sum-line">
                  <span className="dim small">{new Date(r.at).toLocaleString('ro-RO')}</span>
                  <span>
                    {r.tickets} bilete · <b>+{money(r.commission)}</b>
                  </span>
                </div>
              ))}
            </div>
            <div className="glass-card">
              <h3 className="h4 with-icon">
                <Trophy size={18} /> Top ambasadori
              </h3>
              {!data.leaderboard.length && <p className="muted small">Fii primul în clasament.</p>}
              {data.leaderboard.map((l) => (
                <div key={l.rank} className={`lb-row ${l.me ? 'is-me' : ''}`}>
                  <span className="lb-rank">{l.rank}</span>
                  <span>{l.name}</span>
                  <strong>{l.tickets} bilete</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
