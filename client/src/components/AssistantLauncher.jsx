import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, X, Maximize2 } from 'lucide-react';
import AssistantChat from './AssistantChat.jsx';
import { t } from '../lib/i18n.js';

export default function AssistantLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && (
        <div className="assistant-pop" role="dialog" aria-label={t('Asistent NIBIRU')}>
          <div className="assistant-pop-head">
            <strong className="with-icon">
              <Sparkles size={16} /> Asistent NIBIRU
            </strong>
            <div className="row-actions">
              <Link to="/asistent" className="icon-btn icon-btn-sm" aria-label={t('Deschide pe toată pagina')} onClick={() => setOpen(false)}>
                <Maximize2 size={15} />
              </Link>
              <button className="icon-btn icon-btn-sm" onClick={() => setOpen(false)} aria-label={t('Închide')}>
                <X size={16} />
              </button>
            </div>
          </div>
          {/* pe un card de eveniment, fereastra se închide, ca să nu acopere pagina evenimentului */}
          <AssistantChat compact onNavigate={() => setOpen(false)} />
        </div>
      )}
      <button className={`assistant-fab ${open ? 'is-open' : ''}`} onClick={() => setOpen((o) => !o)} aria-label={t('Asistent AI')}>
        {open ? <X size={22} /> : <Sparkles size={22} />}
        {!open && <span className="hide-mobile">{t('Întreabă')}</span>}
      </button>
    </>
  );
}
