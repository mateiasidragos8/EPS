// Gestionarea unui eveniment: vânzări, upgrade-uri (+ licitații), anulare / amânare, setări.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, ArrowUpCircle, CalendarX2, Settings2, Plus, Trash2, Gavel, ExternalLink, AlertTriangle, Ban, CalendarClock, Users, MessageSquare, DoorOpen, TrendingUp, FileText, Accessibility } from 'lucide-react';
import { Attendees, Messages } from './EventPeople.jsx';
import OrgPhases from './OrgPhases.jsx';
import OrgAccess from './OrgAccess.jsx';
import { api } from '../../lib/api.js';
import { Chip, Field, Check, Loader } from '../../components/ui.jsx';
import { Meter } from '../../components/charts.jsx';
import { moneyRON as money, num, fmtRangeYear } from '../../lib/format.js';
import ScrollRow from '../../components/ScrollRow.jsx';

const TABS = [
  ['sales', 'Vânzări', BarChart3],
  ['prices', 'Prețuri', TrendingUp],
  ['attendees', 'Participanți', Users],
  ['messages', 'Mesaje', MessageSquare],
  ['access', 'Acces', Accessibility],
  ['upgrades', 'Upgrade-uri', ArrowUpCircle],
  ['cancel', 'Anulare / amânare', CalendarX2],
  ['settings', 'Setări', Settings2],
];
const CASE = { pending: ['așteaptă alegerea', 'is-wait'], refunded: ['rambursat', 'is-ok'], voucher: ['voucher', 'is-ok'], kept: ['păstrează biletul', ''] };

function Sales({ d }) {
  const s = d.stats;
  return (
    <div className="dash-stack">
      <div className="viz-tiles">
        <div className="viz-tile">
          <span className="dim small">Bilete vândute</span>
          <strong>
            {num(s.sold)} / {num(s.capacity)}
          </strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Încasări</span>
          <strong>{money(s.revenue)}</strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Net pentru tine</span>
          <strong>{money(s.net)}</strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Upgrade-uri</span>
          <strong>{money(d.upgrades.stats.revenue)}</strong>
        </div>
      </div>
      <section className="viz-card">
        <h3 className="h4">Pe categorii</h3>
        {s.tiers.map((t) => (
          <div key={t.id} className="org-tier">
            <div className="row-between small">
              <span>
                <strong>{t.name}</strong> <span className="dim">· {money(t.price)}</span>
              </span>
              <span>
                {num(t.sold)} / {num(t.capacity)}
              </span>
            </div>
            <Meter value={t.sold} max={t.capacity} label={`${t.name} vândute`} />
          </div>
        ))}
      </section>
    </div>
  );
}

