import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet as WalletIcon, ArrowDownLeft, ArrowUpRight, RotateCcw, CheckCircle2, X, Plus, ArrowRight } from 'lucide-react';
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { Loader, Chip } from '../../components/ui.jsx';
import { money } from '../../lib/format.js';

export default function Wallet() {
  const { user, ready } = useAuth();
  const { data, loading, reload } = useApi(user ? '/wallet' : null);
  const { add } = useCart();
  const [amount, setAmount] = useState(100);
  const [msg, setMsg] = useState(null);

  if (!ready) return <Loader />;
  if (!user)
    return (
      <div className="page container">
        <div className="empty-state" style={{ marginTop: 100 }}>
          <h1 className="h3">Portofelul cashless</h1>
          <p className="muted">Intră în cont ca să-ți vezi soldul brățării.</p>
          <Link to="/auth?next=/wallet" className="btn btn-primary">
            Intră în cont
          </Link>
        </div>
      </div>
    );

  const topUp = () => add({ type: 'addon', addonId: 'wallet-topup', amount, title: 'Credit cashless (brățară)', tierName: `${amount} RON credit`, unitPrice: amount, qty: 1, meta: 'Se încarcă pe brățară' });
  const spend = async (sum, merchant) => {
    setMsg(null);
    try {
      await api('/wallet/spend', { method: 'POST', body: { amount: sum, merchant } });
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const simulate = async () => {
    setMsg(null);
    try {
      const r = await api('/wallet/simulate-end', { method: 'POST' });
      setMsg(`Ți-am returnat ${money(r.refunded)} pe card, fără comision.`);
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Portofel cashless</span>
          <h1 className="display-lg">
            Ce rămâne pe brățară <span className="grad-text">e al tău.</span>
          </h1>
          <p className="lead">
            După festival, soldul rămas se returnează automat pe cardul tău. Nu ceri nimic și nu plătești niciun comision NIBIRU. Singurul prag e taxa pe care procesatorul de plăți o percepe pentru o rambursare
            {data ? ` (${money(data.policy.minimum)})` : ''}.
          </p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container wallet-layout">
          <div className="wallet-card">
            <span className="with-icon dim">
              <WalletIcon size={18} /> Sold brățară
            </span>
            {loading || !data ? <Loader /> : <strong className="wallet-balance">{money(data.balance)}</strong>}
            {data && (
              <>
                <p className="dim small">{data.autoRefundOn ? `Retur automat programat pe ${data.autoRefundOn}.` : 'Returul automat se programează după ultimul tău festival.'} Returnat până acum: {money(data.refunded)}.</p>
                {data.belowMinimum && (
                  <p className="notice is-warn small">
                    Soldul e sub pragul minim de retur de {money(data.policy.minimum)} (taxa procesatorului). Nu se pierde: {data.policy.belowMinimum}.
                  </p>
                )}
                <div className="topup">
                  <div className="chips-scroll">
                    {[50, 100, 200, 300].map((a) => (
                      <Chip key={a} active={amount === a} onClick={() => setAmount(a)}>
                        {a} RON
                      </Chip>
                    ))}
                  </div>
                  <button className="btn btn-primary btn-block" onClick={topUp}>
                    <Plus size={18} /> Încarcă {money(amount)} (în coș)
                  </button>
                </div>
                <div className="demo-box">
                  <span className="dim small upper">Demo — terminal de plată</span>
                  <div className="btn-row">
                    <button className="btn btn-ghost btn-sm" onClick={() => spend(25, 'Bar Promenadă')}>
                      Bere 25 RON
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => spend(48.5, 'Food Court Nord')}>
                      Burger 48,50 RON
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={simulate}>
                      <RotateCcw size={14} /> Simulează finalul festivalului
                    </button>
                  </div>
                </div>
                {msg && <p className="ok-line">{msg}</p>}
              </>
            )}
          </div>

          <div>
            <div className="compare">
              <div className="compare-col is-old">
                <span className="dim small upper">Cum e de obicei</span>
                <ul>
                  <li>
                    <X size={16} /> Ceri tu returul, din aplicație
                  </li>
                  <li>
                    <X size={16} /> Prag minim stabilit arbitrar, adesea mare
                  </li>
                  <li>
                    <X size={16} /> Comisioane care „mănâncă” restul
                  </li>
                </ul>
              </div>
              <div className="compare-col is-new">
                <span className="dim small upper">La NIBIRU</span>
                <ul>
                  <li>
                    <CheckCircle2 size={16} /> Retur automat, a doua zi după festival
                  </li>
                  <li>
                    <CheckCircle2 size={16} /> Prag minim = doar taxa procesatorului{data ? ` (${money(data.policy.minimum)})` : ''}; sub el, suma rămâne în cont
                  </li>
                  <li>
                    <CheckCircle2 size={16} /> 0 RON comision NIBIRU
                  </li>
                </ul>
                <Link to="/legal/regulament#cashless" className="link-arrow small">
                  Regulament, secțiunea Cashless <ArrowRight size={14} />
                </Link>
              </div>
            </div>
            <h3 className="h4" style={{ margin: '24px 0 12px' }}>
              Tranzacții
            </h3>
            <div className="tx-list">
              {!data?.tx.length && <p className="muted small">Nicio tranzacție încă.</p>}
              {data?.tx.map((t) => (
                <div key={t.id} className={`tx is-${t.type}`}>
                  {t.type === 'topup' ? <ArrowDownLeft size={18} /> : t.type === 'refund' ? <RotateCcw size={18} /> : <ArrowUpRight size={18} />}
                  <span>
                    <strong>{t.note}</strong>
                    <span className="dim small">{new Date(t.at).toLocaleString('ro-RO')}</span>
                  </span>
                  <strong>
                    {t.type === 'topup' ? '+' : '−'}
                    {money(t.amount)}
                  </strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
