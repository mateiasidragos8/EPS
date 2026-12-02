// Coadă virtuală pentru drop-uri / presale / sale, cu tragere la sorți.
//
// Reguli:
//  • Cine intră în sala de așteptare ÎNAINTE de deschidere primește o poziție aleatoare (loterie) —
//    a veni primul nu mai contează, deci boții care apasă la milisecundă nu câștigă nimic.
//  • Cine intră DUPĂ deschidere e pus la coadă pe secunde, în ordine aleatoare în cadrul aceleiași secunde.
//  • Refresh / tab nou (token pierdut) = poziția se re-trage la sorți, dar NUMAI în spatele poziției
//    actuale, deci nu ai niciodată de câștigat din refresh (poți pica mai târziu).
//  • Fiecare admis are `windowMs` (15 min) să cumpere, apoi e scos și biletele ținute revin în stoc.
//  • Admiterea are două moduri:
//      - 'rolling' (implicit, admitere continuă): cel mult `batchSize` oameni cumpără în același timp;
//        de îndată ce unul termină (cumpără, renunță sau îi expiră timpul), intră următorul din coadă.
//      - 'waves' (valuri): intră `batchSize` deodată; următorul val pornește abia când s-a terminat valul curent.
//  • Stocul se modifică doar în bucla single-thread a Node → nu se poate vinde peste stoc.
//    Pentru mai multe instanțe, aceeași logică se mută în Redis (ZSET pentru coadă + DECRBY atomic pe stoc).
import crypto from 'node:crypto';

const lowerBound = (arr, key) => {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].key < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

const THROUGHPUT_WINDOW_MS = 60_000;
const OVERBOOK = 1.1;

export class Drop {
  constructor(cfg) {
    const now = Date.now();
    this.id = cfg.id || crypto.randomUUID();
    this.title = cfg.title;
    this.eventSlug = cfg.eventSlug;
    this.tierId = cfg.tierId;
    this.tierName = cfg.tierName;
    this.eventTitle = cfg.eventTitle;
    this.price = cfg.price;
    this.stock = cfg.stock;
    this.batchSize = cfg.batchSize ?? 1000; // rolling: câți cumpără simultan · waves: mărimea valului
    this.admission = cfg.admission === 'waves' ? 'waves' : 'rolling';
    this.windowMs = cfg.windowMs ?? 15 * 60_000;
    this.maxPerUser = cfg.maxPerUser ?? 4;
    this.audience = cfg.audience || 'general'; // general | presale | community
    this.opensAt = cfg.opensAt ?? now + 60_000;
    this.waitingRoomAt = cfg.waitingRoomAt ?? this.opensAt - 15 * 60_000;
    this.registrationUntil = cfg.registrationUntil ?? null;
    this.palette = cfg.palette;
    this.loadtest = Boolean(cfg.loadtest);
    this.tenant = cfg.tenant || null; // magazinul organizatorului care a creat coada
    this.createdAt = now;

    this.sold = 0;
    this.heldTotal = 0;
    this.closed = false;
    this.openedAt = null;
    this.entries = new Map(); // token -> entry
    this.byIdentity = new Map(); // identity -> entry
    this.waiting = []; // sortat după key
    this.active = new Set(); // admiși care încă nu au terminat
    this.registrations = new Set();
    this.wave = 0;
    this.admittedSeq = 0;
    this.admitTimes = []; // pentru debit (admiși / minut)
    this.joinLog = new Map(); // identity -> [timestamps] (anti-spam)
    // `waves` = valuri (mod waves) sau blocuri de câte `batchSize` admiși (mod rolling), pentru statistici
    this.stats = { joins: 0, redraws: 0, admitted: 0, purchases: 0, ticketsSold: 0, expired: 0, left: 0, openedAt: null, soldOutAt: null, waves: [] };
  }

  available() {
    return Math.max(0, this.stock - this.sold - this.heldTotal);
  }

  phase(now = Date.now()) {
    if (this.closed) return 'closed';
    if (this.sold >= this.stock) return 'soldout';
    if (this.openedAt) return 'open';
    if (this.registrationUntil && now < this.registrationUntil) return 'registration';
    if (now < this.waitingRoomAt) return 'scheduled';
    return 'waiting';
  }

  // ------------------------------------------------------------------ coadă
  insert(entry) {
    this.waiting.splice(lowerBound(this.waiting, entry.key), 0, entry);
  }

