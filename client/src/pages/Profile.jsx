import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Ticket, Bell, CreditCard, Mail, Wallet, Megaphone, Users, Radar, Images, Repeat, WifiOff, Smartphone, Trash2, Eye, Receipt, BadgeCheck, ArrowUpCircle, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, useApi, storage } from '../lib/api.js';
import TicketCard from '../components/TicketCard.jsx';
import { InvoiceStatus } from './OrderConfirmation.jsx';
import { Loader, Modal, Field, Check } from '../components/ui.jsx';
import { money, moneyRON } from '../lib/format.js';
import { t as tr, getLocale } from '../lib/i18n.js';
import AccreditationCard from '../components/AccreditationCard.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';
import { LoyaltyCard, Recommendations } from '../components/Loyalty.jsx';
import { ExchangeModal, CompanionModal, TicketExtraButtons } from '../components/TicketExtras.jsx';

function ResaleModal({ ticket, onClose, onDone }) {
  const [price, setPrice] = useState(ticket?.faceValue || 0);
  const [error, setError] = useState(null);
  if (!ticket) return null;
  const submit = async () => {
    setError(null);
    try {
      await api('/resale/list', { method: 'POST', body: { ticketId: ticket.id, price: Number(price) } });
      onDone();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <Modal open onClose={onClose} title={tr('Revinde biletul')}>
      <p className="muted">
        {ticket.title} · {tr(ticket.tierName || '')}
      </p>
      <Field label={tr('Preț (maxim {p} = nominal + 10%)', { p: money(ticket.resaleCap) })} error={error}>
        <input type="number" step="0.01" max={ticket.resaleCap} value={price} onChange={(e) => setPrice(e.target.value)} />
      </Field>
      <input type="range" min={Math.round(ticket.faceValue * 0.5)} max={ticket.resaleCap} step="1" value={price} onChange={(e) => setPrice(e.target.value)} className="range" />
      <p className="dim small">{tr('Dacă e cineva pe lista de așteptare, biletul se vinde imediat. Codul tău se anulează, cumpărătorul primește un bilet nou. Banii ajung pe card în 3–5 zile.')}</p>
      <button className="btn btn-primary btn-block" onClick={submit} disabled={Number(price) > ticket.resaleCap || Number(price) <= 0}>
        {tr('Listează la {p}', { p: money(Number(price) || 0) })}
      </button>
    </Modal>
  );
}

export default function Profile() {
  const { user, ready, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const [demo, setDemo] = useState(false);
  const tickets = useApi(user ? `/me/tickets${demo ? '?demo=1' : ''}` : null);
  const notes = useApi(user ? '/me/notifications' : null);
  const myResale = useApi(user ? '/me/resale' : null);
  const orders = useApi(user ? '/me/orders' : null);
  const accs = useApi(user ? '/me/accreditations' : null);
  const [resale, setResale] = useState(null);
  const [upgrade, setUpgrade] = useState(null);
  const [exchange, setExchange] = useState(null);
  const [companion, setCompanion] = useState(null);
  const [walletMsg, setWalletMsg] = useState(null);

  useEffect(() => {
    if (ready && !user) navigate('/auth?next=/profil', { replace: true });
  }, [ready, user, navigate]);

  // copie offline a biletelor (inclusiv secretele QR revelate) — QR-ul se calculează local, fără internet
  useEffect(() => {
    if (tickets.data) storage.set('nb_offline_tickets', { at: Date.now(), tickets: tickets.data.tickets });
  }, [tickets.data]);
  useEffect(() => {
    if (accs.data) storage.set('nb_offline_accs', { at: Date.now(), accreditations: accs.data.accreditations });
  }, [accs.data]);
  const accList = accs.data?.accreditations || (accs.error?.status === 0 ? storage.get('nb_offline_accs')?.accreditations : null) || [];
  const offline = !tickets.data && tickets.error?.status === 0 ? storage.get('nb_offline_tickets') : null;
  const list = tickets.data?.tickets || offline?.tickets || [];

  const groups = useMemo(() => {
    const g = { event: [], promenada: [], other: [] };
    for (const t of list) (t.kind === 'event' ? g.event : t.kind === 'promenada' ? g.promenada : g.other).push(t);
    return g;
  }, [list]);

  if (!user) return <Loader />;
  const unread = notes.data?.filter((n) => !n.read).length || 0;

  const saveCard = async (brand) => {
    await api('/me/card', { method: 'POST', body: { brand } });
    refresh();
  };
  const removeCard = async () => {
    await api('/me/card', { method: 'DELETE' });
    refresh();
  };
  const toggleNews = async () => {
    await api('/me', { method: 'PATCH', body: { newsletter: !user.newsletter } });
    refresh();
  };
  const addToWallet = async (t, provider) => {
    setWalletMsg(null);
    try {
      await api(`/tickets/${t.id}/wallet/${provider}`);
    } catch (e) {
      setWalletMsg(e.message);
    }
  };
  const cancelListing = async (ticketId) => {
    const listing = myResale.data?.find((x) => x.status === 'active' && x.ticketId === ticketId);
    if (!listing) return;
    await api(`/resale/${listing.id}`, { method: 'DELETE' });
    tickets.reload();
    myResale.reload();
  };

  const renderTickets = (arr) => (
    <div className="ticket-grid">
      {arr.map((t) => (
        <TicketCard key={t.id} ticket={t}>
          {t.kind === 'event' && t.status === 'valid' && !t.scans?.length && (
            <div className="ticket-actions">
              {t.upgradable && (
                <button className="btn btn-primary btn-sm" onClick={() => setUpgrade(t)}>
                  <ArrowUpCircle size={14} /> {tr('Upgrade')}
                </button>
              )}
              <TicketExtraButtons ticket={t} onExchange={setExchange} onCompanion={setCompanion} />
              {!t.companionOf && (
                <button className="btn btn-ghost btn-sm" onClick={() => setResale(t)}>
                  <Repeat size={14} /> {tr('Revinde')}
                </button>
              )}
              <button className="btn btn-ghost btn-sm" onClick={() => addToWallet(t, 'apple')}>
                <Smartphone size={14} /> Apple Wallet
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => addToWallet(t, 'google')}>
                <Smartphone size={14} /> Google Wallet
              </button>
            </div>
          )}
          {t.status === 'listed' && (
            <button className="btn btn-ghost btn-sm" onClick={() => cancelListing(t.id)}>
              <Trash2 size={14} /> {tr('Retrage de la revânzare')}
            </button>
          )}
        </TicketCard>
      ))}
    </div>
  );

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container profile-head">
          <div className="avatar">{(user.firstName[0] + user.lastName[0]).toUpperCase()}</div>
          <div>
            <span className="eyebrow">{tr('Contul meu')}</span>
            <h1 className="display-md">{tr('Salut, {n}!', { n: user.firstName })}</h1>
            <p className="muted">{user.email}</p>
          </div>
          <button className="btn btn-glass" onClick={logout}>
            <LogOut size={18} /> {tr('Ieși din cont')}
          </button>
        </div>
      </section>

      <section className="section-tight">
        <div className="container profile-layout">
          <div>
            <div className="row-between">
              <h2 className="h3 with-icon">
                <Ticket size={22} /> {tr('Biletele mele')}
              </h2>
              {tickets.data?.demoAvailable && (
                <Check checked={demo} onChange={setDemo}>
                  <span className="with-icon small">
                    <Eye size={14} /> {tr('Arată QR-ul acum (demo)')}
                  </span>
                </Check>
              )}
            </div>
            {offline && (
              <p className="notice">
                <WifiOff size={18} /> {tr('Ești offline — afișăm biletele salvate pe telefon. QR-ul dinamic funcționează în continuare.')}
              </p>
            )}
            {walletMsg && <p className="notice small">{walletMsg}</p>}
            {tickets.loading && !list.length ? (
              <Loader />
            ) : !list.length ? (
              <div className="empty-state">
                <h3 className="h4">{tr('Încă nu ai bilete')}</h3>
                <p className="muted">{tr('Biletele cumpărate cu emailul tău apar automat aici.')}</p>
                <Link to="/events" className="btn btn-primary">
                  {tr('Cumpără bilete')}
                </Link>
              </div>
            ) : (
              <>
                {groups.event.length > 0 && renderTickets(groups.event)}
                {groups.promenada.length > 0 && (
                  <>
                    <h3 className="h4 section-sub">{tr('Promenadă')}</h3>
                    {renderTickets(groups.promenada)}
                  </>
                )}
                {groups.other.length > 0 && (
                  <>
                    <h3 className="h4 section-sub">{tr('Experiențe, transport, parcare, merch')}</h3>
                    {renderTickets(groups.other)}
                  </>
                )}
              </>
            )}
            {(accList.length > 0 || accs.data?.requests?.length > 0) && (
              <div id="acreditari">
                <h2 className="h3 with-icon section-sub">
                  <BadgeCheck size={20} /> {tr('Acreditările mele')}
                </h2>
                {accList.length > 0 && (
                  <div className="ticket-grid">
                    {accList.map((a) => (
                      <AccreditationCard key={a.id} acc={a} />
                    ))}
                  </div>
                )}
                {accs.data?.requests?.map((r) => (
                  <p key={r.id} className={`notice small ${r.status === 'rejected' ? 'is-warn' : ''}`}>
                    <BadgeCheck size={16} />
                    <span>
                      <b>{r.event}</b> · {tr(r.category || '')} — {r.status === 'pending' ? tr('cererea e în analiză la organizator.') : `${tr('cererea nu a fost aprobată')}${r.note ? `: ${r.note}` : '.'}`}
                    </span>
                  </p>
                ))}
              </div>
            )}
            {orders.data?.length > 0 && (
              <>
                <h2 className="h3 with-icon section-sub">
                  <Receipt size={20} /> {tr('Comenzile mele')}
                </h2>
                <div className="orders-list">
                  {orders.data.map((o) => (
                    <div key={o.id} className="order-row">
                      <div className="row-between">
                        <span>
                          <strong>{o.number}</strong>
                          <span className="dim small"> · {new Date(o.paidAt || o.createdAt).toLocaleDateString(getLocale().locale)} · {o.lines.map((l) => l.title).join(', ')}</span>
                        </span>
                        <strong>{moneyRON(o.total)}</strong>
                      </div>
                      <InvoiceStatus invoice={o.invoice} />
                    </div>
                  ))}
                </div>
              </>
            )}
            <Recommendations heading={false} limit={6} title={tr('Recomandate pentru tine')} />
          </div>

          <aside className="profile-side">
            <LoyaltyCard />
            <div className="side-card" id="card">
              <h3 className="h4 with-icon">
                <CreditCard size={18} /> {tr('Card salvat')}
              </h3>
              {user.savedCard ? (
                <div className="row-between">
                  <span>
                    {user.savedCard.brand} •••• {user.savedCard.last4}
                  </span>
                  <button className="linklike" onClick={removeCard}>
                    {tr('Șterge')}
                  </button>
                </div>
              ) : (
                <>
                  <p className="dim small">{tr('Pentru confirmări cu un tap (asistent, listă de așteptare). Demo: doar carduri de test — nu introduci niciun număr de card.')}</p>
                  <div className="btn-row">
                    <button className="btn btn-ghost btn-sm" onClick={() => saveCard('visa')}>
                      Visa test •••• 4242
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => saveCard('mastercard')}>
                      Mastercard test •••• 4444
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="side-card">
              <h3 className="h4 with-icon">
                <Mail size={18} /> {tr('Newsletter & acces timpuriu')}
              </h3>
              <Check checked={user.newsletter} onChange={toggleNews}>
                {tr('Primesc noutăți (îmi dă community early access)')}
              </Check>
              <div className="badges">
                {user.pastAttendee && <span className="badge-chip">{tr('Participant 2026')}</span>}
                {user.annualPass && <span className="badge-chip">Annual Pass</span>}
                {user.presalePriority && <span className="badge-chip">{tr('Prioritate presale')}</span>}
              </div>
            </div>
            <div className="side-card">
              <h3 className="h4 with-icon">
                <Bell size={18} /> {tr('Notificări')} {unread > 0 && <span className="badge static">{unread}</span>}
              </h3>
              {!notes.data?.length && <p className="dim small">{tr('Nimic nou.')}</p>}
              {notes.data?.slice(0, 6).map((n) => (
                <Link key={n.id} to={n.link || '/profil'} className={`note ${n.read ? '' : 'is-unread'}`}>
                  <strong>{n.title}</strong>
                  <span className="dim small">{n.body}</span>
                </Link>
              ))}
              {unread > 0 && (
                <button className="linklike" onClick={() => api('/me/notifications/read', { method: 'POST' }).then(notes.reload)}>
                  {tr('Marchează ca citite')}
                </button>
              )}
            </div>
            <div className="side-card quick-links">
              {[
                [Wallet, tr('Portofel cashless'), '/wallet'],
                [Repeat, tr('Revânzare & liste de așteptare'), '/revanzare'],
                [Users, tr('Squad-urile mele'), '/squad'],
                [Megaphone, `${tr('Ambasador')} · ${user.ambassadorCode}`, '/ambasador'],
                [Radar, `${tr('Prieteni · cod')} ${user.friendCode}`, '/prieteni'],
                [Images, 'Memory Capsule', '/amintiri'],
                [Store, tr('Portal organizator'), '/organizator'],
              ].map(([I, l, to]) => (
                <Link key={to} to={to} className="list-link with-icon">
                  <I size={16} /> {l}
                </Link>
              ))}
            </div>
          </aside>
        </div>
      </section>
      {exchange && <ExchangeModal ticket={exchange} onClose={() => setExchange(null)} onDone={() => { tickets.reload(); notes.reload(); }} />}
      {companion && <CompanionModal ticket={companion} onClose={() => setCompanion(null)} onDone={() => { tickets.reload(); notes.reload(); }} />}
      {upgrade && (
        <UpgradeModal
          ticket={upgrade}
          onClose={() => setUpgrade(null)}
          onDone={() => {
            tickets.reload();
            notes.reload();
          }}
        />
      )}
      <ResaleModal
        ticket={resale}
        onClose={() => setResale(null)}
        onDone={() => {
          setResale(null);
          tickets.reload();
          myResale.reload();
          notes.reload();
        }}
      />
    </div>
  );
}
