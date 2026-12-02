import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { store } from '../lib/store.js';
import { fail, validate, str, uid, ah } from '../lib/http.js';
import { sign, publicUser, requireUser, ensureUserFields } from '../lib/auth.js';

// Carduri de test acceptate pentru „card salvat”. Nu se colectează niciodată numere reale de card:
// în producție, cardul se salvează ca token la procesatorul de plăți (ex. BT iPay), iar aici ajunge doar tokenul.
const DEMO_CARDS = { visa: { brand: 'Visa', last4: '4242' }, mastercard: { brand: 'Mastercard', last4: '4444' } };

export default function account() {
  const r = Router();

  r.post('/auth/register', ah(async (req, res) => {
    const b = req.body || {};
    const fields = validate(b, {
      firstName: { required: true, min: 2 },
      lastName: { required: true, min: 2 },
      email: { required: true, email: true },
      password: { required: true, min: 8, msg: 'Parola trebuie să aibă minim 8 caractere' },
    });
    if (fields) return fail(res, 422, 'Verifică câmpurile marcate.', fields);
    const email = str(b.email, 160).toLowerCase();
    if (store.find('users', (u) => u.email === email)) return fail(res, 409, 'Există deja un cont cu acest email.', { email: 'Email deja folosit' });
    const user = ensureUserFields(store.insert('users', {
      id: uid(),
      email,
      firstName: str(b.firstName, 60),
      lastName: str(b.lastName, 60),
      phone: str(b.phone, 30),
      newsletter: Boolean(b.newsletter),
      passwordHash: await bcrypt.hash(String(b.password), 10),
      createdAt: new Date().toISOString(),
    }));
    res.status(201).json({ token: sign(user), user: publicUser(user) });
  }));

  r.post('/auth/login', ah(async (req, res) => {
    const email = str(req.body?.email, 160).toLowerCase();
    const user = store.find('users', (u) => u.email === email);
    if (!user || !(await bcrypt.compare(String(req.body?.password || ''), user.passwordHash))) return fail(res, 401, 'Email sau parolă greșită.');
    ensureUserFields(user);
    res.json({ token: sign(user), user: publicUser(user) });
  }));

  r.get('/auth/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

  r.patch('/me', requireUser, (req, res) => {
    const b = req.body || {};
    if ('newsletter' in b) req.user.newsletter = Boolean(b.newsletter);
    if ('phone' in b) req.user.phone = str(b.phone, 30);
    store.touch();
    res.json({ user: publicUser(req.user) });
  });

  r.post('/me/card', requireUser, (req, res) => {
    const card = DEMO_CARDS[req.body?.brand];
    if (!card) return fail(res, 400, 'Card de test necunoscut.');
    req.user.savedCard = { ...card, token: `tok_demo_${uid().slice(0, 8)}`, savedAt: new Date().toISOString() };
    store.touch();
    res.json({ user: publicUser(req.user) });
  });
  r.delete('/me/card', requireUser, (req, res) => {
    req.user.savedCard = null;
    store.touch();
    res.json({ user: publicUser(req.user) });
  });

  r.get('/me/notifications', requireUser, (req, res) => {
    const list = store
      .filter('notifications', (n) => n.userId === req.user.id || n.email === req.user.email)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 50);
    res.json(list);
  });
  r.post('/me/notifications/read', requireUser, (req, res) => {
    for (const n of store.all('notifications')) if (n.userId === req.user.id || n.email === req.user.email) n.read = true;
    store.touch();
    res.json({ ok: true });
  });

  return r;
}
