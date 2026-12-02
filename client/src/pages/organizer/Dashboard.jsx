// Panoul organizatorului: evenimente cu vânzări, cont de plată, facturare, echipă.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, ScanLine, ExternalLink, Settings2, ShieldCheck, ShieldAlert, Users, Trash2, Landmark, FileText, Store, CalendarDays, BarChart3, Tag, DoorOpen, Megaphone, Armchair, BadgeCheck, Hourglass, FileSpreadsheet, Route, Bot, Building2 } from 'lucide-react';
import { api, storage } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Field, Check, Loader, Chip } from '../../components/ui.jsx';
import Analytics from '../platform/admin/Analytics.jsx';
import OrgPromo from './OrgPromo.jsx';
import OrgDrops from './OrgDrops.jsx';
import OrgReports from './OrgReports.jsx';
import OrgAI from './OrgAI.jsx';
import OrgHalls from './OrgHalls.jsx';
import { OrgSeriesList } from './SeriesManage.jsx';
import Marketing from '../platform/admin/Marketing.jsx';
import SeatmapEditor from '../platform/admin/SeatmapEditor.jsx';
import Accreditations from '../platform/admin/Accreditations.jsx';
import { Meter } from '../../components/charts.jsx';
import Poster from '../../components/Poster.jsx';
import { moneyRON as money, num, fmtRangeYear } from '../../lib/format.js';
import ScrollRow from '../../components/ScrollRow.jsx';

const STATUS = (e) => (e.cancelled ? ['Anulat', 'is-bad'] : e.postponed ? ['Amânat', 'is-warn'] : e.status === 'draft' ? ['Ciornă', ''] : ['În vânzare', 'is-ok']);

