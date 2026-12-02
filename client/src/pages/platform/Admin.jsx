import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutDashboard, Dices, Vote, Globe, Users, Wallet, ScanLine, Play, Square, RefreshCcw, Copy, BarChart3, FileText, Megaphone, Armchair, Banknote, BadgeCheck } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field, Chip } from '../../components/ui.jsx';
import { DemoAdminKey } from '../../components/DemoAccounts.jsx';
import { moneyRON as money, num } from '../../lib/format.js';
import Analytics from './admin/Analytics.jsx';
import Invoicing from './admin/Invoicing.jsx';
import Marketing from './admin/Marketing.jsx';
import SeatmapEditor from './admin/SeatmapEditor.jsx';
import Payouts from './admin/Payouts.jsx';
import Accreditations from './admin/Accreditations.jsx';

const TABS = [
  ['analytics', 'Statistici', BarChart3],
  ['overview', 'Vânzări', LayoutDashboard],
  ['payouts', 'Decontări', Banknote],
  ['invoicing', 'Facturare', FileText],
  ['marketing', 'Marketing', Megaphone],
  ['seatmaps', 'Hărți de locuri', Armchair],
  ['accreditations', 'Acreditări', BadgeCheck],
  ['drops', 'Drop-uri & coadă', Dices],
  ['demand', 'Cerere fani', Vote],
  ['tenants', 'White label', Globe],
  ['past', 'Participanți', Users],
  ['cashless', 'Cashless', Wallet],
];

function useAdmin(key) {
  return useCallback((path, opts = {}) => api(path, { ...opts, headers: { 'x-admin-key': key } }), [key]);
}

function Overview({ call }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    call('/admin/overview').then(setD).catch(() => {});
  }, [call]);
  if (!d) return null;
  return (
    <>
      <div className="kpi-grid">
        {[
          ['Comenzi plătite', num(d.orders)],
          ['Încasări', money(d.revenue)],
          ['Bilete active', num(d.tickets)],
          ['Scanate', num(d.scanned)],
          ['Revânzări', `${d.resaleSold} vândute · ${d.resaleActive} active`],
          ['Listă de așteptare', num(d.waitlist)],
          ['Sold cashless', money(d.walletBalance)],
          ['Returnat automat', money(d.walletRefunded)],
        ].map(([l, v]) => (
          <div key={l} className="kpi">
            <strong>{v}</strong>
            <span className="dim small">{l}</span>
          </div>
        ))}
      </div>
      <h3 className="h4" style={{ margin: '24px 0 10px' }}>
        Pe canale
      </h3>
      <div className="table">
        {Object.entries(d.bySource).map(([k, v]) => (
          <div key={k} className="tr">
            <span>{k}</span>
            <span>{num(v.orders)} comenzi</span>
            <strong>{money(Math.round(v.revenue))}</strong>
          </div>
        ))}
      </div>
      <h3 className="h4" style={{ margin: '24px 0 10px' }}>
        Stoc
      </h3>
      <div className="table">
        {d.inventory.map((i) => (
          <div key={i.id} className="tr">
            <span>{i.id}</span>
            <span>
              {num(i.sold)} / {num(i.capacity)} vândute
            </span>
            <strong>{num(i.available)} disponibile</strong>
          </div>
        ))}
      </div>
    </>
  );
}

