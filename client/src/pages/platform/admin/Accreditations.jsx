// Panou → Acreditări: cereri, acreditați, import, zone & categorii, jurnal de acces.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Inbox, Users, UserPlus, Layers, ScrollText, Check as CheckIcon, X, Plus, Trash2, Search, ShieldCheck, ShieldX, ExternalLink } from 'lucide-react';
import { Field, Chip, Check } from '../../../components/ui.jsx';
import { BarList } from '../../../components/charts.jsx';
import ScrollRow from '../../../components/ScrollRow.jsx';

const SUB = [
  ['requests', 'Cereri', Inbox],
  ['list', 'Acreditați', Users],
  ['add', 'Adaugă / import', UserPlus],
  ['config', 'Zone & categorii', Layers],
  ['log', 'Jurnal acces', ScrollText],
];
const REASON = { zone: 'zonă nepermisă', revoked: 'revocată', expired: 'cod expirat (captură)', mismatch: 'cod invalid', date: 'în afara perioadei', used: 'deja scanat azi', voided: 'bilet anulat', listed: 'listat la revânzare' };
const time = (iso) => new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function ZoneToggles({ zones, value, onChange }) {
  return (
    <div className="zone-toggles">
      {zones.map((z) => {
        const on = value.includes(z.id);
        return (
          <button key={z.id} type="button" className={`zone-chip ${on ? 'is-on' : ''}`} style={{ '--z': z.color }} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== z.id) : [...value, z.id])}>
            <i /> {z.name}
          </button>
        );
      })}
    </div>
  );
}

