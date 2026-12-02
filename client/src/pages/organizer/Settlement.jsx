// Raportul final de decont pe eveniment — pagină printabilă (Ctrl+P → Salvează ca PDF).
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Printer, ArrowLeft } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Loader } from '../../components/ui.jsx';
import { moneyRON as money, num, fmtRangeYear } from '../../lib/format.js';

const STATUS = { paid: 'Plătit', processing: 'În curs', failed: 'Eșuat' };
const when = (iso) => new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Table({ head, rows, foot }) {
  return (
    <table className="settle-table">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} className={i ? 'num' : ''}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, k) => (
          <tr key={k}>
            {r.map((c, i) => (
              <td key={i} className={i ? 'num' : ''}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {foot && (
        <tfoot>
          <tr>
            {foot.map((c, i) => (
              <td key={i} className={i ? 'num' : ''}>
                {c}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

export default function Settlement() {
  const { org, ev } = useParams();
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    api(`/org/${org}/events/${ev}/settlement`).then(setD).catch((e) => setErr(e.message));
  }, [org, ev]);
  useEffect(() => {
    if (d) document.title = `Decont ${d.event.title} — ${d.organizer.name}`;
  }, [d]);

  if (err)
    return (
      <div className="page container narrow">
        <p className="form-error">{err}</p>
      </div>
    );
  if (!d) return <Loader />;
  const s = d.settlement;
  const lines = [
    ['Vânzări încasate (după reduceri)', money(s.gross)],
    s.refunds > 0 && ['− Rambursări către cumpărători', `−${money(s.refunds)}`],
    s.moved > 0 && [`+ Bilete mutate aici de la alte date ale turneului (${s.movedTickets})`, `+${money(s.moved)}`],
    s.moved < 0 && [`− Bilete mutate pe alte date ale turneului (${-s.movedTickets})`, `−${money(-s.moved)}`],
    ['− Comision NIBIRU', `−${money(s.fee)}`],
    s.cardFee > 0 && ['− Taxe de procesare card', `−${money(s.cardFee)}`],
    s.commission > 0 && ['− Comisioane ambasadori', `−${money(s.commission)}`],
    s.collectedByOrganizer > 0 && ['− Încasat direct de tine (numerar / POS propriu)', `−${money(s.collectedByOrganizer)}`],
  ].filter(Boolean);

  return (
    <div className="page container settle-page">
      <div className="settle-actions no-print">
        <Link to={`/organizator?org=${org}&view=reports`} className="btn btn-ghost btn-sm">
          <ArrowLeft size={15} /> Rapoarte
        </Link>
        <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
          <Printer size={15} /> Printează / salvează PDF
        </button>
      </div>

      <article className="statement settle">
        <header className="settle-head">
          <div>
            <span className="eyebrow">{d.final ? 'Decont final' : 'Decont provizoriu — evenimentul nu s-a încheiat'}</span>
            <h1 className="h2">{d.event.title}</h1>
            <p className="muted">
              {fmtRangeYear(d.event.start, d.event.end)}
              {d.event.time ? ` · ${d.event.time}` : ''}
              {d.event.venue ? ` · ${d.event.venue}` : ''}
              {d.event.cancelled ? ' · ANULAT' : d.event.postponed ? ' · AMÂNAT' : ''}
            </p>
          </div>
          <div className="settle-org">
            <strong>{d.organizer.legalName}</strong>
            {d.organizer.cui && <span>CUI {d.organizer.cui}</span>}
            {d.organizer.iban && (
              <span>
                {d.organizer.iban}
                {d.organizer.bank ? ` · ${d.organizer.bank}` : ''}
              </span>
            )}
            <span className="dim small">Generat {when(d.generatedAt)}</span>
          </div>
        </header>

        <div className="settle-tiles">
          <div>
            <span>Bilete vândute</span>
            <b>{num(d.sales.tickets)}</b>
            {d.sales.comps > 0 && <small>din care {num(d.sales.comps)} invitații</small>}
          </div>
          <div>
            <span>Încasări brute</span>
            <b>{money(d.sales.gross)}</b>
            {d.sales.discounts > 0 && <small>după {money(d.sales.discounts)} reduceri</small>}
          </div>
          <div>
            <span>Net pentru tine</span>
            <b>{money(s.net)}</b>
          </div>
          <div>
            <span>Rămas de primit</span>
            <b>{money(s.remaining)}</b>
            {s.inFlight > 0 && <small>{money(s.inFlight)} în curs de virare</small>}
          </div>
        </div>

        <section>
          <h2 className="h4">Vânzări pe categorii</h2>
          <Table
            head={['Categorie', 'Preț unitar', 'Bilete', 'Valoare']}
            rows={d.sales.byTier.map((t) => [t.name, t.unitPrices.length > 1 ? `${money(t.unitPrices[0])} – ${money(t.unitPrices.at(-1))}` : money(t.unitPrices[0] ?? 0), num(t.qty), money(t.gross)])}
            foot={['Total', '', num(d.sales.byTier.reduce((a, t) => a + t.qty, 0)), money(d.sales.gross)]}
          />
          {d.sales.byTier.some((t) => t.unitPrices.length > 1) && <p className="dim small">Mai multe prețuri pe aceeași categorie: faze de preț (Early Bird → Standard …) sau upgrade-uri.</p>}
        </section>

        <div className="settle-two">
          <section>
            <h2 className="h4">Pe canale</h2>
            <Table head={['Canal', 'Comenzi', 'Valoare']} rows={d.sales.byChannel.map((c) => [c.label, num(c.orders), money(c.gross)])} />
          </section>
          <section>
            <h2 className="h4">Pe metode de plată</h2>
            <Table head={['Metodă', 'Încasat de', 'Valoare']} rows={d.sales.byMethod.map((m) => [m.label, m.collectedBy, money(m.gross)])} />
          </section>
        </div>

        <section>
          <h2 className="h4">Calculul decontului</h2>
          <Table head={['', 'Sumă']} rows={lines} foot={['Net de primit de la NIBIRU', money(s.net)]} />
          <Table
            head={['Plăți', 'Sumă']}
            rows={[
              ['Deja virat în contul tău', money(s.paid)],
              ...(s.inFlight > 0 ? [['În curs de virare', money(s.inFlight)]] : []),
              ['Eliberat până acum (inclusiv avansuri)', money(s.released)],
            ]}
            foot={['Rămas de primit', money(s.remaining)]}
          />
          {d.payouts.length > 0 && (
            <Table head={['Decont', 'Data', 'Stare', 'Sumă pentru acest eveniment']} rows={d.payouts.map((p) => [p.number, new Date(p.createdAt).toLocaleDateString('ro-RO'), STATUS[p.status] || p.status, money(p.amount)])} />
          )}
        </section>

        <div className="settle-two">
          <section>
            <h2 className="h4">TVA colectat</h2>
            <Table
              head={['', 'Sumă']}
              rows={[
                [`Baza de impozitare${d.vat.vatPayer ? ` (bilete ${d.vat.ticketRate}%)` : ''}`, money(d.vat.base)],
                ['TVA', money(d.vat.amount)],
              ]}
              foot={['Total cu TVA', money(d.vat.base + d.vat.amount)]}
            />
            {d.vat.note && <p className="dim small">{d.vat.note}</p>}
          </section>
          <section>
            <h2 className="h4">Participare și facturi</h2>
            <Table
              head={['', 'Nr.']}
              rows={[
                ['Bilete valide emise', num(d.attendance.issued)],
                ['Intrați la eveniment (check-in)', num(d.attendance.checkedIn)],
                ['Bilete rambursate', num(d.attendance.refunded)],
                ['Facturi emise către cumpărători', num(d.invoices.issued)],
                ...(d.invoices.pending ? [['Facturi în curs', num(d.invoices.pending)]] : []),
                ...(d.invoices.failed ? [['Facturi cu eroare', num(d.invoices.failed)]] : []),
              ]}
            />
          </section>
        </div>

        <footer className="dim small settle-foot">
          Raport generat de platforma NIBIRU pentru {d.organizer.name}. Nu ține loc de factură: comisionul NIBIRU se facturează separat, la fiecare decont virat. Sumele încasate direct de tine (numerar, POS propriu) nu
          trec prin NIBIRU; din ele se reține doar comisionul.
        </footer>
      </article>
    </div>
  );
}