function Drops({ call }) {
  const [list, setList] = useState([]);
  const [f, setF] = useState({ eventSlug: 'kpop-days-2027', tierId: 'general', stock: 5000, batchSize: 1000, windowMin: 15, maxPerUser: 4, opensInMin: 5, audience: 'general', registrationMin: 0, admission: 'rolling' });
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => call('/admin/drops').then(setList).catch(() => {}), [call]);
  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [load]);
  const create = async (e) => {
    e.preventDefault();
    try {
      await call('/admin/drops', { method: 'POST', body: { eventSlug: f.eventSlug, tierId: f.tierId, stock: Number(f.stock), batchSize: Number(f.batchSize), windowMs: Number(f.windowMin) * 60_000, maxPerUser: Number(f.maxPerUser), opensInMs: (Number(f.opensInMin) + Number(f.registrationMin)) * 60_000, waitingRoomInMs: Number(f.registrationMin) * 60_000, registrationMs: Number(f.registrationMin) * 60_000 || undefined, audience: f.audience, admission: f.admission } });
      setMsg('Drop creat.');
      load();
    } catch (err) {
      setMsg(err.message);
    }
  };
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <>
      <form className="form-card admin-form" onSubmit={create}>
        <h3 className="h4">Drop nou</h3>
        <div className="form-grid cols-4">
          <Field label="Eveniment (slug)">
            <input value={f.eventSlug} onChange={set('eventSlug')} />
          </Field>
          <Field label="Categorie">
            <input value={f.tierId} onChange={set('tierId')} />
          </Field>
          <Field label="Stoc">
            <input type="number" value={f.stock} onChange={set('stock')} />
          </Field>
          <Field label={f.admission === 'rolling' ? 'Cumpără simultan' : 'Mărime val'}>
            <input type="number" value={f.batchSize} onChange={set('batchSize')} />
          </Field>
          <Field label="Minute de cumpărare">
            <input type="number" value={f.windowMin} onChange={set('windowMin')} />
          </Field>
          <Field label="Max / persoană">
            <input type="number" value={f.maxPerUser} onChange={set('maxPerUser')} />
          </Field>
          <Field label="Înscrieri (min, presale)">
            <input type="number" value={f.registrationMin} onChange={set('registrationMin')} />
          </Field>
          <Field label="Start după (min)">
            <input type="number" value={f.opensInMin} onChange={set('opensInMin')} />
          </Field>
        </div>
        <div className="chips-scroll">
          {[['general', 'General'], ['presale', 'Presale (înscriși)'], ['community', 'Community early access']].map(([v, l]) => (
            <Chip key={v} active={f.audience === v} onClick={() => setF((x) => ({ ...x, audience: v }))}>
              {l}
            </Chip>
          ))}
        </div>
        <div className="chips-scroll">
          {[['rolling', 'Admitere continuă (recomandat)'], ['waves', 'Valuri']].map(([v, l]) => (
            <Chip key={v} active={f.admission === v} onClick={() => setF((x) => ({ ...x, admission: v }))}>
              {l}
            </Chip>
          ))}
        </div>
        <button className="btn btn-primary">Creează drop</button>
        {msg && <p className="dim small">{msg}</p>}
      </form>
      <div className="drop-admin-list">
        {list.map((d) => (
          <div key={d.id} className="drop-admin">
            <div className="row-between">
              <span>
                <strong>{d.title}</strong> <span className={`phase-chip is-${d.phase}`}>{d.phase}</span> {d.loadtest && <span className="tag">loadtest</span>}
              </span>
              <span className="row-actions">
                <Link to={`/drop/${d.id}`} className="btn btn-ghost btn-sm">
                  Deschide
                </Link>
                {!['open', 'soldout', 'closed'].includes(d.phase) && (
                  <button className="btn btn-glass btn-sm" onClick={() => call(`/admin/drops/${d.id}/open`, { method: 'POST' }).then(load)}>
                    <Play size={14} /> Start acum
                  </button>
                )}
                {d.phase !== 'closed' && (
                  <button className="btn btn-ghost btn-sm" onClick={() => call(`/admin/drops/${d.id}/close`, { method: 'POST' }).then(load)}>
                    <Square size={14} /> Închide
                  </button>
                )}
              </span>
            </div>
            <div className="queue-bar">
              <i style={{ width: `${(d.sold / d.stock) * 100}%` }} />
            </div>
            <div className="drop-admin-stats">
              <span>
                Vândute <b>{num(d.sold)}</b>/{num(d.stock)}
              </span>
              <span>
                În coadă <b>{num(d.waiting)}</b>
              </span>
              <span>
                Admiși activi <b>{num(d.active)}</b>
              </span>
              {d.admission === 'rolling' ? (
                <span>
                  Continuu · max <b>{num(d.batchSize)}</b> simultan · <b>{num(d.admittedPerMin)}</b> admiși/min
                </span>
              ) : (
                <span>
                  Val <b>{d.wave}</b> × {num(d.batchSize)}
                </span>
              )}
              <span>
                Rezervate <b>{num(d.heldTotal)}</b>
              </span>
              <span>
                Re-trageri la refresh <b>{num(d.stats.redraws)}</b>
              </span>
              <span>
                Expirați <b>{num(d.stats.expired)}</b>
              </span>
              {d.registrations > 0 && (
                <span>
                  Înscriși <b>{num(d.registrations)}</b>
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="dim small">Test de încărcare: <code>npm run loadtest</code> (10.000 utilizatori, 5.000 bilete, valuri de 1.000).</p>
    </>
  );
}

function Demand({ call }) {
  const [d, setD] = useState(null);
  const load = useCallback(() => call('/admin/demand').then(setD).catch(() => {}), [call]);
  useEffect(() => {
    load();
  }, [load]);
  if (!d) return null;
  return (
    <>
      <h3 className="h4">Potențial pe orașe</h3>
      <div className="table">
        {d.cities.map((c) => (
          <div key={c.city} className="tr">
            <span>{c.city}</span>
            <span>
              {num(c.votes)} voturi · {num(c.pledgedTickets)} rezervări
            </span>
            <strong>{money(Math.round(c.potential))}</strong>
          </div>
        ))}
      </div>
      <h3 className="h4" style={{ margin: '24px 0 10px' }}>
        Campanii
      </h3>
      <div className="table">
        {d.campaigns.map((c) => (
          <div key={c.id} className="tr">
            <span>
              <b>{c.artist}</b> · {c.city}
            </span>
            <span>
              {num(c.pledgedTickets)}/{num(c.threshold)} · max mediu {money(c.avgMaxPrice)}
            </span>
            {c.status === 'confirmed' ? (
              <span className="tag is-ok">Confirmat</span>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => call(`/admin/demand/${c.id}/confirm`, { method: 'POST' }).then(load)}>
                Confirmă concertul
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function DomainSettings({ t, info, call, onChange }) {
  const [mode, setMode] = useState(t.customDomain ? 'custom' : 'sub');
  const [domain, setDomain] = useState(t.customDomain || '');
  const [msg, setMsg] = useState(null);
  const [checks, setChecks] = useState(t.lastCheck || null);
  const run = async (fn) => {
    setMsg(null);
    try {
      const r = await fn();
      if (r.checks) setChecks(r.checks);
      onChange();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const save = () => run(() => call(`/admin/tenants/${t.slug}/domain`, { method: 'PUT', body: { customDomain: mode === 'custom' ? domain : null } }));
  return (
    <div className="domain-box">
      <div className="chips-scroll">
        <Chip active={mode === 'sub'} onClick={() => setMode('sub')}>
          Doar subdomeniul NIBIRU
        </Chip>
        <Chip active={mode === 'custom'} onClick={() => setMode('custom')}>
          Domeniul organizatorului
        </Chip>
      </div>
      {mode === 'sub' ? (
        <p className="small muted">
          Magazinul rulează pe <b>{t.subdomain}</b>. Certificatul SSL e inclus (wildcard *.{info.baseDomain}).
        </p>
      ) : (
        <>
          <div className="inline-form">
            <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="bilete.festivalultau.ro" aria-label="Domeniu propriu" />
            <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={!domain || domain === t.customDomain}>
              Salvează
            </button>
          </div>
          <p className="dim small">Recomandat: un subdomeniu al site-ului lor (ex. bilete.festival.ro). Subdomeniul {t.subdomain} rămâne activ ca rezervă.</p>
        </>
      )}
      {mode === 'sub' && t.customDomain && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={save}>
          Renunță la domeniul {t.customDomain}
        </button>
      )}
      {t.customDomain && mode === 'custom' && (
        <>
          <span className="field-label">Înregistrări DNS de adăugat la furnizorul de domeniu</span>
          <div className="dns-table">
            {t.dns.map((r) => (
              <div key={r.type} className="dns-row">
                <span className="tag">{r.type}</span>
                <code title={r.purpose}>{r.host}</code>
                <span className="dim">→</span>
                <code>{r.value}</code>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => navigator.clipboard?.writeText(r.value)} aria-label="Copiază valoarea">
                  <Copy size={13} />
                </button>
              </div>
            ))}
          </div>
          <div className="row-between">
            <span className={`tag ${t.domainStatus === 'verified' ? 'is-ok' : 'is-warn'}`}>{t.domainStatus === 'verified' ? `Verificat · ${t.customDomain} e domeniul principal` : 'Așteaptă DNS'}</span>
            <span className="row-actions">
              <button type="button" className="btn btn-glass btn-sm" onClick={() => run(() => call(`/admin/tenants/${t.slug}/verify`, { method: 'POST' }))}>
                Verifică DNS
              </button>
              {info.demo && t.domainStatus !== 'verified' && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => run(() => call(`/admin/tenants/${t.slug}/verify-demo`, { method: 'POST' }))}>
                  Simulează verificarea (demo)
                </button>
              )}
            </span>
          </div>
          {checks && !checks.simulated && (
            <p className="dim small">
              Ultima verificare: TXT {checks.txt ? '✓ găsit' : '✗ lipsă'} · CNAME {checks.cname ? '✓ corect' : '✗ nu indică spre ' + info.cnameTarget}. Propagarea DNS poate dura până la câteva ore.
            </p>
          )}
        </>
      )}
      {msg && <p className="form-error small">{msg}</p>}
    </div>
  );
}

function Tenants({ call }) {
  const [info, setInfo] = useState(null);
  const [f, setF] = useState({ slug: '', name: '', tagline: '', eventSlugs: 'stardust-2027', palette: '#f9f871,#ff9671,#845ec2', customDomain: '' });
  const [msg, setMsg] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => call('/admin/tenants').then(setInfo).catch(() => {}), [call]);
  useEffect(() => {
    load();
  }, [load]);
  const create = async (e) => {
    e.preventDefault();
    setMsg(null);
    try {
      const t = await call('/admin/tenants', { method: 'POST', body: { ...f, eventSlugs: f.eventSlugs.split(',').map((s) => s.trim()), palette: f.palette.split(',').map((s) => s.trim()), customDomain: f.customDomain || undefined } });
      setMsg(`Magazin creat: ${t.subdomain}${t.customDomain ? ` · adaugă înregistrările DNS pentru ${t.customDomain}` : ''}.`);
      setOpen(t.slug);
      load();
    } catch (err) {
      setMsg(err.message);
    }
  };
  if (!info) return null;
  return (
    <>
      <div className="tenant-list">
        {info.tenants.map((t) => (
          <div key={t.slug} className="tenant-card">
            <div className="row-between">
              <span className="with-icon">
                <span className="swatches">
                  {t.palette.map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                <b>{t.name}</b>
              </span>
              <span className="row-actions">
                <a className="btn btn-ghost btn-sm" href={`/?tenant=${t.slug}`} target="_blank" rel="noreferrer">
                  Previzualizează
                </a>
                <button className="btn btn-glass btn-sm" onClick={() => setOpen(open === t.slug ? null : t.slug)}>
                  <Globe size={14} /> Domeniu
                </button>
              </span>
            </div>
            <div className="tenant-domains small">
              <span>
                Principal: <b>https://{t.primaryDomain}</b>
              </span>
              {t.customDomain && t.domainStatus !== 'verified' && <span className="tag is-warn">{t.customDomain} · așteaptă DNS</span>}
              {t.customDomain && t.domainStatus === 'verified' && <span className="dim">rezervă: {t.subdomain}</span>}
            </div>
            {open === t.slug && <DomainSettings t={t} info={info} call={call} onChange={load} />}
          </div>
        ))}
      </div>
      <p className="dim small">Local: http://{'{subdomeniu}'}.localhost:5173 (browserul rezolvă automat .localhost) sau ?tenant={'{subdomeniu}'}. Domeniile proprii se testează pe serverul de producție.</p>
      <form className="form-card admin-form" onSubmit={create}>
        <h3 className="h4">Magazin white label nou</h3>
        <div className="form-grid">
          <Field label={`Subdomeniu (.${info.baseDomain})`}>
            <input value={f.slug} onChange={(e) => setF((x) => ({ ...x, slug: e.target.value.toLowerCase() }))} placeholder="stardust" />
          </Field>
          <Field label="Nume">
            <input value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} placeholder="STARDUST" />
          </Field>
          <Field label="Evenimente (slug-uri, cu virgulă)">
            <input value={f.eventSlugs} onChange={(e) => setF((x) => ({ ...x, eventSlugs: e.target.value }))} />
          </Field>
          <Field label="Paletă (3 culori hex)">
            <input value={f.palette} onChange={(e) => setF((x) => ({ ...x, palette: e.target.value }))} />
          </Field>
          <Field label="Domeniu propriu (opțional)" className="span-2" hint="Lasă gol ca magazinul să ruleze doar pe subdomeniul nostru.">
            <input value={f.customDomain} onChange={(e) => setF((x) => ({ ...x, customDomain: e.target.value }))} placeholder="bilete.stardustfestival.ro" />
          </Field>
        </div>
        <button className="btn btn-primary">Creează magazinul</button>
        {msg && <p className="dim small">{msg}</p>}
      </form>
    </>
  );
}

function Past({ call }) {
  const [emails, setEmails] = useState('');
  const [msg, setMsg] = useState(null);
  return (
    <form
      className="form-card admin-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await call('/admin/past-attendees', { method: 'POST', body: { emails, edition: '2026' } });
        setMsg(`${r.added} adăugați · ${r.total} în total. Au acum community early access.`);
        setEmails('');
      }}
    >
      <h3 className="h4">Importă participanții de anul trecut</h3>
      <p className="muted small">Un email pe linie (sau separate prin virgulă). Cei din listă primesc acces timpuriu la drop-urile „community”.</p>
      <textarea rows={8} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder={'ana@exemplu.ro\nradu@exemplu.ro'} />
      <button className="btn btn-primary">Importă</button>
      {msg && <p className="ok-line">{msg}</p>}
    </form>
  );
}

function Cashless({ call }) {
  const [msg, setMsg] = useState(null);
  return (
    <div className="form-card admin-form">
      <h3 className="h4">Retur automat al soldurilor</h3>
      <p className="muted small">
        Rulează automat după fiecare festival. Aici îl poți porni manual: soldurile se returnează integral, fără comision NIBIRU, dacă sunt cel puțin egale cu taxa procesatorului pentru o rambursare (variabila
        CARD_REFUND_FEE). Soldurile mai mici rămân în cont pentru evenimentele următoare. Regula e publicată în Regulament, secțiunea Cashless.
      </p>
      <button
        className="btn btn-primary"
        onClick={async () => {
          const r = await call('/admin/wallet-refunds/run', { method: 'POST' });
          setMsg(`${r.wallets} portofele · ${money(r.total)} returnați · ${r.belowMinimum} sub pragul de ${money(r.minimum)} (rămân în cont).`);
        }}
      >
        <RefreshCcw size={16} /> Rulează returul acum
      </button>
      {msg && <p className="ok-line">{msg}</p>}
    </div>
  );
}

export default function Admin() {
  const [key, setKey] = useState(() => sessionStorage.getItem('nb_admin') || '');
  const [tab, setTab] = useState(() => sessionStorage.getItem('nb_admin_tab') || 'analytics');
  const call = useAdmin(key);
  const Panel = { analytics: Analytics, overview: Overview, invoicing: Invoicing, marketing: Marketing, seatmaps: SeatmapEditor, payouts: Payouts, accreditations: Accreditations, drops: Drops, demand: Demand, tenants: Tenants, past: Past, cashless: Cashless }[tab] || Analytics;
  useEffect(() => {
    sessionStorage.setItem('nb_admin_tab', tab);
  }, [tab]);

  if (!key)
    return (
      <div className="page container narrow">
        <form
          className="form-card"
          style={{ marginTop: 80 }}
          onSubmit={(e) => {
            e.preventDefault();
            const k = new FormData(e.currentTarget).get('k');
            sessionStorage.setItem('nb_admin', k);
            setKey(k);
          }}
        >
          <h1 className="h3">Panou organizator</h1>
          <Field label="Cheie de administrator (demo: nibiru-admin)">
            <input name="k" type="password" />
          </Field>
          <button className="btn btn-primary">Intră</button>
          <DemoAdminKey
            onUse={(k) => {
              sessionStorage.setItem('nb_admin', k);
              setKey(k);
            }}
          />
        </form>
      </div>
    );

  return (
    <div className="page">
      <div className="container admin">
        <div className="row-between admin-head">
          <h1 className="display-md">Panou organizator</h1>
          <Link to="/scanner" className="btn btn-glass">
            <ScanLine size={18} /> Scanner porți
          </Link>
        </div>
        <div className="chips-scroll">
          {TABS.map(([v, l, I]) => (
            <Chip key={v} active={tab === v} onClick={() => setTab(v)}>
              <I size={15} /> {l}
            </Chip>
          ))}
        </div>
        <div className={`admin-panel ${['analytics', 'seatmaps', 'invoicing', 'marketing', 'payouts', 'accreditations'].includes(tab) ? 'is-wide' : ''}`}>
          <Panel call={call} />
        </div>
      </div>
    </div>
  );
}
