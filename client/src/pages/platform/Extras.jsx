import { useState } from 'react';
import { Car, Bus, Shirt, Crown, Wallet, ArrowRight } from 'lucide-react';
import { useApi } from '../../lib/api.js';
import { useCart } from '../../context/CartContext.jsx';
import { useMeta } from '../../lib/useMeta.js';
import { Loader, Chip, Stepper } from '../../components/ui.jsx';
import { SeasonPicker } from '../../components/Promenada.jsx';
import { fmtDay, money } from '../../lib/format.js';
import { Link } from 'react-router-dom';

const GROUP = {
  parcare: ['Parcare', Car],
  transport: ['Transport', Bus],
  merch: ['Merch precomandat', Shirt],
  pass: ['Annual Pass', Crown],
};

function AddonCard({ a, season }) {
  const { add } = useCart();
  const [date, setDate] = useState(null);
  const [size, setSize] = useState(a.sizes?.[1] || null);
  const [qty, setQty] = useState(1);
  const [pick, setPick] = useState(false);
  const Icon = GROUP[a.group]?.[1] || Car;
  const ready = (!a.needsDate || date) && (!a.sizes || size);
  return (
    <div className="addon-card" id={a.group === 'pass' ? 'pass' : undefined}>
      <span className="cat-icon">
        <Icon size={22} />
      </span>
      <div className="addon-body">
        <strong>{a.name}</strong>
        <span className="muted small">{a.desc}</span>
        {a.sizes && (
          <div className="chips-scroll">
            {a.sizes.map((s) => (
              <Chip key={s} active={size === s} onClick={() => setSize(s)}>
                {s}
              </Chip>
            ))}
          </div>
        )}
        {a.needsDate && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPick((x) => !x)}>
              {date ? `Ziua: ${fmtDay(date)}` : 'Alege ziua'}
            </button>
            {pick && season && <SeasonPicker season={season} selected={date ? [date] : []} onToggle={(d) => { setDate(d); setPick(false); }} max={1} />}
          </>
        )}
      </div>
      <div className="addon-side">
        <strong className="h4">{money(a.price)}</strong>
        {a.id !== 'annual-pass' && <Stepper value={qty} onChange={setQty} max={10} label="Cantitate" />}
        <button className="btn btn-primary btn-sm" disabled={!ready} onClick={() => add({ type: 'addon', addonId: a.id, qty, date: date || undefined, size: size || undefined, title: a.name, tierName: [size && `Mărime ${size}`, date && fmtDay(date)].filter(Boolean).join(' · ') || GROUP[a.group]?.[0], unitPrice: a.price, meta: GROUP[a.group]?.[0] })}>
          Adaugă
        </button>
      </div>
    </div>
  );
}

export default function Extras() {
  const { data, loading } = useApi('/addons');
  const meta = useMeta();
  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Totul în același coș</span>
          <h1 className="display-lg">
            Bilet, parcare, transport, <span className="grad-text">merch.</span>
          </h1>
          <p className="lead">Plătești o singură dată și ai tot în aplicație, cu QR pentru fiecare: parcare, shuttle, tricoul pe care îl ridici fără coadă, creditul de pe brățară.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container">
          {loading ? (
            <Loader />
          ) : (
            <div className="addon-list">
              {data
                .filter((a) => a.id !== 'wallet-topup')
                .map((a) => (
                  <AddonCard key={a.id} a={a} season={meta?.season} />
                ))}
              <Link to="/wallet" className="addon-card is-link">
                <span className="cat-icon">
                  <Wallet size={22} />
                </span>
                <div className="addon-body">
                  <strong>Credit cashless pe brățară</strong>
                  <span className="muted small">
                    Încarci acum, plătești cu brățara. Ce rămâne îți revine automat după festival, fără comision NIBIRU. Prag minim de retur: {meta?.cashless ? money(meta.cashless.minimum) : '…'}, adică taxa procesatorului.
                  </span>
                </div>
                <ArrowRight size={20} />
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
