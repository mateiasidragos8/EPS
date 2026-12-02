// Asistent AI + Festival Copilot.
// Cu credențiale Anthropic: Claude (Messages API, buclă de unelte pe server).
// Fără credențiale: mod offline pe reguli (zero costuri), cu aceleași unelte.
// Asistentul NU poate plăti singur: pregătește o „intenție de cumpărare”, iar utilizatorul o confirmă din telefon.
import { Router } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { store } from '../lib/store.js';
import { fail, str, uid, normalize } from '../lib/http.js';
import { readUser, requireUser } from '../lib/auth.js';
import { priceCart } from '../lib/pricing.js';
import { createPaidOrder, customerFromUser } from '../lib/orders.js';
import { PACKAGE_ORIGINS, TRANSPORT_LABELS } from '../data/extras.js';
import { demoTimetable, CITIES } from '../data/platform.js';
import { resolveTenant } from '../lib/tenants.js';

// „Ce e lângă mine?”: browserul trimite o locație aproximativă (2 zecimale, ~1 km), o legăm de cel mai apropiat oraș.
// Locația nu se salvează nicăieri; e folosită doar pentru mesajul curent.
const CITY_COORDS = {
  București: [44.43, 26.1],
  'Cluj-Napoca': [46.77, 23.6],
  Iași: [47.16, 27.59],
  Timișoara: [45.75, 21.23],
  Craiova: [44.32, 23.8],
  Constanța: [44.18, 28.63],
  Brașov: [45.66, 25.61],
  Costinești: [43.95, 28.64],
};
const NEAR_RE = /\b(langa mine|aproape de mine|in zona mea|in apropiere|pe aici|prin zona|near me|nearby)\b/;
function nearestCity(near) {
  const lat = Number(near?.lat);
  const lng = Number(near?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  let best = null;
  for (const [city, [a, b]] of Object.entries(CITY_COORDS)) {
    // distanță aproximativă în km (suficientă pentru „cel mai apropiat oraș”)
    const km = Math.hypot((lat - a) * 111, (lng - b) * 111 * Math.cos((a * Math.PI) / 180));
    if (!best || km < best.km) best = { city, km };
  }
  return best && best.km < 150 ? best.city : null;
}

const MODEL = 'claude-opus-5-5';
const MAX_TURNS = 30;
const CONV_TTL = 2 * 3600_000;

const POIS = [
  ['NIBIRU Arena', 'Locație', 'Nordul stațiunii, lângă Resolution Point Arena'],
  ['Berăria NIBIRU', 'Locație', 'Centrul-nord, lângă Food Court Nord'],
  ['Center Stage', 'Scenă', 'Centrul Promenadei'],
  ['Hype Play', 'Copii', 'Vestul Promenadei, lângă Roller Rink'],
  ['Food Court Nord', 'Mâncare', 'Între Berărie și Center Stage'],
  ['Food Court Sud', 'Mâncare', 'Sudul Promenadei, spre plajă'],
  ['Prim-ajutor Promenadă', 'Medical', 'Lângă Center Stage, spre sud'],
  ['Prim-ajutor Arena', 'Medical', 'Lângă intrarea în Arena'],
  ['Resolution Point — Intrare', 'Info', 'La intrarea principală (bilete, brățări, obiecte pierdute)'],
  ['Parcare & Drop-off', 'Acces', 'Nord-vest, acces din DN39'],
  ['Roata gigant', 'Atracție', 'Vestul stațiunii'],
  ['Toalete', 'Facilități', 'Lângă fiecare food court și lângă Arena'],
];

const CREDS_NOTICE = 'Mod simplu (fără AI): setează ANTHROPIC_API_KEY pe server pentru asistentul complet.';
let missingCredentials = false;
let client = null;
let clientError = null;
try {
  client = new Anthropic();
} catch (e) {
  clientError = e.message;
}

const conversations = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, c] of conversations) if (now - c.at > CONV_TTL) conversations.delete(id);
}, 10 * 60_000).unref();

const isoDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function assistant(ctx) {
  const r = Router();
  const summary = (e) => ctx.summary(e);

  // ------------------------------------------------------------------ unelte (comune pentru Claude și modul offline)
  const tools = {
    // turn.events = evenimentele pe care le arată magazinul curent (în white label: doar ale organizatorului)
    search_events({ query, city, date, date_to, category }, _user, turn) {
      let list = turn?.events || ctx.events;
      if (city) list = list.filter((e) => normalize(e.city || 'Costinești').includes(normalize(city)));
      if (date) list = list.filter((e) => e.end >= date && e.start <= (date_to || date));
      if (category) list = list.filter((e) => e.category === category);
      if (query) {
        const words = normalize(query).split(/\s+/).filter((w) => w.length > 2);
        list = list.filter((e) => {
          const hay = normalize([e.title, e.genre, e.subtitle, ...(e.lineup || [])].join(' '));
          return words.every((w) => hay.includes(w));
        });
      }
      return list.slice(0, 8).map((e) => ({ slug: e.slug, title: e.title, city: e.city || 'Costinești', where: e.subtitle || e.venue, start: e.start, end: e.end, time: e.time, priceFrom: e.priceFrom, includedInPromenada: Boolean(e.includedInPromenada), tiers: e.tiers.map((t) => ({ id: t.id, name: t.name, price: t.price, needsDate: Boolean(t.needsDate) })) }));
    },
    get_event({ slug }, _user, turn) {
      const e = (turn?.events || ctx.events).find((x) => x.slug === slug);
      if (!e) return { error: 'Eveniment inexistent' };
      return { slug: e.slug, title: e.title, description: e.description, city: e.city || 'Costinești', start: e.start, end: e.end, time: e.time, lineup: e.lineup, tiers: e.tiers.map((t) => ({ id: t.id, name: t.name, price: t.price, perks: t.perks, needsDate: Boolean(t.needsDate) })) };
    },
    prepare_purchase({ slug, tier_id, quantity, date }, user) {
      if (!user) return { error: 'Utilizatorul nu este autentificat. Roagă-l să intre în cont ca să poată confirma cumpărarea.' };
      const qty = Number(quantity) || 1;
      try {
        const { lines } = priceCart([{ type: 'event', slug, tierId: tier_id, qty, date }], ctx);
        const line = lines[0];
        const intent = store.insert('intents', { id: uid(), userId: user.id, item: { type: 'event', slug, tierId: tier_id, qty, date: date || null }, title: line.title, tierName: line.tierName, qty, total: line.total, status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
        return { intentId: intent.id, title: line.title, tier: line.tierName, quantity: qty, total: line.total, savedCard: user.savedCard ? `${user.savedCard.brand} •••• ${user.savedCard.last4}` : null, note: user.savedCard ? 'Utilizatorul trebuie să apese Confirmă (sau să scaneze codul cu telefonul).' : 'Utilizatorul nu are card salvat: îl poate adăuga din cont, apoi confirmă.' };
      } catch (e) {
        return { error: e.message };
      }
    },
    festival_schedule({ slug, day }) {
      const e = ctx.events.find((x) => x.slug === slug);
      if (!e || e.category !== 'festival') return { error: 'Programul pe scene există doar pentru festivaluri.' };
      const sets = demoTimetable(e).filter((s) => !day || s.day === day);
      return { festival: e.title, note: 'Program DEMO generat din line-up-ul ediției anterioare — programul oficial 2027 nu a fost anunțat.', sets: sets.slice(0, 40) };
    },
    async weather({ date }) {
      try {
        const ctl = AbortSignal.timeout(3000);
        const url = 'https://api.open-meteo.com/v1/forecast?latitude=43.95&longitude=28.64&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FBucharest&forecast_days=7';
        const j = await (await fetch(url, { signal: ctl })).json();
        const days = j.daily.time.map((t, i) => ({ date: t, max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i], rainChance: j.daily.precipitation_probability_max[i] }));
        const hit = date ? days.find((d) => d.date === date) : days[0];
        if (hit) return { place: 'Costinești', ...hit };
        return { place: 'Costinești', note: 'Prognoza e disponibilă cu cel mult 7 zile înainte. Media în iulie–august: 27–30°C ziua, 19–21°C noaptea, ploaie rară.', next7days: days };
      } catch {
        return { place: 'Costinești', note: 'Serviciul meteo nu răspunde acum. Media în iulie–august: 27–30°C ziua, 19–21°C noaptea.' };
      }
    },
    crowd_levels() {
      const h = new Date().getHours();
      const peak = h >= 21 || h <= 1 ? 1 : h >= 18 ? 0.7 : 0.35;
      const zones = ['Intrare principală', 'Promenadă', 'Center Stage', 'Food Court Nord', 'Food Court Sud', 'Berăria NIBIRU', 'NIBIRU Arena'];
      return {
        note: 'Date simulate. În producție: scanările de la porți și senzorii de flux, agregate anonim.',
        zones: zones.map((z, i) => {
          const v = Math.min(1, Math.max(0, peak * (0.6 + ((i * 37 + h * 11) % 40) / 100)));
          return { zone: z, level: v > 0.75 ? 'ridicat' : v > 0.45 ? 'mediu' : 'scăzut', waitMinutes: Math.round(v * 18) };
        }),
      };
    },
    transport_options({ from_city }) {
      const o = PACKAGE_ORIGINS.find((x) => normalize(x.name).startsWith(normalize(from_city || '')));
      if (!o) return { note: 'Din București: ~3h cu mașina (A2 + DN39). Tren până în zona Costinești, apoi shuttle. Aeroporturi: CND Constanța, OTP București.' };
      return { from: o.name, options: Object.entries(o.transport).map(([k, price]) => ({ mode: TRANSPORT_LABELS[k], priceRoundTrip: price, hours: o.hours[k] })), packages: 'Există pachete Journey (transport + cazare + bilet) în secțiunea Pachete.' };
    },
    find_place({ query }) {
      const q = normalize(query);
      const hits = POIS.filter(([n, t, w]) => normalize(`${n} ${t} ${w}`).includes(q) || q.split(/\s+/).some((x) => x.length > 3 && normalize(`${n} ${t}`).includes(x)));
      return { results: (hits.length ? hits : POIS.slice(0, 5)).map(([name, type, where]) => ({ name, type, where })), map: '/harta' };
    },
    user_profile(_, user) {
      if (!user) return { loggedIn: false };
      const tickets = store.filter('tickets', (t) => t.ownerEmail === user.email && t.status !== 'resold').map((t) => `${t.title} (${t.tierName})`);
      const p = store.find('profiles', (x) => x.userId === user.id);
      return { loggedIn: true, firstName: user.firstName, savedCard: Boolean(user.savedCard), tickets: tickets.slice(0, 10), genres: p?.genres || [], origin: p?.origin || null };
    },
  };

  const TOOL_DEFS = [
    { name: 'search_events', description: 'Caută evenimente pe platformă (festivalurile NIBIRU din Costinești și evenimente din alte orașe). Folosește-l pentru orice întrebare despre ce evenimente sunt, unde și când.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Cuvinte-cheie: artist, gen, nume eveniment' }, city: { type: 'string', description: 'Oraș, ex. Craiova' }, date: { type: 'string', description: 'Data de început YYYY-MM-DD' }, date_to: { type: 'string', description: 'Data de sfârșit YYYY-MM-DD (opțional)' }, category: { type: 'string', enum: ['festival', 'arena', 'berarie', 'center-stage', 'oras', 'seated'] } } } },
    { name: 'get_event', description: 'Detaliile unui eveniment (descriere, line-up, categorii de bilete cu prețuri).', input_schema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] } },
    { name: 'prepare_purchase', description: 'Pregătește cumpărarea unor bilete. NU plătește: creează o intenție pe care utilizatorul o confirmă din telefon cu cardul salvat. Folosește-l doar când utilizatorul cere explicit să cumpere.', input_schema: { type: 'object', properties: { slug: { type: 'string' }, tier_id: { type: 'string', description: 'id-ul categoriei de bilet (ex. general, vip, day)' }, quantity: { type: 'integer', minimum: 1, maximum: 10 }, date: { type: 'string', description: 'Ziua YYYY-MM-DD, doar pentru biletele de o zi' } }, required: ['slug', 'tier_id', 'quantity'] } },
    { name: 'festival_schedule', description: 'Programul pe scene al unui festival NIBIRU (demo).', input_schema: { type: 'object', properties: { slug: { type: 'string' }, day: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['slug'] } },
    { name: 'weather', description: 'Prognoza meteo la Costinești.', input_schema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } } } },
    { name: 'crowd_levels', description: 'Nivelul de aglomerație pe zone în stațiune și timpii de așteptare.', input_schema: { type: 'object', properties: {} } },
    { name: 'transport_options', description: 'Opțiuni de transport spre NIBIRU dintr-un oraș.', input_schema: { type: 'object', properties: { from_city: { type: 'string' } }, required: ['from_city'] } },
    { name: 'find_place', description: 'Găsește un loc în stațiune: scene, mâncare, toalete, prim-ajutor, parcare.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'user_profile', description: 'Preferințele și biletele utilizatorului autentificat.', input_schema: { type: 'object', properties: {} } },
  ];

  const systemPrompt = (user, turn = {}) => [
    {
      type: 'text',
      text: [
        'Ești asistentul NIBIRU — platforma de bilete și Festival Copilot pentru stațiunea NIBIRU din Costinești și pentru evenimente din toată țara.',
        'Răspunzi în limba română, prietenos și scurt (2–5 propoziții sau o listă scurtă). Folosește uneltele pentru orice informație despre evenimente, prețuri, program, vreme, aglomerație, transport sau locuri din stațiune; nu inventa evenimente, prețuri sau artiști.',
        'Cumpărare: când utilizatorul cere să cumpere, folosește prepare_purchase. Tu nu poți plăti: spune-i că a pregătit comanda și că o confirmă cu un tap (sau scanând codul cu telefonul), cu cardul salvat. Dacă nu e clar ce categorie sau câte bilete, întreabă înainte.',
        'Festival Copilot: combini line-up-ul, programul, harta, vremea, aglomerația și preferințele utilizatorului ca să-i propui ce să vadă și când să meargă. Spune când datele sunt demo sau simulate.',
      ].join('\n'),
      cache_control: { type: 'ephemeral' },
    },
    {
      type: 'text',
      text: [
        `Astăzi este ${new Date().toLocaleDateString('ro-RO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} (${isoDay()}). ${user ? `Utilizator autentificat: ${user.firstName}.` : 'Utilizatorul nu este autentificat.'}`,
        turn.nearCity
          ? `Locația aproximativă a utilizatorului, din browser: ${turn.nearCity}. Când întreabă ce e „lângă el”, caută în ${turn.nearCity}.`
          : 'Nu știi unde e utilizatorul: dacă întreabă ce e „lângă el”, întreabă-l în ce oraș e.',
        turn.tenantName ? `Ești în magazinul organizatorului ${turn.tenantName}: recomanzi doar evenimentele lui (uneltele văd doar aceste evenimente).` : '',
      ].filter(Boolean).join(' '),
    },
  ];

  async function runTool(name, input, user, turn) {
    const fn = tools[name];
    if (!fn) return { error: `Unealtă necunoscută: ${name}` };
    const out = await fn(input || {}, user, turn);
    if (name === 'search_events' && Array.isArray(out)) turn.cards.push(...out.map((e) => e.slug));
    if (name === 'get_event' && out.slug) turn.cards.push(out.slug);
    if (name === 'prepare_purchase' && out.intentId) turn.intents.push(out.intentId);
    return out;
  }

  async function claudeTurn(conv, user, turn) {
    for (let i = 0; i < 6; i++) {
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 8000,
        output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: systemPrompt(user, turn),
        tools: TOOL_DEFS,
        messages: conv.messages,
      });
      conv.messages.push({ role: 'assistant', content: response.content });
      if (response.stop_reason === 'refusal') return 'Nu te pot ajuta cu asta. Te pot ajuta cu bilete, program, transport sau orice despre NIBIRU.';
      const toolUses = response.content.filter((b) => b.type === 'tool_use');
      if (response.stop_reason !== 'tool_use' || !toolUses.length) {
        return response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      }
      const results = await Promise.all(toolUses.map(async (b) => ({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(await runTool(b.name, b.input, user, turn)) })));
      conv.messages.push({ role: 'user', content: results });
    }
    return 'Am făcut mai multe căutări decât era cazul — reformulează te rog întrebarea.';
  }

  // ------------------------------------------------------------------ mod offline (fără AI, fără costuri)
  const CITY_ALIASES = Object.fromEntries(CITIES.map((c) => [normalize(c).split('-')[0], c]));
  async function offlineTurn(text, conv, user, turn) {
    const t = normalize(text);
    const num = Number((t.match(/\b(\d{1,2})\b/) || [])[1]) || ({ doua: 2, doi: 2, trei: 3, patru: 4 }[(t.match(/\b(doua|doi|trei|patru)\b/) || [])[1]] ?? 1);

    if (/\b(ia|cumpara|cumpar|rezerva|vreau)\b.*\bbilet/.test(t) || /\bbilete? la\b/.test(t)) {
      const pool = [...(conv.lastCards || []).map((s) => turn.events.find((e) => e.slug === s)).filter(Boolean), ...turn.events];
      const words = t.split(/\s+/).filter((w) => w.length > 3 && !['bilet', 'bilete', 'vreau', 'cumpara', 'pentru', 'mine'].includes(w));
      const ev = pool.find((e) => words.some((w) => normalize(e.title).includes(w)));
      if (!ev) return 'La ce eveniment vrei bilete? Spune-mi numele (de exemplu „Galaxia” sau „Jazz în Parcul Romanescu”).';
      const tier = (/\bvip\b/.test(t) && ev.tiers.find((x) => x.id === 'vip')) || ev.tiers.find((x) => !x.needsDate) || ev.tiers[0];
      if (!tier) return `${ev.title} nu are bilete de vânzare (e inclus în accesul pe Promenadă).`;
      turn.cards.push(ev.slug);
      const out = await runTool('prepare_purchase', { slug: ev.slug, tier_id: tier.id, quantity: num }, user, turn);
      if (out.error) return out.error;
      return `Am pregătit ${out.quantity} × ${out.tier} la ${out.title} — total ${out.total} RON. ${out.savedCard ? `Confirmă cu un tap; plata se face cu ${out.savedCard}.` : 'Adaugă un card în cont, apoi confirmă.'}`;
    }
    if (/\b(vreme|vremea|ploua|ploaie|grade|temperatura|soare)\b/.test(t)) {
      const w = await runTool('weather', {}, user, turn);
      return w.max != null ? `La Costinești: ${w.min}–${w.max}°C, șanse de ploaie ${w.rainChance}%.` : w.note;
    }
    if (/\b(aglomer|coada|cozi|lume multa)/.test(t)) {
      const c = await runTool('crowd_levels', {}, user, turn);
      return `Acum: ${c.zones.map((z) => `${z.zone} — ${z.level} (~${z.waitMinutes} min)`).join('; ')}. (${c.note})`;
    }
    if (/\b(cum ajung|transport|tren|autocar|autobuz|avion)\b/.test(t)) {
      const city = Object.entries(CITY_ALIASES).find(([k]) => t.includes(k))?.[1] || 'București';
      const o = await runTool('transport_options', { from_city: city }, user, turn);
      return o.options ? `Din ${o.from}: ${o.options.map((x) => `${x.mode} ~${x.hours}h, ${x.priceRoundTrip} RON dus-întors`).join('; ')}. ${o.packages}` : o.note;
    }
    if (/\b(unde|toaleta|toalete|prim.?ajutor|parcare|harta|mancare)\b/.test(t)) {
      const p = await runTool('find_place', { query: t.replace(/\b(unde|e|este|gasesc|sunt)\b/g, '').trim() }, user, turn);
      return p.results.slice(0, 3).map((x) => `${x.name}: ${x.where}`).join('\n');
    }
    if (/\b(program|cine canta|line.?up|orar)\b/.test(t)) {
      const fest = turn.events.find((e) => e.category === 'festival' && t.includes(normalize(e.short || e.title).split(' ')[0]));
      if (!fest) return 'Pentru ce festival vrei programul? (Galaxia, Nebula X, Rock Days, K-Pop Days, STARDUST, Retrograde)';
      const s = await runTool('festival_schedule', { slug: fest.slug }, user, turn);
      const first = s.sets.filter((x) => x.day === s.sets[0].day).sort((a, b) => a.start.localeCompare(b.start));
      return `${s.festival}, prima zi: ${first.map((x) => `${x.start} ${x.artist} (${x.stage})`).join(', ')}. ${s.note}`;
    }

    const near = NEAR_RE.test(t);
    if (near && !turn.nearCity && !Object.keys(CITY_ALIASES).some((k) => t.includes(k))) {
      return 'Nu știu unde ești: permite accesul la locație în browser sau spune-mi orașul (de exemplu „ce e în Craiova weekendul ăsta?”).';
    }
    const city = Object.entries(CITY_ALIASES).find(([k]) => t.includes(k))?.[1] || (near ? turn.nearCity : undefined);
    let date;
    let dateTo;
    if (/\b(azi|astazi|diseara|acum)\b/.test(t)) date = isoDay();
    else if (/\bmaine\b/.test(t)) date = isoDay(1);
    else if (/\bweekend\b/.test(t)) {
      const dow = new Date().getDay();
      date = isoDay((6 - dow + 7) % 7);
      dateTo = isoDay(((6 - dow + 7) % 7) + 1);
    }
    const genre = ['jazz', 'techno', 'rock', 'stand-up', 'comedy', 'hip-hop', 'pop', 'k-pop', 'house'].find((g) => t.includes(g));
    const found = await runTool('search_events', { city, date, date_to: dateTo, query: genre }, user, turn);
    if (!found.length) return `Nu am găsit evenimente${city ? ` în ${city}` : ''}${date ? ' pentru data cerută' : ''}. Încearcă alt oraș sau altă zi.`;
    const where = near && city === turn.nearCity ? ` lângă tine, în ${city}` : city ? ` în ${city}` : '';
    return `Am găsit ${found.length} ${found.length === 1 ? 'eveniment' : 'evenimente'}${where}${date === isoDay() ? ' azi' : ''}: ${found.slice(0, 4).map((e) => `${e.title} (${e.time}, de la ${e.priceFrom ?? '—'} RON)`).join('; ')}. Deschide cardul ca să-ți alegi locul, sau spune „ia-mi 2 bilete la …” și pregătesc comanda.`;
  }

  // ------------------------------------------------------------------ API
  r.post('/assistant/chat', async (req, res, next) => {
    try {
      const user = readUser(req);
      const text = str(req.body?.message, 1000);
      if (!text) return fail(res, 400, 'Scrie un mesaj.');
      let conv = conversations.get(req.body?.conversationId);
      if (!conv || conv.userId !== (user?.id || null) || conv.turns >= MAX_TURNS) {
        conv = { id: uid(), userId: user?.id || null, messages: [], turns: 0, at: Date.now(), lastCards: [] };
        conversations.set(conv.id, conv);
      }
      conv.turns++;
      conv.at = Date.now();
      // același catalog ca magazinul în care e utilizatorul: în white label, doar evenimentele organizatorului
      const tenant = resolveTenant(req);
      const events = tenant ? ctx.events.filter((e) => tenant.eventSlugs.includes(e.slug)) : ctx.events.filter((e) => !e.orgOnly);
      const turn = { cards: [], intents: [], events, nearCity: nearestCity(req.body?.near), tenantName: tenant?.name || null };
      let reply;
      let mode = 'offline';
      let notice = null;
      if (client && !missingCredentials) {
        conv.messages.push({ role: 'user', content: text });
        try {
          reply = await claudeTurn(conv, user, turn);
          mode = 'claude';
        } catch (e) {
          // conversația e append-only: dacă apelul a eșuat, o luăm de la capăt în modul offline
          conv.messages = [];
          const noCreds = e instanceof Anthropic.AuthenticationError || /authentication method/i.test(e.message);
          if (noCreds) {
            missingCredentials = true; // nu mai încercăm la fiecare mesaj
            console.warn('assistant: lipsesc credențialele Anthropic (ANTHROPIC_API_KEY) — rulez în modul simplu.');
          } else console.error('assistant:', e.message);
          notice = noCreds ? CREDS_NOTICE : 'Asistentul AI e indisponibil momentan — răspund în modul simplu.';
        }
      } else notice = CREDS_NOTICE;
      if (mode === 'offline') reply = await offlineTurn(text, conv, user, turn);
      if (turn.cards.length) conv.lastCards = [...new Set(turn.cards)];
      const cards = [...new Set(turn.cards)].slice(0, 6).map((s) => events.find((e) => e.slug === s)).filter(Boolean).map(summary);
      const intents = turn.intents.map((id) => store.find('intents', (i) => i.id === id)).filter(Boolean);
      res.json({ conversationId: conv.id, reply, cards, intents, mode, notice, clientError: client ? null : clientError });
    } catch (e) {
      next(e);
    }
  });

  r.get('/intents/:id', requireUser, (req, res) => {
    const i = store.find('intents', (x) => x.id === req.params.id && x.userId === req.user.id);
    if (!i) return fail(res, 404, 'Comanda pregătită nu a fost găsită.');
    if (i.status === 'pending' && new Date(i.expiresAt) < new Date()) i.status = 'expired';
    res.json(i);
  });

  r.post('/intents/:id/confirm', requireUser, (req, res, next) => {
    try {
      const i = store.find('intents', (x) => x.id === req.params.id && x.userId === req.user.id);
      if (!i) return fail(res, 404, 'Comanda pregătită nu a fost găsită.');
      if (i.status !== 'pending') return fail(res, 409, i.status === 'confirmed' ? 'Ai confirmat deja.' : 'Comanda nu mai este activă.');
      if (new Date(i.expiresAt) < new Date()) {
        i.status = 'expired';
        return fail(res, 410, 'Au trecut 10 minute — cere asistentului să pregătească din nou.');
      }
      if (!req.user.savedCard) return fail(res, 409, 'Adaugă mai întâi un card în cont.', { needCard: true });
      const quote = priceCart([i.item], ctx);
      const order = createPaidOrder({ lines: quote.lines, holds: quote.holds, customer: customerFromUser(req.user), user: req.user, source: 'assistant', paymentMethod: `saved-card:${req.user.savedCard.token}` });
      Object.assign(i, { status: 'confirmed', orderId: order.id, confirmedAt: new Date().toISOString() });
      store.touch();
      res.json({ ok: true, orderId: order.id, number: order.number });
    } catch (e) {
      next(e);
    }
  });

  r.post('/intents/:id/cancel', requireUser, (req, res) => {
    const i = store.find('intents', (x) => x.id === req.params.id && x.userId === req.user.id);
    if (i && i.status === 'pending') i.status = 'cancelled';
    store.touch();
    res.json({ ok: true });
  });

  return r;
}
