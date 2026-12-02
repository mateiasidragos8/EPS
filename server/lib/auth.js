import jwt from 'jsonwebtoken';
import { store } from './store.js';
import { fail, shortCode } from './http.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-schimba-ma-in-productie';
export const ADMIN_KEY = process.env.ADMIN_KEY || 'nibiru-admin';
// trim: valorile setate din unele terminale (ex. PowerShell) pot avea un \r la final
export const DEMO_MODE = process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE?.trim() === '1';

if (process.env.NODE_ENV === 'production') {
  if (!process.env.JWT_SECRET) console.warn('⚠️  Setează JWT_SECRET în producție.');
  if (!process.env.ADMIN_KEY) console.warn('⚠️  Setează ADMIN_KEY în producție.');
}

export const sign = (user) => jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: '30d' });

export const publicUser = (u) =>
  u && {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    phone: u.phone,
    createdAt: u.createdAt,
    newsletter: Boolean(u.newsletter),
    annualPass: Boolean(u.annualPass),
    presalePriority: Boolean(u.presalePriority),
    pastAttendee: isPastAttendee(u),
    savedCard: u.savedCard || null,
    ambassadorCode: u.ambassadorCode,
    friendCode: u.friendCode,
  };

export function isPastAttendee(u) {
  if (!u) return false;
  if (u.pastAttendee) return true;
  return Boolean(store.find('pastAttendees', (p) => p.email === u.email));
}

/** Completează câmpurile adăugate în versiunile noi pentru conturile vechi. */
export function ensureUserFields(u) {
  let changed = false;
  if (!u.ambassadorCode) {
    u.ambassadorCode = `${(u.firstName || 'FAN').normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase()}${shortCode(4)}`;
    changed = true;
  }
  if (!u.friendCode) {
    u.friendCode = shortCode(6);
    changed = true;
  }
  if (changed) store.touch();
  return u;
}

export function readUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return null;
  try {
    const { sub } = jwt.verify(token, JWT_SECRET);
    const u = store.find('users', (x) => x.id === sub);
    return u ? ensureUserFields(u) : null;
  } catch {
    return null;
  }
}

export const requireUser = (req, res, next) => {
  const user = readUser(req);
  if (!user) return fail(res, 401, 'Trebuie să fii autentificat.');
  req.user = user;
  next();
};

export const requireAdmin = (req, res, next) => {
  if (req.headers['x-admin-key'] !== ADMIN_KEY) return fail(res, 403, 'Cheie de administrator invalidă.');
  next();
};
