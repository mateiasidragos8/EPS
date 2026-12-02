import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Download, Share2, ImagePlus, Music, ChevronLeft, ChevronRight, Award } from 'lucide-react';
import { useApi } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Poster from '../../components/Poster.jsx';
import { Loader, ErrorState } from '../../components/ui.jsx';
import { num } from '../../lib/format.js';

/** Desenează cardul de share (1080×1920, format story) direct în browser — pozele nu pleacă de pe telefon. */
async function renderCard(m, photos) {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext('2d');
  const [a, b, d] = m.palette;
  const grd = g.createLinearGradient(0, 0, 1080, 1920);
  grd.addColorStop(0, '#0b0717');
  grd.addColorStop(0.45, d);
  grd.addColorStop(1, b);
  g.fillStyle = grd;
  g.fillRect(0, 0, 1080, 1920);
  const pl = g.createRadialGradient(760, 420, 40, 760, 420, 330);
  pl.addColorStop(0, '#ffffff');
  pl.addColorStop(0.2, a);
  pl.addColorStop(0.7, b);
  pl.addColorStop(1, d);
  g.fillStyle = pl;
  g.beginPath();
  g.arc(760, 420, 300, 0, Math.PI * 2);
  g.fill();
  if (photos.length) {
    const size = 300;
    for (let i = 0; i < Math.min(photos.length, 3); i++) {
      const img = await new Promise((res) => {
        const im = new Image();
        im.onload = () => res(im);
        im.src = photos[i];
      });
      const x = 90 + i * 320;
      const y = 1180;
      g.save();
      g.translate(x + size / 2, y + size / 2);
      g.rotate((i - 1) * 0.06);
      g.fillStyle = '#fff';
      g.fillRect(-size / 2 - 12, -size / 2 - 12, size + 24, size + 60);
      const s = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, -size / 2, -size / 2, size, size);
      g.restore();
    }
  }
  g.fillStyle = '#fff';
  g.font = '800 64px Unbounded, sans-serif';
  g.fillText(`${m.short.toUpperCase()} ${m.edition}`, 90, 860);
  g.font = '600 44px Manrope, sans-serif';
  g.fillText(`Povestea lui ${m.name}`, 90, 930);
  const stats = [
    [m.stats.days, m.stats.days === 1 ? 'zi de neuitat' : 'zile de neuitat'],
    [m.stats.artists, 'artiști trăiți live'],
    [m.stats.stages, 'scene explorate'],
  ];
  stats.forEach(([n, l], i) => {
    const x = 90 + i * 330;
    g.font = '800 96px Unbounded, sans-serif';
    g.fillText(String(n), x, 1060);
    g.font = '600 34px Manrope, sans-serif';
    g.fillText(l, x, 1110);
  });
  g.font = '600 36px Manrope, sans-serif';
  g.fillStyle = 'rgba(255,255,255,.85)';
  g.fillText(`Top: ${m.artists.slice(0, 3).join(' · ')}`, 90, photos.length ? 1620 : 1260);
  g.font = '800 40px Unbounded, sans-serif';
  g.fillStyle = '#d7ff3a';
  g.fillText('NIBIRU', 90, 1820);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

