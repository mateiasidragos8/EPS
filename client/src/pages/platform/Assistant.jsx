import { CalendarDays, CloudSun, Map, Users, Train, Ticket } from 'lucide-react';
import AssistantChat from '../../components/AssistantChat.jsx';

export default function Assistant() {
  return (
    <div className="page">
      <div className="container assistant-layout">
        <aside className="assistant-side">
          <span className="eyebrow">Asistent AI · Festival Copilot</span>
          <h1 className="display-md">
            Spune ce vrei. <span className="grad-text">Tu doar confirmi.</span>
          </h1>
          <p className="muted">Caută evenimente în orice oraș, pregătește biletele și le plătești cu un tap de pe telefon, cu cardul salvat. La festival, îți combină programul, harta, vremea și aglomerația.</p>
          <ul className="copilot-list">
            {[
              [Ticket, 'Bilete', 'Caută și pregătește comanda'],
              [CalendarDays, 'Program', 'Line-up și program personal'],
              [Map, 'Hartă', 'Unde e scena, toaleta, prim-ajutorul'],
              [CloudSun, 'Vreme', 'Prognoza la Costinești'],
              [Users, 'Aglomerație', 'Cozi și zone aglomerate'],
              [Train, 'Transport', 'Cum ajungi din orașul tău'],
            ].map(([I, t, d]) => (
              <li key={t}>
                <I size={18} />
                <span>
                  <strong>{t}</strong>
                  <span className="dim small">{d}</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>
        <AssistantChat />
      </div>
    </div>
  );
}
