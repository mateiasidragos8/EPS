// Simulator Încasăm pentru dezvoltare: răspunde ca serverul MCP real (aceleași unelte, aceleași câmpuri),
// ca integrarea să poată fi testată local fără cont, fără bază de date Încasăm și fără ANAF.
// Se activează alegând „Simulator” în Panou → Facturare (url = "mock"). Tokenul trebuie să înceapă cu „inc_”.
import crypto from 'node:crypto';
import { store } from './store.js';

function db() {
  let d = store.find('integrations', (x) => x.id === 'incasam-mock');
  if (!d) d = store.insert('integrations', { id: 'incasam-mock', clients: [], invoices: [], seq: 0 });
  return d;
}

const round2 = (n) => Math.round(n * 100) / 100;

function summary(inv) {
  const subtotal = round2(inv.lines.reduce((s, l) => s + l.cantitate * l.pret_unitar * (1 - (l.reducere_procent || 0) / 100), 0));
  const vat = round2(inv.lines.reduce((s, l) => s + l.cantitate * l.pret_unitar * (1 - (l.reducere_procent || 0) / 100) * ((l.cota_tva || 0) / 100), 0));
  const total = round2(subtotal + vat);
  const paid = round2(inv.payments.reduce((s, p) => s + p.suma, 0));
  return {
    factura_id: inv.id,
    tip: 'factură',
    numar: inv.number ? `NBT ${String(inv.number).padStart(4, '0')}` : null,
    stare: inv.number ? 'emisă' : 'ciornă',
    client: inv.clientName,
    client_id: inv.clientId,
    data: inv.date,
    moneda: 'RON',
    total_fara_tva: subtotal,
    tva: vat,
    total,
    incasat: paid,
    rest_de_plata: round2(total - paid),
    e_factura: inv.spv || 'netrimisă',
    linii: inv.lines,
    incasari: inv.payments,
    mentiuni: inv.mentiuni,
    ...(inv.number ? { link_public: `/api/dev/incasam-mock/p/${inv.publicToken}` } : {}),
  };
}

const TOOLS = ['cauta_clienti', 'adauga_client', 'creeaza_factura', 'emite_factura', 'detalii_factura', 'inregistreaza_incasare', 'trimite_spv', 'verifica_spv', 'trimite_email', 'storneaza_factura', 'inregistreaza_restituire', 'sumar_perioada'];

function run(name, a) {
  const d = db();
  const findInv = (id) => {
    const inv = d.invoices.find((x) => x.id === id);
    if (!inv) throw new Error('Factura nu există în această firmă.');
    return inv;
  };
  switch (name) {
    case 'cauta_clienti': {
      const q = String(a.text || '').toLowerCase();
      const rows = d.clients.filter((c) => !q || c.nume.toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q) || (c.cif || '').includes(q)).slice(0, 10);
      return { clienti: rows, gasiti: rows.length };
    }
    case 'adauga_client': {
      if (a.cif && !a.persoana_fizica) {
        const cif = String(a.cif).replace(/^RO/i, '').trim();
        if (!/^\d{2,10}$/.test(cif)) throw new Error(`CIF-ul ${a.cif} nu a fost găsit în registrul ANAF.`);
        const existing = d.clients.find((c) => c.cif === cif);
        if (existing) return { mesaj: 'Clientul exista deja.', ...existing };
        const c = { client_id: crypto.randomUUID(), nume: `Firma Demo ${cif} SRL`, cif, email: a.email || null, localitate: 'București' };
        d.clients.push(c);
        return { mesaj: 'Client adăugat din registrul ANAF.', ...c };
      }
      if (!a.nume) throw new Error('Pentru persoane fizice sau firme din străinătate am nevoie de nume.');
      const c = { client_id: crypto.randomUUID(), nume: a.nume, cif: null, email: a.email || null, localitate: a.localitate || null };
      d.clients.push(c);
      return { mesaj: 'Client adăugat.', ...c };
    }
    case 'creeaza_factura': {
      const client = d.clients.find((c) => c.client_id === a.client_id);
      if (!client) throw new Error('Clientul nu există. Caută-l cu cauta_clienti sau adaugă-l cu adauga_client.');
      if (!Array.isArray(a.linii) || !a.linii.length) throw new Error('Factura trebuie să aibă cel puțin o linie.');
      const inv = { id: crypto.randomUUID(), clientId: client.client_id, clientName: client.nume, lines: a.linii.map((l) => ({ cantitate: 1, ...l })), payments: [], date: new Date().toISOString().slice(0, 10), mentiuni: a.mentiuni || null, publicToken: crypto.randomBytes(9).toString('hex'), number: null };
      if (a.emite) inv.number = ++d.seq;
      d.invoices.push(inv);
      return { mesaj: a.emite ? 'Documentul a fost emis.' : 'Documentul a fost salvat ca ciornă (fără număr).', ...summary(inv) };
    }
    case 'emite_factura': {
      const inv = findInv(a.factura_id);
      if (!inv.number) inv.number = ++d.seq;
      return { mesaj: 'Documentul a fost emis.', ...summary(inv) };
    }
    case 'detalii_factura':
      return summary(findInv(a.factura_id));
    case 'inregistreaza_incasare': {
      const inv = findInv(a.factura_id);
      if (!inv.number) throw new Error('Doar facturile emise pot fi încasate.');
      const s = summary(inv);
      const suma = a.suma ?? s.rest_de_plata;
      if (suma <= 0) throw new Error('Factura este deja încasată integral.');
      inv.payments.push({ incasare_id: crypto.randomUUID(), data: new Date().toISOString().slice(0, 10), suma: round2(suma), metoda: a.metoda || 'transfer', referinta: a.referinta || null });
      return { mesaj: `Încasare de ${round2(suma)} RON înregistrată.`, ...summary(inv) };
    }
    case 'trimite_spv':
    case 'verifica_spv': {
      const inv = findInv(a.factura_id);
      inv.spv = 'validată în SPV';
      return { mesaj: 'Factura a fost validată în SPV.', ...summary(inv) };
    }
    case 'trimite_email':
      findInv(a.factura_id);
      return { mesaj: `Email trimis către ${a.catre}.`, factura_id: a.factura_id };
    case 'storneaza_factura': {
      const orig = findInv(a.factura_id);
      const inv = { ...orig, id: crypto.randomUUID(), lines: orig.lines.map((l) => ({ ...l, cantitate: -l.cantitate })), payments: [], number: a.emite ? ++d.seq : null, publicToken: crypto.randomBytes(9).toString('hex'), spv: null };
      d.invoices.push(inv);
      return { mesaj: 'Factura storno a fost creată.', ...summary(inv) };
    }
    case 'inregistreaza_restituire': {
      const inv = findInv(a.factura_storno_id);
      const suma = a.suma ?? Math.abs(summary(inv).total);
      inv.payments.push({ incasare_id: crypto.randomUUID(), data: new Date().toISOString().slice(0, 10), suma: -round2(suma), metoda: a.metoda || 'transfer', referinta: a.referinta || null });
      return { mesaj: `Restituire de ${round2(suma)} RON înregistrată.`, ...summary(inv) };
    }
    case 'sumar_perioada': {
      const all = d.invoices.filter((i) => i.number).map(summary);
      return { facturat: round2(all.reduce((s, x) => s + x.total, 0)), incasat: round2(all.reduce((s, x) => s + x.incasat, 0)) };
    }
    default:
      throw new Error(`Unealta ${name} nu există.`);
  }
}

