// Server MCP pentru organizatori (Streamable HTTP, un singur endpoint: POST /api/mcp).
//
// Compatibil cu ambele generații de clienți:
//  • moderne (protocol 2026-07-28): fără sesiune; fiecare cerere poartă versiunea în _meta și în antete
//    (MCP-Protocol-Version, Mcp-Method, Mcp-Name), plus server/discover;
//  • vechi (2025-03-26 … 2025-11-25): handshake `initialize`.
// Autentificare: token de acces al organizatorului (Bearer), creat în portal, sau OAuth 2.1 cu PKCE
// (pentru conectorii din Claude / alți clienți care se conectează cu „Login cu NIBIRU”).
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { store } from '../lib/store.js';
import { fail, str, uid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { requireOrg, membership } from '../lib/organizers.js';
import { TOOLS, PROMPTS, toolsFor, callTool } from '../lib/mcp-tools.js';

const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SERVER_INFO = { name: 'nibiru-organizator', title: 'NIBIRU — portalul organizatorului', version: '1.0.0' };
const INSTRUCTIONS =
  'Instrumente pentru un singur organizator de evenimente de pe platforma de ticketing NIBIRU. Începe cu list_events. Datele despre cumpărători sunt doar agregate. Instrumentele de scriere creează ciorne (evenimente nepublicate, campanii netrimise) sau setări pe care organizatorul le poate vedea în portal; cere confirmarea utilizatorului înainte de orice scriere. Sumele sunt în RON, datele în format YYYY-MM-DD.';
const SCOPES = { read: 'nibiru:read', write: 'nibiru:write' };
const ACCESS_TTL = 3600; // secunde
const REFRESH_TTL = 30 * 86_400_000;
const CODE_TTL = 10 * 60_000;

const PORT = Number(process.env.PORT) || 4000;
const API_URL = (process.env.PUBLIC_API_URL || process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
export const MCP_URL = `${API_URL}/api/mcp`;
const RESOURCE_METADATA = `${API_URL}/.well-known/oauth-protected-resource/api/mcp`;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const randomToken = (prefix) => `${prefix}${crypto.randomBytes(32).toString('base64url')}`;

// ------------------------------------------------------------------ tokenuri
export function issueToken({ tenant, scope, name, kind = 'api', userId = null, clientId = null, clientName = null, resource = null, ttl = null, withRefresh = false }) {
  const token = randomToken('nbo_');
  const refresh = withRefresh ? randomToken('nbr_') : null;
  const doc = store.insert('orgTokens', {
    id: uid(), tenant, scope, name, kind, userId, clientId, clientName, resource,
    hash: sha(token), prefix: token.slice(0, 10), refreshHash: refresh ? sha(refresh) : null,
    expiresAt: ttl ? new Date(Date.now() + ttl * 1000).toISOString() : null,
    refreshExpiresAt: refresh ? new Date(Date.now() + REFRESH_TTL).toISOString() : null,
    createdAt: new Date().toISOString(), lastUsedAt: null, revokedAt: null,
  });
  store.touch();
  return { token, refresh, doc };
}
function tokenFromHeader(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  if (!m) return null;
  const doc = store.find('orgTokens', (t) => t.hash === sha(m[1]));
  if (!doc || doc.revokedAt || (doc.expiresAt && Date.parse(doc.expiresAt) < Date.now())) return null;
  if (doc.resource && doc.resource !== MCP_URL) return null; // tokenul trebuie emis pentru acest server
  const tenant = store.find('tenants', (t) => t.slug === doc.tenant);
  if (!tenant) return null;
  // un token OAuth e legat de utilizator: dacă nu mai e în echipă, nu mai merge
  if (doc.userId) {
    const u = store.find('users', (x) => x.id === doc.userId);
    const m2 = u && membership(tenant.slug, u);
    if (!m2 || !['owner', 'manager'].includes(m2.role)) return null;
  }
  return { doc, tenant };
}

// ------------------------------------------------------------------ JSON-RPC
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message, data) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
const decodeHeader = (v) => {
  const m = /^=\?base64\?(.*)\?=$/.exec(v || '');
  return m ? Buffer.from(m[1], 'base64').toString('utf8') : v;
};
const allowedOrigin = (origin) => {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return [new URL(APP_URL).origin, new URL(API_URL).origin].includes(u.origin) || ['localhost', '127.0.0.1'].includes(u.hostname);
  } catch {
    return false;
  }
};

