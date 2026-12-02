import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ThumbsUp, HandCoins, Plus, CheckCircle2, MapPin } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Loader, Chip, Modal, Stepper, Field } from '../../components/ui.jsx';
import { money, num } from '../../lib/format.js';

const PAL = [['#ff70a6', '#ffd670', '#7c3aed'], ['#00f5d4', '#00bbf9', '#3a0ca3'], ['#ff3c38', '#ff8c42', '#1b1b3a'], ['#f9f871', '#ff9671', '#845ec2']];

export default function BringArtist() {
  const [city, setCity] = useState('');
  const { data, loading, reload, setData } = useApi(`/demand${city ? `?city=${encodeURIComponent(city)}` : ''}`);
  const { user } = useAuth();
  const [pledgeFor, setPledgeFor] = useState(null);
  const [pledge, setPledge] = useState({ qty: 2, maxPrice: 150 });
  const [suggest, setSuggest] = useState({ artist: '', city: 'Craiova' });
  const [msg, setMsg] = useState(null);

  const replace = (c) => setData({ ...data, campaigns: data.campaigns.map((x) => (x.id === c.id ? c : x)) });
  const vote = async (c) => {
    if (!user) return setMsg('Intră în cont ca să votezi.');
    replace(await api(`/demand/${c.id}/vote`, { method: 'POST' }));
  };
  const doPledge = async () => {
    replace(await api(`/demand/${pledgeFor.id}/pledge`, { method: 'POST', body: pledge }));
    setPledgeFor(null);
  };
  const doSuggest = async (e) => {
    e.preventDefault();
    if (!user) return setMsg('Intră în cont ca să propui un artist.');
    try {
      await api('/demand', { method: 'POST', body: suggest });
      setSuggest((s) => ({ ...s, artist: '' }));
      reload();
    } catch (err) {
      setMsg(err.message);
    }
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Bring the Artist · Demand first</span>
          <h1 className="display-lg">
            Tu alegi cine vine <span className="grad-text">în orașul tău.</span>
          </h1>
          <p className="lead">Votezi artiștii pe care îi vrei și faci o rezervare condiționată: plătești doar dacă concertul se confirmă. Organizatorii văd cererea reală înainte să investească — iar tu primești acces prioritar.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container">
          <div className="chips-scroll">
            <Chip active={!city} onClick={() => setCity('')}>
              Toate orașele
            </Chip>
            {data?.cities.map((c) => (
              <Chip key={c} active={city === c} onClick={() => setCity(c)}>
                {c}
              </Chip>
            ))}
          </div>
          {msg && (
            <p className="form-error" style={{ marginTop: 12 }}>
              {msg} {!user && <Link to="/auth?next=/bring-the-artist">Intră în cont</Link>}
            </p>
          )}
          {loading ? (
            <Loader />
          ) : (
            <div className="demand-grid">
              {data.campaigns.map((c, i) => (
                <article key={c.id} className={`demand-card ${c.status === 'confirmed' ? 'is-confirmed' : ''}`}>
                  <Poster palette={PAL[i % PAL.length]} seed={c.id} className="demand-art">
                    <span className="glass-chip">
                      <MapPin size={13} /> {c.city}
                    </span>
                    {c.status === 'confirmed' && (
                      <span className="phase-chip is-open">
                        <CheckCircle2 size={13} /> Confirmat
                      </span>
                    )}
                  </Poster>
                  <div className="demand-body">
                    <h3 className="h3">{c.artist}</h3>
                    <span className="dim small">
                      {c.genre} {c.suggested && '· propus de fani'}
                    </span>
                    <div className="queue-bar">
                      <i style={{ width: `${c.progress}%` }} />
                    </div>
                    <span className="small">
                      <b>{num(c.pledgedTickets)}</b> / {num(c.threshold)} rezervări condiționate · {num(c.votes)} voturi
                    </span>
                    {c.avgMaxPrice > 0 && <span className="dim small">Fanii plătesc în medie până la {money(c.avgMaxPrice)}</span>}
                    <div className="btn-row">
                      <button className={`btn btn-sm ${c.voted ? 'btn-primary' : 'btn-glass'}`} onClick={() => vote(c)}>
                        <ThumbsUp size={15} /> {c.voted ? 'Votat' : 'Votează'}
                      </button>
                      {c.status === 'open' && (
                        <button className="btn btn-ghost btn-sm" onClick={() => (user ? (setPledgeFor(c), setPledge(c.myPledge ? { qty: c.myPledge.qty, maxPrice: c.myPledge.maxPrice } : { qty: 2, maxPrice: Math.max(50, c.avgMaxPrice || 150) })) : setMsg('Intră în cont ca să rezervi.'))}>
                          <HandCoins size={15} /> {c.myPledge ? `Rezervat ${c.myPledge.qty}` : 'Rezervă condiționat'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          <form className="suggest" onSubmit={doSuggest}>
            <h3 className="h4">Nu-l găsești? Propune un artist</h3>
            <Field label="Artist">
              <input value={suggest.artist} onChange={(e) => setSuggest((s) => ({ ...s, artist: e.target.value }))} placeholder="Numele artistului" />
            </Field>
            <Field label="Oraș">
              <select value={suggest.city} onChange={(e) => setSuggest((s) => ({ ...s, city: e.target.value }))}>
                {data?.cities.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <button className="btn btn-primary" disabled={suggest.artist.length < 2}>
              <Plus size={16} /> Propune
            </button>
          </form>
        </div>
      </section>

      <Modal open={Boolean(pledgeFor)} onClose={() => setPledgeFor(null)} title={pledgeFor ? `${pledgeFor.artist} în ${pledgeFor.city}` : ''}>
        <p className="muted">Rezervare condiționată: nu plătești nimic acum. Dacă se confirmă concertul, primești acces prioritar la presale pentru biletele rezervate, la cel mult prețul ales.</p>
        <div className="row-between">
          <span>Bilete</span>
          <Stepper value={pledge.qty} onChange={(v) => setPledge((p) => ({ ...p, qty: v }))} max={6} label="Bilete" />
        </div>
        <Field label="Cât aș plăti maxim pe bilet (RON)">
          <input type="number" min="20" max="2000" value={pledge.maxPrice} onChange={(e) => setPledge((p) => ({ ...p, maxPrice: Number(e.target.value) }))} />
        </Field>
        <button className="btn btn-primary btn-block" onClick={doPledge}>
          Rezervă condiționat
        </button>
      </Modal>
    </div>
  );
}
