import { Link } from 'react-router-dom';
import {
  Dices, Repeat, ListOrdered, QrCode, Wallet, Package, UtensilsCrossed, ShoppingBag, Bot, Users, HeartHandshake,
  Radar, Megaphone, Globe, Vote, Images, MapPinned, CircleHelp, ScanLine, LayoutDashboard, Navigation, ArrowUpRight,
} from 'lucide-react';

const GROUPS = [
  {
    title: 'Bilete corecte',
    items: [
      [Dices, 'Presale cu tragere la sorți', 'Înscriere, loterie, valuri de 1.000, 15 minute să cumperi.', '/presale'],
      [QrCode, 'QR dinamic', 'Codul se schimbă la 15 secunde și apare cu 48h înainte. Capturile de ecran nu mai valorează nimic.', '/profil'],
      [Repeat, 'Revânzare oficială', 'Plafon: valoarea nominală + 10%. Biletul vechi se anulează, se emite unul nou.', '/revanzare'],
      [ListOrdered, 'Listă de așteptare', 'La sold-out, următorul din listă cumpără automat când cineva revinde.', '/revanzare'],
    ],
  },
  {
    title: 'Totul într-un singur coș',
    items: [
      [Package, 'Pachete Journey', 'Bilet + tren / autocar / avion + cazare, din 9 orașe.', '/pachete'],
      [UtensilsCrossed, 'Experiențe exclusive', 'Sky Restaurant la 45 m, Chef’s Table, backstage tour.', '/experiente'],
      [ShoppingBag, 'Parcare, shuttle, merch, pass', 'Precomenzi fără cozi, în același checkout.', '/extra'],
      [Wallet, 'Cashless fără bătăi de cap', 'Ce rămâne pe brățară îți revine automat, fără comision NIBIRU. Prag minim: doar taxa procesatorului.', '/wallet'],
    ],
  },
  {
    title: 'Inteligență',
    items: [
      [Bot, 'Asistent AI & Festival Copilot', '„Ce e azi în Craiova?” → „Ia-mi 2 bilete” → confirmi din telefon.', '/asistent'],
      [Users, 'Squad Mode', 'Preferințe private, plan optim pentru toată gașca, fiecare plătește partea lui.', '/squad'],
    ],
  },
  {
    title: 'Comunitate',
    items: [
      [HeartHandshake, 'Social Discovery', 'Găsește oameni cu aceleași gusturi și planuri. Totul opt-in.', '/comunitate'],
      [Radar, 'Găsește-ți prietenul', 'Locație partajată temporar, busolă și „flare” în mulțime.', '/prieteni'],
      [Images, 'Memory Capsule', 'Povestea ta de festival, gata de share.', '/amintiri'],
      [Vote, 'Bring the Artist', 'Votezi ce artiști vrei în orașul tău. Organizatorii văd cererea reală.', '/bring-the-artist'],
      [Megaphone, 'Fan Ambassador Network', 'Link personal, 5% comision din biletele vândute.', '/ambasador'],
    ],
  },
  {
    title: 'Pentru organizatori',
    items: [
      [Globe, 'White label', 'Magazin propriu pe subdomeniu: galaxia.nibiru.ro.', '/?tenant=galaxia'],
      [LayoutDashboard, 'Panou organizator', 'Drop-uri, cerere, participanți, cashless.', '/admin'],
      [ScanLine, 'Scanner la intrare', 'Validează QR-ul dinamic și transformă biletul în pass viu.', '/scanner'],
    ],
  },
  {
    title: 'Info',
    items: [
      [MapPinned, 'Hartă interactivă', 'Scene, mâncare, prim-ajutor.', '/harta'],
      [Navigation, 'Cum ajungi', 'Tren, autocar, avion, mașină.', '/cum-ajungi'],
      [CircleHelp, 'Trebuie să știi', 'Întrebări frecvente.', '/intrebari-frecvente'],
    ],
  },
];

export default function Hub() {
  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container">
          <span className="eyebrow">Platforma NIBIRU</span>
          <h1 className="display-lg">
            Mai mult decât <span className="grad-text">un bilet.</span>
          </h1>
          <p className="lead">Tot ce face vara mai simplă: de la presale corect și revânzare la preț corect, la pachete complete, asistent AI și găsit prietenii în mulțime.</p>
        </div>
      </section>
      <section className="section-tight">
        <div className="container hub">
          {GROUPS.map((g) => (
            <div key={g.title} className="hub-group">
              <h2 className="h4 dim upper">{g.title}</h2>
              <div className="hub-grid">
                {g.items.map(([Icon, t, d, to]) => (
                  <Link key={t} to={to} className="hub-card">
                    <span className="cat-icon">
                      <Icon size={22} />
                    </span>
                    <span>
                      <strong>{t}</strong>
                      <span className="muted small">{d}</span>
                    </span>
                    <ArrowUpRight size={18} className="hub-arrow" />
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
