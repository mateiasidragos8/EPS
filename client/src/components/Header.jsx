import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, ShoppingBag, User, X, ArrowUpRight } from 'lucide-react';
import { useCart } from '../context/CartContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useTenant } from '../context/TenantContext.js';
import LocaleSwitcher from './LocaleSwitcher.jsx';
import { t } from '../lib/i18n.js';

export const NAV = [
  { label: 'Bilete', to: '/events' },
  { label: 'Calendar', to: '/calendar' },
  { label: 'Promenada', to: '/promenada' },
  { label: 'Pachete', to: '/pachete' },
  { label: 'Presale', to: '/presale' },
  { label: 'Descoperă', to: '/locations' },
  { label: 'Mai mult', to: '/platforma' },
];

const TENANT_NAV = [
  { label: 'Bilete', to: '/' },
  { label: 'Pachete', to: '/pachete' },
  { label: 'Experiențe', to: '/experiente' },
  { label: 'Extra', to: '/extra' },
  { label: 'Întrebări', to: '/intrebari-frecvente' },
];

export function Logo({ size = 'md' }) {
  const tenant = useTenant();
  return (
    <Link to="/" className={`logo logo-${size}`} aria-label={`${tenant?.name || 'NIBIRU'} — ${t('acasă')}`}>
      <span className="logo-planet" aria-hidden="true">
        <i />
      </span>
      <span className="logo-word">{tenant ? tenant.name.toUpperCase() : 'NIBIRU'}</span>
    </Link>
  );
}

export default function Header() {
  const { count, setDrawerOpen } = useCart();
  const { user } = useAuth();
  const tenant = useTenant();
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const { pathname } = useLocation();
  const nav = tenant ? TENANT_NAV : NAV;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => setMenu(false), [pathname]);
  useEffect(() => {
    document.body.classList.toggle('no-scroll', menu);
  }, [menu]);

  return (
    <>
      <header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="header-inner">
          <Logo />
          <nav className="main-nav" aria-label={t('Navigare principală')}>
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
                {t(n.label)}
              </NavLink>
            ))}
          </nav>
          <div className="header-actions">
            <LocaleSwitcher />
            <Link to={user ? '/profil' : '/auth'} className="icon-btn" aria-label={user ? t('Contul meu') : t('Autentificare')}>
              <User size={20} />
            </Link>
            <button className="icon-btn cart-btn" onClick={() => setDrawerOpen(true)} aria-label={`${t('Coș')} (${count})`}>
              <ShoppingBag size={20} />
              {count > 0 && <span className="badge">{count}</span>}
            </button>
            <Link to={count > 0 ? '/checkout' : tenant ? '/' : '/events'} className="btn btn-primary btn-sm hide-mobile">
              {t('Cumpără bilet')}
            </Link>
            <button className="icon-btn show-mobile" onClick={() => setMenu((m) => !m)} aria-label={t('Meniu')} aria-expanded={menu}>
              {menu ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </header>

      <div className={`mobile-menu ${menu ? 'is-open' : ''}`} aria-hidden={!menu}>
        <nav>
          {[...nav, ...(tenant ? [] : [{ label: 'Hartă', to: '/harta' }, { label: 'Trebuie să știi', to: '/intrebari-frecvente' }])].map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} style={{ '--i': i }} className="mobile-link" tabIndex={menu ? 0 : -1}>
              {t(n.label)}
              <ArrowUpRight size={22} />
            </NavLink>
          ))}
        </nav>
        <LocaleSwitcher inline />
        <Link to={count > 0 ? '/checkout' : '/events'} className="btn btn-primary btn-lg btn-block" tabIndex={menu ? 0 : -1}>
          {t('Cumpără bilet')}
        </Link>
      </div>
    </>
  );
}
