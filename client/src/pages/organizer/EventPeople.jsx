// Participanții unui eveniment (căutare, CSV, retrimitere bilet) și mesajele către deținătorii de bilete.
import { useCallback, useEffect, useState } from 'react';
import { Download, Search, Send, MailPlus, Smartphone } from 'lucide-react';
import { api, storage } from '../../lib/api.js';
import { Field, Check } from '../../components/ui.jsx';
import { moneyRON as money, num } from '../../lib/format.js';

const STATUS = { valid: ['valabil', 'is-ok'], listed: ['la revânzare', 'is-wait'], refunded: ['rambursat', 'is-bad'], voided: ['anulat', 'is-bad'] };
const when = (iso) => (iso ? new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export function Attendees({ d, slug }) {
  const ev = d.event;
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => api(`/org/${slug}/events/${ev.slug}/attendees${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setData).catch((e) => setMsg(e.message)), [slug, ev.slug, q]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  const exportCsv = async () => {
    const res = await fetch(`/api/org/${slug}/events/${ev.slug}/attendees.csv`, { headers: { Authorization: `Bearer ${storage.get('nb_token')}` } });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `participanti-${ev.slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const resend = async (row) => {
    const email = row.email || window.prompt('Biletul a fost cumpărat la casă fără email. Pe ce adresă îl trimit?', '');
    if (!email) return;
    try {
      const r = await api(`/org/${slug}/tickets/${row.id}/resend`, { method: 'POST', body: row.email ? {} : { email } });
      setMsg(`Biletul ${row.code} a fost retrimis pe ${r.to}.`);
    } catch (e) {
      setMsg(e.message);
    }
  };
  return (
    <div className="dash-stack">
      {data && (
        <div className="viz-tiles">
          <div className="viz-tile">
            <span className="dim small">Bilete emise</span>
            <strong>{num(data.total)}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Valabile</span>
            <strong>{num(data.valid)}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Au intrat</span>
            <strong>{num(data.checkedIn)}</strong>
          </div>
          <div className="viz-tile">
            <span className="dim small">Rambursate</span>
            <strong>{num(data.refunded)}</strong>
          </div>
        </div>
      )}
      <div className="dash-filters">
        <label className="search acc-search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nume, email, telefon, cod bilet, comandă…" aria-label="Caută participanți" />
        </label>
        <button type="button" className="btn btn-glass btn-sm" onClick={exportCsv}>
          <Download size={15} /> Export CSV
        </button>
      </div>
      {msg && <p className="notice small">{msg}</p>}
      <section className="viz-card">
        <div className="viz-table">
          <table>
            <thead>
              <tr>
                <th>Participant</th>
                <th>Bilet</th>
                <th>Comandă</th>
                <th>Stare</th>
                <th>Check-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.name}
                    <span className="dim small d-block">{r.email || (r.source === 'box-office' ? 'casa de bilete' : '—')}{r.phone ? ` · ${r.phone}` : ''}</span>
                  </td>
                  <td>
                    {r.tier}
                    <span className="dim small d-block mono">{r.code}</span>
                  </td>
                  <td>
                    {r.orderNumber}
                    <span className="dim small d-block">{money(r.price)}</span>
                  </td>
                  <td>
                    <span className={`tag ${STATUS[r.status]?.[1] || ''}`}>{STATUS[r.status]?.[0] || r.status}</span>
                  </td>
                  <td className="small">{r.checkedInAt ? when(r.checkedInAt) : <span className="dim">—</span>}</td>
                  <td>
                    {r.status === 'valid' && (
                      <button type="button" className="linklike with-icon small" onClick={() => resend(r)}>
                        <MailPlus size={13} /> Retrimite
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && !data.rows.length && <p className="dim small">Niciun participant{q ? ' pentru căutarea asta' : ' încă'}.</p>}
        {data?.truncated && <p className="dim small">Se afișează primele 500. Exportul CSV conține toată lista.</p>}
      </section>
    </div>
  );
}

export function Messages({ d, slug }) {
  const ev = d.event;
  const [f, setF] = useState({ subject: '', body: '', sms: false });
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/org/${slug}/events/${ev.slug}/messages`).then(setList).catch(() => {}), [slug, ev.slug]);
  useEffect(() => {
    load();
  }, [load]);
  const send = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Trimiți mesajul tuturor celor ${num(d.stats.sold)} deținători de bilete?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/org/${slug}/events/${ev.slug}/messages`, { method: 'POST', body: f });
      setMsg(`Trimis: ${r.emails} emailuri${r.sms ? `, ${r.smsCount} SMS-uri` : ''}.`);
      setF({ subject: '', body: '', sms: false });
      load();
    } catch (x) {
      setMsg(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mkt-two">
      <form className="form-card admin-form" onSubmit={send}>
        <h3 className="h4">Mesaj către participanți</h3>
        <p className="dim small">Pentru informații despre eveniment: program, acces, parcare, schimbări. Ajunge la toți cei cu bilet valabil, pe email și în cont (opțional și pe SMS). Pentru promoții folosește campaniile de marketing, care țin cont de acordul clienților.</p>
        <Field label="Subiect">
          <input value={f.subject} onChange={(e) => setF((x) => ({ ...x, subject: e.target.value }))} placeholder="Porțile se deschid la 19:00" />
        </Field>
        <Field label="Mesaj">
          <textarea rows={6} value={f.body} onChange={(e) => setF((x) => ({ ...x, body: e.target.value }))} placeholder="Ce trebuie să știe participanții…" />
        </Field>
        <Check checked={f.sms} onChange={(v) => setF((x) => ({ ...x, sms: v }))}>
          <span className="with-icon">
            <Smartphone size={14} /> Trimite și pe SMS celor care au lăsat telefonul
          </span>
        </Check>
        <button className="btn btn-primary" disabled={busy || !f.subject || f.body.length < 10}>
          <Send size={16} /> Trimite
        </button>
        {msg && <p className="dim small">{msg}</p>}
      </form>
      <section className="viz-card">
        <h3 className="h4">Trimise</h3>
        {!list.length && <p className="dim small">Niciun mesaj încă.</p>}
        <ul className="inv-list">
          {list.map((m) => (
            <li key={m.id}>
              <div className="row-between">
                <strong>{m.subject}</strong>
                <span className="dim small">{when(m.at)}</span>
              </div>
              <span className="dim small">
                {num(m.recipients)} destinatari · {m.emails} email{m.sms ? ` · ${m.smsCount} SMS` : ''} · {m.by}
              </span>
              <span className="small msg-preview">{m.body}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