function Requests({ d, call, reload }) {
  const cats = new Map(d.config.categories.map((c) => [c.id, c]));
  const [zones, setZones] = useState({});
  const pending = d.requests.filter((r) => r.status === 'pending');
  const done = d.requests.filter((r) => r.status !== 'pending');
  const decide = async (r, action) => {
    const note = action === 'reject' ? window.prompt('Motivul (îl vede solicitantul, opțional):', '') : null;
    if (action === 'reject' && note === null) return;
    await call(`/admin/accreditations/${d.event.slug}/requests/${r.id}`, { method: 'POST', body: { action, note, zones: zones[r.id] } });
    reload();
  };
  return (
    <div className="dash-stack">
      {!pending.length && <p className="dim">Nicio cerere în așteptare. Linkul public pentru cereri: <a href={`/acreditare/${d.event.slug}`} target="_blank" rel="noreferrer">/acreditare/{d.event.slug}</a></p>}
      {pending.map((r) => {
        const c = cats.get(r.category);
        const z = zones[r.id] || c?.zones || [];
        return (
          <article key={r.id} className="viz-card acc-request" style={{ '--acc': c?.color }}>
            <div className="row-between">
              <span>
                <span className="acc-pill">{c?.name || r.category}</span> <strong>{r.name}</strong>
                <span className="dim small"> · {r.email}{r.phone ? ` · ${r.phone}` : ''}</span>
              </span>
              <span className="dim small">{time(r.createdAt)}</span>
            </div>
            {(r.organization || r.role) && <p className="small">{[r.organization, r.role].filter(Boolean).join(' · ')}</p>}
            {r.links && (
              <p className="small with-icon">
                <ExternalLink size={13} /> {r.links}
              </p>
            )}
            {r.motivation && <p className="dim small">„{r.motivation}”</p>}
            <span className="dim small">Zone la aprobare:</span>
            <ZoneToggles zones={d.config.zones} value={z} onChange={(v) => setZones((x) => ({ ...x, [r.id]: v }))} />
            <div className="btn-row">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => decide(r, 'approve')} disabled={!z.length}>
                <CheckIcon size={15} /> Aprobă
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => decide(r, 'reject')}>
                <X size={15} /> Respinge
              </button>
            </div>
          </article>
        );
      })}
      {done.length > 0 && (
        <section className="viz-card">
          <h3 className="h4">Procesate</h3>
          <ul className="inv-list">
            {done.map((r) => (
              <li key={r.id} className="row-between small">
                <span>
                  {r.name} · {cats.get(r.category)?.name}
                </span>
                <span className={`tag ${r.status === 'approved' ? 'is-ok' : 'is-bad'}`}>{r.status === 'approved' ? 'aprobată' : 'respinsă'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function List({ d, call, reload }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const cats = new Map(d.config.categories.map((c) => [c.id, c]));
  const list = d.accreditations.filter((a) => (!cat || a.category === cat) && (!q || `${a.name} ${a.email} ${a.organization} ${a.code}`.toLowerCase().includes(q.toLowerCase())));
  const patch = async (a, body) => {
    await call(`/admin/accreditations/item/${a.id}`, { method: 'PATCH', body });
    reload();
  };
  return (
    <div className="dash-stack">
      <div className="dash-filters">
        <label className="search acc-search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută nume, email, cod…" aria-label="Caută" />
        </label>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categorie">
          <option value="">Toate categoriile</option>
          {d.config.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <span className="dim small">{list.length} acreditări</span>
      </div>
      {list.map((a) => {
        const c = cats.get(a.category);
        return (
          <article key={a.id} className={`viz-card acc-row ${a.status !== 'active' ? 'is-revoked' : ''}`} style={{ '--acc': c?.color }}>
            <div className="row-between">
              <span>
                <span className="acc-pill">{c?.name || a.category}</span> <strong>{a.name}</strong>
                <span className="dim small">
                  {' '}
                  · {a.email}
                  {a.organization ? ` · ${a.organization}` : ''} · <span className="mono">{a.code}</span>
                </span>
              </span>
              {a.status === 'active' ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const reason = window.prompt('Motivul revocării:', 'Badge pierdut'); if (reason !== null) patch(a, { status: 'revoked', reason }); }}>
                  <ShieldX size={14} /> Revocă
                </button>
              ) : (
                <button type="button" className="btn btn-glass btn-sm" onClick={() => patch(a, { status: 'active' })}>
                  <ShieldCheck size={14} /> Reactivează
                </button>
              )}
            </div>
            <ZoneToggles zones={d.config.zones} value={a.zones} onChange={(v) => patch(a, { zones: v })} />
            <span className="dim small">
              {a.status !== 'active' ? 'Revocată · ' : ''}
              {a.source === 'request' ? 'din cerere' : a.source === 'import' ? 'importată' : 'emisă manual'} · {a.validFrom} – {a.validTo}
              {a.lastScan ? ` · ultima scanare ${time(a.lastScan.at)} (${d.config.zones.find((z) => z.id === a.lastScan.zone)?.name || a.lastScan.zone}${a.lastScan.ok ? '' : ', refuzată'})` : ' · nescanată încă'}
            </span>
          </article>
        );
      })}
      {!list.length && <p className="dim">Nicio acreditare.</p>}
    </div>
  );
}

function Add({ d, call, reload }) {
  const first = d.config.categories[0]?.id;
  const [f, setF] = useState({ name: '', email: '', category: first, organization: '', role: '', validFrom: d.event.start, validTo: d.event.end || d.event.start });
  const [zones, setZones] = useState(null);
  const [rows, setRows] = useState('');
  const [msg, setMsg] = useState(null);
  const [imp, setImp] = useState(null);
  const cat = d.config.categories.find((c) => c.id === f.category);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const issue = async (e) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await call(`/admin/accreditations/${d.event.slug}/issue`, { method: 'POST', body: { ...f, zones: zones || undefined } });
      setMsg(`Acreditare ${r.code} emisă. Apare în contul persoanei (după email).`);
      set({ name: '', email: '', organization: '', role: '' });
      reload();
    } catch (x) {
      setMsg(x.message);
    }
  };
  const runImport = async () => {
    setImp(await call(`/admin/accreditations/${d.event.slug}/import`, { method: 'POST', body: { rows } }));
    reload();
  };
  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={issue}>
        <h3 className="h4">Emite acreditare</h3>
        <div className="form-grid">
          <Field label="Nume">
            <input value={f.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Email" hint="Acreditarea apare în contul cu acest email">
            <input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
          <Field label="Categoria">
            <select
              value={f.category}
              onChange={(e) => {
                set({ category: e.target.value });
                setZones(null);
              }}
            >
              {d.config.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Organizație">
            <input value={f.organization} onChange={(e) => set({ organization: e.target.value })} />
          </Field>
          <Field label="Rol">
            <input value={f.role} onChange={(e) => set({ role: e.target.value })} placeholder="ex. stage manager" />
          </Field>
          <Field label="Valabilă">
            <div className="input-group">
              <input type="date" value={f.validFrom} onChange={(e) => set({ validFrom: e.target.value })} aria-label="De la" />
              <input type="date" value={f.validTo} onChange={(e) => set({ validTo: e.target.value })} aria-label="Până la" />
            </div>
          </Field>
        </div>
        <span className="dim small">Zone:</span>
        <ZoneToggles zones={d.config.zones} value={zones || cat?.zones || []} onChange={setZones} />
        <button className="btn btn-primary">
          <Plus size={15} /> Emite
        </button>
        {msg && <p className="dim small">{msg}</p>}
      </form>
      <div className="form-card admin-form">
        <h3 className="h4">Import listă</h3>
        <p className="dim small">O persoană pe linie: nume, email, categorie, organizație, rol (separate prin virgulă, punct și virgulă sau tab — merge direct din Excel). Categoria: {d.config.categories.map((c) => c.name).join(', ')}.</p>
        <textarea rows={8} value={rows} onChange={(e) => setRows(e.target.value)} placeholder={'Mihai Pop, mihai@exemplu.ro, Staff, NIBIRU, stage manager\nAna Ion, ana@exemplu.ro, Voluntar'} />
        <button type="button" className="btn btn-glass" onClick={runImport} disabled={!rows.trim()}>
          Importă
        </button>
        {imp && (
          <div className="small">
            <p className="ok-line">{imp.created} acreditări create.</p>
            {imp.errors.map((e) => (
              <p key={e.line} className="form-error">
                Linia {e.line}: {e.error}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function Config({ d, call, reload }) {
  const [zones, setZones] = useState(d.config.zones);
  const [cats, setCats] = useState(d.config.categories);
  const [msg, setMsg] = useState(null);
  const save = async () => {
    setMsg(null);
    try {
      await call(`/admin/accreditations/${d.event.slug}/config`, { method: 'PUT', body: { zones, categories: cats } });
      setMsg('Salvat. Scannerul folosește zonele noi imediat.');
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const updZ = (i, p) => setZones((z) => z.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const updC = (i, p) => setCats((c) => c.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div className="mkt-two">
      <section className="form-card admin-form">
        <div className="row-between">
          <h3 className="h4">Zone</h3>
          <button type="button" className="linklike with-icon small" onClick={() => setZones((z) => [...z, { id: `zona-${z.length + 1}`, name: 'Zonă nouă', color: '#94a3b8', isNew: true }])}>
            <Plus size={13} /> Adaugă
          </button>
        </div>
        <ul className="sm-cats acc-config">
          {zones.map((z, i) => (
            <li key={`${z.id}-${i}`}>
              <input type="color" value={z.color} onChange={(e) => updZ(i, { color: e.target.value })} aria-label={`Culoare ${z.name}`} />
              <input value={z.name} onChange={(e) => updZ(i, { name: e.target.value, ...(z.isNew ? { id: slug(e.target.value) || z.id } : {}) })} aria-label="Nume zonă" />
              <span className="dim small mono">{z.id}</span>
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => setZones((x) => x.filter((_, j) => j !== i))} disabled={zones.length < 2} aria-label={`Șterge ${z.name}`}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        <p className="dim small">Biletele obișnuite intră doar în „general” (biletele VIP și în „vip”). Restul zonelor sunt doar pentru acreditați.</p>
      </section>
      <section className="form-card admin-form">
        <div className="row-between">
          <h3 className="h4">Categorii</h3>
          <button type="button" className="linklike with-icon small" onClick={() => setCats((c) => [...c, { id: `cat-${c.length + 1}`, name: 'Categorie nouă', color: '#7c5cff', zones: ['general'], open: false, isNew: true }])}>
            <Plus size={13} /> Adaugă
          </button>
        </div>
        {cats.map((c, i) => (
          <div key={`${c.id}-${i}`} className="acc-cat-edit" style={{ '--acc': c.color }}>
            <div className="input-group">
              <input type="color" value={c.color} onChange={(e) => updC(i, { color: e.target.value })} aria-label={`Culoare ${c.name}`} className="color-input" />
              <input value={c.name} onChange={(e) => updC(i, { name: e.target.value, ...(c.isNew ? { id: slug(e.target.value) || c.id } : {}) })} aria-label="Nume categorie" />
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => setCats((x) => x.filter((_, j) => j !== i))} disabled={cats.length < 2} aria-label={`Șterge ${c.name}`}>
                <Trash2 size={14} />
              </button>
            </div>
            <ZoneToggles zones={zones} value={c.zones} onChange={(v) => updC(i, { zones: v })} />
            <Check checked={c.open} onChange={(v) => updC(i, { open: v })}>
              <span className="small">Cereri deschise în formularul public</span>
            </Check>
          </div>
        ))}
        <button type="button" className="btn btn-primary" onClick={save}>
          Salvează zonele și categoriile
        </button>
        {msg && <p className="dim small">{msg}</p>}
      </section>
    </div>
  );
}

function Log({ d }) {
  const cats = new Map(d.config.categories.map((c) => [c.id, c]));
  return (
    <section className="viz-card">
      <header className="viz-head">
        <div>
          <h3 className="h4">Jurnal de acces</h3>
          <p className="dim small">Ultimele 40 de scanări (bilete și acreditări), inclusiv refuzurile.</p>
        </div>
      </header>
      <div className="viz-table">
        <table>
          <thead>
            <tr>
              <th>Ora</th>
              <th>Persoană</th>
              <th>Tip</th>
              <th>Zonă</th>
              <th>Poartă</th>
              <th>Rezultat</th>
            </tr>
          </thead>
          <tbody>
            {d.scans.map((s) => (
              <tr key={s.id}>
                <td>{time(s.at)}</td>
                <td>{s.name}</td>
                <td>{s.kind === 'ticket' ? 'bilet' : cats.get(s.category)?.name || 'acreditare'}</td>
                <td>{d.config.zones.find((z) => z.id === s.zone)?.name || s.zone}</td>
                <td>{s.gate}</td>
                <td>{s.ok ? <span className="ok-text">permis</span> : <span className="bad-text">refuzat · {REASON[s.reason] || s.reason}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!d.scans.length && <p className="dim small">Nicio scanare încă. Deschide Scanner porți și alege zona.</p>}
    </section>
  );
}

export default function Accreditations({ call }) {
  const [event, setEvent] = useState('');
  const [sub, setSub] = useState('requests');
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(
    () =>
      call(`/admin/accreditations${event ? `?event=${encodeURIComponent(event)}` : ''}`)
        .then((x) => {
          setD(x);
          if (!event && x.event) setEvent(x.event.slug);
        })
        .catch((e) => setErr(e.message)),
    [call, event]
  );
  useEffect(() => {
    load();
  }, [load]);
  const Panel = useMemo(() => ({ requests: Requests, list: List, add: Add, config: Config, log: Log })[sub], [sub]);
  if (!d) return err ? <p className="form-error">{err}</p> : null;
  if (!d.event) return <p className="dim">Niciun eveniment disponibil.</p>;
  const s = d.stats;
  return (
    <div className="dash">
      <div className="dash-filters">
        <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Eveniment">
          {d.events.map((e) => (
            <option key={e.slug} value={e.slug}>
              {e.title}
            </option>
          ))}
        </select>
        <a className="btn btn-glass btn-sm" href={`/acreditare/${d.event.slug}`} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Formular public
        </a>
      </div>
      <div className="dash-top">
        <div className="viz-tiles acc-tiles">
          <div className="viz-tile">
            <span className="dim small">Acreditări active</span>
            <strong>{s.active}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Cereri în așteptare</span>
            <strong>{s.pending}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Revocate</span>
            <strong>{s.revoked}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Refuzuri azi la porți</span>
            <strong>{s.deniedToday}</strong>
          </div>
        </div>
        <section className="viz-card">
          <h3 className="h4">Prezenți pe zone</h3>
          <p className="dim small">ultima intrare permisă în ultimele 12 ore</p>
          <BarList items={s.insideByZone.filter((z) => z.count).map((z) => ({ label: z.name, value: z.count }))} empty="Nimeni scanat încă." />
        </section>
      </div>
      <ScrollRow className="sub-chips">
        {SUB.map(([v, l, I]) => (
          <Chip key={v} active={sub === v} onClick={() => setSub(v)}>
            <I size={14} /> {l}
            {v === 'requests' && s.pending > 0 && <span className="badge static">{s.pending}</span>}
          </Chip>
        ))}
      </ScrollRow>
      <Panel key={d.event.slug} d={d} call={call} reload={load} />
    </div>
  );
}
