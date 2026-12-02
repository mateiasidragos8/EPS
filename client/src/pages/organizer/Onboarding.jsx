// Organizator nou în 10 minute: magazin pe subdomeniu → eveniment → bilete → încasări → publicare.
// Cu ?org=<slug>: adaugă un eveniment nou la un magazin existent (pașii 2, 3, 5).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Store, CalendarDays, Ticket, Landmark, Rocket, Check as CheckIcon, ArrowRight, ArrowLeft, Plus, Trash2, Armchair, Sparkles, Clock, ExternalLink, ScanLine } from 'lucide-react';
import { api, storage } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import DemoAccounts from '../../components/DemoAccounts.jsx';
import { Field, Check } from '../../components/ui.jsx';
import Poster from '../../components/Poster.jsx';
import { moneyRON as money, num } from '../../lib/format.js';

const STEPS = [
  ['org', 'Organizatorul', Store, 2],
  ['event', 'Evenimentul', CalendarDays, 3],
  ['tickets', 'Biletele', Ticket, 2],
  ['money', 'Încasări', Landmark, 2],
  ['publish', 'Publică', Rocket, 1],
];
const CATEGORIES = { concert: 'Concert', festival: 'Festival', teatru: 'Teatru', standup: 'Stand-up', conferinta: 'Conferință', club: 'Club', sport: 'Sport' };
const PALETTES = [
  ['#ff6a3d', '#ff2e88', '#7c5cff'],
  ['#ffd166', '#ef476f', '#118ab2'],
  ['#3df5c2', '#22d3ee', '#7c5cff'],
  ['#f9f871', '#ff9671', '#845ec2'],
  ['#ff70a6', '#ffd670', '#7c3aed'],
  ['#d7ff3a', '#3df5c2', '#0b7a75'],
];
const FIELD_STEP = { orgName: 0, slug: 0, title: 1, start: 1, venueName: 1, city: 1, tiers: 2, iban: 3, cui: 3, token: 3 };
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const ibanOk = (s) => {
  const v = String(s || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v) || (v.startsWith('RO') && v.length !== 24)) return false;
  let rem = 0;
  for (const ch of v.slice(4) + v.slice(0, 4)) for (const d of /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch) rem = (rem * 10 + Number(d)) % 97;
  return rem === 1;
};
const EMPTY = {
  org: { name: '', slug: '', slugTouched: false, palette: PALETTES[0] },
  event: { title: '', category: 'concert', start: '', end: '', time: '20:00', venueName: '', city: '', description: '', lineup: '', marketplace: false },
  tickets: { seated: false, tiers: [{ name: 'Acces general', price: '', capacity: '', perks: '' }], seatRows: 10, seatsPerRow: 16, seatPrices: [150, 100, 70] },
  money: { legalName: '', cui: '', iban: '', later: false, invoicing: false, mode: 'mock', token: '' },
};

