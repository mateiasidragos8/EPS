// Asistentul AI al organizatorului, prin MCP: modelul rulează la organizator (Claude, Cursor, alt client),
// NIBIRU îi oferă instrumentele magazinului. Aici: adresa serverului, conectarea, tokenurile, jurnalul.
import { useCallback, useEffect, useState } from 'react';
import { Bot, Copy, Check as CheckIcon, KeyRound, Trash2, ShieldCheck, ScrollText, Wrench } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Field, Chip } from '../../components/ui.jsx';

const when = (iso) => (iso ? new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function CopyBox({ text, label }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      /* clipboard indisponibil */
    }
  };
  return (
    <div className="copy-box">
      <code>{text}</code>
      <button type="button" className="icon-btn icon-btn-sm" onClick={copy} aria-label={`Copiază ${label}`}>
        {done ? <CheckIcon size={14} /> : <Copy size={14} />}
      </button>
    </div>
  );
}

export default function OrgAI({ slug }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [how, setHow] = useState('claude');
  const [f, setF] = useState({ name: 'Claude', scope: 'read', days: 0 });
  const [fresh, setFresh] = useState(null);
  const load = useCallback(() => api(`/org/${slug}/ai`).then(setD).catch((e) => setErr(e.message)), [slug]);
  useEffect(() => {
    load();
  }, [load]);
  if (!d) return err ? <p className="form-error">{err}</p> : null;

  const create = async (e) => {
    e.preventDefault();
    try {
      setFresh(await api(`/org/${slug}/ai/tokens`, { method: 'POST', body: { ...f, days: Number(f.days) } }));
      load();
    } catch (x) {
      setErr(x.message);
    }
  };
  const revoke = async (t) => {
    if (!window.confirm(`Revoci „${t.name}”? Asistentul conectat cu el nu mai are acces.`)) return;
    await api(`/org/${slug}/ai/tokens/${t.id}`, { method: 'DELETE' });
    if (fresh?.id === t.id) setFresh(null);
    load();
  };
  const tok = fresh?.token || '<TOKEN>';
  const SNIPPETS = {
    claude: null,
    code: `claude mcp add --transport http nibiru ${d.mcpUrl} --header "Authorization: Bearer ${tok}"`,
    json: JSON.stringify({ mcpServers: { nibiru: { url: d.mcpUrl, headers: { Authorization: `Bearer ${tok}` } } } }, null, 2),
    api: `client.beta.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  betas: ["mcp-client-2025-11-20"],
  mcp_servers: [{ type: "url", url: "${d.mcpUrl}", name: "nibiru", authorization_token: "${tok}" }],
  tools: [{ type: "mcp_toolset", mcp_server_name: "nibiru" }],
  messages: [{ role: "user", content: "Cum merg vânzările săptămâna asta?" }],
})`,
  };

  return (
    <div className="dash-stack ai-panel">
      <section className="viz-card ai-intro">
        <h3 className="h4 with-icon">
          <Bot size={18} /> Asistentul tău AI, conectat la magazin
        </h3>
        <p className="muted">
          Conectezi asistentul pe care îl folosești deja (Claude, Cursor sau orice client MCP) la magazinul tău. Modelul rulează la tine, cu abonamentul tău: NIBIRU doar îi răspunde cu datele magazinului.
          Poți cere, de exemplu: <em>„Cum merg vânzările la turneu față de piață?”</em>, <em>„Propune faze de preț pentru Gala de Crăciun”</em>, <em>„Pregătește o campanie pentru cei care au venit anul trecut”</em>.
        </p>
        <ul className="ai-rules small">
          <li>
            <ShieldCheck size={14} /> Vede doar date agregate: fără emailuri, telefoane sau nume de cumpărători.
          </li>
          <li>
            <ShieldCheck size={14} /> Scrie doar ciorne: evenimente și turnee nepublicate, campanii netrimise. Publici și trimiți tu.
          </li>
          <li>
            <ShieldCheck size={14} /> Fiecare apel apare mai jos, în jurnal; orice conexiune se poate revoca oricând.
          </li>
        </ul>
        <Field label="Adresa serverului MCP">
          <CopyBox text={d.mcpUrl} label="adresa" />
        </Field>
      </section>

      <div className="mkt-two">
        <section className="form-card admin-form">
          <h3 className="h4">Conectează</h3>
          <div className="chips-scroll">
            {[['claude', 'Claude (web, desktop)'], ['code', 'Claude Code'], ['json', 'Cursor, VS Code…'], ['api', 'API Claude']].map(([k, l]) => (
              <Chip key={k} active={how === k} onClick={() => setHow(k)}>
                {l}
              </Chip>
            ))}
          </div>
          {how === 'claude' ? (
            <ol className="ai-steps small">
              <li>În Claude: Setări → Conectori → Adaugă conector personalizat.</li>
              <li>Lipește adresa serverului de mai sus și apasă Conectează.</li>
              <li>Te autentifici cu contul NIBIRU, alegi magazinul și permisiunile (doar citire sau și ciorne).</li>
              <li>Conexiunea apare în lista de mai jos, de unde o poți revoca.</li>
            </ol>
          ) : (
            <>
              <pre className="code-block">{SNIPPETS[how]}</pre>
              {!fresh && <p className="dim small">Creează un token (dreapta) ca să apară direct în comandă.</p>}
            </>
          )}
          {how === 'claude' && <p className="dim small">Conectorii din Claude au nevoie de adresa publică (https) a platformei; în mediul local folosește varianta cu token (Claude Code sau JSON).</p>}
        </section>

        <form className="form-card admin-form" onSubmit={create}>
          <h3 className="h4 with-icon">
            <KeyRound size={17} /> Token de acces
          </h3>
          <div className="form-grid">
            <Field label="Nume" hint="Ca să știi unde l-ai folosit">
              <input value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
            </Field>
            <Field label="Expiră după (zile)" hint="0 = nu expiră">
              <input type="number" min="0" max="365" value={f.days} onChange={(e) => setF((x) => ({ ...x, days: e.target.value }))} />
            </Field>
          </div>
          <div className="chips-scroll">
            {[['read', 'Doar citire'], ['write', 'Citire + ciorne']].map(([k, l]) => (
              <Chip key={k} active={f.scope === k} onClick={() => setF((x) => ({ ...x, scope: k }))}>
                {l}
              </Chip>
            ))}
          </div>
          <button className="btn btn-primary">Creează tokenul</button>
          {fresh && (
            <div className="notice small ai-fresh">
              <span>Copiază tokenul acum: nu se mai afișează.</span>
              <CopyBox text={fresh.token} label="tokenul" />
            </div>
          )}
        </form>
      </div>

      <section className="viz-card">
        <h3 className="h4">Conexiuni active</h3>
        {!d.tokens.length && <p className="dim small">Nicio conexiune încă.</p>}
        {d.tokens.map((t) => (
          <div key={t.id} className="row-between ai-token">
            <span>
              <strong>{t.name}</strong>{' '}
              <span className="tag is-small">{t.kind === 'oauth' ? 'conector (OAuth)' : `token ${t.prefix}…`}</span> <span className={`tag is-small ${t.scope === 'write' ? 'is-warn' : ''}`}>{t.scope === 'write' ? 'citire + ciorne' : 'citire'}</span>
              <span className="d-block dim small">
                creat {when(t.createdAt)} · folosit {when(t.lastUsedAt)}
                {t.expiresAt ? ` · expiră ${when(t.expiresAt)}` : ''}
              </span>
            </span>
            <button className="btn btn-ghost btn-sm" onClick={() => revoke(t)}>
              <Trash2 size={14} /> Revocă
            </button>
          </div>
        ))}
      </section>

      <div className="mkt-two">
        <section className="viz-card">
          <h3 className="h4 with-icon">
            <Wrench size={17} /> Ce poate face
          </h3>
          <ul className="ai-tools small">
            {d.tools.map((t) => (
              <li key={t.name}>
                <span className={`tag is-small ${t.write ? 'is-warn' : ''}`}>{t.write ? 'ciornă' : 'citire'}</span> {t.title}
              </li>
            ))}
          </ul>
          <p className="dim small">Prompturi gata făcute în clientul tău: {d.prompts.map((p) => p.title).join(' · ')}.</p>
        </section>
        <section className="viz-card">
          <h3 className="h4 with-icon">
            <ScrollText size={17} /> Jurnal
          </h3>
          {!d.calls.length && <p className="dim small">Niciun apel încă.</p>}
          <div className="ai-log">
            {d.calls.map((c) => (
              <div key={c.id} className="row-between small">
                <span>
                  <code>{c.tool}</code> <span className="dim">· {c.via}</span>
                  {c.error && <span className="d-block form-error">{c.error}</span>}
                </span>
                <span className={c.ok ? 'dim' : 'form-error'}>{when(c.at)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