/** Primește un mesaj JSON-RPC, întoarce răspunsul (aceeași formă ca POST /api/mcp din Încasăm). */
export async function mockMcp(token, body) {
  if (!/^inc_/.test(token || '')) return { jsonrpc: '2.0', id: body.id, error: { code: 401, message: 'Token lipsă sau invalid.' } };
  if (body.method === 'initialize') {
    return { jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'incasam', title: 'Încasăm – simulator local' }, instructions: 'Simulator. Firma: Firma Demo Organizator SRL (CIF RO12345678).' } };
  }
  if (body.method === 'tools/list') return { jsonrpc: '2.0', id: body.id, result: { tools: TOOLS.map((name) => ({ name })) } };
  if (body.method !== 'tools/call') return { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: `Metoda ${body.method} nu este suportată.` } };
  try {
    const out = run(body.params?.name, body.params?.arguments || {});
    store.touch();
    return { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out } };
  } catch (e) {
    return { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: e.message }], isError: true } };
  }
}

/** Pagina publică a unei facturi simulate (echivalentul linkului public din Încasăm). */
export function mockInvoiceHtml(publicToken) {
  const inv = db().invoices.find((x) => x.publicToken === publicToken);
  if (!inv) return null;
  const s = summary(inv);
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const rows = s.linii.map((l) => `<tr><td>${esc(l.denumire)}</td><td>${l.cantitate}</td><td>${l.pret_unitar.toFixed(2)}</td><td>${l.cota_tva ?? 0}%</td>${l.reducere_procent ? `<td>-${l.reducere_procent}%</td>` : '<td></td>'}</tr>`).join('');
  return `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Factura ${esc(s.numar)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;color:#111}h1{margin:0}table{width:100%;border-collapse:collapse;margin:20px 0}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left}.tag{display:inline-block;padding:4px 10px;border-radius:99px;background:#fff3cd;font-size:13px}.ok{background:#d1fae5}</style></head>
<body><p class="tag">Simulator Încasăm — document fără valoare fiscală</p><h1>Factura ${esc(s.numar)}</h1><p>Furnizor: Firma Demo Organizator SRL · CIF RO12345678<br>Client: ${esc(s.client)}<br>Data: ${esc(s.data)}</p>
<table><thead><tr><th>Produs</th><th>Cant.</th><th>Preț fără TVA</th><th>TVA</th><th>Reducere</th></tr></thead><tbody>${rows}</tbody></table>
<p>Total fără TVA: <b>${s.total_fara_tva.toFixed(2)} RON</b> · TVA: <b>${s.tva.toFixed(2)} RON</b> · Total: <b>${s.total.toFixed(2)} RON</b><br>Încasat: ${s.incasat.toFixed(2)} RON · Rest: ${s.rest_de_plata.toFixed(2)} RON</p>
<p><span class="tag ${s.e_factura === 'validată în SPV' ? 'ok' : ''}">e-Factura: ${esc(s.e_factura)}</span></p><p>${esc(s.mentiuni)}</p></body></html>`;
}
