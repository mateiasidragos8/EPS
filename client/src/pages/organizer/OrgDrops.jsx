// Coada virtuală pentru evenimentele organizatorului: vânzare cu cerere mare, ordine corectă, fără căderi.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Square, Users, Timer, ShieldCheck, ExternalLink } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field, Chip } from '../../components/ui.jsx';
import { num, moneyRON as money } from '../../lib/format.js';

const PHASE = { registration: 'Înscrieri', scheduled: 'Programată', waiting: 'Sala de așteptare', open: 'Deschisă', soldout: 'Sold out', closed: 'Închisă' };

export default function OrgDrops({ slug, events }) {
  const live = events.filter((e) => e.status === 'published' && !e.cancelled && !e.seated);
  const [list, setList] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [f, setF] = useState({ eventSlug: live[0]?.slug || '', tierId: '', stock: 500, batchSize: 100, windowMin: 10, maxPerUser: 4, opensInMin: 15, registrationMin: 0, audience: 'general', admission: 'rolling' });
  const [msg, setMsg] = useState(null);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const load = useCallback(() => api(`/org/${slug}/drops`).then(setList).catch(() => {}), [slug]);
  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!f.eventSlug) return;
    api(`/events/${f.eventSlug}`)
      .then((e) => {
        setTiers(e.tiers || []);
        set({ tierId: e.tiers?.[0]?.id || '' });
      })
      .catch(() => setTiers([]));
  }, [f.eventSlug]);

  const create = async (e) => {
    e.preventDefault();
    setMsg(null);
    const reg = f.audience === 'presale' ? Number(f.registrationMin) || 0 : 0;
    try {
      await api(`/org/${slug}/drops`, {
        method: 'POST',
        body: { eventSlug: f.eventSlug, tierId: f.tierId, stock: Number(f.stock), batchSize: Number(f.batchSize), windowMs: Number(f.windowMin) * 60_000, maxPerUser: Number(f.maxPerUser), opensInMs: (Number(f.opensInMin) + reg) * 60_000, waitingRoomInMs: reg * 60_000, registrationMs: reg * 60_000 || undefined, audience: f.audience, admission: f.admission },
      });
      setMsg({ ok: true, text: 'Coada a fost creată. Cât timp e activă, categoria aleasă se vinde doar prin ea.' });
      load();
    } catch (x) {
      setMsg({ ok: false, text: x.message });
    }
  };
  const act = (d, a) => api(`/org/${slug}/drops/${d.id}/${a}`, { method: 'POST' }).then(load);

  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={create}>
        <h3 className="h4">Coadă virtuală nouă</h3>
        <p className="muted small">Pentru lansări cu cerere mare: cumpărătorii intră într-o sală de așteptare, ordinea se trage la sorți la deschidere, iar sistemul lasă la cumpărare doar câți pot plăti simultan. Biletele nu se pot rezerva peste stoc.</p>
        {!live.length ? (
          <p className="dim">Publică un eveniment cu bilete pe categorii ca să poți crea o coadă. (Evenimentele cu loc numerotat se vând pe hartă.)</p>
        ) : (
          <>
            <div className="form-grid">
              <Field label="Eveniment">
                <select value={f.eventSlug} onChange={(e) => set({ eventSlug: e.target.value })}>
                  {live.map((e) => (
                    <option key={e.slug} value={e.slug}>
                      {e.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Categoria de bilete">
                <select value={f.tierId} onChange={(e) => set({ tierId: e.target.value })}>
                  {tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {money(t.price)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Bilete puse în coadă">
                <input type="number" min="1" value={f.stock} onChange={(e) => set({ stock: e.target.value })} />
              </Field>
              <Field label={f.admission === 'rolling' ? 'Cumpără simultan' : 'Mărimea unui val'} hint="Câte persoane sunt la plată în același timp">
                <input type="number" min="1" value={f.batchSize} onChange={(e) => set({ batchSize: e.target.value })} />
              </Field>
              <Field label="Minute pentru plată">
                <input type="number" min="1" value={f.windowMin} onChange={(e) => set({ windowMin: e.target.value })} />
              </Field>
              <Field label="Maxim bilete / persoană">
                <input type="number" min="1" max="10" value={f.maxPerUser} onChange={(e) => set({ maxPerUser: e.target.value })} />
              </Field>
              <Field label="Se deschide peste (minute)">
                <input type="number" min="0" value={f.opensInMin} onChange={(e) => set({ opensInMin: e.target.value })} />
              </Field>
              {f.audience === 'presale' && (
                <Field label="Înscrieri deschise (minute)" hint="După ele se deschide sala de așteptare">
                  <input type="number" min="0" value={f.registrationMin} onChange={(e) => set({ registrationMin: e.target.value })} />
                </Field>
              )}
            </div>
            <div className="chips-scroll">
              {[['general', 'Oricine'], ['presale', 'Presale cu înscriere (cont)']].map(([v, l]) => (
                <Chip key={v} active={f.audience === v} onClick={() => set({ audience: v })}>
                  {l}
                </Chip>
              ))}
            </div>
            <div className="chips-scroll">
              {[['rolling', 'Admitere continuă (recomandat)'], ['waves', 'În valuri']].map(([v, l]) => (
                <Chip key={v} active={f.admission === v} onClick={() => set({ admission: v })}>
                  {l}
                </Chip>
              ))}
            </div>
            <button className="btn btn-primary" disabled={!f.tierId}>
              Creează coada
            </button>
          </>
        )}
        {msg && <p className={msg.ok ? 'dim small' : 'form-error'}>{msg.text}</p>}
        <p className="dim small">Cozile rulează în memoria serverului: o repornire le resetează (în producție, pe Redis).</p>
      </form>

      <div className="drop-admin-list">
        {!list.length && <p className="dim">Nicio coadă încă.</p>}
        {list.map((d) => (
          <div key={d.id} className="drop-admin">
            <div className="row-between">
              <span>
                <strong>{d.title}</strong> <span className={`phase-chip is-${d.phase}`}>{PHASE[d.phase] || d.phase}</span>
              </span>
              <span className="row-actions">
                <Link to={`/drop/${d.id}?tenant=${slug}`} className="btn btn-ghost btn-sm" target="_blank">
                  <ExternalLink size={14} /> Pagina cozii
                </Link>
                {!['open', 'soldout', 'closed'].includes(d.phase) && (
                  <button className="btn btn-glass btn-sm" onClick={() => act(d, 'open')}>
                    <Play size={14} /> Pornește acum
                  </button>
                )}
                {d.phase !== 'closed' && (
                  <button className="btn btn-ghost btn-sm" onClick={() => window.confirm('Închizi coada? Cei care așteaptă nu mai pot cumpăra prin ea.') && act(d, 'close')}>
                    <Square size={14} /> Închide
                  </button>
                )}
              </span>
            </div>
            <div className="queue-bar">
              <i style={{ width: `${Math.min(100, (d.sold / d.stock) * 100)}%` }} />
            </div>
            <div className="drop-admin-stats">
              <span>
                Vândute <b>{num(d.sold)}</b>/{num(d.stock)}
              </span>
              <span>
                <Users size={13} /> În așteptare <b>{num(d.waiting)}</b>
              </span>
              <span>
                <Timer size={13} /> La plată acum <b>{num(d.active)}</b>
              </span>
              <span>
                <ShieldCheck size={13} /> Max {d.maxPerUser}/persoană
              </span>
              {d.registrations > 0 && (
                <span>
                  Înscriși <b>{num(d.registrations)}</b>
                </span>
              )}
              <span className="dim">
                {d.phase === 'scheduled' || d.phase === 'waiting' || d.phase === 'registration' ? `Se deschide ${new Date(d.opensAt).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : `${money(d.price)} / bilet`}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