function Landing() {
  return (
    <div className="page">
      <section className="page-hero onb-hero">
        <div className="container narrow center">
          <span className="eyebrow">Pentru organizatori</span>
          <h1 className="display-lg">
            Vinzi bilete în <span className="grad-text">10 minute.</span>
          </h1>
          <p className="lead">Magazinul tău pe subdomeniul nostru (sau pe domeniul tău), bilete cu QR dinamic, casă de bilete pe telefon, facturi automate și banii direct în cont.</p>
          <div className="btn-row center">
            <Link to="/auth?mode=register&next=/organizator/nou" className="btn btn-primary btn-lg">
              Creează cont și începe <ArrowRight size={18} />
            </Link>
            <Link to="/auth?next=/organizator/nou" className="btn btn-glass btn-lg">
              Am deja cont
            </Link>
          </div>
          <div className="onb-demo">
            <DemoAccounts
              roles={['owner', 'manager', 'cashier', 'scanner']}
              title="Încearcă portalul cu un cont de test"
              intro="Magazinul demo Galaxia Festival, cu câte un cont pentru fiecare rol din echipă."
            />
          </div>
        </div>
      </section>
      <section className="section-tight">
        <div className="container onb-steps-preview">
          {STEPS.map(([k, l, I, min], i) => (
            <div key={k} className="onb-preview">
              <span className="onb-preview-icon">
                <I size={20} />
              </span>
              <strong>
                {i + 1}. {l}
              </strong>
              <span className="dim small">~{min} min</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function Onboarding() {
  const { user, ready } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const addTo = params.get('org');
  const steps = addTo ? STEPS.filter(([k]) => k !== 'org' && k !== 'money') : STEPS;
  const [f, setF] = useState(() => (addTo ? EMPTY : storage.get('nb_onboard_draft', EMPTY)) || EMPTY);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState({});
  const [slugState, setSlugState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    if (!addTo) storage.set('nb_onboard_draft', f);
  }, [f, addTo]);

  // subdomeniu disponibil?
  useEffect(() => {
    if (addTo || !f.org.slug) return setSlugState(null);
    const t = setTimeout(() => api(`/org/slug-available?slug=${encodeURIComponent(f.org.slug)}`).then(setSlugState).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [f.org.slug, addTo]);

  const set = (part, patch) => {
    setF((x) => ({ ...x, [part]: { ...x[part], ...patch } }));
    setErrors({});
  };
  const key = steps[step][0];
  const minutesLeft = steps.slice(step).reduce((s, x) => s + x[3], 0);
  const capacity = f.tickets.seated ? f.tickets.seatRows * f.tickets.seatsPerRow : f.tickets.tiers.reduce((s, x) => s + (Number(x.capacity) || 0), 0);
  const maxRevenue = f.tickets.seated
    ? Math.round(f.tickets.seatRows * f.tickets.seatsPerRow * (f.tickets.seatPrices.reduce((s, p) => s + Number(p || 0), 0) / f.tickets.seatPrices.length))
    : f.tickets.tiers.reduce((s, x) => s + (Number(x.price) || 0) * (Number(x.capacity) || 0), 0);

  const validate = () => {
    const e = {};
    if (key === 'org') {
      if (f.org.name.trim().length < 2) e.orgName = 'Numele organizatorului';
      if (!f.org.slug || slugState?.available === false) e.slug = slugState?.available === false ? 'Subdomeniul e ocupat sau rezervat' : 'Alege un subdomeniu';
    }
    if (key === 'event') {
      if (f.event.title.trim().length < 3) e.title = 'Numele evenimentului';
      if (!f.event.start) e.start = 'Data';
      else if (f.event.start < new Date().toISOString().slice(0, 10)) e.start = 'Data trebuie să fie în viitor';
      if (!f.event.venueName.trim()) e.venueName = 'Locația';
      if (!f.event.city.trim()) e.city = 'Orașul';
    }
    if (key === 'tickets' && !f.tickets.seated) {
      if (!f.tickets.tiers.length || f.tickets.tiers.some((x) => !x.name.trim() || !(Number(x.capacity) > 0) || x.price === '')) e.tiers = 'Fiecare bilet are nevoie de nume, preț și număr de locuri';
    }
    if (key === 'money' && !f.money.later) {
      if (f.money.iban && !ibanOk(f.money.iban)) e.iban = 'IBAN invalid (verifică cifrele)';
      if (f.money.cui && !/^(RO)?\d{2,10}$/i.test(f.money.cui.replace(/\s+/g, ''))) e.cui = 'CUI invalid';
      if (f.money.invoicing && f.money.mode !== 'mock' && !/^inc_[A-Za-z0-9_-]{8,}$/.test(f.money.token.trim())) e.token = 'Tokenul începe cu inc_';
    }
    setErrors(e);
    return !Object.keys(e).length;
  };
  const next = () => validate() && setStep((s) => Math.min(steps.length - 1, s + 1));

  const eventBody = () => ({
    ...f.event,
    palette: f.org.palette,
    lineup: f.event.lineup,
    seated: f.tickets.seated,
    seatRows: f.tickets.seatRows,
    seatsPerRow: f.tickets.seatsPerRow,
    seatPrices: f.tickets.seatPrices,
    tiers: f.tickets.tiers.map((x) => ({ ...x, price: Number(x.price), capacity: Number(x.capacity) })),
  });

  const submit = async (publish) => {
    setBusy(true);
    setFormError(null);
    try {
      if (addTo) {
        const r = await api(`/org/${addTo}/events`, { method: 'POST', body: { ...eventBody(), publish } });
        setDone({ slug: addTo, event: r.slug, status: r.status, added: true });
      } else {
        const r = await api('/org/onboard', {
          method: 'POST',
          body: {
            org: { name: f.org.name, slug: f.org.slug, palette: f.org.palette },
            event: eventBody(),
            payout: f.money.later ? {} : { legalName: f.money.legalName, cui: f.money.cui, iban: f.money.iban },
            invoicing: f.money.invoicing ? { enabled: true, mode: f.money.mode, token: f.money.mode === 'mock' ? 'inc_demo_onboarding' : f.money.token } : {},
            publish,
          },
        });
        storage.remove('nb_onboard_draft');
        setDone({ slug: r.tenant.slug, event: r.event.slug, status: r.event.status, shopUrl: r.shopUrl, subdomain: r.tenant.subdomain });
      }
    } catch (e) {
      setErrors(e.fields || {});
      setFormError(e.message);
      const firstField = Object.keys(e.fields || {})[0];
      const target = steps.findIndex(([k]) => STEPS[FIELD_STEP[firstField]]?.[0] === k);
      if (target >= 0) setStep(target);
    } finally {
      setBusy(false);
    }
  };

  const preview = useMemo(() => ({ title: f.event.title || 'Evenimentul tău', palette: f.org.palette }), [f.event.title, f.org.palette]);

  if (!ready) return null;
  if (!user) return <Landing />;

  if (done)
    return (
      <div className="page container narrow">
        <div className="confirm-card onb-done">
          <span className="empty-icon is-big">
            <Rocket size={32} />
          </span>
          <h1 className="h2">{done.status === 'published' ? 'Ești live!' : 'Salvat ca ciornă'}</h1>
          <p className="muted">
            {done.added
              ? 'Evenimentul a fost adăugat în magazinul tău.'
              : `Magazinul tău: ${done.subdomain}. Biletele se vând de acum; contul de plată intră în verificare (o zi lucrătoare), apoi primești banii după regula de plăți.`}
          </p>
          <div className="onb-done-links">
            <a className="btn btn-primary" href={`/?tenant=${done.slug}`} target="_blank" rel="noreferrer">
              <ExternalLink size={16} /> Vezi magazinul
            </a>
            <a className="btn btn-glass" href={`/event/${done.event}`} target="_blank" rel="noreferrer">
              Pagina evenimentului
            </a>
            <Link className="btn btn-glass" to={`/organizator?org=${done.slug}`}>
              Panoul organizatorului
            </Link>
            <Link className="btn btn-glass" to={`/organizator/casa?org=${done.slug}&event=${done.event}`}>
              <ScanLine size={16} /> Casa de bilete
            </Link>
          </div>
          {!done.added && <p className="dim small">Local, magazinul se deschide cu ?tenant={done.slug}; în producție pe https://{done.subdomain}.</p>}
        </div>
      </div>
    );

  return (
    <div className="page">
      <div className="container onb">
        <header className="onb-head">
          <div>
            <span className="eyebrow">{addTo ? 'Eveniment nou' : 'Organizator nou în 10 minute'}</span>
            <h1 className="display-md">{steps[step][1]}</h1>
          </div>
          <span className="onb-time">
            <Clock size={15} /> ~{minutesLeft} min rămase
          </span>
        </header>
        <ol className="onb-progress">
          {steps.map(([k, l, I], i) => (
            <li key={k} className={i < step ? 'is-done' : i === step ? 'is-current' : ''}>
              <button type="button" onClick={() => i < step && setStep(i)} disabled={i > step}>
                <span>{i < step ? <CheckIcon size={14} /> : <I size={14} />}</span>
                <em>{l}</em>
              </button>
            </li>
          ))}
        </ol>

        <div className="onb-layout">
          <div className="form-card onb-card">
            {key === 'org' && (
              <>
                <Field label="Numele organizatorului / al festivalului" error={errors.orgName}>
                  <input
                    value={f.org.name}
                    onChange={(e) => set('org', { name: e.target.value, ...(f.org.slugTouched ? {} : { slug: slugify(e.target.value) }) })}
                    placeholder="ex. Club Retro Iași"
                    autoFocus
                  />
                </Field>
                <Field
                  label="Adresa magazinului"
                  error={errors.slug}
                  hint={slugState ? (slugState.available ? `✓ ${slugState.domain} e liber` : `✗ ${slugState.domain} nu e disponibil`) : 'Poți adăuga ulterior și domeniul tău (ex. bilete.festival.ro).'}
                >
                  <div className="input-group">
                    <input value={f.org.slug} onChange={(e) => set('org', { slug: slugify(e.target.value), slugTouched: true })} placeholder="clubretro" />
                    <span className="dim small onb-suffix">.nibiru.ro</span>
                  </div>
                </Field>
                <div className="field">
                  <span className="field-label">Culorile magazinului</span>
                  <div className="onb-palettes">
                    {PALETTES.map((p) => (
                      <button key={p.join()} type="button" className={`onb-palette ${f.org.palette.join() === p.join() ? 'is-on' : ''}`} onClick={() => set('org', { palette: p })} aria-pressed={f.org.palette.join() === p.join()} aria-label={`Paletă ${p.join(', ')}`}>
                        {p.map((c) => (
                          <i key={c} style={{ background: c }} />
                        ))}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {key === 'event' && (
              <div className="form-grid">
                <Field label="Numele evenimentului" error={errors.title} className="span-2">
                  <input value={f.event.title} onChange={(e) => set('event', { title: e.target.value })} placeholder="ex. Retro Party — ediția de iarnă" autoFocus />
                </Field>
                <Field label="Tip">
                  <select value={f.event.category} onChange={(e) => set('event', { category: e.target.value })}>
                    {Object.entries(CATEGORIES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Ora">
                  <input type="time" value={f.event.time} onChange={(e) => set('event', { time: e.target.value })} />
                </Field>
                <Field label="Data" error={errors.start}>
                  <input type="date" value={f.event.start} min={new Date().toISOString().slice(0, 10)} onChange={(e) => set('event', { start: e.target.value })} />
                </Field>
                <Field label="Până la (opțional, pentru mai multe zile)">
                  <input type="date" value={f.event.end} min={f.event.start || undefined} onChange={(e) => set('event', { end: e.target.value })} />
                </Field>
                <Field label="Locația" error={errors.venueName}>
                  <input value={f.event.venueName} onChange={(e) => set('event', { venueName: e.target.value })} placeholder="ex. Club Retro" />
                </Field>
                <Field label="Orașul" error={errors.city}>
                  <input value={f.event.city} onChange={(e) => set('event', { city: e.target.value })} placeholder="ex. Iași" />
                </Field>
                <Field label="Descriere" className="span-2">
                  <textarea rows={4} value={f.event.description} onChange={(e) => set('event', { description: e.target.value })} placeholder="Ce se întâmplă, pentru cine e, ce include biletul." />
                </Field>
                <Field label="Artiști / invitați (opțional, separați prin virgulă)" className="span-2">
                  <input value={f.event.lineup} onChange={(e) => set('event', { lineup: e.target.value })} />
                </Field>
                <div className="span-2">
                  <Check checked={f.event.marketplace} onChange={(v) => set('event', { marketplace: v })}>
                    Listează evenimentul și în catalogul NIBIRU (pe lângă magazinul tău)
                  </Check>
                  <Check checked={Boolean(f.event.installments)} onChange={(v) => set('event', { installments: v })}>
                    Permite plata în rate (avans 10 RON, restul lunar până la eveniment)
                  </Check>
                </div>
              </div>
            )}

            {key === 'tickets' && (
              <>
                <div className="seg-toggle" role="radiogroup" aria-label="Tip bilete">
                  <button type="button" role="radio" aria-checked={!f.tickets.seated} className={!f.tickets.seated ? 'is-active' : ''} onClick={() => set('tickets', { seated: false })}>
                    <Ticket size={14} /> Pe categorii (general, VIP…)
                  </button>
                  <button type="button" role="radio" aria-checked={f.tickets.seated} className={f.tickets.seated ? 'is-active' : ''} onClick={() => set('tickets', { seated: true })}>
                    <Armchair size={14} /> Locuri numerotate
                  </button>
                </div>
                {!f.tickets.seated ? (
                  <>
                    {f.tickets.tiers.map((x, i) => {
                      const upd = (patch) => set('tickets', { tiers: f.tickets.tiers.map((y, j) => (j === i ? { ...y, ...patch } : y)) });
                      return (
                        <div key={i} className="onb-tier">
                          <div className="form-grid sm-grid3">
                            <Field label="Nume">
                              <input value={x.name} onChange={(e) => upd({ name: e.target.value })} placeholder="VIP" />
                            </Field>
                            <Field label="Preț (RON, cu TVA)">
                              <input type="number" min="0" value={x.price} onChange={(e) => upd({ price: e.target.value })} />
                            </Field>
                            <Field label="Locuri">
                              <input type="number" min="1" value={x.capacity} onChange={(e) => upd({ capacity: e.target.value })} />
                            </Field>
                            <Field label="Ce include (câte un rând)" className="span-3">
                              <textarea rows={2} value={x.perks} onChange={(e) => upd({ perks: e.target.value })} placeholder={'Acces în sală\nGarderobă'} />
                            </Field>
                          </div>
                          {f.tickets.tiers.length > 1 && (
                            <button type="button" className="icon-btn icon-btn-sm onb-tier-del" onClick={() => set('tickets', { tiers: f.tickets.tiers.filter((_, j) => j !== i) })} aria-label="Șterge biletul">
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {errors.tiers && <p className="form-error small">{errors.tiers}</p>}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('tickets', { tiers: [...f.tickets.tiers, { name: '', price: '', capacity: '', perks: '' }] })} disabled={f.tickets.tiers.length >= 12}>
                      <Plus size={14} /> Încă un tip de bilet
                    </button>
                  </>
                ) : (
                  <>
                    <p className="dim small">Pornim de la o sală cu rânduri: primele rânduri la prețul cel mai mare. Harta se poate ajusta oricând (culoare, locuri accesibile, zone în picioare).</p>
                    <div className="form-grid sm-grid3">
                      <Field label="Rânduri">
                        <input type="number" min="2" max="40" value={f.tickets.seatRows} onChange={(e) => set('tickets', { seatRows: Number(e.target.value) })} />
                      </Field>
                      <Field label="Locuri pe rând">
                        <input type="number" min="4" max="60" value={f.tickets.seatsPerRow} onChange={(e) => set('tickets', { seatsPerRow: Number(e.target.value) })} />
                      </Field>
                      <Field label="Capacitate">
                        <input value={num(f.tickets.seatRows * f.tickets.seatsPerRow)} readOnly />
                      </Field>
                      {['Față', 'Mijloc', 'Spate'].map((l, i) => (
                        <Field key={l} label={`Preț ${l} (RON)`}>
                          <input type="number" min="0" value={f.tickets.seatPrices[i]} onChange={(e) => set('tickets', { seatPrices: f.tickets.seatPrices.map((p, j) => (j === i ? Number(e.target.value) : p)) })} />
                        </Field>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}

            {key === 'money' && (
              <>
                <p className="muted small">Banii din vânzări ajung în contul tău după regula de plăți (implicit: după eveniment; se poate cere avans). Platforma reține comisionul și îți emite factură pentru el.</p>
                <Check checked={f.money.later} onChange={(v) => set('money', { later: v })}>
                  Completez datele de plată mai târziu (biletele se vând oricum)
                </Check>
                {!f.money.later && (
                  <div className="form-grid">
                    <Field label="Denumirea firmei" className="span-2">
                      <input value={f.money.legalName} onChange={(e) => set('money', { legalName: e.target.value })} placeholder="Retro Events SRL" />
                    </Field>
                    <Field label="CUI" error={errors.cui}>
                      <input value={f.money.cui} onChange={(e) => set('money', { cui: e.target.value })} placeholder="RO12345678" />
                    </Field>
                    <Field label="IBAN" error={errors.iban} hint={f.money.iban ? (ibanOk(f.money.iban) ? '✓ IBAN valid' : 'Verificăm cifrele de control') : ''}>
                      <input value={f.money.iban} onChange={(e) => set('money', { iban: e.target.value })} placeholder="RO49 AAAA 1B31 0075 9384 0000" className="mono" />
                    </Field>
                  </div>
                )}
                <fieldset className="fieldset">
                  <legend className="dim small">Facturi automate (Încasăm + e-Factura)</legend>
                  <Check checked={f.money.invoicing} onChange={(v) => set('money', { invoicing: v })}>
                    Emite automat factura pentru fiecare bilet vândut, pe firma mea
                  </Check>
                  {f.money.invoicing && (
                    <>
                      <div className="seg-toggle" role="radiogroup" aria-label="Încasăm">
                        {[
                          ['mock', 'Simulator (încerc acum)'],
                          ['live', 'Contul meu Încasăm'],
                        ].map(([v, l]) => (
                          <button key={v} type="button" role="radio" aria-checked={f.money.mode === v} className={f.money.mode === v ? 'is-active' : ''} onClick={() => set('money', { mode: v })}>
                            {l}
                          </button>
                        ))}
                      </div>
                      {f.money.mode === 'live' && (
                        <Field label="Token MCP din Încasăm (Setări → AI și MCP)" error={errors.token}>
                          <input type="password" value={f.money.token} onChange={(e) => set('money', { token: e.target.value })} placeholder="inc_…" autoComplete="off" />
                        </Field>
                      )}
                    </>
                  )}
                </fieldset>
              </>
            )}

            {key === 'publish' && (
              <div className="onb-summary">
                <dl className="forecast-facts">
                  {!addTo && (
                    <div>
                      <dt className="dim small">Magazin</dt>
                      <dd>{f.org.slug}.nibiru.ro</dd>
                    </div>
                  )}
                  <div>
                    <dt className="dim small">Eveniment</dt>
                    <dd>{f.event.title}</dd>
                  </div>
                  <div>
                    <dt className="dim small">Când</dt>
                    <dd>
                      {f.event.start} · {f.event.time}
                    </dd>
                  </div>
                  <div>
                    <dt className="dim small">Unde</dt>
                    <dd>
                      {f.event.venueName}, {f.event.city}
                    </dd>
                  </div>
                  <div>
                    <dt className="dim small">Capacitate</dt>
                    <dd>{num(capacity)} locuri</dd>
                  </div>
                  <div>
                    <dt className="dim small">Încasări la sold-out</dt>
                    <dd>{money(maxRevenue)}</dd>
                  </div>
                  {!addTo && (
                    <div>
                      <dt className="dim small">Plăți</dt>
                      <dd>{f.money.later || !f.money.iban ? 'date de completat' : 'IBAN salvat, în verificare'}</dd>
                    </div>
                  )}
                  {!addTo && (
                    <div>
                      <dt className="dim small">Facturi</dt>
                      <dd>{f.money.invoicing ? (f.money.mode === 'mock' ? 'simulator Încasăm' : 'Încasăm') : 'oprite'}</dd>
                    </div>
                  )}
                </dl>
                <p className="dim small">Comisionul platformei se reține automat din fiecare vânzare (implicit 3% + 1 RON / bilet). Poți edita evenimentul și după publicare.</p>
              </div>
            )}

            {formError && <p className="form-error">{formError}</p>}
            <div className="onb-nav">
              {step > 0 ? (
                <button type="button" className="btn btn-ghost" onClick={() => setStep((s) => s - 1)}>
                  <ArrowLeft size={16} /> Înapoi
                </button>
              ) : (
                <Link to="/organizator" className="btn btn-ghost">
                  Renunță
                </Link>
              )}
              {key !== 'publish' ? (
                <button type="button" className="btn btn-primary" onClick={next}>
                  Continuă <ArrowRight size={16} />
                </button>
              ) : (
                <span className="row-actions">
                  <button type="button" className="btn btn-glass" onClick={() => submit(false)} disabled={busy}>
                    Salvează ciornă
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => submit(true)} disabled={busy}>
                    <Sparkles size={16} /> {busy ? 'Se publică…' : 'Publică și începe vânzarea'}
                  </button>
                </span>
              )}
            </div>
          </div>

          <aside className="onb-preview-card" aria-label="Previzualizare">
            <Poster palette={preview.palette} seed={preview.title} className="onb-poster">
              <div className="poster-title">{preview.title}</div>
            </Poster>
            <div className="onb-preview-body">
              <span className="dim small">
                {f.event.start || 'data'} · {f.event.venueName || 'locația'}
                {f.event.city ? `, ${f.event.city}` : ''}
              </span>
              {!f.tickets.seated
                ? f.tickets.tiers
                    .filter((x) => x.name)
                    .map((x) => (
                      <div key={x.name} className="row-between small">
                        <span>{x.name}</span>
                        <strong>{x.price !== '' ? money(Number(x.price)) : '—'}</strong>
                      </div>
                    ))
                : f.tickets.seatPrices.map((p, i) => (
                    <div key={i} className="row-between small">
                      <span>{['Față', 'Mijloc', 'Spate'][i]}</span>
                      <strong>{money(Number(p) || 0)}</strong>
                    </div>
                  ))}
              <span className="dim small">{addTo ? addTo : f.org.slug || 'magazin'}.nibiru.ro</span>
            </div>
            <button type="button" className="linklike small" onClick={() => navigate('/organizator')}>
              Mergi la panou
            </button>
          </aside>
        </div>
      </div>
    </div>
  );
}
