// Conturi de test pentru demo: create automat la pornire (doar în modul demo)
// și afișate pe paginile de login, ca prototipul să poată fi încercat imediat.
import bcrypt from 'bcryptjs';
import { store } from './store.js';
import { uid } from './http.js';
import { ADMIN_KEY, DEMO_MODE, ensureUserFields } from './auth.js';
import { ROLES } from './organizers.js';
import { seedTenants } from './tenants.js';

export const DEMO_PASSWORD = 'demo-parola-123';
const DEMO_TENANT = 'galaxia';

/** role = rolul în portalul organizatorului (magazinul Galaxia Festival); null = doar cumpărător */
export const DEMO_ACCOUNTS = [
  { email: 'test@nibiru.test', firstName: 'Ana', lastName: 'Test', role: 'owner', label: 'Organizator (proprietar)', hint: 'Portal organizator, evenimente, rapoarte, decont' },
  { email: 'manager@nibiru.test', firstName: 'Mihai', lastName: 'Manager', role: 'manager', label: 'Colaborator — manager', hint: 'Gestionează evenimente, fără setări de cont' },
  { email: 'casier@nibiru.test', firstName: 'Ioana', lastName: 'Casier', role: 'cashier', label: 'Colaborator — casier', hint: 'Casa de bilete (vânzare la fața locului)' },
  { email: 'scanner@nibiru.test', firstName: 'Radu', lastName: 'Poartă', role: 'scanner', label: 'Colaborator — control acces', hint: 'Scanarea biletelor la intrare' },
  { email: 'client@nibiru.test', firstName: 'Elena', lastName: 'Client', role: null, label: 'Cumpărător', hint: 'Cumpără bilete, portofel, prieteni, revânzare' },
  { email: 'vanzator.demo@nibiru.test', firstName: 'Vânzător', lastName: 'Demo', role: null, label: 'Cumpărător cu bilete la revânzare', hint: 'Are deja 3 bilete VIP, 2 listate la revânzare' },
];

/**
 * ID fix pentru fiecare cont demo: pe Vercel pot rula mai multe instanțe, fiecare cu propria memorie;
 * cu ID-uri fixe, tokenul de logare primit de la o instanță e valid și pe celelalte.
 */
export const demoUserId = (email) => `demo-${email.split('@')[0].replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;

export function seedDemoAccounts() {
  if (!DEMO_MODE) return;
  seedTenants();
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 8);
  for (const a of DEMO_ACCOUNTS) {
    let u = store.find('users', (x) => x.email === a.email);
    if (!u) {
      u = store.insert('users', {
        id: demoUserId(a.email),
        email: a.email,
        firstName: a.firstName,
        lastName: a.lastName,
        phone: '',
        passwordHash: hash,
        createdAt: new Date().toISOString(),
        demo: true,
      });
    }
    ensureUserFields(u);
    if (a.role && store.find('tenants', (t) => t.slug === DEMO_TENANT) && !store.find('orgMembers', (m) => m.tenant === DEMO_TENANT && m.userId === u.id)) {
      store.insert('orgMembers', { id: uid(), tenant: DEMO_TENANT, userId: u.id, email: u.email, role: a.role, createdAt: new Date().toISOString() });
    }
  }
}

/** Lista afișată în interfață; în afara modului demo nu se expune nimic. */
export function demoAccountsView() {
  if (!DEMO_MODE) return null;
  return {
    password: DEMO_PASSWORD,
    tenant: DEMO_TENANT,
    adminKey: process.env.DEMO_HIDE_ADMIN_KEY === '1' ? null : ADMIN_KEY,
    accounts: DEMO_ACCOUNTS.map(({ email, role, label, hint }) => ({ email, role, roleName: role ? ROLES[role] : null, label, hint })),
  };
}
