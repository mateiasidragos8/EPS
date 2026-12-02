import { Link, useParams } from 'react-router-dom';
import { FileText, Wallet } from 'lucide-react';
import { useMeta } from '../lib/useMeta.js';
import { money } from '../lib/format.js';

/** Clauza despre portofelul cashless. Valorile vin de la server (aceleași ca în aplicație). */
function CashlessClause({ n }) {
  const meta = useMeta();
  const p = meta?.cashless;
  const min = p ? money(p.minimum) : '…';
  return (
    <section id="cashless" className="legal-clause">
      <h2 className="h4 with-icon">
        <Wallet size={18} /> {n}. Portofelul cashless (brățara) și returnarea soldului
      </h2>
      <ol className="clause-list">
        <li>Creditul încărcat în portofelul cashless (brățara NIBIRU) poate fi folosit pentru plăți la comercianții din stațiune, pe toată durata sezonului.</li>
        <li>
          După încheierea ultimului festival sau eveniment pentru care Participantul deține bilet, soldul rămas se returnează <b>automat</b>, fără să fie necesară o cerere, {p?.method || 'pe cardul folosit la încărcare'}. Returul este inițiat în
          termen de {p?.delayDays ?? 1} zi de la încheierea evenimentului; suma apare în cont în 1–3 zile lucrătoare, în funcție de banca emitentă.
        </li>
        <li>Soldul se returnează integral. NIBIRU nu percepe niciun comision pentru returnare.</li>
        <li>
          <b>Suma minimă care se returnează este de {min}</b>, egală cu taxa percepută de procesatorul de plăți pentru o operațiune de rambursare. Soldurile mai mici de {min} nu se returnează automat, deoarece costul
          rambursării ar depăși suma returnată; acestea rămân în contul Participantului și pot fi folosite la evenimentele NIBIRU următoare.
        </li>
        <li>Pragul minim se actualizează doar dacă se modifică taxa procesatorului de plăți. Valoarea în vigoare este afișată permanent în aplicație (secțiunea Portofel), la încărcarea creditului și în prezentul Regulament.</li>
        <li>Sumele mutate în portofel din programul Fan Ambassador urmează aceleași reguli.</li>
      </ol>
    </section>
  );
}

const DOCS = {
  regulament: ['Regulamentul Oficial NIBIRU', ['Condiții de acces', 'Obiecte interzise', 'Reguli pentru minori', 'Drepturile și obligațiile participanților', { id: 'cashless', Component: CashlessClause }, 'Siguranță și securitate']],
  'regulament-campanie': ['Regulament campanie', ['Organizatorul campaniei', 'Perioada de desfășurare', 'Mecanism și premii', 'Protecția datelor']],
  'acord-parental': ['Acord parental', ['Cine are nevoie de acord', 'Cum completezi declarația', 'Documente necesare la intrare']],
  'politica-de-confidentialitate': ['Politica de confidențialitate', ['Ce date colectăm', 'Scopul prelucrării', 'Temeiul legal', 'Drepturile tale', 'Contact DPO']],
  cookies: ['Politica de cookies', ['Ce sunt cookie-urile', 'Ce cookie-uri folosim', 'Cum îți gestionezi preferințele']],
  'politica-de-rambursare': ['Politica de rambursare', ['Bilete nerambursabile', 'Evenimente anulate', 'Termene de rambursare', { id: 'cashless', Component: CashlessClause }, 'Cum soliciți rambursarea']],
};

export default function Legal() {
  const { slug } = useParams();
  const doc = DOCS[slug];
  if (!doc)
    return (
      <div className="page container">
        <div className="empty-state" style={{ marginTop: 120 }}>
          <h1 className="h3">Documentul nu există</h1>
          <Link to="/" className="btn btn-primary">
            Acasă
          </Link>
        </div>
      </div>
    );
  const [title, sections] = doc;
  return (
    <div className="page">
      <section className="page-hero compact">
        <div className="container narrow">
          <span className="eyebrow with-icon">
            <FileText size={14} /> Legal
          </span>
          <h1 className="display-md">{title}</h1>
        </div>
      </section>
      <section className="section-tight">
        <div className="container narrow legal-body">
          <div className="demo-note">
            <p className="small">Secțiunile marcate „placeholder” se înlocuiesc cu documentul juridic oficial. Clauza despre portofelul cashless este o propunere completă, de validat cu un jurist înainte de lansare.</p>
          </div>
          {sections.map((s, i) =>
            typeof s === 'string' ? (
              <div key={s}>
                <h2 className="h4">
                  {i + 1}. {s}
                </h2>
                <p className="muted">Placeholder: textul secțiunii „{s}” va fi completat cu versiunea oficială a documentului „{title}”.</p>
              </div>
            ) : (
              <s.Component key={s.id} n={i + 1} />
            )
          )}
          <div className="tag-cloud">
            {Object.entries(DOCS)
              .filter(([k]) => k !== slug)
              .map(([k, [t]]) => (
                <Link key={k} to={`/legal/${k}`} className="tag">
                  {t}
                </Link>
              ))}
          </div>
        </div>
      </section>
    </div>
  );
}
