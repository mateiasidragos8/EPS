// TOTP pe HMAC-SHA256, identic cu serverul (server/lib/tickets.js). Rulează local în browser,
// deci QR-ul dinamic funcționează și fără internet (semnal saturat la festival).

const hexToBytes = (hex) => new Uint8Array(hex.match(/.{2}/g).map((b) => parseInt(b, 16)));
const keyCache = new Map();

async function key(secretHex) {
  if (!keyCache.has(secretHex)) {
    keyCache.set(secretHex, crypto.subtle.importKey('raw', hexToBytes(secretHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  }
  return keyCache.get(secretHex);
}

export async function totp(secretHex, step) {
  const msg = new ArrayBuffer(8);
  new DataView(msg).setBigUint64(0, BigInt(step));
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secretHex), msg));
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 100_000_000).padStart(8, '0');
}

export const currentStep = (stepSeconds, now = Date.now()) => Math.floor(now / 1000 / stepSeconds);

export async function qrPayload(ticketId, secretHex, stepSeconds) {
  const step = currentStep(stepSeconds);
  return { payload: `NB1:${ticketId}:${step}:${await totp(secretHex, step)}`, step, expiresIn: stepSeconds - (Math.floor(Date.now() / 1000) % stepSeconds) };
}
