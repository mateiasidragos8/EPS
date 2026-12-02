// Extra-uri în același coș: parcare, transport, merch precomandat, top-up cashless, pass anual,
// pachete „Journey” (bilet + transport + cazare) și experiențe exclusive (ex. Sky Restaurant).

export const ADDONS = [
  { id: 'parking-day', group: 'parcare', name: 'Parcare NIBIRU — 1 zi', price: 40, needsDate: true, desc: 'Loc garantat în parcarea oficială, acces direct din DN39.' },
  { id: 'parking-season', group: 'parcare', name: 'Parcare — abonament sezon', price: 390, desc: 'Intrări nelimitate în parcarea oficială, 24 iun – 5 sep.' },
  { id: 'shuttle-coast', group: 'transport', name: 'Shuttle litoral (dus-întors)', price: 25, needsDate: true, desc: 'Mamaia · Constanța · Eforie → NIBIRU, curse la 20 de minute.' },
  { id: 'shuttle-night', group: 'transport', name: 'Night Shuttle după festival', price: 35, needsDate: true, desc: 'Curse 00:00 – 05:00 către stațiunile din jur.' },
  { id: 'merch-tee', group: 'merch', name: 'Tricou NIBIRU 2027', price: 129, sizes: ['S', 'M', 'L', 'XL'], desc: 'Precomandă, îl ridici fără coadă de la Merch Point.' },
  { id: 'merch-hoodie', group: 'merch', name: 'Hanorac NIBIRU Night', price: 249, sizes: ['S', 'M', 'L', 'XL'], desc: 'Ediție limitată, ridicare de la Merch Point.' },
  { id: 'merch-bottle', group: 'merch', name: 'Sticlă reutilizabilă', price: 59, desc: 'Refill gratuit cu apă la stațiile de pe Promenadă.' },
  { id: 'annual-pass', group: 'pass', name: 'NIBIRU Annual Pass', price: 499, desc: 'Acces pe Promenadă tot sezonul, early access la toate drop-urile, -10% la festivaluri.' },
  { id: 'wallet-topup', group: 'cashless', name: 'Credit cashless (brățară)', price: null, desc: 'Încarci acum, plătești cu brățara. Ce rămâne îți revine automat după festival, fără comision NIBIRU (prag minim: taxa procesatorului, vezi Regulamentul).' },
];

export const PACKAGE_ORIGINS = [
  { id: 'bucuresti', name: 'București', transport: { train: 120, bus: 90, car: 0 }, hours: { train: 3.5, bus: 3.5, car: 3 } },
  { id: 'cluj', name: 'Cluj-Napoca', transport: { train: 260, bus: 220, plane: 520 }, hours: { train: 12, bus: 11, plane: 3 } },
  { id: 'iasi', name: 'Iași', transport: { train: 220, bus: 180 }, hours: { train: 9, bus: 8 } },
  { id: 'timisoara', name: 'Timișoara', transport: { train: 280, bus: 240, plane: 560 }, hours: { train: 13, bus: 12, plane: 3 } },
  { id: 'craiova', name: 'Craiova', transport: { train: 200, bus: 160 }, hours: { train: 7, bus: 6 } },
  { id: 'brasov', name: 'Brașov', transport: { train: 180, bus: 150 }, hours: { train: 6, bus: 5.5 } },
  { id: 'chisinau', name: 'Chișinău', transport: { bus: 210 }, hours: { bus: 9 } },
  { id: 'budapesta', name: 'Budapesta', transport: { plane: 690, bus: 380 }, hours: { plane: 4, bus: 14 } },
  { id: 'sofia', name: 'Sofia', transport: { bus: 260 }, hours: { bus: 7 } },
];

export const TRANSPORT_LABELS = { train: 'Tren + transfer', bus: 'Autocar', car: 'Mașina proprie + parcare', plane: 'Avion + transfer' };

// preț / persoană / noapte
export const ACCOMMODATIONS = [
  { id: 'camping', name: 'Glamping NIBIRU', perNight: 95, roomSize: 2, desc: 'Cort amenajat, dușuri și securitate 24/7, la 5 minute de intrare.' },
  { id: 'hostel', name: 'Hostel Costinești', perNight: 120, roomSize: 1, desc: 'Pat în cameră comună, perfect pentru solo travelers.' },
  { id: 'hotel3', name: 'Hotel 3★ Costinești', perNight: 210, roomSize: 2, desc: 'Cameră dublă, mic dejun inclus.' },
  { id: 'hotel4', name: 'Hotel 4★ Olimp / Neptun', perNight: 340, roomSize: 2, desc: 'Cameră dublă, piscină, shuttle inclus.' },
  { id: 'apartment', name: 'Apartament (4–6 pers.)', perNight: 140, roomSize: 6, desc: 'Apartament întreg, prețul scade cu cât sunteți mai mulți.' },
];

export const PACKAGE_DISCOUNT = 0.05;
export const PACKAGE_CAPACITY = 200; // locuri / festival / oraș / tip transport

export const EXPERIENCES = [
  {
    id: 'sky-restaurant',
    title: 'Sky Restaurant NIBIRU',
    tagline: 'Cină în 5 feluri la 45 de metri deasupra Promenadei',
    price: 690,
    capacity: 22,
    slots: ['18:30', '20:30', '22:30'],
    duration: '75 min',
    events: null, // disponibil în toate zilele sezonului
    palette: ['#ffd3a5', '#fd6585', '#3a1c71'],
    includes: ['Meniu degustare de chef', 'Pairing de vinuri românești', 'Priveliște 360° peste festival și mare'],
  },
  {
    id: 'chefs-table',
    title: "Chef's Table la apus",
    tagline: '12 locuri, un meniu care nu se repetă',
    price: 890,
    capacity: 12,
    slots: ['20:00'],
    duration: '2h',
    events: null,
    palette: ['#f9d423', '#e65c00', '#3b0a45'],
    includes: ['Meniu de 9 momente', 'Bucătarul îți explică fiecare preparat', 'Acces lounge VIP după cină'],
  },
  {
    id: 'backstage-galaxia',
    title: 'Backstage Tour — Galaxia',
    tagline: 'Vezi scena principală prin ochii echipei tehnice',
    price: 249,
    capacity: 15,
    slots: ['15:00', '16:00'],
    duration: '45 min',
    events: ['galaxia-2027'],
    tenant: 'galaxia',
    palette: ['#ff4fd8', '#7b5cff', '#21d4fd'],
    includes: ['Tur ghidat al scenei și al regiei', 'Fotografie pe scenă', 'Acces prioritar la intrare'],
  },
  {
    id: 'sunrise-yoga',
    title: 'Sunrise Yoga pe plajă',
    tagline: 'După noaptea de techno, răsăritul',
    price: 89,
    capacity: 40,
    slots: ['06:00'],
    duration: '60 min',
    events: ['nebulax-2027'],
    palette: ['#00f5d4', '#00bbf9', '#3a0ca3'],
    includes: ['Instructor + saltea', 'Smoothie bowl', 'Playlist ambient de la DJ-ii festivalului'],
  },
  {
    id: 'kpop-meet',
    title: 'K-Pop Fan Lounge',
    tagline: 'Zonă dedicată cu vedere la scenă, merch exclusiv',
    price: 349,
    capacity: 60,
    slots: ['17:00'],
    duration: 'toată seara',
    events: ['kpop-days-2027'],
    tenant: 'kpop',
    palette: ['#ff70a6', '#ffd670', '#7c3aed'],
    includes: ['Platformă cu vedere la scenă', 'Lightstick oficial', 'Bar & toalete dedicate'],
  },
];
