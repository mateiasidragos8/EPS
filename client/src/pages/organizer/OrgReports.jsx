// Rapoarte: decontul final pe eveniment (pagină printabilă / PDF) și exportul contabil (CSV pentru Saga, SmartBill, WinMentor).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Download, Printer } from 'lucide-react';
import { api, storage } from '../../lib/api.js';
import { Field, Chip } from '../../components/ui.jsx';
import { moneyRON as money, num, fmtRangeYear } from '../../lib/format.js';

const firstOfMonth = () => new Date().toISOString().slice(0, 8) + '01';
const today = () => new Date().toISOString().slice(0, 10);

export default function OrgReports({ slug }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState({ kind: 'sales', format: 'excel-ro', from: firstOfMonth(), to: today() });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  useEffect(() => {
    api(`/org/${slug}/reports`).then(setD).catch((e) => setErr(e.message));
  }, [slug]);

  const download = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const q = new URLSearchParams({ kind: f.kind, format: f.format, ...(f.from ? { from: f.from } : {}), ...(f.to ? { to: f.to } : {}) });
      const res = await fetch(`/api/org/${slug}/accounting.csv?${q}`, { headers: { Authorization: `Bearer ${storage.get('nb_token')}` } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Exportul nu a reușit.');
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || `${slug}-export.csv`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  if (!d) return err ? <p className="form-error">{err}</p> : null;
  return (
    <div className="dash-stack">
      <div className="viz-tiles">
        <div className="viz-tile">
          <span>Vânzări brute</span>
          <b>{money(d.balance.gross)}</b>
        </div>
        <div className="viz-tile">
          <span>Net după comisioane</span>
          <b>{money(d.balance.net)}</b>
        </div>
        <div className="viz-tile">
          <span>Plătit către tine</span>
          <b>{money(d.balance.paidOut)}</b>
        </div>
        <div className="viz-tile">
          <span>Disponibil acum</span>
          <b>{money(d.balance.available)}</b>
        </div>
      </div>

      <div className="mkt-two">
        <section className="viz-card">
          <h3 className="h4 with-icon">
            <FileText size={17} /> Decont pe eveniment
          </h3>
          <p className="muted small">Raportul final: bilete pe categorii, canale și metode de plată, reduceri, rambursări, comisioane, TVA, plăți primite și ce mai ai de primit. Se deschide ca pagină pe care o salvezi ca PDF sau o printezi.</p>
          <div className="report-list">
            {!d.events.length && <p className="dim">Niciun eveniment încă.</p>}
            {d.events.map((e) => (
              <Link key={e.slug} to={`/organizator/raport/${slug}/${e.slug}`} target="_blank" className="report-row">
                <span>
                  <strong>{e.title}</strong>
                  <small className="dim">
                    {fmtRangeYear(e.start, e.end)} · {num(e.tickets)} bilete
                  </small>
                </span>
                <span className="report-sum">
                  <b>{money(e.gross)}</b>
                  <small className="dim">net {money(e.net)}</small>
                </span>
                <Printer size={16} className="dim" />
              </Link>
            ))}
          </div>
        </section>

        <form className="form-card admin-form" onSubmit={download}>
          <h3 className="h4 with-icon">
            <Download size={17} /> Export contabil
          </h3>
          <div className="chips-scroll">
            {[['sales', 'Vânzări și rambursări'], ['payouts', 'Deconturi primite']].map(([v, l]) => (
              <Chip key={v} active={f.kind === v} onClick={() => set({ kind: v })}>
                {l}
              </Chip>
            ))}
          </div>
          <div className="form-grid">
            <Field label="De la">
              <input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
            </Field>
            <Field label="Până la">
              <input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
            </Field>
            <Field label="Format">
              <select value={f.format} onChange={(e) => set({ format: e.target.value })}>
                <option value="excel-ro">Excel RO (; și 1,50)</option>
                <option value="standard">CSV standard (, și 1.50)</option>
              </select>
            </Field>
          </div>
          <button className="btn btn-primary" disabled={busy}>
            <Download size={16} /> {busy ? 'Se pregătește…' : 'Descarcă CSV'}
          </button>
          {err && <p className="form-error">{err}</p>}
          <p className="dim small">
            {f.kind === 'sales'
              ? 'Un rând pe fiecare linie de comandă: data, comanda, factura, clientul, evenimentul, cantitatea, valoarea cu TVA, cota, baza, TVA-ul, reducerea, metoda de plată și cine a încasat banii. Rambursările apar ca rânduri negative.'
              : 'Un rând pe fiecare decont: suma virată în cont, comisionul NIBIRU reținut și factura de comision.'}{' '}
            Se importă în Saga, SmartBill sau WinMentor prin importul din Excel/CSV. Declarația SAF-T (D406) o generează programul de contabilitate din aceste înregistrări.
          </p>
        </form>
      </div>
    </div>
  );
}
