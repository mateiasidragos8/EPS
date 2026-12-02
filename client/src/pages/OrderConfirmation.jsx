import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PartyPopper, Mail, FileText, Loader2, AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { useApi, storage } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTenant } from '../context/TenantContext.js';
import TicketCard from '../components/TicketCard.jsx';
import { Loader, ErrorState } from '../components/ui.jsx';
import { moneyRON } from '../lib/format.js';
import { track } from '../lib/track.js';
import { t } from '../lib/i18n.js';

const PENDING = new Set(['queued', 'processing', 'retry']);

/** Starea facturii emise prin Încasăm (în fundal, după plată). */
export function InvoiceStatus({ invoice }) {
  if (!invoice) return null;
  if (PENDING.has(invoice.status))
    return (
      <div className="invoice-box is-pending">
        <Loader2 size={18} className="spin" />
        <span>
          <strong>{t('Emitem factura…')}</strong>
          <span className="dim small">{invoice.status === 'retry' ? t('Reîncercăm automat în câteva momente.') : t('Durează câteva secunde.')}</span>
        </span>
      </div>
    );
  if (invoice.status === 'error')
    return (
      <div className="invoice-box is-error">
        <AlertTriangle size={18} />
        <span>
          <strong>{t('Factura nu a putut fi emisă automat')}</strong>
          <span className="dim small">{t('Echipa noastră a fost anunțată și îți trimite factura pe email.')}</span>
        </span>
      </div>
    );
  if (invoice.status === 'skipped') return null;
  return (
    <div className="invoice-box">
      <FileText size={18} />
      <span>
        <strong>
          {t('Factura')} {invoice.number} {invoice.status === 'draft' && t('(ciornă)')}
        </strong>
        <span className="dim small">
          {moneyRON(invoice.total)}
          {invoice.eFactura && ` · e-Factura: ${t(invoice.eFactura)}`}
        </span>
      </span>
      {invoice.linkPublic && (
        <a className="btn btn-glass btn-sm" href={invoice.linkPublic} target="_blank" rel="noreferrer">
          {t('Vezi factura')}
        </a>
      )}
      {/validat/i.test(invoice.eFactura || '') && <CheckCircle2 size={18} className="ok-text" />}
    </div>
  );
}

export default function OrderConfirmation() {
  const { id } = useParams();
  const { user } = useAuth();
  const tenant = useTenant();
  const { data: order, loading, error, reload } = useApi(`/orders/${id}`);
  const started = useRef(Date.now());

  // factura se emite în fundal: reîmprospătăm cât timp e în lucru (cel mult un minut)
  useEffect(() => {
    if (!order?.invoice || !PENDING.has(order.invoice.status) || Date.now() - started.current > 60_000) return undefined;
    const t = setTimeout(reload, 2000);
    return () => clearTimeout(t);
  }, [order, reload]);

  // evenimentul de cumpărare pentru pixeli, o singură dată per comandă
  useEffect(() => {
    if (order?.status !== 'paid') return;
    const done = storage.get('nb_tracked_orders', []);
    if (done.includes(order.id)) return;
    track('purchase', { value: order.total, orderId: order.id });
    storage.set('nb_tracked_orders', [...done.slice(-50), order.id]);
  }, [order]);

  if (loading && !order) return <Loader />;
  if (error) return <div className="page container"><ErrorState error={error} /></div>;

  const paid = order.status === 'paid';
  return (
    <div className="page">
      <section className="page-hero compact center">
        <div className="container narrow">
          <span className="empty-icon is-big">
            <PartyPopper size={34} />
          </span>
          <h1 className="display-md">{paid ? (tenant ? t('Gata! Ne vedem la {x}.', { x: tenant.name }) : t('Gata! Ne vedem la NIBIRU.')) : t('Comanda așteaptă plata')}</h1>
          <p className="lead">
            {t('Comanda')} <b>{order.number}</b> · {moneyRON(order.total)}
            {order.discount && ` (${t('cu')} ${order.discount.code}: −${moneyRON(order.discount.amount)})`}
            {order.installments && ` · ${t('plătit acum {p}, restul în {n} rate', { p: moneyRON(order.dueNow), n: order.installments.months })}`}
          </p>
          <p className="muted with-icon" style={{ justifyContent: 'center' }}>
            <Mail size={16} /> {t('Confirmarea și biletele ajung pe {e}', { e: order.customer.email })}
          </p>
          {paid && order.pointsEarned > 0 && (
            <p className="points-earned">
              <Sparkles size={16} /> {t('+{n} puncte de fidelitate', { n: order.pointsEarned })}
              {order.points?.points ? ` · ${t('ai folosit {n}', { n: order.points.points })}` : ''} ·{' '}
              {user ? <Link to="/profil#puncte">{t('Vezi contul de puncte')}</Link> : t('Creează cont cu același email ca să le folosești la orice organizator.')}
            </p>
          )}
          {paid && ['apple-pay', 'google-pay'].includes(order.paymentMethod) && <p className="dim small">{t('Plătit cu {w}', { w: order.paymentMethod === 'apple-pay' ? 'Apple Pay' : 'Google Pay' })}</p>}
          {paid && <InvoiceStatus invoice={order.invoice} />}
        </div>
      </section>
      {paid && (
        <section className="section-tight">
          <div className="container">
            <div className="ticket-grid">
              {order.tickets.map((t) => (
                <TicketCard key={t.code} ticket={t} />
              ))}
            </div>
            <div className="btn-row center" style={{ marginTop: 32 }}>
              {user ? (
                <Link to="/profil" className="btn btn-primary">
                  {t('Biletele mele')}
                </Link>
              ) : (
                <Link to="/auth?mode=register" className="btn btn-primary">
                  {t('Creează cont ca să-ți găsești biletele ușor')}
                </Link>
              )}
              <Link to="/events" className="btn btn-glass">
                {t('Mai vezi evenimente')}
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