  rank(entry) {
    let i = lowerBound(this.waiting, entry.key);
    while (i < this.waiting.length && this.waiting[i] !== entry) i++;
    return i;
  }

  removeWaiting(entry) {
    const i = this.rank(entry);
    if (this.waiting[i] === entry) this.waiting.splice(i, 1);
  }

  freshKey(now) {
    if (!this.openedAt) return Math.random(); // loterie în sala de așteptare
    return 1 + Math.floor((now - this.openedAt) / 1000) + Math.random(); // după deschidere: pe secunde, aleator în secundă
  }

  throttle(identity, now) {
    const log = (this.joinLog.get(identity) || []).filter((t) => now - t < 60_000);
    log.push(now);
    this.joinLog.set(identity, log);
    return log.length > 20;
  }

  /**
   * Intrare în coadă. `token` este ținut doar în memoria paginii: la refresh se pierde.
   * @returns {{entry, event: 'joined'|'resumed'|'redrawn', previousPosition?: number}}
   */
  join(identity, token, now = Date.now()) {
    const phase = this.phase(now);
    if (phase === 'scheduled' || phase === 'registration') throw Object.assign(new Error('Sala de așteptare nu s-a deschis încă.'), { status: 409 });
    if (phase === 'closed') throw Object.assign(new Error('Vânzarea s-a încheiat.'), { status: 410 });
    if (this.throttle(identity, now)) throw Object.assign(new Error('Prea multe încercări. Așteaptă un minut.'), { status: 429 });

    const existing = this.byIdentity.get(identity);
    if (existing) {
      if (token && existing.token === token && (existing.state === 'waiting' || existing.state === 'admitted')) {
        return { entry: existing, event: 'resumed' };
      }
      // Admis în fereastra de cumpărare: poate continua (locul e deja câștigat).
      if (existing.state === 'admitted' && existing.expiresAt > now) return { entry: existing, event: 'resumed' };
      if (existing.state === 'done') return { entry: existing, event: 'resumed' };
      if (existing.state === 'waiting') {
        // Refresh / tab nou → re-tragere la sorți DOAR în spatele poziției actuale.
        const previousPosition = this.rank(existing) + 1;
        this.removeWaiting(existing);
        const last = this.waiting.length ? this.waiting[this.waiting.length - 1].key : existing.key + 1;
        const maxKey = Math.max(last, existing.key + 1e-9);
        existing.key = existing.key + Math.random() * (maxKey - existing.key);
        this.entries.delete(existing.token);
        existing.token = crypto.randomUUID();
        existing.redraws++;
        this.entries.set(existing.token, existing);
        this.insert(existing);
        this.stats.redraws++;
        return { entry: existing, event: 'redrawn', previousPosition };
      }
      // expirat / ieșit → reintră ca nou-venit
      this.byIdentity.delete(identity);
      this.entries.delete(existing.token);
    }

    const entry = {
      token: crypto.randomUUID(),
      identity,
      key: this.freshKey(now),
      joinedAt: now,
      joinedBeforeOpen: !this.openedAt,
      state: 'waiting',
      held: 0,
      bought: 0,
      redraws: 0,
      wave: null,
      admitSeq: null,
      admittedAt: null,
      expiresAt: null,
    };
    this.entries.set(entry.token, entry);
    this.byIdentity.set(identity, entry);
    if (phase === 'soldout') entry.state = 'soldout';
    else this.insert(entry);
    this.stats.joins++;
    return { entry, event: 'joined' };
  }

  /** Câți oameni sunt admiși pe secundă (măsurat pe ultimul minut; estimat la început). */
  admitRate(now = Date.now()) {
    while (this.admitTimes.length && now - this.admitTimes[0] > THROUGHPUT_WINDOW_MS) this.admitTimes.shift();
    const elapsed = this.openedAt ? Math.min(THROUGHPUT_WINDOW_MS, now - this.openedAt) : 0;
    // primul lot intră instantaneu; debitul real se vede după ce încep să se elibereze locuri
    const sinceFirstLot = this.admitTimes.length - Math.min(this.admitTimes.length, this.batchSize);
    if (elapsed > 10_000 && sinceFirstLot > 20) return sinceFirstLot / (elapsed / 1000);
    return this.batchSize / ((this.windowMs * 0.25) / 1000); // estimare: o sesiune de cumpărare ≈ 25% din fereastră
  }

