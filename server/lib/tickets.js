// Bilete cu QR dinamic (TOTP), anulare + reemitere la revânzare, pass „viu” după scanare.
import crypto from 'node:crypto';
import { store } from './store.js';
import { uid, shortCode } from './http.js';
import { DEMO_MODE } from './auth.js';
import { checkinBonus } from './loyalty.js';

export const QR_STEP_SECONDS = 15; // codul se schimbă la 15 secunde
export const QR_REVEAL_HOURS = Number(process.env.QR_REVEAL_HOURS) || 48; // QR-ul apare cu 48h înainte

/**
 * TOTP pe HMAC-SHA256. Clientul calculează același cod cu WebCrypto, deci funcționează și offline.
 * Mesaj = pasul de timp pe 8 octeți big-endian; rezultat = 8 cifre.
 */
export function totp(secretHex, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha256', Buffer.from(secretHex, 'hex')).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  return String((h.readUInt32BE(off) & 0x7fffffff) % 100_000_000).padStart(8, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / QR_STEP_SECONDS);

const ticketCode = () => `NB-${shortCode(4)}-${shortCode(4)}`;

export function issueTicket({ orderId, owner, line, eventSlug, title, tierId, tierName, dates, start, time, faceValue, kind = 'event', previousTicketId = null }) {
  return store.insert('tickets', {
    id: uid(),
    code: ticketCode(),
    secret: crypto.randomBytes(20).toString('hex'),
    orderId,
    ownerUserId: owner.userId || null,
    ownerEmail: owner.email,
    ownerName: owner.name,
    line,
    kind,
    eventSlug,
    title,
    tierId,
    tierName,
    dates: dates || null,
    start: start || (dates && dates[0]) || null,
    time: time || null,
    faceValue,
    status: 'valid', // valid | resold | listed | voided
    scans: [],
    previousTicketId,
    createdAt: new Date().toISOString(),
  });
}

/** Momentul de la care QR-ul devine vizibil (cu QR_REVEAL_HOURS înainte de start). */
export function revealAt(t) {
  if (!t.start) return null;
  const hhmm = (t.time || '17:00').slice(0, 5);
  const startAt = new Date(`${t.start}T${hhmm}:00`);
  return new Date(startAt.getTime() - QR_REVEAL_HOURS * 3600_000);
}

export function badgesFor(ownerEmail) {
  const scanned = store.filter('tickets', (t) => t.ownerEmail === ownerEmail && t.scans.length > 0);
  const events = new Set(scanned.map((t) => t.eventSlug));
  const out = [];
  if (events.size >= 1) out.push({ id: 'first', label: 'Prima aterizare', desc: 'Primul eveniment NIBIRU' });
  if (events.size >= 3) out.push({ id: 'explorer', label: 'Explorer', desc: '3 evenimente diferite' });
  if (scanned.some((t) => t.eventSlug?.includes('promenada') || t.kind === 'promenada')) out.push({ id: 'promenada', label: 'Om de Promenadă', desc: 'Ai intrat pe Promenadă' });
  if (scanned.reduce((s, t) => s + t.scans.length, 0) >= 5) out.push({ id: 'veteran', label: 'Veteran', desc: '5+ intrări scanate' });
  return out;
}

/** Vederea biletului pentru proprietar. Secretul se trimite doar în fereastra de afișare a QR-ului. */
export function ownerView(t, { demo = false } = {}) {
  const reveal = revealAt(t);
  const canReveal = t.status === 'valid' && (t.alwaysReveal || !reveal || Date.now() >= reveal.getTime() || (demo && DEMO_MODE));
  const live = t.scans.length > 0;
  return {
    id: t.id,
    code: t.code,
    kind: t.kind,
    title: t.title,
    tierId: t.tierId,
    tierName: t.tierName,
    eventSlug: t.eventSlug,
    dates: t.dates,
    start: t.start,
    time: t.time,
    faceValue: t.faceValue,
    status: t.status,
    orderId: t.orderId,
    revealAt: reveal?.toISOString() || null,
    qr: canReveal ? { secret: t.secret, step: QR_STEP_SECONDS } : null,
    scans: t.scans,
    resaleCap: Math.floor(t.faceValue * 1.1 * 100) / 100,
    livePass: live
      ? {
          unlockedAt: t.scans[0].at,
          perks: [
            { id: 'aftermovie', label: 'Aftermovie & galerie foto', value: 'Disponibile după eveniment', link: '/noutati' },
            { id: 'merch', label: '-15% la merch', value: t.perkCodes?.merch },
            { id: 'next', label: '-10% la următorul eveniment', value: t.perkCodes?.next },
            { id: 'presale', label: 'Prioritate la presale', value: 'Activă pe contul tău' },
          ],
          badges: badgesFor(t.ownerEmail),
        }
      : null,
  };
}

/** Anulează biletul vechi și emite unul nou pentru noul proprietar (cod + secret noi). */
export function voidAndReissue(old, newOwner, orderId) {
  old.status = 'resold';
  old.voidedAt = new Date().toISOString();
  const fresh = issueTicket({
    orderId,
    owner: newOwner,
    line: old.line,
    eventSlug: old.eventSlug,
    title: old.title,
    tierId: old.tierId,
    tierName: old.tierName,
    dates: old.dates,
    start: old.start,
    time: old.time,
    faceValue: old.faceValue,
    kind: old.kind,
    previousTicketId: old.id,
  });
  store.touch();
  return fresh;
}

/** Validează payload-ul QR la intrare. Format: NB1:<ticketId>:<step>:<cod> */
export function scanPayload(payload, { gate = 'Intrare principală' } = {}) {
  const m = /^NB1:([0-9a-f-]{36}):(\d+):(\d{8})$/.exec(String(payload || '').trim());
  if (!m) return { ok: false, reason: 'format', message: 'Cod QR invalid.' };
  const [, id, stepStr, code] = m;
  const t = store.find('tickets', (x) => x.id === id);
  if (!t) return { ok: false, reason: 'unknown', message: 'Bilet inexistent.' };
  const blocked = statusBlock(t);
  if (blocked) return blocked;
  const step = Number(stepStr);
  const now = currentStep();
  if (Math.abs(step - now) > 1) return { ok: false, reason: 'expired', message: 'Cod expirat — pare o captură de ecran. Cere deschiderea biletului în aplicație.' };
  const expected = totp(t.secret, step);
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return { ok: false, reason: 'mismatch', message: 'Cod QR invalid.' };
  return admitTicket(t, gate);
}

function statusBlock(t) {
  if (t.status === 'resold' || t.status === 'voided') return { ok: false, reason: 'voided', message: 'Bilet anulat (a fost revândut). Noul proprietar are un cod nou.' };
  if (t.status === 'upgraded') return { ok: false, reason: 'voided', message: 'Bilet înlocuit după upgrade. Folosește biletul nou din cont.' };
  if (t.status === 'exchanged') return { ok: false, reason: 'voided', message: 'Biletul a fost mutat pe altă dată. Folosește biletul nou din cont.' };
  if (t.status === 'refunded') return { ok: false, reason: 'refunded', message: 'Bilet rambursat (eveniment anulat / amânat). Nu mai este valabil.' };
  if (t.status === 'listed') return { ok: false, reason: 'listed', message: 'Biletul este listat la revânzare și nu poate fi folosit.' };
  return null;
}

/** Semnătura biletului tipărit (casa de bilete): QR static, valabil o singură intrare pe zi. */
export const printSig = (t) => crypto.createHmac('sha256', Buffer.from(t.secret, 'hex')).update('print').digest('hex').slice(0, 20);
export const printPayload = (t) => `NBP:${t.id}:${printSig(t)}`;
/** Link public către bilet (cumpărători fără cont, de la casă): /bilet/<id>.<semnătură> */
export const publicToken = (t) => `${t.id}.${printSig(t)}`;
export function ticketFromPublicToken(token) {
  const [id, sig] = String(token || '').split('.');
  const t = id && store.find('tickets', (x) => x.id === id);
  return t && sig && sig.length === 20 && crypto.timingSafeEqual(Buffer.from(printSig(t)), Buffer.from(sig)) ? t : null;
}
export function scanPrinted(payload, { gate = 'Intrare principală' } = {}) {
  const m = /^NBP:([0-9a-f-]{36}):([0-9a-f]{20})$/.exec(String(payload || '').trim());
  if (!m) return { ok: false, reason: 'format', message: 'Cod QR invalid.' };
  const t = store.find('tickets', (x) => x.id === m[1]);
  if (!t) return { ok: false, reason: 'unknown', message: 'Bilet inexistent.' };
  if (!crypto.timingSafeEqual(Buffer.from(printSig(t)), Buffer.from(m[2]))) return { ok: false, reason: 'mismatch', message: 'Cod QR invalid.' };
  const blocked = statusBlock(t);
  return blocked || admitTicket(t, gate);
}

function admitTicket(t, gate) {
  const today = new Date().toISOString().slice(0, 10);
  if (!DEMO_MODE && t.dates?.length && !t.dates.includes(today)) return { ok: false, reason: 'date', message: 'Biletul nu este valabil astăzi.' };
  const already = t.scans.find((s) => s.at.slice(0, 10) === today);
  if (already) return { ok: false, reason: 'used', message: `Deja scanat azi la ${new Date(already.at).toLocaleTimeString('ro-RO')} (${already.gate}).`, ticket: summary(t) };

  t.scans.push({ at: new Date().toISOString(), gate });
  if (!t.perkCodes) t.perkCodes = { merch: `MERCH-${shortCode(5)}`, next: `NEXT-${shortCode(5)}` };
  const owner = t.ownerUserId && store.find('users', (u) => u.id === t.ownerUserId);
  if (owner) owner.presalePriority = true; // pass-ul viu dă prioritate la presale
  checkinBonus(t); // +50 puncte de fidelitate la prima intrare la eveniment
  store.touch();
  return { ok: true, message: 'Acces permis', ticket: summary(t) };
}

const summary = (t) => {
  // însoțitor (acces persoane cu dizabilități): controlorul verifică certificatul titularului
  const main = t.companionOf ? store.find('tickets', (x) => x.id === t.companionOf) : null;
  return { id: t.id, code: t.code, title: t.title, tierName: t.tierName, ownerName: t.ownerName, scans: t.scans.length, companion: main ? { holder: main.ownerName, code: main.code } : null, hasCompanion: Boolean(t.hasCompanion) };
};