function PayoutForm({ slug, payout, onSaved }) {
  const [f, setF] = useState({ legalName: payout.legalName || '', cui: payout.cui || '', iban: '' });
  const [msg, setMsg] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    try {
      const r = await api(`/org/${slug}/payout-account`, { method: 'PUT', body: { ...f, iban: f.iban || undefined } });
      setMsg(r.reverify ? 'Salvat. Datele de plată s-au schimbat, deci contul intră din nou în verificare.' : 'Salvat.');
      onSaved();
    } catch (x) {
      setMsg(x.message);
    }
  };
  return (
    <form className="org-inline" onSubmit={save}>
      <Field label="Firma">
        <input value={f.legalName} onChange={(e) => setF((x) => ({ ...x, legalName: e.target.value }))} />
      </Field>
      <Field label="CUI">
        <input value={f.cui} onChange={(e) => setF((x) => ({ ...x, cui: e.target.value }))} />
      </Field>
      <Field label="IBAN nou" hint="Gol = îl păstrezi pe cel salvat">
        <input value={f.iban} onChange={(e) => setF((x) => ({ ...x, iban: e.target.value }))} className="mono" />
      </Field>
      <button className="btn btn-primary btn-sm">Salvează</button>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

function InvoicingForm({ slug, inv, onSaved }) {
  const [f, setF] = useState({ enabled: inv.enabled, mode: inv.mock || !inv.enabled ? 'mock' : 'live', token: '' });
  const [msg, setMsg] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    try {
      await api(`/org/${slug}/invoicing`, { method: 'PUT', body: { ...f, token: f.mode === 'mock' ? 'inc_demo_organizator' : f.token || undefined } });
      setMsg('Salvat.');
      onSaved();
    } catch (x) {
      setMsg(x.message);
    }
  };
  return (
    <form className="org-inline" onSubmit={save}>
      <Check checked={f.enabled} onChange={(v) => setF((x) => ({ ...x, enabled: v }))}>
        Factură automată la fiecare vânzare
      </Check>
      <select value={f.mode} onChange={(e) => setF((x) => ({ ...x, mode: e.target.value }))} aria-label="Încasăm">
        <option value="mock">Simulator</option>
        <option value="live">Contul meu Încasăm</option>
      </select>
      {f.mode === 'live' && (
        <Field label="Token MCP" hint={inv.tokenHint ? `Salvat: ${inv.tokenHint}` : 'Încasăm → Setări → AI și MCP'}>
          <input type="password" value={f.token} onChange={(e) => setF((x) => ({ ...x, token: e.target.value }))} autoComplete="off" />
        </Field>
      )}
      <button className="btn btn-primary btn-sm">Salvează</button>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

function Team({ slug, members, role, onChange }) {
  const [f, setF] = useState({ email: '', role: 'cashier' });
  const [msg, setMsg] = useState(null);
  const add = async (e) => {
    e.preventDefault();
    try {
      await api(`/org/${slug}/members`, { method: 'POST', body: f });
      setF({ email: '', role: 'cashier' });
      setMsg(null);
      onChange();
    } catch (x) {
      setMsg(x.message);
    }
  };
  return (
    <section className="viz-card">
      <h3 className="h4 with-icon">
        <Users size={18} /> Echipa
      </h3>
      <ul className="inv-list">
        {members.map((m) => (
          <li key={m.id} className="row-between small">
            <span>
              {m.email} <span className="dim">· {m.roleName}{m.joined ? '' : ' · invitat (fără cont încă)'}</span>
            </span>
            {role === 'owner' && m.role !== 'owner' && (
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => api(`/org/${slug}/members/${m.id}`, { method: 'DELETE' }).then(onChange)} aria-label={`Elimină ${m.email}`}>
                <Trash2 size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {role === 'owner' && (
        <form className="input-group" onSubmit={add}>
          <input type="email" value={f.email} onChange={(e) => setF((x) => ({ ...x, email: e.target.value }))} placeholder="email@colegul.ro" aria-label="Email" />
          <select value={f.role} onChange={(e) => setF((x) => ({ ...x, role: e.target.value }))} aria-label="Rol">
            <option value="cashier">Casier</option>
            <option value="scanner">Control acces</option>
            <option value="manager">Manager</option>
          </select>
          <button className="btn btn-glass btn-sm">
            <Plus size={14} /> Adaugă
          </button>
        </form>
      )}
      <p className="dim small">Casierul vede doar casa de bilete; controlul de acces doar scannerul de la porți. Managerul gestionează evenimente, statistici, participanți, coduri și vânzarea. Proprietarul are acces la tot, inclusiv la datele de plată și la anulări.</p>
      {msg && <p className="form-error small">{msg}</p>}
    </section>
  );
}

export default function OrgDashboard() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [orgs, setOrgs] = useState(null);
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const slug = params.get('org') || storage.get('nb_org') || orgs?.[0]?.slug;
  const view = params.get('view') || 'events';
  const orgCall = useCallback((path) => api(path.replace('/admin/analytics', `/org/${slug}/analytics`)), [slug]);
  // aceleași componente ca în panoul platformei, cu rutele limitate la organizator
  const scoped = useCallback((path, opts) => api(path.startsWith('/admin/') ? `/org/${slug}/${path.slice(7)}` : path, opts), [slug]);

  useEffect(() => {
    if (ready && !user) navigate('/organizator/nou', { replace: true });
  }, [ready, user, navigate]);
  useEffect(() => {
    if (user) api('/org/me').then(setOrgs).catch(() => setOrgs([]));
  }, [user]);
  const load = useCallback(() => {
    if (!slug || !orgs?.some((o) => o.slug === slug)) return;
    storage.set('nb_org', slug);
    api(`/org/${slug}/dashboard`).then(setD).catch(() => setD(null));
  }, [slug, orgs]);
  useEffect(() => {
    load();
  }, [load]);

  if (!orgs) return <Loader />;
  if (!orgs.length)
    return (
      <div className="page container narrow">
        <div className="confirm-card">
          <Store size={40} />
          <h1 className="h2">Încă nu ai un magazin</h1>
          <p className="muted">Creezi magazinul, primul eveniment și biletele în aproximativ 10 minute.</p>
          <Link to="/organizator/nou" className="btn btn-primary btn-lg">
            Începe acum
          </Link>
        </div>
      </div>
    );
  if (!d) return <Loader />;
  const t = d.tenant;
  const owner = d.role === 'owner';
  const staffOnly = !['owner', 'manager'].includes(d.role);
  const go = (v) => setParams({ org: t.slug, ...(v === 'events' ? {} : { view: v }) });

  return (
    <div className="page">
      <div className="container org">
        <header className="org-head">
          <div className="org-brand">
            <span className="swatches">
              {t.palette.map((c) => (
                <i key={c} style={{ background: c }} />
              ))}
            </span>
            <div>
              <span className="eyebrow">Portal organizator · {({ owner: 'Proprietar', manager: 'Manager', cashier: 'Casier', scanner: 'Control acces' })[d.role]}</span>
              <h1 className="display-md">{t.name}</h1>
              <a className="dim small with-icon" href={`/?tenant=${t.slug}`} target="_blank" rel="noreferrer">
                <ExternalLink size={13} /> {t.primaryDomain}
              </a>
            </div>
          </div>
          <div className="org-actions">
            {orgs.length > 1 && (
              <select value={slug} onChange={(e) => setParams({ org: e.target.value })} aria-label="Organizator">
                {orgs.map((o) => (
                  <option key={o.slug} value={o.slug}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}
            <Link to={`/scanner?org=${t.slug}`} className="btn btn-glass">
              <DoorOpen size={16} /> Check-in
            </Link>
            {d.role !== 'scanner' && (
              <Link to={`/organizator/casa?org=${t.slug}`} className="btn btn-glass">
                <ScanLine size={16} /> Casa de bilete
              </Link>
            )}
            {!staffOnly && (
              <Link to={`/organizator/nou?org=${t.slug}`} className="btn btn-primary">
                <Plus size={16} /> Eveniment nou
              </Link>
            )}
          </div>
        </header>

        {!staffOnly && (
          <ScrollRow className="sub-chips">
            {[
              ['events', 'Evenimente', CalendarDays],
              ['series', 'Turnee', Route],
              ['halls', 'Săli', Building2],
              ['stats', 'Statistici', BarChart3],
              ['promo', 'Coduri promo', Tag],
              ['marketing', 'Marketing', Megaphone],
              ['queue', 'Coadă virtuală', Hourglass],
              ['seatmaps', 'Hărți de locuri', Armchair],
              ['accreditations', 'Acreditări', BadgeCheck],
              ['reports', 'Rapoarte', FileSpreadsheet],
              ...(owner ? [['ai', 'Asistent AI', Bot]] : []),
            ].map(([v, l, I]) => (
              <Chip key={v} active={view === v} onClick={() => go(v)}>
                <I size={14} /> {l}
              </Chip>
            ))}
          </ScrollRow>
        )}
        {!staffOnly && view === 'stats' && <Analytics call={orgCall} scope="org" />}
        {!staffOnly && view === 'promo' && <OrgPromo slug={t.slug} />}
        {!staffOnly && view === 'marketing' && <Marketing key={t.slug} call={scoped} scope="org" />}
        {!staffOnly && view === 'queue' && <OrgDrops key={t.slug} slug={t.slug} events={d.events} />}
        {!staffOnly && view === 'seatmaps' && <SeatmapEditor key={t.slug} call={scoped} initialId={params.get('map')} />}
        {!staffOnly && view === 'accreditations' && <Accreditations key={t.slug} call={scoped} />}
        {!staffOnly && view === 'reports' && <OrgReports key={t.slug} slug={t.slug} />}
        {!staffOnly && view === 'series' && <OrgSeriesList key={t.slug} slug={t.slug} />}
        {!staffOnly && view === 'halls' && <OrgHalls key={t.slug} slug={t.slug} go={go} />}
        {owner && view === 'ai' && <OrgAI key={t.slug} slug={t.slug} />}

        {!staffOnly && view === 'events' && (
          <div className="org-cards">
            <section className="viz-card">
              <div className="row-between">
                <h3 className="h4 with-icon">
                  <Landmark size={18} /> Plăți
                </h3>
                {d.payout.verified ? (
                  <span className="tag is-ok with-icon">
                    <ShieldCheck size={13} /> verificat
                  </span>
                ) : (
                  <span className="tag is-warn with-icon">
                    <ShieldAlert size={13} /> în verificare
                  </span>
                )}
              </div>
              <span className="small">{d.payout.iban ? `${d.payout.legalName || ''} · ${d.payout.iban}${d.payout.bank ? ` · ${d.payout.bank}` : ''}` : 'Adaugă firma și IBAN-ul ca să primești banii.'}</span>
              <div className="org-money">
                <span>
                  <span className="dim small d-block">Disponibil</span>
                  <strong>{money(Math.max(0, d.payout.available))}</strong>
                </span>
                <span>
                  <span className="dim small d-block">Rezervat</span>
                  <strong>{money(d.payout.pending)}</strong>
                </span>
                <span>
                  <span className="dim small d-block">Plătit</span>
                  <strong>{money(d.payout.paidOut)}</strong>
                </span>
              </div>
              {owner && (
                <button type="button" className="linklike with-icon small" onClick={() => setEdit(edit === 'payout' ? null : 'payout')}>
                  <Settings2 size={13} /> Date de plată
                </button>
              )}
              {edit === 'payout' && <PayoutForm slug={t.slug} payout={d.payout} onSaved={load} />}
            </section>
            <section className="viz-card">
              <div className="row-between">
                <h3 className="h4 with-icon">
                  <FileText size={18} /> Facturi automate
                </h3>
                <span className={`tag ${d.invoicing.enabled ? 'is-ok' : ''}`}>{d.invoicing.enabled ? (d.invoicing.mock ? 'simulator' : 'Încasăm') : 'oprite'}</span>
              </div>
              <span className="small">{d.invoicing.enabled ? 'Fiecare bilet vândut primește factură pe firma ta, cu e-Factura.' : 'Conectează Încasăm ca fiecare vânzare să primească factură automat.'}</span>
              {owner && (
                <button type="button" className="linklike with-icon small" onClick={() => setEdit(edit === 'inv' ? null : 'inv')}>
                  <Settings2 size={13} /> Configurează
                </button>
              )}
              {edit === 'inv' && <InvoicingForm slug={t.slug} inv={d.invoicing} onSaved={load} />}
            </section>
          </div>
        )}

        {(staffOnly || view === 'events') && (
        <section className="org-events">
          <div className="row-between">
            <h2 className="h3 with-icon">
              <CalendarDays size={20} /> Evenimente
            </h2>
            {!staffOnly && (
              <Link to={`/organizator/serie/nou?org=${t.slug}`} className="btn btn-ghost btn-sm">
                <Route size={14} /> Turneu / serie nouă
              </Link>
            )}
          </div>
          {!d.events.length && <p className="dim">Niciun eveniment încă.</p>}
          {d.events.map((e) => {
            const [label, cls] = STATUS(e);
            return (
              <article key={e.slug} className="org-event">
                <Poster palette={e.palette} seed={e.slug} horizon={false} className="org-event-art" />
                <div className="org-event-main">
                  <div className="row-between">
                    <strong>{e.title}</strong>
                    <span className="row-actions">
                      {e.series && (
                        <Link to={`/organizator/serie/${t.slug}/${e.series}`} className="tag with-icon">
                          <Route size={12} /> turneu
                        </Link>
                      )}
                      <span className={`tag ${cls}`}>{label}</span>
                    </span>
                  </div>
                  <span className="dim small">
                    {fmtRangeYear(e.start, e.end)} · {e.time}
                    {e.city ? ` · ${e.city}` : ''}
                  </span>
                  <div className="row-between small">
                    <span>
                      {num(e.sold)} / {num(e.capacity)} bilete
                    </span>
                    {!staffOnly && <strong>{money(e.revenue)}</strong>}
                  </div>
                  <Meter value={e.sold} max={e.capacity} label={`Bilete vândute ${e.title}`} />
                </div>
                <div className="org-event-actions">
                  {!staffOnly && (
                    <Link to={`/organizator/eveniment/${t.slug}/${e.slug}`} className="btn btn-glass btn-sm">
                      Gestionează
                    </Link>
                  )}
                  {!e.cancelled && d.role === 'scanner' && (
                    <Link to={`/scanner?org=${t.slug}&event=${e.slug}`} className="btn btn-ghost btn-sm">
                      <DoorOpen size={14} /> Check-in
                    </Link>
                  )}
                  {!e.cancelled && d.role !== 'scanner' && (
                    <Link to={`/organizator/casa?org=${t.slug}&event=${e.slug}`} className="btn btn-ghost btn-sm">
                      <ScanLine size={14} /> Casă
                    </Link>
                  )}
                  <a href={`/event/${e.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                    <ExternalLink size={14} /> Pagina
                  </a>
                </div>
              </article>
            );
          })}
        </section>
        )}

        {!staffOnly && view === 'events' && <Team slug={t.slug} members={d.members} role={d.role} onChange={load} />}
      </div>
    </div>
  );
}
