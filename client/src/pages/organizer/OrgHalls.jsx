// Biblioteca de săli din portal: sălile platformei + sălile organizatorului. De aici pornești un turneu într-o
// sală, faci harta de locuri a unui eveniment (planul rămâne fix, pictezi doar categoriile de preț), adaugi o
// sală fără plan sau îți propui sala pentru biblioteca publică.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Route, Armchair, Search, Trash2, Send, PenTool, Accessibility, Users, Info } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Loader } from '../../components/ui.jsx';
import { num } from '../../lib/format.js';
import { sectionSize, sectionTransform } from '../../lib/seatmap.js';
import { NewHall } from './SeriesForm.jsx';

function HallPlan({ layout }) {
  if (!layout)
    return (
      <div className="hall-plan is-empty">
        <Building2 size={26} />
        <span className="dim small">fără plan de locuri</span>
      </div>
    );
  const st = layout.stage;
  return (
    <svg className="hall-plan" viewBox={`-20 -20 ${layout.width + 40} ${layout.height + 40}`} role="img" aria-label="Planul sălii">
      {st && (
        <g transform={`translate(${st.x} ${st.y})`}>
          <rect width={st.w} height={st.h} rx="10" className="hp-stage" />
          <text x={st.w / 2} y={st.h / 2} dominantBaseline="central" textAnchor="middle" fontSize={Math.min(st.h * 0.5, 44)} className="hp-stage-label">
            {st.label || 'SCENA'}
          </text>
        </g>
      )}
      {layout.sections.map((s) => {
        const { w, h } = sectionSize(s);
        return <rect key={s.id} transform={sectionTransform(s)} width={w} height={h} rx="12" className={s.kind === 'standing' ? 'hp-standing' : 'hp-seated'} />;
      })}
    </svg>
  );
}

function HallCard({ h, slug, mine, onMap, onPropose, onDelete, busy }) {
  const c = h.capacity;
  return (
    <article className="hall-card">
      <HallPlan layout={h.layout} />
      <div className="hall-card-body">
        <div className="hall-card-title">
          <strong>{h.name}</strong>
          <span className="hall-tags">
            {h.city === 'Oricare' ? <span className="tag">șablon</span> : h.demo && <span className="tag is-warn">plan demonstrativ</span>}
            {mine && h.public && <span className="tag is-ok">în bibliotecă</span>}
            {mine && !h.public && h.proposed && <span className="tag">propusă</span>}
          </span>
        </div>
        <span className="dim small">
          {h.city}
          {h.address ? ` · ${h.address}` : ''}
        </span>
        <p className="hall-cap small">
          <span className="with-icon">
            <Users size={14} /> <b>{num(c.total)}</b> locuri
          </span>
          {h.hasPlan && c.seats > 0 && <span>{num(c.seats)} pe scaune</span>}
          {c.standing > 0 && <span>{num(c.standing)} în picioare</span>}
          {c.accessible > 0 && (
            <span className="with-icon">
              <Accessibility size={14} /> {num(c.accessible)} accesibile
            </span>
          )}
        </p>
        {h.note && <p className="dim small">{h.note}</p>}
        <div className="hall-actions">
          <Link className="btn btn-primary btn-sm" to={`/organizator/serie/nou?org=${slug}&hall=${h.id}`}>
            <Route size={14} /> Turneu aici
          </Link>
          {h.hasPlan && (
            <button type="button" className="btn btn-glass btn-sm" onClick={() => onMap(h)} disabled={busy}>
              <Armchair size={14} /> Hartă de locuri
            </button>
          )}
          {mine && h.hasPlan && !h.public && !h.proposed && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPropose(h)} disabled={busy} title="Platforma verifică planul și îl publică pentru toți organizatorii">
              <Send size={14} /> Propune în bibliotecă
            </button>
          )}
          {mine && !h.public && (
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => onDelete(h)} disabled={busy} aria-label={`Șterge sala ${h.name}`}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export default function OrgHalls({ slug, go }) {
  const navigate = useNavigate();
  const [halls, setHalls] = useState(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api(`/org/${slug}/halls?layout=1`).then((r) => setHalls(r.halls)).catch((e) => setMsg(e.message)), [slug]);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (halls || []).filter((h) => !k || `${h.name} ${h.city} ${h.address}`.toLowerCase().includes(k));
  }, [halls, q]);
  if (!halls) return msg ? <p className="form-error">{msg}</p> : <Loader />;
  const mine = shown.filter((h) => h.owner === slug);
  const lib = shown.filter((h) => h.public && h.owner !== slug);

  const act = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(e.message);
    }
    setBusy(false);
  };
  const onMap = (h) =>
    act(async () => {
      const m = await api(`/org/${slug}/seatmaps`, { method: 'POST', body: { fromHall: h.id, name: h.name } });
      navigate(`/organizator?org=${slug}&view=seatmaps&map=${m.id}`);
    });
  const onPropose = (h) =>
    act(async () => {
      await api(`/org/${slug}/halls/${h.id}/propose`, { method: 'POST' });
      setMsg(`Sala „${h.name}” a fost propusă. Platforma verifică planul și o publică în bibliotecă.`);
      await load();
    });
  const onDelete = (h) =>
    window.confirm(`Ștergi sala „${h.name}”? Hărțile de locuri făcute deja din ea rămân.`) &&
    act(async () => {
      await api(`/org/${slug}/halls/${h.id}`, { method: 'DELETE' });
      await load();
    });
  const card = (h) => <HallCard key={h.id} h={h} slug={slug} mine={h.owner === slug} onMap={onMap} onPropose={onPropose} onDelete={onDelete} busy={busy} />;

  return (
    <section className="org-halls">
      <div className="org-halls-head">
        <div>
          <h2 className="h3 with-icon">
            <Building2 size={20} /> Biblioteca de săli
          </h2>
          <p className="muted small">
            Alegi sala când creezi un turneu sau harta de locuri a unui eveniment. Dacă sala are plan, nu-l mai desenezi: pictezi doar categoriile de preț peste locuri.
          </p>
        </div>
        <label className="hall-search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută sala sau orașul" aria-label="Caută sala sau orașul" />
        </label>
      </div>
      {msg && (
        <p className="hall-msg small with-icon">
          <Info size={15} /> {msg}
        </p>
      )}

      <div className="row-between hall-group-head">
        <h3 className="h4">Sălile mele</h3>
        <span className="hall-add">
          <NewHall slug={slug} onCreated={() => load()} />
          <button type="button" className="linklike with-icon small" onClick={() => go('seatmaps')}>
            <PenTool size={13} /> Desenează o sală cu locuri
          </button>
        </span>
      </div>
      {mine.length ? (
        <div className="hall-grid">{mine.map(card)}</div>
      ) : (
        <p className="dim small">
          {q ? 'Nicio sală a ta nu se potrivește.' : 'Nu ai încă săli proprii. Adaugă una fără plan sau desenează planul în „Hărți de locuri” și apasă „Salvează ca sală”.'}
        </p>
      )}

      <h3 className="h4 hall-group-head">Biblioteca NIBIRU</h3>
      {lib.length ? <div className="hall-grid">{lib.map(card)}</div> : <p className="dim small">Nicio sală nu se potrivește căutării.</p>}
    </section>
  );
}
