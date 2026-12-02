import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EyeOff, Eye, UserPlus, MessageCircle, Send, Users, ShieldCheck } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Loader, Chip, Field, Check } from '../../components/ui.jsx';

const LOOK = { companions: 'Companie la festival', ride: 'Drum împreună', accommodation: 'Cazare împărțită', group: 'Grup' };

function ProfileForm({ meta, initial, suggested, onSaved }) {
  const [p, setP] = useState(initial || { visible: false, displayName: '', genres: [], origin: '', country: 'România', festivals: suggested || [], lookingFor: [], languages: ['ro'], bio: '' });
  const toggle = (k, v) => setP((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));
  const save = async (e) => {
    e.preventDefault();
    onSaved((await api('/social/profile', { method: 'PUT', body: p })).profile);
  };
  return (
    <form className="form-card" onSubmit={save}>
      <div className="row-between">
        <h2 className="h3">Profilul meu</h2>
        <span className={`tag ${p.visible ? 'is-ok' : ''}`}>{p.visible ? 'Vizibil' : 'Ascuns'}</span>
      </div>
      <Check checked={p.visible} onChange={(v) => setP((x) => ({ ...x, visible: v }))}>
        <span className="with-icon">{p.visible ? <Eye size={15} /> : <EyeOff size={15} />} Vreau să mă poată descoperi alți participanți (opt-in, poți opri oricând)</span>
      </Check>
      <div className="form-grid">
        <Field label="Nume afișat">
          <input value={p.displayName} onChange={(e) => setP((x) => ({ ...x, displayName: e.target.value }))} placeholder="Ana M." />
        </Field>
        <Field label="Orașul de plecare">
          <input value={p.origin} onChange={(e) => setP((x) => ({ ...x, origin: e.target.value }))} placeholder="Cluj-Napoca" />
        </Field>
      </div>
      <span className="field-label">Muzica mea</span>
      <div className="chips-scroll wrap">
        {meta.genres.map((g) => (
          <Chip key={g} active={p.genres.includes(g)} onClick={() => toggle('genres', g)}>
            {g}
          </Chip>
        ))}
      </div>
      <span className="field-label">Merg la</span>
      <div className="chips-scroll wrap">
        {meta.festivals.map((f) => (
          <Chip key={f.slug} active={p.festivals.includes(f.slug)} onClick={() => toggle('festivals', f.slug)}>
            {f.title.replace(/ 2027$/, '')}
          </Chip>
        ))}
      </div>
      <span className="field-label">Caut</span>
      <div className="chips-scroll wrap">
        {meta.lookingFor.map((l) => (
          <Chip key={l} active={p.lookingFor.includes(l)} onClick={() => toggle('lookingFor', l)}>
            {LOOK[l]}
          </Chip>
        ))}
      </div>
      <Field label="Despre mine (opțional)">
        <textarea rows={2} value={p.bio} onChange={(e) => setP((x) => ({ ...x, bio: e.target.value }))} />
      </Field>
      <button className="btn btn-primary">Salvează</button>
      <p className="dim small with-icon">
        <ShieldCheck size={14} /> Locația nu se partajează niciodată aici. Pentru prieteni folosește „Găsește-ți prietenul”.
      </p>
    </form>
  );
}