  estimateWaitSec(position, phase, now) {
    const untilOpen = phase === 'waiting' ? Math.max(0, this.opensAt - now) / 1000 : 0;
    if (this.admission === 'rolling') {
      const free = Math.max(0, this.batchSize - this.active.size);
      const ahead = Math.max(0, position - (phase === 'waiting' ? this.batchSize : free));
      return Math.round(untilOpen + ahead / this.admitRate(now));
    }
    const wavesAhead = Math.ceil(position / this.batchSize) - (this.active.size ? 0 : 1);
    return Math.round(untilOpen + (Math.max(0, wavesAhead) * this.avgWaveMs()) / 1000);
  }

  status(entry, now = Date.now()) {
    const phase = this.phase(now);
    const base = {
      dropId: this.id,
      token: entry.token,
      state: entry.state,
      phase,
      admission: this.admission,
      price: this.price,
      maxPerUser: this.maxPerUser,
      bought: entry.bought,
      held: entry.held,
      available: this.available(),
      opensAt: this.opensAt,
      redraws: entry.redraws,
    };
    if (entry.state === 'waiting') {
      if (phase === 'soldout') return { ...base, state: 'soldout', pollMs: 0 };
      const position = this.rank(entry) + 1;
      const ticketsLeft = this.stock - this.sold;
      const chance = position * 1.25 <= ticketsLeft ? 'mare' : position <= ticketsLeft * 1.5 ? 'medie' : 'mică';
      const near = this.admission === 'rolling' ? Math.max(50, this.batchSize / 5) : this.batchSize;
      return {
        ...base,
        position,
        total: this.waiting.length,
        estimatedWaitSec: phase === 'open' || phase === 'waiting' ? this.estimateWaitSec(position, phase, now) : null,
        chance,
        pollMs: position <= near ? 1000 : position <= near * 3 ? 2000 : 4000,
      };
    }
    if (entry.state === 'admitted') {
      return { ...base, wave: entry.wave, admitSeq: entry.admitSeq, expiresAt: entry.expiresAt, remainingMs: Math.max(0, entry.expiresAt - now), pollMs: 5000 };
    }
    return { ...base, pollMs: 0 };
  }

  avgWaveMs() {
    const done = this.stats.waves.filter((w) => w.endedAt);
    if (!done.length) return this.windowMs * 0.5;
    return done.reduce((s, w) => s + (w.endedAt - w.startedAt), 0) / done.length;
  }

  // ------------------------------------------------------------------ admitere
  tick(now = Date.now()) {
    if (this.closed) return;
    if (!this.openedAt && now >= this.opensAt) {
      this.openedAt = now;
      this.stats.openedAt = now;
    }
    if (!this.openedAt) return;
    for (const e of this.active) if (e.expiresAt <= now) this.finish(e, 'expired', now);
    if (this.sold >= this.stock) {
      if (!this.stats.soldOutAt) this.stats.soldOutAt = now;
      return;
    }
    if (!this.waiting.length || this.available() <= 0) return;
    if (this.admission === 'rolling') {
      const free = this.batchSize - this.active.size;
      // nu admitem mai mulți oameni decât bilete rămase (+10% pentru cei care renunță),
      // ca nimeni să nu aștepte degeaba și să afle abia la final că s-au epuizat
      let undecided = 0;
      for (const e of this.active) if (!e.held) undecided++;
      const room = Math.floor(this.available() * OVERBOOK) - undecided;
      const n = Math.min(free, room);
      if (n > 0) this.admit(now, n);
    } else if (this.active.size === 0) {
      this.wave++;
      this.admit(now, this.batchSize);
    }
  }

  admit(now, n) {
    const batch = this.waiting.splice(0, n);
    for (const e of batch) {
      const seq = ++this.admittedSeq;
      const block = this.admission === 'waves' ? this.wave : Math.ceil(seq / this.batchSize);
      let w = this.stats.waves[block - 1];
      if (!w) w = this.stats.waves[block - 1] = { wave: block, size: 0, pending: 0, startedAt: now, lastAdmitAt: now, endedAt: null, sold: 0, expired: 0, left: 0, stockAtStart: this.stock - this.sold };
      w.size++;
      w.pending++;
      w.lastAdmitAt = now;
      e.state = 'admitted';
      e.admittedAt = now;
      e.expiresAt = now + this.windowMs;
      e.wave = block;
      e.admitSeq = seq;
      this.active.add(e);
      this.admitTimes.push(now);
    }
    this.stats.admitted += batch.length;
  }

