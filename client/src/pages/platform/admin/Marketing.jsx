// Panou → Marketing: coduri promoționale, segmente, campanii email/SMS/WhatsApp, coș abandonat, pixeli.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Tag, Filter, Send, ShoppingCart, Radar, Users, Plus, X, Mail, MessageSquare, MessageCircle, Play, Eye } from 'lucide-react';
import { Field, Check, Chip } from '../../../components/ui.jsx';
import { moneyRON as money, num } from '../../../lib/format.js';
import ScrollRow from '../../../components/ScrollRow.jsx';

const SUBTABS = [
  ['promo', 'Coduri promo', Tag],
  ['segments', 'Segmente', Filter],
  ['campaigns', 'Campanii', Send],
  ['automation', 'Coș abandonat', ShoppingCart],
  ['pixels', 'Pixeli', Radar],
  ['audience', 'Audiență', Users],
];
const CHANNELS = [
  ['email', 'Email', Mail],
  ['sms', 'SMS', MessageSquare],
  ['whatsapp', 'WhatsApp', MessageCircle],
];
const PLACEHOLDERS = '{prenume} {nume} {oras} {link} {cod}';

function useLoad(call, path) {
  const [data, setData] = useState(null);
  const reload = useCallback(() => call(path).then(setData).catch(() => {}), [call, path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return [data, reload];
}

// ------------------------------------------------------------------ coduri promo
function Promo({ call, meta }) {
  const [list, reload] = useLoad(call, '/admin/promo');
  const empty = { code: '', type: 'percent', value: 10, eventSlugs: [], minOrder: '', maxUses: '', perCustomer: 1, validFrom: '', validTo: '' };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState(null);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const create = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await call('/admin/promo', { method: 'POST', body: f });
      setF(empty);
      reload();
    } catch (x) {
      setErr(x.message);
    }
  };
  const toggle = async (p) => {
    await call(`/admin/promo/${p.id}`, { method: 'PATCH', body: { active: !p.active } });
    reload();
  };
  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={create}>
        <h3 className="h4">Cod nou</h3>
        <div className="form-grid">
          <Field label="Cod">
            <input value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="VARA27" />
          </Field>
          <Field label="Reducere">
            <div className="input-group">
              <input type="number" min="1" value={f.value} onChange={(e) => set({ value: e.target.value })} />
              <select value={f.type} onChange={(e) => set({ type: e.target.value })} aria-label="Tip reducere">
                <option value="percent">%</option>
                <option value="fixed">RON</option>
              </select>
            </div>
          </Field>
          <Field label="Valabil de la">
            <input type="date" value={f.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
          </Field>
          <Field label="Până la">
            <input type="date" value={f.validTo} onChange={(e) => set({ validTo: e.target.value })} />
          </Field>
          <Field label="Comandă minimă (RON)">
            <input type="number" min="0" value={f.minOrder} onChange={(e) => set({ minOrder: e.target.value })} placeholder="fără" />
          </Field>
          <Field label="Utilizări totale">
            <input type="number" min="0" value={f.maxUses} onChange={(e) => set({ maxUses: e.target.value })} placeholder="nelimitat" />
          </Field>
          <Field label="Utilizări per client">
            <input type="number" min="0" value={f.perCustomer} onChange={(e) => set({ perCustomer: e.target.value })} />
          </Field>
          <Field label="Doar pentru evenimentele" hint="Niciunul selectat = tot coșul (fără credit cashless).">
            <select
              multiple
              value={f.eventSlugs}
              onChange={(e) => set({ eventSlugs: [...e.target.selectedOptions].map((o) => o.value) })}
              size={4}
            >
              {meta.events.map((ev) => (
                <option key={ev.slug} value={ev.slug}>
                  {ev.title}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <button className="btn btn-primary">
          <Plus size={16} /> Creează codul
        </button>
        {err && <p className="form-error small">{err}</p>}
      </form>
      <section className="viz-card">
        <header className="viz-head">
          <h3 className="h4">Coduri</h3>
        </header>
        {!list?.length && <p className="dim small">Niciun cod încă.</p>}
        <ul className="inv-list">
          {list?.map((p) => (
            <li key={p.id}>
              <div className="row-between">
                <span>
                  <strong className="mono">{p.code}</strong>
                  <span className="dim small">
                    {' '}
                    · {p.type === 'percent' ? `−${p.value}%` : `−${money(p.value)}`}
                    {p.eventSlugs?.length ? ` · ${p.eventSlugs.length} ev.` : ''}
                    {p.minOrder ? ` · min ${money(p.minOrder)}` : ''}
                    {p.source === 'abandoned-cart' ? ' · coș abandonat' : ''}
                  </span>
                </span>
                <button type="button" className={`tag tag-btn ${p.active ? 'is-ok' : ''}`} onClick={() => toggle(p)} aria-pressed={p.active}>
                  {p.active ? 'activ' : 'oprit'}
                </button>
              </div>
              <span className="dim small">
                {num(p.uses)} utilizări{p.maxUses ? ` din ${num(p.maxUses)}` : ''} · {money(p.revenue || 0)} încasări
                {p.validTo ? ` · până la ${new Date(p.validTo).toLocaleDateString('ro-RO')}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ constructor de segmente
function RuleBuilder({ rules, setRules, meta }) {
  const add = () => setRules([...rules, { type: 'bought_event', value: meta.events[0]?.slug || '' }]);
  const upd = (i, patch) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="rules">
      {!rules.length && <p className="dim small">Fără reguli = toți cei care au acceptat mesaje de marketing.</p>}
      {rules.map((r, i) => {
        const def = meta.rules[r.type];
        return (
          <div key={i} className="rule">
            {i > 0 && <span className="rule-and dim small">și</span>}
            <select
              value={r.type}
              onChange={(e) => {
                const t = e.target.value;
                const input = meta.rules[t].input;
                upd(i, { type: t, value: input === 'event' ? meta.events[0]?.slug : input === 'category' ? meta.categories[0][0] : input === 'number' ? 1 : input === 'text' ? '' : null });
              }}
              aria-label="Regulă"
            >
              {Object.entries(meta.rules).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            {def.input === 'event' && (
              <select value={r.value || ''} onChange={(e) => upd(i, { value: e.target.value })} aria-label="Eveniment">
                {meta.events.map((ev) => (
                  <option key={ev.slug} value={ev.slug}>
                    {ev.title}
                  </option>
                ))}
              </select>
            )}
            {def.input === 'category' && (
              <select value={r.value || ''} onChange={(e) => upd(i, { value: e.target.value })} aria-label="Tip produs">
                {meta.categories.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            )}
            {def.input === 'number' && <input type="number" min="0" value={r.value ?? ''} onChange={(e) => upd(i, { value: Number(e.target.value) })} aria-label="Valoare" />}
            {def.input === 'text' && <input value={r.value ?? ''} onChange={(e) => upd(i, { value: e.target.value })} aria-label="Valoare" />}
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setRules(rules.filter((_, j) => j !== i))} aria-label="Elimină regula">
              <X size={14} />
            </button>
          </div>
        );
      })}
      <button type="button" className="btn btn-ghost btn-sm" onClick={add}>
        <Plus size={14} /> Adaugă regulă
      </button>
    </div>
  );
}

function usePreview(call, rules) {
  const [p, setP] = useState(null);
  const key = JSON.stringify(rules);
  useEffect(() => {
    const t = setTimeout(() => call('/admin/segments/preview', { method: 'POST', body: { rules: JSON.parse(key) } }).then(setP).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [call, key]);
  return p;
}

function PreviewBox({ p }) {
  if (!p) return null;
  return (
    <div className="seg-preview">
      <div className="viz-tiles">
        <div className="viz-tile">
          <span className="dim small">Se potrivesc</span>
          <strong>{num(p.matching)}</strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Pot primi mesaje</span>
          <strong>{num(p.reachable)}</strong>
        </div>
      </div>
      {p.matching > p.reachable && <p className="dim small">{num(p.matching - p.reachable)} nu au acord de marketing sau s-au dezabonat — nu primesc nimic.</p>}
      {p.sample.length > 0 && (
        <ul className="seg-sample small">
          {p.sample.map((s, i) => (
            <li key={i}>
              {s.name || s.email} <span className="dim">· {s.email}{s.city ? ` · ${s.city}` : ''} · {money(s.spent)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Segments({ call, meta }) {
  const [list, reload] = useLoad(call, '/admin/segments');
  const [rules, setRules] = useState([{ type: 'bought_event', value: meta.events[0]?.slug }]);
  const [name, setName] = useState('');
  const [err, setErr] = useState(null);
  const p = usePreview(call, rules);
  const save = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await call('/admin/segments', { method: 'POST', body: { name, rules } });
      setName('');
      reload();
    } catch (x) {
      setErr(x.message);
    }
  };
  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={save}>
        <h3 className="h4">Segment nou</h3>
        <RuleBuilder rules={rules} setRules={setRules} meta={meta} />
        <PreviewBox p={p} />
        <Field label="Nume segment">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Fani Beach Please din Craiova" />
        </Field>
        <button className="btn btn-primary">Salvează segmentul</button>
        {err && <p className="form-error small">{err}</p>}
      </form>
      <section className="viz-card">
        <header className="viz-head">
          <h3 className="h4">Segmente salvate</h3>
        </header>
        {!list?.length && <p className="dim small">Niciun segment încă.</p>}
        <ul className="inv-list">
          {list?.map((s) => (
            <li key={s.id}>
              <div className="row-between">
                <strong>{s.name}</strong>
                <span className="small">{num(s.size)} contacte</span>
              </div>
              <span className="dim small">{s.rules.map((r) => `${meta.rules[r.type]?.label}${r.value !== null && r.value !== undefined ? `: ${meta.events.find((e) => e.slug === r.value)?.title || meta.categories.find((c) => c[0] === r.value)?.[1] || r.value}` : ''}`).join(' · ') || 'toți'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ campanii
function Campaigns({ call, scope }) {
  const [list, reload] = useLoad(call, '/admin/campaigns');
  const [segments] = useLoad(call, '/admin/segments');
  const org = scope === 'org';
  const [f, setF] = useState({ name: '', channel: 'email', segmentId: '', subject: '', body: org ? 'Salut {prenume}! Am pus în vânzare biletele pentru următorul nostru eveniment: {link}' : 'Salut {prenume}! Biletele pentru vara viitoare sunt aici: {link}', linkPath: org ? '/' : '/events', promoCode: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const seg = segments?.find((s) => s.id === f.segmentId);
  const p = usePreview(call, seg ? seg.rules : []);
  const smsParts = f.channel === 'sms' ? Math.ceil((f.body.length + 30) / 153) : 0;

  const send = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Trimiți campania către ${p?.reachable ?? 0} contacte?`)) return;
    setErr(null);
    setBusy(true);
    try {
      await call('/admin/campaigns', { method: 'POST', body: { ...f, segmentId: f.segmentId || undefined, promoCode: f.promoCode || undefined } });
      set({ name: '' });
      reload();
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  // ciornele (de ex. pregătite de asistentul AI prin MCP) pleacă doar când le trimite un om
  const sendDraft = async (c) => {
    if (!window.confirm(`Trimiți „${c.name}” acum?`)) return;
    try {
      await call(`/admin/campaigns/${c.id}/send`, { method: 'POST' });
      reload();
    } catch (x) {
      setErr(x.message);
    }
  };
  const showMsgs = async (id) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    setMsgs(await call(`/admin/campaigns/${id}/messages`));
  };

  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={send}>
        <h3 className="h4">Campanie nouă</h3>
        <div className="seg-toggle" role="radiogroup" aria-label="Canal">
          {CHANNELS.map(([v, l, I]) => (
            <button key={v} type="button" role="radio" aria-checked={f.channel === v} className={f.channel === v ? 'is-active' : ''} onClick={() => set({ channel: v })}>
              <I size={14} /> {l}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Nume intern">
            <input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Early bird 2027" />
          </Field>
          <Field label="Destinatari">
            <select value={f.segmentId} onChange={(e) => set({ segmentId: e.target.value })}>
              <option value="">Toți cei cu acord de marketing</option>
              {segments?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.size})
                </option>
              ))}
            </select>
          </Field>
          {f.channel === 'email' && (
            <Field label="Subiect" className="span-2">
              <input value={f.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="{prenume}, early bird-ul pentru 2027 e deschis" />
            </Field>
          )}
          <Field label="Mesaj" className="span-2" hint={`Variabile: ${PLACEHOLDERS}. Linkul de dezabonare se adaugă automat.${smsParts ? ` · ~${smsParts} SMS per contact` : ''}`}>
            <textarea rows={f.channel === 'email' ? 6 : 3} value={f.body} onChange={(e) => set({ body: e.target.value })} maxLength={f.channel === 'sms' ? 300 : 3000} />
          </Field>
          <Field label="Pagina din link">
            <input value={f.linkPath} onChange={(e) => set({ linkPath: e.target.value })} placeholder={org ? '/event/slug-eveniment' : '/event/beach-please-2027'} />
          </Field>
          <Field label="Cod promo (opțional)" hint="Apare în locul {cod}.">
            <input value={f.promoCode} onChange={(e) => set({ promoCode: e.target.value.toUpperCase() })} placeholder="VARA27" />
          </Field>
        </div>
        <PreviewBox p={p} />
        <button className="btn btn-primary" disabled={busy || !p?.reachable}>
          <Send size={16} /> Trimite către {num(p?.reachable ?? 0)} contacte
        </button>
        <p className="dim small">Demo: mesajele sunt simulate (nu pleacă nimic). În producție se trimit prin furnizorul configurat (SMTP, SMS, WhatsApp Business).</p>
        {err && <p className="form-error small">{err}</p>}
      </form>
      <section className="viz-card">
        <header className="viz-head">
          <h3 className="h4">Rezultate</h3>
        </header>
        <ul className="inv-list">
          {list?.map((c) => (
            <li key={c.id}>
              <div className="row-between">
                <span>
                  <strong>{c.name}</strong>
                  <span className="dim small">
                    {' '}
                    · {c.channel} · {c.automated ? c.status : c.segmentName}
                  </span>
                  {c.status === 'ciornă' && <span className="tag is-small is-warn">ciornă{c.source === 'ai' ? ' · de la asistentul AI' : ''}</span>}
                </span>
                {c.status === 'ciornă' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => sendDraft(c)}>
                    <Send size={13} /> Trimite
                  </button>
                ) : (
                  <span className="small">{money(c.stats.revenue)}</span>
                )}
              </div>
              <div className="row-between small">
                <span className="dim">
                  {num(c.stats.sent)} trimise · {num(c.stats.conversions)} comenzi
                  {c.stats.sent ? ` · ${Math.round((c.stats.conversions / c.stats.sent) * 1000) / 10}% conversie` : ''}
                </span>
                {c.stats.recipients > 0 && (
                  <button type="button" className="linklike with-icon" onClick={() => showMsgs(c.id)}>
                    <Eye size={13} /> {open === c.id ? 'Ascunde' : 'Mesaje'}
                  </button>
                )}
              </div>
              {open === c.id && (
                <ul className="msg-list">
                  {msgs.map((m) => (
                    <li key={m.id} className="small">
                      <span className="dim">{m.to}</span>
                      {m.subject && <strong className="d-block">{m.subject}</strong>}
                      <span className="d-block">{m.preview}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ coș abandonat
function Automation({ call }) {
  const [cfg, reload] = useLoad(call, '/admin/automation');
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (cfg && !f) setF(cfg);
  }, [cfg, f]);
  if (!f) return null;
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = async (e) => {
    e.preventDefault();
    setF(await call('/admin/automation', { method: 'PUT', body: f }));
    setMsg('Salvat.');
    reload();
  };
  const run = async () => {
    const r = await call('/admin/automation/run', { method: 'POST' });
    setMsg(r.sent ? `${r.sent} mesaje de recuperare trimise (simulat). Le vezi în Campanii → Automat: coș abandonat.` : 'Niciun coș abandonat eligibil acum (trebuie: plată neterminată, comanda expirată și acord de marketing).');
  };
  return (
    <form className="form-card admin-form mkt-narrow" onSubmit={save}>
      <h3 className="h4">Recuperare coș abandonat</h3>
      <p className="muted small">
        Când cineva începe plata și nu o termină (rezervarea de 15 minute expiră), îi trimitem un link care îi reface coșul, cu un cod de reducere de unică folosință valabil 3 zile. Doar
        dacă a bifat acordul de marketing la checkout.
      </p>
      <Check checked={f.enabled} onChange={(v) => set({ enabled: v })}>
        Activă
      </Check>
      <div className="form-grid">
        <Field label="Trimite după (minute)">
          <input type="number" min="5" max="1440" value={f.delayMinutes} onChange={(e) => set({ delayMinutes: e.target.value })} />
        </Field>
        <Field label="Reducere în cod (%)" hint="0 = fără cod">
          <input type="number" min="0" max="50" value={f.discountPercent} onChange={(e) => set({ discountPercent: e.target.value })} />
        </Field>
        <Field label="Canal" className="span-2">
          <div className="seg-toggle" role="radiogroup" aria-label="Canal">
            {CHANNELS.map(([v, l, I]) => (
              <button key={v} type="button" role="radio" aria-checked={f.channel === v} className={f.channel === v ? 'is-active' : ''} onClick={() => set({ channel: v })}>
                <I size={14} /> {l}
              </button>
            ))}
          </div>
        </Field>
        {f.channel === 'email' && (
          <Field label="Subiect" className="span-2">
            <input value={f.subject} onChange={(e) => set({ subject: e.target.value })} />
          </Field>
        )}
        <Field label="Mesaj" className="span-2" hint={`Variabile: ${PLACEHOLDERS}`}>
          <textarea rows={4} value={f.body} onChange={(e) => set({ body: e.target.value })} />
        </Field>
      </div>
      <div className="btn-row">
        <button className="btn btn-primary">Salvează</button>
        <button type="button" className="btn btn-glass" onClick={run}>
          <Play size={16} /> Rulează acum (demo)
        </button>
      </div>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

// ------------------------------------------------------------------ pixeli
function Pixels({ call, scope }) {
  const [cfg, reload] = useLoad(call, '/admin/pixels');
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (cfg && !f) setF({ ...cfg, metaCapiToken: '' });
  }, [cfg, f]);
  if (!f) return null;
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = async (e) => {
    e.preventDefault();
    const r = await call('/admin/pixels', { method: 'PUT', body: { ...f, metaCapiToken: f.metaCapiToken || undefined } });
    setF({ ...r, metaCapiToken: '' });
    setMsg(scope === 'org' ? 'Salvat. Pixelii tăi se încarcă doar în magazinul tău și doar pentru vizitatorii care acceptă cookie-urile de marketing.' : 'Salvat. Pixelii se încarcă doar pentru vizitatorii care acceptă cookie-urile de marketing.');
    reload();
  };
  return (
    <form className="form-card admin-form mkt-narrow" onSubmit={save}>
      <h3 className="h4">Pixeli de conversie</h3>
      <p className="muted small">
        Evenimente trimise: PageView, ViewContent (pagina evenimentului), AddToCart, InitiateCheckout, Purchase cu valoarea comenzii. Se încarcă numai după acordul pentru cookie-uri de
        marketing (GA4: acordul pentru statistici).
        {scope === 'org' && ' Pixelii tăi rulează doar în magazinul tău (subdomeniu sau domeniu propriu), nu și pe NIBIRU.'}
      </p>
      <div className="form-grid">
        <Field label="Meta Pixel ID">
          <input value={f.metaPixelId || ''} onChange={(e) => set({ metaPixelId: e.target.value })} placeholder="123456789012345" inputMode="numeric" />
        </Field>
        <Field label="TikTok Pixel ID">
          <input value={f.tiktokPixelId || ''} onChange={(e) => set({ tiktokPixelId: e.target.value })} placeholder="C1A2B3C4D5E6F7G8H9" />
        </Field>
        <Field label="Google Analytics 4">
          <input value={f.ga4Id || ''} onChange={(e) => set({ ga4Id: e.target.value })} placeholder="G-XXXXXXXXXX" />
        </Field>
        <Field label="Meta Conversions API — token" hint={f.hasCapiToken ? 'Salvat. Lasă gol ca să-l păstrezi.' : 'Opțional: trimite Purchase și de pe server (nu se pierde la ad-blockere). Deduplicat cu pixelul.'}>
          <input type="password" autoComplete="off" value={f.metaCapiToken} onChange={(e) => set({ metaCapiToken: e.target.value })} />
        </Field>
      </div>
      <button className="btn btn-primary">Salvează</button>
      {msg && <p className="dim small">{msg}</p>}
    </form>
  );
}

// ------------------------------------------------------------------ audiență
function Audience({ call, scope }) {
  const [a] = useLoad(call, '/admin/audience');
  if (!a) return null;
  return (
    <div className="dash-stack">
      {scope === 'org' && <p className="muted small">Audiența ta: cumpărătorii evenimentelor tale. Poți trimite mesaje doar celor care au bifat acordul de marketing la comandă; abonații la newsletterul NIBIRU nu sunt incluși.</p>}
      <div className="viz-tiles">
        <div className="viz-tile">
          <span className="dim small">Clienți</span>
          <strong>{num(a.total)}</strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Cu acord de marketing</span>
          <strong>{num(a.consented)}</strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Dezabonați</span>
          <strong>{num(a.unsubscribed)}</strong>
        </div>
        <div className="viz-tile">
          <span className="dim small">Cu coș abandonat</span>
          <strong>{num(a.abandoned)}</strong>
        </div>
      </div>
      <section className="viz-card">
        <header className="viz-head">
          <h3 className="h4">Cei mai buni clienți</h3>
        </header>
        <div className="viz-table">
          <table>
            <thead>
              <tr>
                <th>Client</th>
                <th>Oraș</th>
                <th>Comenzi</th>
                <th>Total</th>
                <th>Marketing</th>
              </tr>
            </thead>
            <tbody>
              {a.top.map((p) => (
                <tr key={p.email}>
                  <td>
                    {p.name || '—'} <span className="dim small d-block">{p.email}</span>
                  </td>
                  <td>{p.city || '—'}</td>
                  <td>{p.orders}</td>
                  <td>{money(p.spent)}</td>
                  <td>{p.consent ? 'da' : 'nu'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function Marketing({ call, scope }) {
  // în portalul organizatorului: codurile promo au secțiunea lor, iar coșul abandonat e automatizarea platformei
  const tabs = scope === 'org' ? SUBTABS.filter(([v]) => !['promo', 'automation'].includes(v)) : SUBTABS;
  const [sub, setSub] = useState(tabs[0][0]);
  const [meta] = useLoad(call, '/admin/marketing/meta');
  const Panel = useMemo(() => ({ promo: Promo, segments: Segments, campaigns: Campaigns, automation: Automation, pixels: Pixels, audience: Audience })[sub], [sub]);
  if (!meta) return null;
  return (
    <div className="mkt">
      <ScrollRow className="sub-chips">
        {tabs.map(([v, l, I]) => (
          <Chip key={v} active={sub === v} onClick={() => setSub(v)}>
            <I size={14} /> {l}
          </Chip>
        ))}
      </ScrollRow>
      <Panel call={call} meta={meta} scope={scope} />
    </div>
  );
}