export default function Community() {
  const { user } = useAuth();
  const meta = useApi('/social/meta');
  const prof = useApi(user ? '/social/profile' : null);
  const [profile, setProfile] = useState(undefined);
  const matches = useApi(profile?.visible ? '/social/matches' : null);
  const conns = useApi(user ? '/social/connections' : null);
  const coms = useApi('/social/communities');
  const [openConn, setOpenConn] = useState(null);
  const [text, setText] = useState('');

  useEffect(() => {
    if (prof.data && profile === undefined) setProfile(prof.data.profile);
  }, [prof.data, profile]);

  const connect = async (id) => {
    await api(`/social/connect/${id}`, { method: 'POST', body: {} });
    matches.reload();
    conns.reload();
  };
  const sendMsg = async (id) => {
    if (!text.trim()) return;
    await api(`/social/connections/${id}/messages`, { method: 'POST', body: { text } });
    setText('');
    conns.reload();
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Social Discovery</span>
          <h1 className="display-lg">
            Oamenii tăi <span className="grad-text">sunt deja aici.</span>
          </h1>
          <p className="lead">Găsește oameni cu aceleași gusturi muzicale și planuri: companie dacă vii singur, drum împreună, cazare împărțită. Totul e opt-in, iar comunitățile rămân vii tot anul.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container social-layout">
          <div>
            {!user ? (
              <div className="form-card">
                <h2 className="h3">Intră în cont ca să-ți faci profilul</h2>
                <Link to="/auth?next=/comunitate" className="btn btn-primary">
                  Intră în cont
                </Link>
              </div>
            ) : meta.data && profile !== undefined ? (
              <ProfileForm meta={meta.data} initial={profile} suggested={prof.data?.suggestedFestivals} onSaved={setProfile} />
            ) : (
              <Loader />
            )}
            <div className="glass-card" style={{ marginTop: 16 }}>
              <h3 className="h4 with-icon">
                <Users size={18} /> Comunități (tot anul)
              </h3>
              {coms.data?.map((c) => (
                <div key={c.id} className="row-between list-link">
                  <span>
                    <strong>{c.name}</strong> <span className="dim small">· {c.kind}</span>
                  </span>
                  <span className="tag">{c.members} membri</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            {profile?.visible ? (
              <>
                <h2 className="h3" style={{ marginBottom: 12 }}>
                  Potriviri pentru tine
                </h2>
                <div className="match-list">
                  {matches.loading && <Loader />}
                  {matches.data?.map((m) => (
                    <div key={m.userId} className="match-card">
                      <div className="match-score" style={{ '--s': `${m.score}%` }}>
                        <strong>{m.score}%</strong>
                      </div>
                      <div className="match-body">
                        <strong>
                          {m.displayName} {m.demo && <span className="tag">demo</span>}
                        </strong>
                        <span className="dim small">
                          {m.origin} · {m.country}
                        </span>
                        <span className="small">{m.genres.join(' · ')}</span>
                        {m.bio && <span className="muted small">„{m.bio}”</span>}
                        <div className="chips-scroll">
                          {m.lookingFor.map((l) => (
                            <span key={l} className="tag">
                              {LOOK[l]}
                            </span>
                          ))}
                        </div>
                      </div>
                      {m.connection ? (
                        <span className="tag is-ok">{m.connection.status === 'accepted' ? 'Conectați' : 'Cerere trimisă'}</span>
                      ) : (
                        <button className="btn btn-glass btn-sm" onClick={() => connect(m.userId)}>
                          <UserPlus size={15} /> Conectează
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty-state">
                <EyeOff size={28} />
                <h3 className="h4">Profilul tău e ascuns</h3>
                <p className="muted">Activează vizibilitatea ca să vezi potrivirile. Cine nu se face vizibil nu poate vedea nici el pe alții.</p>
              </div>
            )}

            {conns.data?.length > 0 && (
              <div className="glass-card" style={{ marginTop: 16 }}>
                <h3 className="h4 with-icon">
                  <MessageCircle size={18} /> Conexiuni
                </h3>
                {conns.data.map((c) => (
                  <div key={c.id} className="conn">
                    <button className="row-between list-link" onClick={() => setOpenConn(openConn === c.id ? null : c.id)}>
                      <span>{c.other?.displayName}</span>
                      {c.incoming && c.status === 'pending' ? (
                        <span
                          className="btn btn-primary btn-sm"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api(`/social/connections/${c.id}/accept`, { method: 'POST' });
                            conns.reload();
                          }}
                        >
                          Acceptă
                        </span>
                      ) : (
                        <span className="tag">{c.status === 'accepted' ? `${c.messages.length} mesaje` : 'În așteptare'}</span>
                      )}
                    </button>
                    {openConn === c.id && c.status === 'accepted' && (
                      <div className="mini-chat">
                        {c.messages.map((m, i) => (
                          <p key={i} className={m.from === user.id ? 'is-me' : ''}>
                            {m.text}
                          </p>
                        ))}
                        <form
                          className="chat-input"
                          onSubmit={(e) => {
                            e.preventDefault();
                            sendMsg(c.id);
                          }}
                        >
                          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Scrie un mesaj…" />
                          <button className="icon-btn is-primary" aria-label="Trimite">
                            <Send size={16} />
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