  finish(e, state, now = Date.now()) {
    if (e.held) {
      this.heldTotal -= e.held;
      e.held = 0;
    }
    e.state = state;
    this.active.delete(e);
    const w = this.stats.waves[e.wave - 1];
    if (state === 'expired') {
      this.stats.expired++;
      if (w) w.expired++;
    }
    if (state === 'left') {
      this.stats.left++;
      if (w) w.left++;
    }
    if (w) {
      w.pending--;
      const complete = this.admission === 'waves' || w.size === this.batchSize || !this.waiting.length;
      if (w.pending === 0 && complete && !w.endedAt) w.endedAt = now;
    }
  }

  hold(entry, qty, now = Date.now()) {
    if (entry.state !== 'admitted' || entry.expiresAt <= now) throw Object.assign(new Error('Fereastra ta de cumpărare a expirat.'), { status: 410 });
    const max = this.maxPerUser - entry.bought;
    if (!Number.isInteger(qty) || qty < 1 || qty > max) throw Object.assign(new Error(`Poți cumpăra între 1 și ${max} bilete.`), { status: 400 });
    const available = this.available() + entry.held;
    if (available <= 0) throw Object.assign(new Error('Biletele s-au epuizat.'), { status: 409, soldout: true });
    const q = Math.min(qty, available);
    this.heldTotal += q - entry.held;
    entry.held = q;
    return { held: q, partial: q < qty };
  }

  /** Confirmă cumpărarea biletelor ținute. Returnează cantitatea vândută. Atomic (single-thread). */
  commit(entry, now = Date.now()) {
    if (entry.state !== 'admitted' || entry.expiresAt <= now) throw Object.assign(new Error('Fereastra ta de cumpărare a expirat.'), { status: 410 });
    if (!entry.held) throw Object.assign(new Error('Alege mai întâi numărul de bilete.'), { status: 400 });
    const qty = entry.held;
    this.sold += qty;
    this.heldTotal -= qty;
    entry.held = 0;
    entry.bought += qty;
    this.stats.purchases++;
    this.stats.ticketsSold += qty;
    const w = this.stats.waves[entry.wave - 1];
    if (w) w.sold += qty;
    this.finish(entry, 'done', now);
    if (this.sold >= this.stock && !this.stats.soldOutAt) this.stats.soldOutAt = now;
    return qty;
  }

  leave(entry, now = Date.now()) {
    if (entry.state === 'waiting') {
      this.removeWaiting(entry);
      entry.state = 'left';
      this.stats.left++;
    } else if (entry.state === 'admitted') this.finish(entry, 'left', now);
  }

  summary(now = Date.now()) {
    return {
      id: this.id,
      title: this.title,
      eventSlug: this.eventSlug,
      eventTitle: this.eventTitle,
      tierId: this.tierId,
      tierName: this.tierName,
      price: this.price,
      audience: this.audience,
      admission: this.admission,
      phase: this.phase(now),
      opensAt: this.opensAt,
      waitingRoomAt: this.waitingRoomAt,
      registrationUntil: this.registrationUntil,
      stock: this.stock,
      sold: this.sold,
      available: this.available(),
      batchSize: this.batchSize,
      windowMs: this.windowMs,
      maxPerUser: this.maxPerUser,
      waiting: this.waiting.length,
      active: this.active.size,
      admittedPerMin: this.openedAt ? Math.round(this.admitRate(now) * 60) : 0,
      registrations: this.registrations.size,
      wave: this.wave,
      palette: this.palette,
    };
  }

  adminStats(now = Date.now()) {
    return { ...this.summary(now), heldTotal: this.heldTotal, admittedTotal: this.admittedSeq, stats: this.stats, entries: this.entries.size };
  }
}

export class DropManager {
  constructor() {
    this.drops = new Map();
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const d of this.drops.values()) d.tick(now);
    }, 200);
    this.timer.unref?.();
  }
  create(cfg) {
    const d = new Drop(cfg);
    this.drops.set(d.id, d);
    return d;
  }
  get(id) {
    return this.drops.get(id);
  }
  list() {
    return [...this.drops.values()];
  }
  activeFor(eventSlug, tierId) {
    return this.list().find((d) => d.eventSlug === eventSlug && d.tierId === tierId && !d.loadtest && !['closed', 'soldout'].includes(d.phase()));
  }
}
