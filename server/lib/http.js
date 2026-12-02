import crypto from 'node:crypto';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const fail = (res, status, error, fields) => res.status(status).json({ error, fields });
export const uid = () => crypto.randomUUID();
export const shortCode = (n = 6) =>
  Array.from(crypto.randomBytes(n), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function validate(body, rules) {
  const fields = {};
  for (const [key, rule] of Object.entries(rules)) {
    const v = body?.[key];
    if (rule.required && (v === undefined || v === null || v === '' || v === false)) fields[key] = rule.msg || 'Câmp obligatoriu';
    else if (rule.email && v && !EMAIL_RE.test(String(v))) fields[key] = 'Adresă de email invalidă';
    else if (rule.min && typeof v === 'string' && v.trim().length < rule.min) fields[key] = rule.msg || `Minim ${rule.min} caractere`;
  }
  return Object.keys(fields).length ? fields : null;
}

/** Wrapper pentru handler-e async: erorile ajung la middleware-ul de erori. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
