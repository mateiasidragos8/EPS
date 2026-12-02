// Calculul statisticilor (panoul platformei și portalul organizatorului).
// Pentru un organizator (`slugs` = evenimentele lui): doar comenzile și liniile acestor evenimente, vizitatorii
// sunt cei care au văzut paginile lor de eveniment, iar codurile promo sunt cele ale organizatorului.
import { store } from './store.js';

export const RANGES = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };
const round2 = (n) => Math.round(n * 100) / 100;
const lineSlug = (l) => l.slug || l.quote?.festivalSlug || null;

export function computeAnalytics(ctx, { range: rangeIn = '7d', event = null, tenant = null, slugs = null, promoTenant = null, includeLoadtest = false } = {}) {
  const now = Date.now();
  const range = RANGES[rangeIn] ? rangeIn : rangeIn === 'all' ? 'all' : '7d';
  const span = RANGES[range] ?? null;
  const from = span ? now - span : 0;
  const scope = slugs ? new Set(slugs) : null;
  if (event && scope && !scope.has(event)) event = null;

  const lineMatches = (l) => (event ? lineSlug(l) === event || l.slug === event : scope ? scope.has(lineSlug(l)) : true);
  const orderOk = (o) => o.status === 'paid' && (includeLoadtest || !['loadtest', 'seed'].includes(o.source)) && (!tenant || o.tenant === tenant) && o.lines.some(lineMatches);
  const allPaid = store.filter('orders', orderOk);
  const t = (o) => new Date(o.paidAt || o.createdAt).getTime();
  const inRange = allPaid.filter((o) => t(o) >= from);
  const prev = span ? allPaid.filter((o) => t(o) >= from - span && t(o) < from) : [];

  const revenueOf = (o) => (event || scope ? o.lines.filter(lineMatches).reduce((s, l) => s + l.total, 0) : o.total);
  const ticketsOf = (o) => o.lines.filter(lineMatches).reduce((s, l) => s + (['addon', 'upgrade'].includes(l.type) ? 0 : l.persons ?? l.qty ?? 1), 0);
  const sum = (arr, f) => round2(arr.reduce((s, o) => s + f(o), 0));
  const kpi = (list) => ({ revenue: sum(list, revenueOf), orders: list.length, tickets: sum(list, ticketsOf) });
  const cur = kpi(inRange);
  const before = kpi(prev);
  const delta = (a, b) => (span && b ? Math.round(((a - b) / b) * 1000) / 10 : null);

  // tracking (cu acord pentru statistici)
  const evs = store.all('trackEvents').filter((e) => e.at >= from && (event ? !e.slug || e.slug === event : scope ? e.slug && scope.has(e.slug) : true));
  const uniq = (type) => new Set(evs.filter((e) => e.type === type && (!event || type === 'page_view' || e.slug === event)).map((e) => e.visitor)).size;
  const topType = scope && !event ? 'event_view' : 'page_view'; // la organizator: vizitatorii paginilor lui de eveniment
  const visitors = uniq(topType);
  const tracked = new Set(evs.filter((e) => e.type === topType).map((e) => e.visitor));
  const buyers = new Set(inRange.map((o) => o.attribution?.visitor).filter((v) => v && tracked.has(v))).size;
  const activeNow = new Set(store.all('trackEvents').filter((e) => now - e.at < 5 * 60_000 && (!scope || (e.slug && scope.has(e.slug)))).map((e) => e.visitor)).size;

  // seria temporală
  const hourly = range === '24h';
  const bucketMs = hourly ? 3_600_000 : 86_400_000;
  const start = span ? from : Math.max(now - 90 * 86_400_000, Math.min(now, ...allPaid.map(t)));
  const nBuckets = Math.max(1, Math.min(hourly ? 24 : 90, Math.ceil((now - start) / bucketMs)));
  const series = Array.from({ length: nBuckets }, (_, i) => ({ t: new Date(now - (nBuckets - i) * bucketMs).toISOString(), revenue: 0, tickets: 0, orders: 0 }));
  for (const o of inRange) {
    const idx = nBuckets - 1 - Math.floor((now - t(o)) / bucketMs);
    if (idx >= 0 && idx < nBuckets) {
      series[idx].revenue = round2(series[idx].revenue + revenueOf(o));
      series[idx].tickets += ticketsOf(o);
      series[idx].orders++;
    }
  }

  const group = (list, keyFn) => {
    const m = new Map();
    for (const o of list) {
      const k = keyFn(o);
      if (!k) continue;
      const g = m.get(k) || { key: k, orders: 0, revenue: 0 };
      g.orders++;
      g.revenue = round2(g.revenue + revenueOf(o));
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.revenue - a.revenue);
  };
  const SOURCE = { web: 'Site', drop: 'Coadă / drop', assistant: 'Asistent AI', squad: 'Squad Mode', resale: 'Revânzare oficială', loadtest: 'Test încărcare', 'box-office': 'Casa de bilete', upgrade: 'Upgrade-uri' };
  const channel = (o) => (o.ref ? 'Ambasadori' : o.attribution?.source ? `utm: ${o.attribution.source}` : SOURCE[o.source] || o.source || 'Site');
  const types = new Map();
  for (const o of inRange)
    for (const l of o.lines.filter(lineMatches)) {
      const k = `${l.title}${l.tierName && l.type !== 'promenada' && l.type !== 'seats' && l.type !== 'upgrade' ? ` · ${l.tierName}` : l.type === 'upgrade' ? ' · upgrade' : ''}`;
      const g = types.get(k) || { key: k, qty: 0, revenue: 0 };
      g.qty += l.persons ?? l.qty ?? 1;
      g.revenue = round2(g.revenue + l.total);
      types.set(k, g);
    }

  // prognoză (doar pentru un eveniment cu stoc pe categorii)
  let forecast = null;
  const ev = event && ctx.events.find((e) => e.slug === event);
  if (ev) {
    const inv = store.filter('inventory', (i) => i.id.startsWith(`${ev.slug}:`));
    const capacity = inv.reduce((s, i) => s + i.capacity, 0);
    const sold = inv.reduce((s, i) => s + i.sold, 0);
    const last7 = allPaid.filter((o) => t(o) >= now - 7 * 86_400_000).reduce((s, o) => s + ticketsOf(o), 0) / 7;
    const daysTo = Math.max(0, Math.ceil((new Date(`${ev.start}T12:00:00`).getTime() - now) / 86_400_000));
    const projected = Math.min(capacity, Math.round(sold + last7 * daysTo));
    const sellOutInDays = last7 > 0 && sold < capacity ? Math.ceil((capacity - sold) / last7) : null;
    const scanned = store.filter('tickets', (x) => x.eventSlug === ev.slug && x.scans.length).length;
    const issued = store.filter('tickets', (x) => x.eventSlug === ev.slug && !['resold', 'upgraded', 'exchanged', 'refunded'].includes(x.status)).length;
    forecast = { event: ev.title, capacity, sold, velocityPerDay: round2(last7), daysToEvent: daysTo, projectedSold: projected, projectedPct: capacity ? Math.round((projected / capacity) * 100) : null, sellOutDate: sellOutInDays !== null && sellOutInDays <= daysTo ? new Date(now + sellOutInDays * 86_400_000).toISOString().slice(0, 10) : null, checkInRate: issued ? Math.round((scanned / issued) * 100) : null };
  }

  // intrări la porți (ultimele 24h, pe ore)
  const entries = Array.from({ length: 24 }, (_, i) => ({ t: new Date(now - (24 - i) * 3_600_000).toISOString(), scans: 0 }));
  for (const tk of store.all('tickets')) {
    if (event ? tk.eventSlug !== event : scope && !scope.has(tk.eventSlug)) continue;
    for (const s of tk.scans) {
      const idx = 23 - Math.floor((now - new Date(s.at).getTime()) / 3_600_000);
      if (idx >= 0 && idx < 24) entries[idx].scans++;
    }
  }

  const eventList = scope ? ctx.events.filter((e) => scope.has(e.slug)) : ctx.events.filter((e) => ['festival', 'arena', 'seated', 'berarie'].includes(e.category));
  return {
    range,
    event: ev ? { slug: ev.slug, title: ev.title } : null,
    kpis: {
      ...cur,
      aov: cur.orders ? round2(cur.revenue / cur.orders) : 0,
      conversion: visitors ? Math.round((buyers / visitors) * 1000) / 10 : null,
      visitors,
      activeNow,
      deltas: { revenue: delta(cur.revenue, before.revenue), orders: delta(cur.orders, before.orders), tickets: delta(cur.tickets, before.tickets) },
    },
    series,
    bucket: hourly ? 'hour' : 'day',
    funnel: [
      { step: scope && !event ? 'Au văzut un eveniment' : 'Vizitatori', value: visitors },
      ...(scope && !event ? [] : [{ step: 'Au văzut un eveniment', value: uniq('event_view') }]),
      { step: 'Au adăugat în coș', value: uniq('add_to_cart') },
      { step: 'Au început checkout', value: uniq('checkout_start') },
      { step: 'Au cumpărat', value: buyers },
    ],
    untrackedOrders: cur.orders - buyers,
    channels: group(inRange, channel).slice(0, 8),
    campaigns: group(inRange, (o) => o.attribution?.campaign)
      .slice(0, 8)
      .map((c) => ({ ...c, id: c.key, key: c.key === 'abandoned-cart' ? 'Automat: coș abandonat' : store.find('mktCampaigns', (x) => x.id === c.key)?.name || c.key })),
    types: [...types.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8),
    cities: group(inRange, (o) => o.customer?.city || o.customer?.county || null).slice(0, 8),
    promos: store.all('promoCodes').filter((p) => p.uses && (!scope || (promoTenant && p.tenant === promoTenant) || (p.eventSlugs || []).some((s) => scope.has(s)))).sort((a, b) => b.uses - a.uses).slice(0, 6).map((p) => ({ code: p.code, uses: p.uses, revenue: p.revenue || 0 })),
    live: allPaid.sort((a, b) => t(b) - t(a)).slice(0, 8).map((o) => ({ at: o.paidAt || o.createdAt, who: `${o.customer.firstName || 'Client'} ${(o.customer.lastName || '')[0] || ''}.`.trim(), city: o.customer.city || '', what: o.lines.filter(lineMatches).map((l) => `${l.persons ?? l.qty ?? 1}× ${l.title}`).join(', '), total: round2(revenueOf(o)), source: channel(o) })),
    forecast,
    entries,
    events: eventList.map((e) => ({ slug: e.slug, title: e.title })),
  };
}
