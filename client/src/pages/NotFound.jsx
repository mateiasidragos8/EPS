import { Link } from 'react-router-dom';
import Poster from '../components/Poster.jsx';
import { t } from '../lib/i18n.js';

export default function NotFound() {
  return (
    <div className="page container">
      <div className="notfound">
        <Poster palette={['#ff4fd8', '#7b5cff', '#21d4fd']} seed="404" className="notfound-art">
          <strong className="notfound-code">404</strong>
        </Poster>
        <h1 className="h2">{t('Pagina asta a plecat pe altă planetă.')}</h1>
        <p className="muted">{t('Linkul nu mai există sau a fost mutat.')}</p>
        <div className="btn-row center">
          <Link to="/" className="btn btn-primary">
            {t('Înapoi acasă')}
          </Link>
          <Link to="/events" className="btn btn-glass">
            {t('Vezi evenimentele')}
          </Link>
        </div>
      </div>
    </div>
  );
}