// limită de apeluri pe token (protecție la bucle ale agentului)
const RATE = { windowMs: 60_000, max: 120 };
const hits = new Map();
function limited(tokenId) {
  const now = Date.now();
  const list = (hits.get(tokenId) || []).filter((t) => now - t < RATE.windowMs);
  list.push(now);
  hits.set(tokenId, list);
  return list.length > RATE.max;
}

export default function mcp(ctx) {
  const r = Router();

  r.all('/mcp', (req, res, next) => {
    if (req.method === 'POST') return next();
    res.set('Allow', 'POST').status(405).json(rpcError(null, -32000, 'Folosește POST pe acest endpoint (fără flux GET sau sesiuni).'));
  });

  r.post('/mcp', (req, res) => {
    if (!allowedOrigin(req.get('origin'))) return res.status(403).json(rpcError(null, -32000, 'Origin nepermis.'));
    const auth = tokenFromHeader(req);
    if (!auth) {
      res.set('WWW-Authenticate', `Bearer resource_metadata="${RESOURCE_METADATA}", scope="${SCOPES.read}"`);
      return res.status(401).json(rpcError(req.body?.id, -32001, 'Lipsește tokenul de acces sau a expirat. Creează un token în portalul organizatorului (Asistent AI) sau conectează-te cu NIBIRU.'));
    }
    const msg = req.body;
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return res.status(400).json(rpcError(msg?.id, -32600, 'Cerere JSON-RPC invalidă (un singur mesaj pe cerere).'));
    const isNotification = msg.id === undefined || msg.id === null;
    if (isNotification) return res.status(202).end();

    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    const meta = params._meta || {};
    const version = meta['io.modelcontextprotocol/protocolVersion'];
    const header = req.get('mcp-protocol-version');
    const modern = Boolean(version) && msg.method !== 'initialize';
    const send = (status, body) => res.status(status).type('application/json').send(JSON.stringify(body));
    const ok = (result) => send(200, rpcResult(msg.id, modern ? { resultType: 'complete', ...result } : result));

    if (modern) {
      if (!MODERN.includes(version)) return send(400, rpcError(msg.id, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: version }));
      // antetele oglindesc corpul; o nepotrivire e respinsă (rutare sigură prin proxy-uri)
      if (header !== version) return send(400, rpcError(msg.id, -32020, `Header mismatch: MCP-Protocol-Version "${header || ''}" ≠ "${version}"`));
      if (req.get('mcp-method') !== msg.method) return send(400, rpcError(msg.id, -32020, `Header mismatch: Mcp-Method "${req.get('mcp-method') || ''}" ≠ "${msg.method}"`));
      if (['tools/call', 'prompts/get'].includes(msg.method) && decodeHeader(req.get('mcp-name')) !== params.name) return send(400, rpcError(msg.id, -32020, 'Header mismatch: Mcp-Name'));
    } else if (header && ![...LEGACY, ...MODERN].includes(header)) {
      return send(400, rpcError(msg.id, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: header }));
    }

    if (limited(auth.doc.id)) return res.status(429).set('Retry-After', '30').json(rpcError(msg.id, -32000, 'Prea multe apeluri într-un minut. Reîncearcă peste câteva secunde.'));
    auth.doc.lastUsedAt = new Date().toISOString();
    const scope = auth.doc.scope === 'write' ? 'write' : 'read';
    const c = { tenant: auth.tenant, scope, tokenId: auth.doc.id, via: auth.doc.kind === 'oauth' ? auth.doc.clientName || 'OAuth' : auth.doc.name, events: () => ctx.events };
    const capabilities = { tools: { listChanged: false }, prompts: { listChanged: false } };

    switch (msg.method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        return send(200, rpcResult(msg.id, { protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities, serverInfo: SERVER_INFO, instructions: `${INSTRUCTIONS} Organizator: ${auth.tenant.name}.` }));
      }
      case 'server/discover':
        return ok({ supportedVersions: [...MODERN, ...LEGACY], capabilities, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO }, instructions: `${INSTRUCTIONS} Organizator: ${auth.tenant.name}.` });
      case 'ping':
        return ok({});
      case 'tools/list':
        return ok({ tools: toolsFor(scope) });
      case 'tools/call': {
        const out = callTool(c, params.name, params.arguments);
        if (!out) return send(200, rpcError(msg.id, -32602, `Instrument necunoscut sau nepermis cu acest token: ${params.name}`));
        return ok(out);
      }
      case 'prompts/list':
        return ok({ prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) });
      case 'prompts/get': {
        const p = PROMPTS.find((x) => x.name === params.name);
        if (!p) return send(200, rpcError(msg.id, -32602, `Prompt necunoscut: ${params.name}`));
        const missing = p.arguments.filter((x) => x.required && !params.arguments?.[x.name]);
        if (missing.length) return send(200, rpcError(msg.id, -32602, `Lipsește argumentul: ${missing.map((x) => x.name).join(', ')}`));
        return ok({ description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(params.arguments || {}) } }] });
      }
      default:
        return send(modern ? 404 : 200, rpcError(msg.id, -32601, `Method not found: ${msg.method}`));
    }
  });

  // ------------------------------------------------------------------ portal: tokenuri, conexiuni, jurnal
  const OWNER = requireOrg('owner');
  const tokenView = (t) => ({ id: t.id, name: t.name, scope: t.scope, kind: t.kind, clientName: t.clientName, prefix: t.prefix, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, expiresAt: t.kind === 'oauth' ? t.refreshExpiresAt : t.expiresAt });
  r.get('/org/:slug/ai', OWNER, (req, res) => {
    const tokens = store.filter('orgTokens', (t) => t.tenant === req.tenant.slug && !t.revokedAt && (!t.expiresAt || Date.parse(t.expiresAt) > Date.now() || (t.refreshExpiresAt && Date.parse(t.refreshExpiresAt) > Date.now())));
    res.json({
      mcpUrl: MCP_URL,
      oauth: true,
      tokens: tokens.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(tokenView),
      calls: store.filter('mcpCalls', (x) => x.tenant === req.tenant.slug).slice(-40).reverse().map(({ id, tool, ok, error, at, via }) => ({ id, tool, ok, error: error || null, at, via })),
      tools: TOOLS.map((t) => ({ name: t.name, title: t.title, write: Boolean(t.write) })),
      prompts: PROMPTS.map((p) => ({ name: p.name, title: p.title })),
    });
  });
  r.post('/org/:slug/ai/tokens', OWNER, (req, res) => {
    const name = str(req.body?.name, 60) || 'Asistent AI';
    const scope = req.body?.scope === 'write' ? 'write' : 'read';
    const days = Math.max(0, Math.min(365, Number(req.body?.days) || 0));
    const { token, doc } = issueToken({ tenant: req.tenant.slug, scope, name, kind: 'api', userId: null, ttl: days ? days * 86_400 : null });
    res.status(201).json({ token, ...tokenView(doc), note: 'Tokenul se afișează o singură dată. Păstrează-l ca pe o parolă.' });
  });
  r.delete('/org/:slug/ai/tokens/:id', OWNER, (req, res) => {
    const t = store.find('orgTokens', (x) => x.id === req.params.id && x.tenant === req.tenant.slug);
    if (!t) return fail(res, 404, 'Tokenul nu există.');
    t.revokedAt = new Date().toISOString();
    store.touch();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ OAuth 2.1 (PKCE, fără secret de client)
  // Înregistrare dinamică (RFC 7591) — pentru clienții care nu folosesc Client ID Metadata Documents.
  r.post('/oauth/register', (req, res) => {
    const b = req.body || {};
    const uris = (Array.isArray(b.redirect_uris) ? b.redirect_uris : []).map(String).slice(0, 10);
    const validUri = (u) => {
      try {
        const x = new URL(u);
        return x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname));
      } catch {
        return false;
      }
    };
    if (!uris.length || !uris.every(validUri)) return res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris trebuie să fie https (sau http://localhost).' });
    const client = store.insert('oauthClients', { id: uid(), clientId: `nbc_${crypto.randomBytes(16).toString('hex')}`, name: str(b.client_name, 80) || 'Client MCP', uri: str(b.client_uri, 200) || null, redirectUris: uris, kind: 'dcr', createdAt: new Date().toISOString() });
    store.touch();
    res.status(201).json({ client_id: client.clientId, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: client.name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' });
  });

  /** Clientul OAuth: înregistrat dinamic sau descris de un Client ID Metadata Document (client_id = URL https). */
  async function resolveClient(clientId) {
    if (!clientId) return null;
    if (/^https:\/\//.test(clientId)) {
      const cached = store.find('oauthClients', (c) => c.clientId === clientId && c.kind === 'cimd');
      if (cached && Date.now() - Date.parse(cached.fetchedAt) < 3_600_000) return cached;
      try {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 5000);
        const resp = await fetch(clientId, { signal: ac.signal, headers: { Accept: 'application/json' }, redirect: 'error' });
        clearTimeout(t);
        const text = (await resp.text()).slice(0, 65_536);
        const doc = JSON.parse(text);
        if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.length) return null;
        const data = { clientId, name: str(doc.client_name, 80) || new URL(clientId).hostname, uri: str(doc.client_uri, 200) || null, redirectUris: doc.redirect_uris.map(String).slice(0, 10), kind: 'cimd', fetchedAt: new Date().toISOString() };
        if (cached) Object.assign(cached, data);
        else store.insert('oauthClients', { id: uid(), ...data, createdAt: data.fetchedAt });
        store.touch();
        return store.find('oauthClients', (c) => c.clientId === clientId && c.kind === 'cimd');
      } catch {
        return null;
      }
    }
    return store.find('oauthClients', (c) => c.clientId === clientId) || null;
  }

  // pagina de consimțământ (în aplicație) cere detaliile clientului
  r.get('/oauth/client', async (req, res) => {
    const client = await resolveClient(String(req.query.client_id || ''));
    if (!client) return fail(res, 400, 'Aplicația care cere acces nu e înregistrată.');
    const redirect = String(req.query.redirect_uri || '');
    if (!client.redirectUris.includes(redirect)) return fail(res, 400, 'Adresa de întoarcere nu aparține aplicației.');
    res.json({ name: client.name, uri: client.uri, redirectHost: new URL(redirect).host, verified: client.kind === 'cimd' });
  });

  // utilizatorul (logat) aprobă sau refuză; serverul emite codul și adresa de întoarcere
  r.post('/oauth/authorize', requireUser, async (req, res) => {
    const b = req.body || {};
    const client = await resolveClient(b.client_id);
    if (!client || !client.redirectUris.includes(b.redirect_uri)) return fail(res, 400, 'Cerere OAuth invalidă (client sau adresă de întoarcere).');
    const back = new URL(b.redirect_uri);
    if (b.state) back.searchParams.set('state', String(b.state));
    back.searchParams.set('iss', API_URL);
    if (b.decision !== 'approve') {
      back.searchParams.set('error', 'access_denied');
      return res.json({ redirect: back.toString() });
    }
    if (b.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(b.code_challenge || '')) return fail(res, 400, 'Clientul trebuie să folosească PKCE (S256).');
    if (b.resource && String(b.resource).replace(/\/$/, '') !== MCP_URL) return fail(res, 400, 'Resursa cerută nu este acest server.');
    const m = membership(b.org, req.user);
    if (!m || !['owner', 'manager'].includes(m.role)) return fail(res, 403, 'Doar proprietarul sau managerii magazinului pot conecta un asistent.');
    const wantsWrite = String(b.scope || '').split(/\s+/).includes(SCOPES.write) && b.allowWrite !== false;
    const code = randomToken('nbac_');
    store.insert('oauthCodes', { id: uid(), hash: sha(code), clientId: client.clientId, clientName: client.name, redirectUri: b.redirect_uri, challenge: b.code_challenge, tenant: b.org, userId: req.user.id, scope: wantsWrite ? 'write' : 'read', resource: MCP_URL, expiresAt: new Date(Date.now() + CODE_TTL).toISOString(), usedAt: null });
    store.touch();
    back.searchParams.set('code', code);
    res.json({ redirect: back.toString() });
  });

  // schimbul codului / reîmprospătarea (form-urlencoded, ca în OAuth)
  r.post('/oauth/token', express.urlencoded({ extended: false }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = req.body || {};
    const err = (error, description, status = 400) => res.status(status).json({ error, error_description: description });
    const respond = (doc, token, refresh) => res.json({ access_token: token, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: doc.scope === 'write' ? `${SCOPES.read} ${SCOPES.write}` : SCOPES.read });
    if (b.grant_type === 'authorization_code') {
      const row = store.find('oauthCodes', (x) => x.hash === sha(b.code || ''));
      if (!row || row.usedAt || Date.parse(row.expiresAt) < Date.now()) return err('invalid_grant', 'Cod invalid sau expirat.');
      if (row.clientId !== b.client_id || row.redirectUri !== b.redirect_uri) return err('invalid_grant', 'Codul nu aparține acestui client.');
      if (b64url(crypto.createHash('sha256').update(String(b.code_verifier || '')).digest()) !== row.challenge) return err('invalid_grant', 'PKCE: code_verifier greșit.');
      if (b.resource && String(b.resource).replace(/\/$/, '') !== MCP_URL) return err('invalid_target', 'Resursă greșită.');
      row.usedAt = new Date().toISOString();
      const { token, refresh, doc } = issueToken({ tenant: row.tenant, scope: row.scope, name: row.clientName, kind: 'oauth', userId: row.userId, clientId: row.clientId, clientName: row.clientName, resource: MCP_URL, ttl: ACCESS_TTL, withRefresh: true });
      return respond(doc, token, refresh);
    }
    if (b.grant_type === 'refresh_token') {
      const old = store.find('orgTokens', (t) => t.refreshHash && t.refreshHash === sha(b.refresh_token || ''));
      if (!old || old.revokedAt || Date.parse(old.refreshExpiresAt) < Date.now()) return err('invalid_grant', 'Refresh token invalid sau expirat.');
      if (b.client_id && b.client_id !== old.clientId) return err('invalid_grant', 'Tokenul nu aparține acestui client.');
      old.revokedAt = new Date().toISOString(); // rotație: tokenul vechi nu mai poate fi folosit
      const { token, refresh, doc } = issueToken({ tenant: old.tenant, scope: old.scope, name: old.name, kind: 'oauth', userId: old.userId, clientId: old.clientId, clientName: old.clientName, resource: MCP_URL, ttl: ACCESS_TTL, withRefresh: true });
      return respond(doc, token, refresh);
    }
    return err('unsupported_grant_type', 'Sunt acceptate authorization_code și refresh_token.');
  });

  return r;
}

/** Documentele de descoperire OAuth (montate la rădăcina site-ului). */
export function wellKnown() {
  const r = Router();
  const resourceMeta = (_req, res) => res.json({ resource: MCP_URL, authorization_servers: [API_URL], scopes_supported: [SCOPES.read, SCOPES.write], bearer_methods_supported: ['header'], resource_name: 'NIBIRU — portalul organizatorului', resource_documentation: `${APP_URL}/organizator?view=ai` });
  r.get('/.well-known/oauth-protected-resource', resourceMeta);
  r.get('/.well-known/oauth-protected-resource/api/mcp', resourceMeta);
  r.get('/.well-known/oauth-authorization-server', (_req, res) =>
    res.json({
      issuer: API_URL,
      authorization_endpoint: `${APP_URL}/oauth/authorize`,
      token_endpoint: `${API_URL}/api/oauth/token`,
      registration_endpoint: `${API_URL}/api/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [SCOPES.read, SCOPES.write],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    }),
  );
  return r;
}
