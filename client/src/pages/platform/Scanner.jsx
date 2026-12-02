import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ScanLine, CheckCircle2, XCircle, Camera, ArrowLeft, Users } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import DemoAccounts, { DemoAdminKey } from '../../components/DemoAccounts.jsx';

/**
 * Scanner pentru porți. Două moduri:
 *  • platformă (cheia de staff): orice bilet / acreditare;
 *  • organizator (contul unui membru cu rolul Control acces / Casier / Manager / Proprietar): doar biletele
 *    evenimentelor lui, pe evenimentul ales, cu contor live de intrări.
 * Citește QR din cameră (BarcodeDetector) sau din scanner hardware / introducere manuală.
 */
export default function Scanner() {
  const { user, ready } = useAuth();
  const [params, setParams] = useSearchParams();
  const org = params.get('org');
  const [key, setKey] = useState(() => sessionStorage.getItem('nb_admin') || '');
  const [orgs, setOrgs] = useState(null);
  const [info, setInfo] = useState(null);
  const [eventSlug, setEventSlug] = useState(params.get('event') || '');
  const [gate, setGate] = useState('Intrare principală');
  const [zone, setZone] = useState(() => sessionStorage.getItem('nb_scan_zone') || 'general');
  const [zones, setZones] = useState([{ id: 'general', name: 'Acces general' }]);
  const [payload, setPayload] = useState('');
  const [result, setResult] = useState(null);
  const [cam, setCam] = useState(false);
  const videoRef = useRef();
  const busy = useRef(false);
  const mode = org ? 'org' : key ? 'admin' : null;

  useEffect(() => sessionStorage.setItem('nb_scan_zone', zone), [zone]);
  useEffect(() => {
    if (user && !org) api('/org/me').then(setOrgs).catch(() => setOrgs([]));
  }, [user, org]);
  useEffect(() => {
    if (mode === 'admin') api('/scanner/zones', { headers: { 'x-admin-key': key } }).then(setZones).catch(() => {});
  }, [mode, key]);
  const loadInfo = useCallback(() => {
    if (mode !== 'org') return;
    api(`/org/${org}/scan/info${eventSlug ? `?event=${encodeURIComponent(eventSlug)}` : ''}`)
      .then((x) => {
        setInfo(x);
        if (x.zones?.length) setZones(x.zones);
        if (!eventSlug && x.event) setEventSlug(x.event.slug);
      })
      .catch((e) => setResult({ ok: false, message: e.message }));
  }, [mode, org, eventSlug]);
  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const scan = async (p) => {
    if (busy.current || !p) return;
    busy.current = true;
    try {
      const r =
        mode === 'org'
          ? await api(`/org/${org}/scan`, { method: 'POST', body: { payload: p, gate, zone, eventSlug } })
          : await api('/scan', { method: 'POST', body: { payload: p, gate, zone }, headers: { 'x-admin-key': key } });
      setResult(r);
    } catch (e) {
      setResult({ ok: false, ...(e.data || {}), message: e.data?.message || e.message });
    } finally {
      setTimeout(() => (busy.current = false), 1500);
      if (navigator.vibrate) navigator.vibrate(120);
      if (mode === 'org') loadInfo();
    }
  };

  useEffect(() => {
    if (!cam) return undefined;
    let stream;
    let raf;
    let alive = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (!('BarcodeDetector' in window)) {
          setResult({ ok: false, message: 'Browserul nu poate citi QR din cameră — folosește câmpul manual sau un scanner hardware.' });
          return;
        }
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const loop = async () => {
          if (!alive) return;
          const codes = await det.detect(videoRef.current).catch(() => []);
          // NB1 = QR dinamic din aplicație, NBP = bilet tipărit la casă
          if (/^NB[1P]:/.test(codes[0]?.rawValue || '')) scan(codes[0].rawValue);
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        setResult({ ok: false, message: 'Nu am acces la cameră.' });
      }
    })();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = info?.stats;
  return (
    <div className="scanner">
      <header className="scanner-head">
        <Link to={mode === 'org' ? `/organizator?org=${org}` : '/admin'} className="icon-btn" aria-label="Înapoi">
          <ArrowLeft size={18} />
        </Link>
        <strong className="with-icon">
          <ScanLine size={18} /> {mode === 'org' ? info?.tenant?.name || 'Check-in' : 'Scanner NIBIRU'}
        </strong>
        {mode === 'org' && info?.events?.length > 0 && (
          <select
            value={eventSlug}
            onChange={(e) => {
              setEventSlug(e.target.value);
              setParams({ org, event: e.target.value });
              setResult(null);
            }}
            aria-label="Evenimentul"
          >
            {info.events.map((e) => (
              <option key={e.slug} value={e.slug}>
                {e.title}
              </option>
            ))}
          </select>
        )}
        {mode && (
          <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Zona" className="scanner-zone">
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                Zona: {z.name}
              </option>
            ))}
          </select>
        )}
        {mode === 'admin' && (
          <select value={gate} onChange={(e) => setGate(e.target.value)} aria-label="Poarta">
            {['Intrare principală', 'Intrare Arena', 'Intrare Berărie', 'VIP'].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
      </header>

      {!mode ? (
        <div className="scanner-login">
          {ready && user && orgs?.length > 0 && (
            <div className="scanner-orgs">
              <span className="field-label">Check-in pentru organizatorul tău</span>
              {orgs.map((o) => (
                <button key={o.slug} type="button" className="btn btn-primary btn-block" onClick={() => setParams({ org: o.slug })}>
                  {o.name} <span className="dim small">· {o.roleName}</span>
                </button>
              ))}
            </div>
          )}
          {ready && !user && (
            <Link to="/auth?next=/scanner" className="btn btn-glass btn-block">
              Intră cu contul de organizator / control acces
            </Link>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const k = new FormData(e.currentTarget).get('k');
              sessionStorage.setItem('nb_admin', k);
              setKey(k);
            }}
          >
            <label className="field">
              <span className="field-label">Cheie personal platformă (demo: nibiru-admin)</span>
              <input name="k" type="password" />
            </label>
            <button className="btn btn-ghost btn-block">Intră cu cheia</button>
          </form>
          {ready && !user && <DemoAccounts roles={['scanner', 'owner']} title="Conturi de test pentru poartă" />}
          <DemoAdminKey
            onUse={(k) => {
              sessionStorage.setItem('nb_admin', k);
              setKey(k);
            }}
          />
        </div>
      ) : (
        <>
          {mode === 'org' && stats && (
            <div className="scan-stats">
              <span className="with-icon">
                <Users size={16} />
                <b>{stats.checkedIn}</b> / {stats.tickets} au intrat
              </span>
              <span className="scan-meter" aria-hidden="true">
                <i style={{ width: `${stats.tickets ? Math.round((stats.checkedIn / stats.tickets) * 100) : 0}%` }} />
              </span>
              {stats.denied > 0 && <span className="dim small">{stats.denied} refuzuri azi</span>}
            </div>
          )}
          <div className={`scan-result ${result ? (result.ok ? 'is-ok' : 'is-bad') : ''}`}>
            {result ? (
              <>
                {result.ok ? <CheckCircle2 size={64} /> : <XCircle size={64} />}
                <strong>{result.message}</strong>
                {result.accreditation && (
                  <span className="scan-acc" style={{ '--acc': result.accreditation.color }}>
                    <b>{result.accreditation.category}</b>
                    <span>
                      {result.accreditation.name}
                      {result.accreditation.organization ? ` · ${result.accreditation.organization}` : ''}
                    </span>
                    <small>Zone: {result.accreditation.zones.join(', ')}</small>
                  </span>
                )}
                {result.ticket && (
                  <span>
                    {result.ticket.title} · {result.ticket.tierName} · {result.ticket.ownerName}
                  </span>
                )}
                {result.ticket?.companion && (
                  <span className="scan-note">
                    Însoțitor: intră doar împreună cu titularul {result.ticket.companion.holder} (bilet {result.ticket.companion.code}).
                  </span>
                )}
                {result.ticket?.hasCompanion && <span className="scan-note">Titular cu însoțitor gratuit: verifică certificatul de încadrare în grad de handicap.</span>}
              </>
            ) : (
              <>
                <ScanLine size={64} />
                <strong>{mode === 'org' && info?.event ? info.event.title : 'Gata de scanare'}</strong>
              </>
            )}
          </div>
          <div className="scanner-body">
            {cam && <video ref={videoRef} className="scanner-video" muted playsInline />}
            <button className="btn btn-glass btn-block" onClick={() => setCam((c) => !c)}>
              <Camera size={18} /> {cam ? 'Oprește camera' : 'Pornește camera'}
            </button>
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                scan(payload.trim());
                setPayload('');
              }}
            >
              <input value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="NB1:… / NBP:… (scanner hardware / manual)" aria-label="Cod scanat" />
              <button className="btn btn-primary">Validează</button>
            </form>
            {mode === 'org' && info?.recent?.length > 0 && (
              <ul className="scan-recent">
                {info.recent.map((s, i) => (
                  <li key={i} className={s.ok ? 'ok-text' : 'bad-text'}>
                    {new Date(s.at).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })} · {s.name || '—'} · {s.ok ? 'intrat' : s.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