function Upgrades({ d, slug, reload }) {
  const ev = d.event;
  const [cfg, setCfg] = useState(d.upgrades.config);
  const [msg, setMsg] = useState(null);
  const [a, setA] = useState({ toTier: ev.tiers.at(-1)?.id || '', slots: 5, minBid: '', endsAt: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 16) });
  const seated = d.upgrades.seated;
  const save = async () => {
    try {
      setCfg(await api(`/org/${slug}/events/${ev.slug}/upgrades`, { method: 'PUT', body: cfg }));
      setMsg('Salvat. Deținătorii eligibili au primit notificare.');
      reload();
    } catch (x) {
      setMsg(x.message);
    }
  };
  const createAuction = async (e) => {
    e.preventDefault();
    try {
      await api(`/org/${slug}/events/${ev.slug}/auctions`, { method: 'POST', body: { ...a, endsAt: new Date(a.endsAt).toISOString() } });
      setMsg('Licitație pornită.');
      reload();
    } catch (x) {
      setMsg(x.message);
    }
  };
  const close = async (id) => {
    await api(`/org/${slug}/events/${ev.slug}/auctions/${id}/close`, { method: 'POST' });
    reload();
  };
  const updPath = (i, p) => setCfg((c) => ({ ...c, paths: c.paths.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  return (
    <div className="mkt-two">
      <section className="form-card admin-form">
        <h3 className="h4">Upgrade după cumpărare</h3>
        <p className="dim small">Cine are deja bilet poate trece la o categorie mai bună plătind doar diferența (+ taxa ta). Primește bilet nou, cu QR nou; locul vechi revine la vânzare.</p>
        <Check checked={cfg.enabled} onChange={(v) => setCfg((c) => ({ ...c, enabled: v }))}>
          Upgrade-uri active
        </Check>
        {!seated ? (
          <>
            {cfg.paths.map((p, i) => (
              <div key={i} className="input-group">
                <select value={p.from} onChange={(e) => updPath(i, { from: e.target.value })} aria-label="Din">
                  {ev.tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <span className="dim">→</span>
                <select value={p.to} onChange={(e) => updPath(i, { to: e.target.value })} aria-label="În">
                  {ev.tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <input type="number" min="0" value={p.fee} onChange={(e) => updPath(i, { fee: e.target.value })} aria-label="Taxă (RON)" placeholder="taxă" />
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => setCfg((c) => ({ ...c, paths: c.paths.filter((_, j) => j !== i) }))} aria-label="Șterge traseul">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCfg((c) => ({ ...c, paths: [...c.paths, { from: ev.tiers[0]?.id, to: ev.tiers.at(-1)?.id, fee: 0 }] }))} disabled={ev.tiers.length < 2}>
              <Plus size={14} /> Traseu de upgrade
            </button>
          </>
        ) : (
          <>
            <Check checked={cfg.seatUpgrades} onChange={(v) => setCfg((c) => ({ ...c, seatUpgrades: v }))}>
              Mutare pe un loc dintr-o categorie mai bună (cel mai bun loc liber)
            </Check>
            <Field label="Taxă de upgrade (RON)">
              <input type="number" min="0" value={cfg.seatFee} onChange={(e) => setCfg((c) => ({ ...c, seatFee: e.target.value }))} />
            </Field>
          </>
        )}
        <button type="button" className="btn btn-primary" onClick={save}>
          Salvează
        </button>
        <p className="dim small">
          Până acum: {d.upgrades.stats.count} upgrade-uri, {money(d.upgrades.stats.revenue)}.
        </p>
        {msg && <p className="dim small">{msg}</p>}
      </section>

      {!seated && (
        <section className="form-card admin-form">
          <h3 className="h4 with-icon">
            <Gavel size={18} /> Licitație pentru ultimele locuri
          </h3>
          <p className="dim small">Rezervi N locuri; deținătorii de bilete din categoriile de mai jos licitează (cu cardul salvat). La final, primii N câștigă și plătesc oferta lor; locurile rămase revin la vânzare.</p>
          <form className="form-grid" onSubmit={createAuction}>
            <Field label="Categoria țintă">
              <select value={a.toTier} onChange={(e) => setA((x) => ({ ...x, toTier: e.target.value }))}>
                {ev.tiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Locuri">
              <input type="number" min="1" value={a.slots} onChange={(e) => setA((x) => ({ ...x, slots: e.target.value }))} />
            </Field>
            <Field label="Oferta minimă (RON)" hint="Gol = diferența de preț">
              <input type="number" min="0" value={a.minBid} onChange={(e) => setA((x) => ({ ...x, minBid: e.target.value }))} />
            </Field>
            <Field label="Se încheie">
              <input type="datetime-local" value={a.endsAt} onChange={(e) => setA((x) => ({ ...x, endsAt: e.target.value }))} />
            </Field>
            <button className="btn btn-glass span-2">Pornește licitația</button>
          </form>
          <ul className="inv-list">
            {d.upgrades.auctions.map((x) => (
              <li key={x.id}>
                <div className="row-between">
                  <span>
                    <strong>
                      {x.slots} × {x.toName}
                    </strong>
                    <span className="dim small"> · până {new Date(x.endsAt).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' })}</span>
                  </span>
                  <span className={`tag ${x.status === 'open' ? 'is-wait' : 'is-ok'}`}>{x.status === 'open' ? 'deschisă' : `${x.winners} câștigători · ${money(x.revenue)}`}</span>
                </div>
                <span className="dim small">{x.bids.length ? `Oferte: ${x.bids.map((b) => `${b.amount} RON${b.status === 'won' ? ' ✓' : ''}`).join(', ')}` : 'Nicio ofertă încă.'}</span>
                {x.status === 'open' && (
                  <button type="button" className="linklike small" onClick={() => close(x.id)}>
                    Închide acum
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Cancel({ d, slug, reload }) {
  const ev = d.event;
  const c = d.cancellation;
  const [f, setF] = useState({ type: 'postpone', newStart: '', newTime: ev.time?.slice(0, 5) || '', voucher: true, voucherBonus: 10, windowDays: 14, message: '' });
  const [confirmText, setConfirmText] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const owner = d.role === 'owner';

  if (c) {
    const t = c.totals;
    return (
      <div className="dash-stack">
        <div className={`notice ${c.status.type === 'cancel' ? 'is-bad-notice' : 'is-warn'}`}>
          {c.status.type === 'cancel' ? <Ban size={18} /> : <CalendarClock size={18} />}
          <span>
            <strong>{c.status.type === 'cancel' ? 'Eveniment anulat' : `Amânat pe ${c.status.newStart}${c.status.newTime ? `, ${c.status.newTime}` : ''}`}</strong> · {new Date(c.status.createdAt).toLocaleString('ro-RO')}. Termen pentru clienți: {c.status.deadline.slice(0, 10)}
            {c.status.voucher ? ` · voucher +${c.status.voucherBonus}%` : ''}.
          </span>
        </div>
        <div className="viz-tiles">
          <div className="viz-tile">
            <span className="dim small">Rambursate</span>
            <strong>{t.refunded}</strong>
            <span className="dim small">{money(t.refundedAmount)}</span>
          </div>
          <div className="viz-tile">
            <span className="dim small">Vouchere</span>
            <strong>{t.voucher}</strong>
            <span className="dim small">{money(t.voucherAmount)}</span>
          </div>
          <div className="viz-tile">
            <span className="dim small">Păstrează biletul</span>
            <strong>{t.kept}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Așteaptă alegerea</span>
            <strong>{t.pending}</strong>
            <span className="dim small">{money(t.pendingAmount)}</span>
          </div>
        </div>
        <section className="viz-card">
          <h3 className="h4">Clienți</h3>
          <div className="viz-table">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Comanda</th>
                  <th>Bilete</th>
                  <th>Sumă</th>
                  <th>Stare</th>
                </tr>
              </thead>
              <tbody>
                {c.recent.map((x) => (
                  <tr key={x.id}>
                    <td>
                      {x.name} <span className="dim small d-block">{x.email}</span>
                    </td>
                    <td>{x.orderNumber}</td>
                    <td>{x.tickets}</td>
                    <td>{money(x.amount)}</td>
                    <td>
                      <span className={`tag ${CASE[x.status]?.[1] || ''}`}>{CASE[x.status]?.[0]}</span>
                      {x.voucher && <span className="dim small d-block mono">{x.voucher}</span>}
                      {x.invoice?.status === 'storno' && <span className="dim small d-block">storno {x.invoice.number}</span>}
                      {x.invoice?.status === 'manual' && <span className="dim small d-block">storno manual</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="dim small">După termen, cei care n-au ales primesc automat: {c.status.type === 'cancel' ? 'rambursarea' : 'biletul pentru data nouă'}.</p>
        </section>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api(`/org/${slug}/events/${ev.slug}/cancel`, { method: 'POST', body: f });
      reload();
    } catch (x) {
      setMsg(x.message);
    } finally {
      setBusy(false);
    }
  };
  const s = d.stats;
  return (
    <form className="form-card admin-form mkt-narrow" onSubmit={submit}>
      <h3 className="h4">Anulează sau amână evenimentul</h3>
      <div className="seg-toggle" role="radiogroup" aria-label="Acțiune">
        {[
          ['postpone', 'Amânare'],
          ['cancel', 'Anulare'],
        ].map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={f.type === v} className={f.type === v ? 'is-active' : ''} onClick={() => setF((x) => ({ ...x, type: v }))}>
            {l}
          </button>
        ))}
      </div>
      {f.type === 'postpone' && (
        <div className="form-grid">
          <Field label="Data nouă">
            <input type="date" value={f.newStart} min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)} onChange={(e) => setF((x) => ({ ...x, newStart: e.target.value }))} required />
          </Field>
          <Field label="Ora nouă (opțional)">
            <input type="time" value={f.newTime} onChange={(e) => setF((x) => ({ ...x, newTime: e.target.value }))} />
          </Field>
        </div>
      )}
      <Check checked={f.voucher} onChange={(v) => setF((x) => ({ ...x, voucher: v }))}>
        Ofer și voucher în loc de bani (păstrezi încasarea; clientul primește un bonus)
      </Check>
      <div className="form-grid">
        {f.voucher && (
          <Field label="Bonus voucher (%)">
            <input type="number" min="0" max="50" value={f.voucherBonus} onChange={(e) => setF((x) => ({ ...x, voucherBonus: e.target.value }))} />
          </Field>
        )}
        {(f.type === 'postpone' || f.voucher) && (
          <Field label="Zile pentru alegere">
            <input type="number" min="1" max="60" value={f.windowDays} onChange={(e) => setF((x) => ({ ...x, windowDays: e.target.value }))} />
          </Field>
        )}
        <Field label="Mesaj pentru clienți (opțional)" className="span-2">
          <textarea rows={3} value={f.message} onChange={(e) => setF((x) => ({ ...x, message: e.target.value }))} placeholder="ex. Din cauza vremii, concertul se mută…" />
        </Field>
      </div>
      <div className="notice is-warn small">
        <AlertTriangle size={18} />
        <span>
          {f.type === 'cancel'
            ? f.voucher
              ? `Cei ${num(s.sold)} deținători de bilete aleg între rambursare și voucher; după termen se rambursează automat.`
              : `Se rambursează automat, imediat, toți cei ${num(s.sold)} deținători de bilete (aprox. ${money(s.revenue)}). Facturile se stornează în Încasăm.`
            : `Biletele rămân valabile la data nouă. Cine nu poate veni cere rambursarea${f.voucher ? ' sau voucher' : ''} din linkul primit pe email.`}
        </span>
      </div>
      <Field label={`Scrie numele evenimentului ca să confirmi: ${ev.title}`}>
        <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
      </Field>
      <button className="btn btn-primary" disabled={!owner || busy || confirmText.trim() !== ev.title.trim() || (f.type === 'postpone' && !f.newStart)}>
        {f.type === 'cancel' ? 'Anulează și anunță clienții' : 'Amână și anunță clienții'}
      </button>
      {!owner && <p className="dim small">Doar proprietarul poate anula sau amâna.</p>}
      {msg && <p className="form-error small">{msg}</p>}
    </form>
  );
}

function Settings({ d, slug, reload }) {
  const ev = d.event;
  const [f, setF] = useState({ title: ev.title, description: ev.description || '', time: ev.time, marketplace: ev.marketplace, installments: Boolean(ev.installments), status: ev.status, tiers: (ev.docTiers || []).map((t) => ({ ...t })) });
  const [msg, setMsg] = useState(null);
  if (!ev.own) return <p className="dim">Evenimentul a fost creat de platformă; detaliile se modifică din panoul NIBIRU.</p>;
  const save = async (e) => {
    e.preventDefault();
    try {
      await api(`/org/${slug}/events/${ev.slug}`, { method: 'PUT', body: f });
      setMsg('Salvat.');
      reload();
    } catch (x) {
      setMsg(x.message);
    }
  };
  return (
    <form className="form-card admin-form mkt-narrow" onSubmit={save}>
      <div className="form-grid">
        <Field label="Nume" className="span-2">
          <input value={f.title} onChange={(e) => setF((x) => ({ ...x, title: e.target.value }))} />
        </Field>
        <Field label="Ora">
          <input value={f.time} onChange={(e) => setF((x) => ({ ...x, time: e.target.value }))} />
        </Field>
        <Field label="Stare">
          <select value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value }))}>
            <option value="published">Publicat (în vânzare)</option>
            <option value="draft">Ciornă (ascuns)</option>
          </select>
        </Field>
        <Field label="Descriere" className="span-2">
          <textarea rows={4} value={f.description} onChange={(e) => setF((x) => ({ ...x, description: e.target.value }))} />
        </Field>
      </div>
      <Check checked={f.marketplace} onChange={(v) => setF((x) => ({ ...x, marketplace: v }))}>
        Listat și în catalogul NIBIRU
      </Check>
      <Check checked={f.installments} onChange={(v) => setF((x) => ({ ...x, installments: v }))}>
        Plata în rate: avans de 10 RON, restul lunar până la eveniment (primești banii pe măsură ce se încasează ratele)
      </Check>
      {f.tiers.length > 0 && (
        <fieldset className="fieldset">
          <legend className="dim small">Bilete (capacitatea nu poate scădea sub cele vândute)</legend>
          {f.tiers.map((t, i) => (
            <div key={t.id || i} className="input-group">
              <input value={t.name} onChange={(e) => setF((x) => ({ ...x, tiers: x.tiers.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) }))} disabled={Boolean(t.id)} aria-label="Nume" />
              <input type="number" min="0" value={t.price} onChange={(e) => setF((x) => ({ ...x, tiers: x.tiers.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)) }))} aria-label="Preț" />
              <input type="number" min="1" value={t.capacity} onChange={(e) => setF((x) => ({ ...x, tiers: x.tiers.map((y, j) => (j === i ? { ...y, capacity: e.target.value } : y)) }))} aria-label="Locuri" />
            </div>
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setF((x) => ({ ...x, tiers: [...x.tiers, { name: '', price: 0, capacity: 10 }] }))}>
            <Plus size={14} /> Bilet nou
          </button>
        </fieldset>
      )}
      <button className="btn btn-primary">Salvează</button>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

export default function EventManage() {
  const { org, slug } = useParams();
  const [tab, setTab] = useState('sales');
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => api(`/org/${org}/events/${slug}`).then(setD).catch((e) => setErr(e.message)), [org, slug]);
  useEffect(() => {
    load();
  }, [load]);
  if (err) return <div className="page container"><p className="form-error">{err}</p></div>;
  if (!d) return <Loader />;
  const ev = d.event;
  const Panel = { sales: Sales, prices: OrgPhases, access: OrgAccess, attendees: Attendees, messages: Messages, upgrades: Upgrades, cancel: Cancel, settings: Settings }[tab];
  return (
    <div className="page">
      <div className="container org">
        <Link to={`/organizator?org=${org}`} className="link-arrow is-back">
          <ArrowLeft size={16} /> Panoul organizatorului
        </Link>
        <header className="org-head">
          <div>
            <span className="eyebrow">{ev.cancelled ? 'Anulat' : ev.postponed ? 'Amânat' : ev.status === 'draft' ? 'Ciornă' : 'În vânzare'}</span>
            <h1 className="display-md">{ev.title}</h1>
            <span className="dim">
              {fmtRangeYear(ev.start, ev.end)} · {ev.time}
              {ev.city ? ` · ${ev.city}` : ''}
            </span>
          </div>
          <span className="row-actions">
            {d.role !== 'cashier' && d.role !== 'scanner' && (
              <Link className="btn btn-glass" to={`/organizator/raport/${org}/${ev.slug}`} target="_blank">
                <FileText size={16} /> Decont
              </Link>
            )}
            <Link className="btn btn-glass" to={`/scanner?org=${org}&event=${ev.slug}`}>
              <DoorOpen size={16} /> Check-in
            </Link>
            <a className="btn btn-glass" href={`/event/${ev.slug}`} target="_blank" rel="noreferrer">
              <ExternalLink size={16} /> Pagina evenimentului
            </a>
          </span>
        </header>
        <ScrollRow className="sub-chips">
          {TABS.map(([v, l, I]) => (
            <Chip key={v} active={tab === v} onClick={() => setTab(v)}>
              <I size={14} /> {l}
            </Chip>
          ))}
        </ScrollRow>
        <Panel d={d} slug={org} reload={load} />
      </div>
    </div>
  );
}
