// Bilet cumpărat la casă și primit pe SMS / email: se deschide fără cont, cu QR dinamic.
import { useParams } from 'react-router-dom';
import { useApi } from '../lib/api.js';
import TicketCard from '../components/TicketCard.jsx';
import { Loader, ErrorState } from '../components/ui.jsx';
import { t } from '../lib/i18n.js';

export default function PublicTicket() {
  const { token } = useParams();
  const { data, loading, error } = useApi(`/tickets/public/${token}`);
  if (loading) return <Loader />;
  if (error) return <div className="page container"><ErrorState error={error} /></div>;
  return (
    <div className="page container narrow public-ticket">
      <span className="eyebrow">{t('Biletul tău')}</span>
      <h1 className="h2">{data.title}</h1>
      <p className="muted small">{t('Arată codul QR la intrare. Se schimbă la câteva secunde, deci o captură de ecran nu funcționează.')}</p>
      <TicketCard ticket={data} />
    </div>
  );
}