function Capsule({ slug, demo }) {
  const { data: m, loading, error } = useApi(`/memories/${slug}${demo ? '?demo=1' : ''}`);
  const [slide, setSlide] = useState(0);
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef();
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p)), [photos]);

  if (loading) return <Loader />;
  if (error)
    return (
      <ErrorState error={error}>
        <Link to={`/amintiri/${slug}?demo=1`} className="btn btn-primary">
          Vezi capsula demo
        </Link>
      </ErrorState>
    );

  const slides = [
    <div key="0" className="story-slide">
      <span className="eyebrow">{m.short} {m.edition}</span>
      <h2 className="display-md">Povestea ta de festival, {m.name}.</h2>
      {m.demo && <span className="tag">Demo pe baza ediției 2026</span>}
    </div>,
    <div key="1" className="story-slide">
      <strong className="story-big">{m.stats.days}</strong>
      <span className="h3">{m.stats.days === 1 ? 'zi' : 'zile'} de neuitat</span>
      <span className="muted">~{num(m.stats.steps)} pași pe Promenadă și în Arena</span>
    </div>,
    <div key="2" className="story-slide">
      <strong className="story-big">{m.stats.artists}</strong>
      <span className="h3">artiști trăiți live</span>
      <span className="muted">pe {m.stats.stages} scene diferite</span>
    </div>,
    <div key="3" className="story-slide">
      <span className="eyebrow">Momentele tale</span>
      <ul className="moments">
        {m.moments.map((x) => (
          <li key={`${x.day}${x.time}`}>
            <b>{x.time}</b> {x.artist} <span className="dim">· {x.stage}</span>
          </li>
        ))}
      </ul>
    </div>,
    <div key="4" className="story-slide">
      <span className="eyebrow">
        <Music size={14} /> Playlistul tău de festival
      </span>
      <ul className="moments">
        {m.playlist.map((p) => (
          <li key={p.artist}>
            <a href={p.spotify} target="_blank" rel="noreferrer">
              {p.artist}
            </a>
          </li>
        ))}
      </ul>
      {m.badges.length > 0 && (
        <div className="badges">
          {m.badges.map((b) => (
            <span key={b.id} className="badge-chip">
              <Award size={13} /> {b.label}
            </span>
          ))}
        </div>
      )}
    </div>,
  ];

  const share = async (download) => {
    setBusy(true);
    try {
      const blob = await renderCard(m, photos);
      const file = new File([blob], `nibiru-${m.short}-${m.edition}.png`, { type: 'image/png' });
      if (!download && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `${m.festival} — povestea mea` });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
      }
    } catch {
      /* anulat */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="capsule">
      <div className="story" style={{ '--c1': m.palette[0], '--c2': m.palette[1], '--c3': m.palette[2] }}>
        <Poster palette={m.palette} seed={`${slug}-${slide}`} className="story-bg" />
        <div className="story-bars">
          {slides.map((_, i) => (
            <i key={i} className={i <= slide ? 'is-on' : ''} />
          ))}
        </div>
        {slides[slide]}
        <button className="story-nav is-prev" onClick={() => setSlide((s) => Math.max(0, s - 1))} aria-label="Înapoi">
          <ChevronLeft />
        </button>
        <button className="story-nav is-next" onClick={() => setSlide((s) => Math.min(slides.length - 1, s + 1))} aria-label="Înainte">
          <ChevronRight />
        </button>
      </div>
      <div className="capsule-side">
        <h2 className="h3">Distribuie-ți povestea</h2>
        <p className="muted">Generăm un card în format story (1080×1920), gata de Instagram sau TikTok. Adaugă până la 3 poze — rămân pe telefonul tău, nu le încărcăm nicăieri.</p>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => setPhotos([...e.target.files].slice(0, 3).map((f) => URL.createObjectURL(f)))} />
        <button className="btn btn-glass" onClick={() => fileRef.current.click()}>
          <ImagePlus size={18} /> {photos.length ? `${photos.length} poze alese` : 'Adaugă pozele tale'}
        </button>
        {photos.length > 0 && (
          <div className="photo-strip">
            {photos.map((p) => (
              <img key={p} src={p} alt="" />
            ))}
          </div>
        )}
        <div className="btn-row">
          <button className="btn btn-primary" onClick={() => share(false)} disabled={busy}>
            <Share2 size={18} /> Distribuie
          </button>
          <button className="btn btn-ghost" onClick={() => share(true)} disabled={busy}>
            <Download size={18} /> Descarcă
          </button>
        </div>
        <p className="dim small">Capsula se generează automat din scanările biletului și programul tău — fără costuri de AI per utilizator.</p>
      </div>
    </div>
  );
}

export default function Memories() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const { user, ready } = useAuth();
  const list = useApi(user ? '/memories' : null);

  if (!ready) return <Loader />;
  if (!user)
    return (
      <div className="page container">
        <div className="empty-state" style={{ marginTop: 100 }}>
          <h1 className="h3">Memory Capsule</h1>
          <Link to="/auth?next=/amintiri" className="btn btn-primary">
            Intră în cont
          </Link>
        </div>
      </div>
    );

  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Memory Capsule</span>
          <h1 className="display-lg">
            Vara ta, <span className="grad-text">într-o poveste.</span>
          </h1>
          <p className="lead">După festival îți generăm automat povestea: zilele, artiștii, scenele, playlistul și pozele tale preferate — un colecționabil digital, gata de share.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container">
          {slug ? (
            <Capsule slug={slug} demo={params.get('demo') === '1'} />
          ) : (
            <div className="memory-grid">
              {list.data?.map((f) => (
                <Link key={f.slug} to={`/amintiri/${f.slug}${f.attended ? '' : '?demo=1'}`} className="memory-card">
                  <Poster palette={f.palette} seed={f.slug} />
                  <div>
                    <strong>{f.title}</strong>
                    <span className="dim small">{f.attended ? 'Capsula ta e gata' : 'Vezi capsula demo (ediția 2026)'}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
