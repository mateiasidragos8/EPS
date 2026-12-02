import { useEffect, useState } from 'react';
import { Check, Clock, Users } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useCart } from '../../context/CartContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Loader, Stepper, Chip, Modal } from '../../components/ui.jsx';
import { eachDay, fmtDay, money } from '../../lib/format.js';

function BookModal({ x, onClose }) {
  const days = x ? eachDay(x.window.start, x.window.end) : [];
  const [date, setDate] = useState(days[0]);
  const [slot, setSlot] = useState(x?.slots[0]);
  const [qty, setQty] = useState(2);
  const [avail, setAvail] = useState(null);
  const { add } = useCart();

  useEffect(() => {
    if (!x || !date) return;
    api(`/experiences/${x.id}/availability?date=${date}`).then(setAvail).catch(() => setAvail(null));
  }, [x, date]);

  if (!x) return null;
  const left = avail?.slots.find((s) => s.slot === slot)?.left ?? x.capacity;
  return (
    <Modal open onClose={onClose} title={x.title}>
      <p className="muted">{x.tagline}</p>
      <span className="field-label">Ziua</span>
      <div className="chips-scroll">
        {days.slice(0, 40).map((d) => (
          <Chip key={d} active={date === d} onClick={() => setDate(d)}>
            {fmtDay(d)}
          </Chip>
        ))}
      </div>
      <span className="field-label">Ora</span>
      <div className="chips-scroll">
        {x.slots.map((s) => {
          const l = avail?.slots.find((a) => a.slot === s)?.left ?? x.capacity;
          return (
            <Chip key={s} active={slot === s} onClick={() => setSlot(s)}>
              {s} · {l > 0 ? `${l} locuri` : 'complet'}
            </Chip>
          );
        })}
      </div>
      <div className="row-between">
        <span>Persoane</span>
        <Stepper value={qty} onChange={setQty} max={Math.min(8, Math.max(1, left))} label="Persoane" />
      </div>
      <button
        className="btn btn-primary btn-block"
        disabled={left < qty}
        onClick={() => {
          add({ type: 'experience', experienceId: x.id, date, slot, qty, title: x.title, tierName: `${fmtDay(date)} · ${slot}`, unitPrice: x.price, palette: x.palette });
          onClose();
        }}
      >
        Adaugă în coș · {money(x.price * qty)}
      </button>
    </Modal>
  );
}

export default function Experiences() {
  const { data, loading } = useApi('/experiences');
  const [open, setOpen] = useState(null);
  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Experiențe exclusive</span>
          <h1 className="display-lg">
            Festivalul, <span className="grad-text">de sus.</span>
          </h1>
          <p className="lead">Cină la 45 de metri deasupra Promenadei, Chef’s Table la apus, tur în culisele scenei. Locuri puține, create de fiecare festival pentru publicul lui.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container">
          {loading ? (
            <Loader />
          ) : (
            <div className="exp-grid">
              {data.map((x, i) => (
                <article key={x.id} className={`xp-card ${i === 0 ? 'is-hero' : ''}`}>
                  <Poster palette={x.palette} seed={x.id} className="xp-art">
                    <span className="glass-chip">{x.events ? 'Doar la festival' : 'Tot sezonul'}</span>
                  </Poster>
                  <div className="xp-body">
                    <h3 className="h3">{x.title}</h3>
                    <p className="muted">{x.tagline}</p>
                    <ul className="check-list small">
                      {x.includes.map((inc) => (
                        <li key={inc}>
                          <Check size={15} /> {inc}
                        </li>
                      ))}
                    </ul>
                    <div className="xp-meta">
                      <span className="with-icon dim small">
                        <Clock size={14} /> {x.duration} · {x.slots.join(', ')}
                      </span>
                      <span className="with-icon dim small">
                        <Users size={14} /> {x.capacity} locuri / tură
                      </span>
                    </div>
                    <div className="row-between">
                      <strong className="h3">{money(x.price)}</strong>
                      <button className="btn btn-primary" onClick={() => setOpen(x)}>
                        Rezervă
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="dim small" style={{ marginTop: 20 }}>
            Organizatorii își pot adăuga propriile experiențe și pachete personalizate, vândute doar în magazinul lor.
          </p>
        </div>
      </section>
      {open && <BookModal x={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
