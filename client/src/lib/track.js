// Tracking first-party + pixeli de reclame, strict după consimțământul din bannerul de cookies:
//   • statistici (first-party + Google Analytics 4) → doar cu acord „Statistici”
//   • Meta Pixel / TikTok Pixel                     → doar cu acord „Marketing”
// Atribuirea campaniilor (utm_*) se păstrează 30 de zile și se trimite cu comanda.
import { api, storage } from './api.js';

const consent = () => storage.get('nb_cookies') || {};

export function visitorId() {
  let v = storage.get('nb_visitor');
  if (!v) {
    v = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : String(Math.random()).slice(2);
    storage.set('nb_visitor', v);
  }
  return v;
}

/** Salvează parametrii UTM ai vizitei (last-touch, 30 de zile). */
export function captureUtm() {
  try {
    const q = new URLSearchParams(window.location.search);
    const utm = { source: q.get('utm_source'), medium: q.get('utm_medium'), campaign: q.get('utm_campaign'), content: q.get('utm_content'), term: q.get('utm_term') };
    if (utm.source || utm.campaign) {
      storage.set('nb_utm', { ...utm, landing: window.location.pathname, referrer: document.referrer || null, until: Date.now() + 30 * 86_400_000 });
    }
  } catch {
    /* ignorat */
  }
}

export function attribution() {
  const u = storage.get('nb_utm');
  const base = u && u.until > Date.now() ? { source: u.source, medium: u.medium, campaign: u.campaign, content: u.content, term: u.term, landing: u.landing, referrer: u.referrer } : {};
  return consent().stats ? { ...base, visitor: visitorId() } : base;
}

// ------------------------------------------------------------------ pixeli
let pixels = null;
let loaded = { meta: false, tiktok: false, ga: false };

function loadScript(src) {
  const s = document.createElement('script');
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

export async function initPixels() {
  if (!pixels) {
    try {
      pixels = await api('/marketing/pixels'); // cu x-tenant: pixelii magazinului organizatorului
    } catch {
      pixels = {};
    }
  }
  const c = consent();
  if (c.marketing && pixels.metaPixelId && !loaded.meta) {
    /* eslint-disable */
    !(function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; })(window, document);
    /* eslint-enable */
    loadScript('https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', pixels.metaPixelId);
    window.fbq('track', 'PageView');
    loaded.meta = true;
  }
  if (c.marketing && pixels.tiktokPixelId && !loaded.tiktok) {
    window.ttq = window.ttq || [];
    const ttq = window.ttq;
    ttq.methods = ['page', 'track', 'identify'];
    ttq.methods.forEach((m) => (ttq[m] = (...args) => ttq.push([m, ...args])));
    loadScript(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(pixels.tiktokPixelId)}&lib=ttq`);
    ttq.page();
    loaded.tiktok = true;
  }
  if (c.stats && pixels.ga4Id && !loaded.ga) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      window.dataLayer.push(arguments); // eslint-disable-line prefer-rest-params
    };
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(pixels.ga4Id)}`);
    window.gtag('js', new Date());
    window.gtag('config', pixels.ga4Id);
    loaded.ga = true;
  }
}

const PIXEL_EVENTS = { event_view: ['ViewContent', 'ViewContent', 'view_item'], add_to_cart: ['AddToCart', 'AddToCart', 'add_to_cart'], checkout_start: ['InitiateCheckout', 'InitiateCheckout', 'begin_checkout'], purchase: ['Purchase', 'CompletePayment', 'purchase'] };

/** Eveniment de tracking: first-party (cu acord pentru statistici) + pixeli (fiecare cu acordul lui). */
export function track(type, { slug, value, orderId } = {}) {
  const c = consent();
  if (c.stats && type !== 'purchase') {
    const u = storage.get('nb_utm');
    const body = JSON.stringify({ e: type, v: visitorId(), p: window.location.pathname, s: slug, u: u && u.until > Date.now() ? { source: u.source, campaign: u.campaign } : null });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/t', new Blob([body], { type: 'application/json' }));
      else fetch('/api/t', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
    } catch {
      /* ignorat */
    }
  }
  const map = PIXEL_EVENTS[type];
  if (!map) return;
  const params = { currency: 'RON', ...(value != null ? { value } : {}), ...(slug ? { content_ids: [slug] } : {}) };
  if (loaded.meta && window.fbq) window.fbq('track', map[0], params, orderId ? { eventID: orderId } : undefined); // eventID = dedup cu Conversions API
  if (loaded.tiktok && window.ttq) window.ttq.track(map[1], params);
  if (loaded.ga && window.gtag) window.gtag('event', map[2], { ...params, ...(orderId ? { transaction_id: orderId } : {}) });
}
