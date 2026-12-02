import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Navigation, Radio, UserPlus, Zap, MapPin, Bluetooth, Copy, StopCircle, X } from 'lucide-react';

const FLARE_SECONDS = 30;
import { api, useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Loader, Field, Chip } from '../../components/ui.jsx';

const toRad = (d) => (d * Math.PI) / 180;
function distance(a, b) {
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function Finder({ friend, me, heading, onFlare, demo }) {
  const target = friend.location;
  const d = me && target ? distance(me, target) : null;
  const b = me && target ? bearing(me, target) : 0;
  const rot = b - (heading ?? 0);
  const prev = useRef(d);
  const trend = d != null && prev.current != null ? (d < prev.current - 1 ? 'Te apropii' : d > prev.current + 1 ? 'Te îndepărtezi' : 'Pe direcție') : '';
  useEffect(() => {
    if (d != null && d < 15 && navigator.vibrate) navigator.vibrate([80, 60, 80]);
    prev.current = d;
  }, [d]);
  return (
    <div className="finder">
      <div className="finder-dial">
        <div className="finder-arrow" style={{ transform: `rotate(${rot}deg)` }}>
          <Navigation size={64} />
        </div>
      </div>
      <strong className="finder-dist">{d == null ? '—' : d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`}</strong>
      <span className="muted">
        {friend.name} {trend && `· ${trend}`}
      </span>
      {heading == null && <span className="dim small">Busola nu e disponibilă — săgeata arată spre nord ca referință.</span>}
      {demo && <span className="tag">Mod demo: prietenul e simulat lângă tine</span>}
      <button className="btn btn-primary" onClick={onFlare}>
        <Zap size={18} /> Trimite flare
      </button>
    </div>
  );
}

export default function Friends() {
  const { user } = useAuth();
  const { data, reload } = useApi(user ? '/friends' : null);
  const [code, setCode] = useState('');
  const [me, setMe] = useState(null);
  const [heading, setHeading] = useState(null);
  const [selected, setSelected] = useState(null);
  const [flare, setFlare] = useState(null);
  const [msg, setMsg] = useState(null);
  const [demo, setDemo] = useState(false);
  const [minutes, setMinutes] = useState(60);
  const watch = useRef(null);
  const flareTimer = useRef(null);

  // Flare: clipește până îl oprești tu (buton / tap oriunde) sau se oprește singur după 30 s.
  // Overlay-ul este întotdeauna scos complet din pagină, deci ecranul nu rămâne blocat pe culoare.
  const startFlare = useCallback((color) => {
    clearTimeout(flareTimer.current);
    setFlare(color);
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    flareTimer.current = setTimeout(() => setFlare(null), FLARE_SECONDS * 1000);
  }, []);
  const stopFlare = useCallback(() => {
    clearTimeout(flareTimer.current);
    setFlare(null);
  }, []);
  useEffect(() => () => clearTimeout(flareTimer.current), []);

  // poll pentru locațiile prietenilor + flare-uri primite
  useEffect(() => {
    if (!user) return undefined;
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [user, reload]);
  useEffect(() => {
    if (data?.flares?.length) {
      api('/friends/flares/seen', { method: 'POST' }).catch(() => {});
      startFlare(data.flares[0].color);
    }
  }, [data, startFlare]);
  useEffect(() => () => watch.current != null && navigator.geolocation.clearWatch(watch.current), []);

  const startSharing = () => {
    setMsg(null);
    if (!navigator.geolocation) return setMsg('Browserul nu oferă localizare.');
    watch.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        setMe(loc);
        await api('/friends/location', { method: 'PUT', body: { ...loc, shareMinutes: minutes } }).catch(() => {});
        reload();
      },
      () => setMsg('Nu am primit permisiunea de localizare.'),
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    // busola (iOS cere permisiune explicită)
    const onOrient = (e) => setHeading(e.webkitCompassHeading ?? (e.alpha != null ? 360 - e.alpha : null));
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then((s) => s === 'granted' && window.addEventListener('deviceorientation', onOrient));
    } else window.addEventListener('deviceorientation', onOrient);
  };
  const stopSharing = async () => {
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    await api('/friends/location', { method: 'DELETE' });
    reload();
  };

  if (!user)
    return (
      <div className="page container">
        <div className="empty-state" style={{ marginTop: 100 }}>
          <h1 className="h3">Găsește-ți prietenul în mulțime</h1>
          <Link to="/auth?next=/prieteni" className="btn btn-primary">
            Intră în cont
          </Link>
        </div>
      </div>
    );
  if (!data) return <Loader />;

  const demoFriend = { id: 'demo', name: 'Prieten demo', status: 'accepted', location: me ? { lat: me.lat + 0.0004, lng: me.lng + 0.0003 } : { lat: 43.9515, lng: 28.6385 } };
  const sel = demo ? demoFriend : data.friends.find((f) => f.id === selected);
  const myPos = me || (demo ? { lat: 43.951, lng: 28.638 } : null);

  return (
    <div className="page">
      {flare && (
        <div className="flare-overlay" style={{ '--flare': flare }} onClick={stopFlare} role="dialog" aria-label="Flare activ">
          <div className="flare-flash" aria-hidden="true" />
          <button className="btn btn-light btn-lg flare-stop" onClick={stopFlare} autoFocus>
            <X size={20} /> Oprește flare-ul
          </button>
          <span className="flare-hint">Ține telefonul ridicat deasupra mulțimii · se oprește singur în {FLARE_SECONDS} s · atinge oriunde ca să oprești</span>
        </div>
      )}
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Găsește-ți prietenul</span>
          <h1 className="display-lg">
            Pierdut în mulțime? <span className="grad-text">Nu mai.</span>
          </h1>
          <p className="lead">Partajezi locația doar cu prietenii acceptați, doar cât alegi tu. Săgeata te duce spre ei, iar „flare” face ambele ecrane să clipească la fel ca să vă vedeți în mulțime.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container friends-layout">
          <div>
            {sel ? <Finder friend={sel} me={myPos} heading={heading} demo={demo} onFlare={async () => {
              if (demo) return startFlare('#d7ff3a');
              const r = await api(`/friends/${sel.id}/flare`, { method: 'POST' });
              startFlare(r.color);
            }} /> : (
              <div className="finder is-empty">
                <Radio size={40} />
                <p className="muted">Alege un prieten care îți partajează locația.</p>
                <button className="btn btn-glass btn-sm" onClick={() => setDemo(true)}>
                  Încearcă demo
                </button>
              </div>
            )}
            <div className="notice" style={{ marginTop: 16 }}>
              <Bluetooth size={18} />
              <p className="small">
                În aplicația nativă, la ultimii metri folosim Bluetooth / UWB (ca la Find My) pentru direcție precisă chiar și fără semnal. În browser, Bluetooth-ul nu poate scana dispozitive din jur,
                așa că aici folosim GPS + busolă.
              </p>
            </div>
          </div>

          <div className="friends-side">
            <div className="glass-card">
              <h3 className="h4">Locația mea</h3>
              {data.sharingUntil ? (
                <>
                  <p className="ok-line">
                    <MapPin size={16} /> Partajată cu prietenii până la {new Date(data.sharingUntil).toLocaleTimeString('ro-RO')}
                  </p>
                  <button className="btn btn-ghost btn-sm" onClick={stopSharing}>
                    <StopCircle size={15} /> Oprește acum
                  </button>
                </>
              ) : (
                <>
                  <div className="chips-scroll">
                    {[30, 60, 180, 720].map((m) => (
                      <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>
                        {m < 60 ? `${m} min` : `${m / 60}h`}
                      </Chip>
                    ))}
                  </div>
                  <button className="btn btn-primary btn-block" onClick={startSharing}>
                    Partajează locația
                  </button>
                </>
              )}
              {msg && <p className="form-error small">{msg}</p>}
            </div>
            <div className="glass-card">
              <h3 className="h4">Prieteni</h3>
              <div className="row-between">
                <span className="dim small">Codul tău</span>
                <button className="tag with-icon" onClick={() => navigator.clipboard?.writeText(data.code)}>
                  <b>{data.code}</b> <Copy size={12} />
                </button>
              </div>
              {data.friends.map((f) => (
                <div key={f.id} className="member-row">
                  <span className="avatar sm">{f.name[0]}</span>
                  <span>{f.name}</span>
                  {f.incoming ? (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={async () => {
                        await api(`/friends/${f.id}/accept`, { method: 'POST' });
                        reload();
                      }}
                    >
                      Acceptă
                    </button>
                  ) : f.status === 'pending' ? (
                    <span className="tag">În așteptare</span>
                  ) : f.sharing ? (
                    <button className="btn btn-glass btn-sm" onClick={() => { setDemo(false); setSelected(f.id); }}>
                      Găsește
                    </button>
                  ) : (
                    <span className="tag">Nu partajează</span>
                  )}
                </div>
              ))}
              <form
                className="inline-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setMsg(null);
                  try {
                    await api('/friends/add', { method: 'POST', body: { code } });
                    setCode('');
                    reload();
                  } catch (err) {
                    setMsg(err.message);
                  }
                }}
              >
                <Field label="Adaugă după cod">
                  <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" maxLength={6} />
                </Field>
                <button className="btn btn-glass" disabled={code.length < 6}>
                  <UserPlus size={16} />
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
