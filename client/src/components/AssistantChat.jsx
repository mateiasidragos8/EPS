import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { Send, Sparkles, CheckCircle2, CreditCard, Smartphone } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { fmtRange, money } from '../lib/format.js';

const SUGGESTIONS = ['Ce evenimente sunt lângă mine?', 'Ce evenimente sunt azi în Craiova?', 'Ce festivaluri sunt în iulie la NIBIRU?', 'Cum ajung din Cluj?', 'Cât de aglomerat e acum?', 'Unde e prim-ajutorul?'];

// „lângă mine”: cerem locația doar pentru mesajul ăsta, rotunjită la ~1 km; fără acord, asistentul întreabă orașul
const NEAR_ME = /(lângă|langa|aproape de) mine|în zona mea|in zona mea|în apropiere|in apropiere|near me|nearby/i;
const approxLocation = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: Math.round(p.coords.latitude * 100) / 100, lng: Math.round(p.coords.longitude * 100) / 100 }),
      () => resolve(null),
      { timeout: 5000, maximumAge: 10 * 60_000, enableHighAccuracy: false },
    );
  });

function IntentCard({ intent }) {
  const { user } = useAuth();
  const [state, setState] = useState(intent.status);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [qr, setQr] = useState(null);
  const confirmUrl = `${window.location.origin}/confirma/${intent.id}`;

  useEffect(() => {
    QRCode.toDataURL(confirmUrl, { margin: 1, width: 240 }).then(setQr);
  }, [confirmUrl]);

  const confirm = async () => {
    setError(null);
    try {
      const r = await api(`/intents/${intent.id}/confirm`, { method: 'POST' });
      setOrder(r);
      setState('confirmed');
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="intent-card">
      <div className="intent-head">
        <strong>{intent.title}</strong>
        <span className="muted small">
          {intent.qty} × {intent.tierName}
        </span>
      </div>
      <div className="row-between">
        <span className="dim small">Total</span>
        <strong className="h4">{money(intent.total)}</strong>
      </div>
      {state === 'confirmed' ? (
        <p className="ok-line">
          <CheckCircle2 size={18} /> Plătit! {order && <Link to={`/comanda/${order.orderId}`}>Comanda {order.number}</Link>}
        </p>
      ) : (
        <>
          <div className="intent-confirm">
            {qr && <img src={qr} alt="Confirmă de pe telefon" width={96} height={96} />}
            <span className="dim small with-icon">
              <Smartphone size={14} /> Scanează cu telefonul ca să confirmi de acolo
            </span>
          </div>
          {user?.savedCard ? (
            <button className="btn btn-primary btn-block" onClick={confirm}>
              <CreditCard size={16} /> Confirmă · {user.savedCard.brand} •••• {user.savedCard.last4}
            </button>
          ) : (
            <Link to="/profil#card" className="btn btn-glass btn-block">
              Adaugă un card ca să confirmi
            </Link>
          )}
        </>
      )}
      {error && <p className="form-error small">{error}</p>}
    </div>
  );
}

export default function AssistantChat({ compact = false, onNavigate }) {
  const [messages, setMessages] = useState([{ role: 'assistant', text: 'Salut! Sunt asistentul NIBIRU. Te ajut să găsești evenimente, să-ți faci programul la festival sau să cumperi bilete — tu doar confirmi din telefon.' }]);
  const [conversationId, setConversationId] = useState(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const listRef = useRef();

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const send = async (text) => {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setInput('');
    setMessages((m) => [...m, { role: 'user', text: msg }]);
    setBusy(true);
    try {
      const near = NEAR_ME.test(msg) ? await approxLocation() : null;
      const r = await api('/assistant/chat', { method: 'POST', body: { message: msg, conversationId, ...(near ? { near } : {}) } });
      setConversationId(r.conversationId);
      setNotice(r.notice);
      setMessages((m) => [...m, { role: 'assistant', text: r.reply, cards: r.cards, intents: r.intents, mode: r.mode }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', text: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`chat ${compact ? 'is-compact' : ''}`}>
      <div className="chat-list" ref={listRef}>
        {messages.map((m, i) => (
          <div key={i} className={`msg is-${m.role} ${m.error ? 'is-error' : ''}`}>
            {m.role === 'assistant' && (
              <span className="msg-avatar">
                <Sparkles size={14} />
              </span>
            )}
            <div className="msg-body">
              <p>{m.text}</p>
              {m.cards?.length > 0 && (
                <div className="msg-cards">
                  {m.cards.map((c) => (
                    <Link key={c.slug} to={`/event/${c.slug}`} className="msg-card" onClick={onNavigate}>
                      <strong>{c.title}</strong>
                      <span className="dim small">
                        {c.city} · {fmtRange(c.start, c.end)} · {c.time?.split(' ')[0]}
                      </span>
                      <span className="small">{c.priceFrom ? `de la ${money(c.priceFrom)}` : c.includedInPromenada ? 'Inclus în Promenadă' : ''}</span>
                    </Link>
                  ))}
                </div>
              )}
              {m.intents?.map((it) => (
                <IntentCard key={it.id} intent={it} />
              ))}
            </div>
          </div>
        ))}
        {busy && (
          <div className="msg is-assistant">
            <span className="msg-avatar">
              <Sparkles size={14} />
            </span>
            <div className="msg-body typing">
              <i />
              <i />
              <i />
            </div>
          </div>
        )}
      </div>
      {messages.length < 3 && (
        <div className="chat-suggest">
          {SUGGESTIONS.slice(0, compact ? 3 : 6).map((s) => (
            <button key={s} className="chip is-small" onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {notice && <p className="chat-notice dim small">{notice}</p>}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Întreabă orice… „ia-mi 2 bilete la Galaxia”" aria-label="Mesaj pentru asistent" />
        <button className="icon-btn is-primary" disabled={!input.trim() || busy} aria-label="Trimite">
          <Send size={18} />
        </button>
      </form>
    </div>
  );
}
