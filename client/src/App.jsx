import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Header from './components/Header.jsx';
import Footer from './components/Footer.jsx';
import CartDrawer from './components/CartDrawer.jsx';
import CookieBanner from './components/CookieBanner.jsx';
import AssistantLauncher from './components/AssistantLauncher.jsx';
import { api, captureReferral } from './lib/api.js';
import { tenantSlug, applyTenantTheme } from './lib/tenant.js';
import { captureUtm, initPixels, track } from './lib/track.js';
import { TenantContext } from './context/TenantContext.js';
import { useLocale } from './context/LocaleContext.jsx';

import Home from './pages/Home.jsx';
import Events from './pages/Events.jsx';
import EventDetail from './pages/EventDetail.jsx';
import Calendar from './pages/Calendar.jsx';
import Locations from './pages/Locations.jsx';
import LocationDetail from './pages/LocationDetail.jsx';
import Promenada from './pages/Promenada.jsx';
import MapPage from './pages/MapPage.jsx';
import Faq from './pages/Faq.jsx';
import HowToGet from './pages/HowToGet.jsx';
import News from './pages/News.jsx';
import Article from './pages/Article.jsx';
import Contact from './pages/Contact.jsx';
import BusinessContact from './pages/BusinessContact.jsx';
import About from './pages/About.jsx';
import Careers from './pages/Careers.jsx';
import JobDetail from './pages/JobDetail.jsx';
import Checkout from './pages/Checkout.jsx';
import OrderConfirmation from './pages/OrderConfirmation.jsx';
import Auth from './pages/Auth.jsx';
import Profile from './pages/Profile.jsx';
import Legal from './pages/Legal.jsx';
import Accessibility from './pages/Accessibility.jsx';
import NotFound from './pages/NotFound.jsx';

import { Loader } from './components/ui.jsx';

// Paginile platformei se încarcă la cerere (code splitting), ca prima pagină să rămână rapidă.
const Hub = lazy(() => import('./pages/platform/Hub.jsx'));
const Drop = lazy(() => import('./pages/platform/Drop.jsx'));
const Presale = lazy(() => import('./pages/platform/Presale.jsx'));
const Resale = lazy(() => import('./pages/platform/Resale.jsx'));
const Wallet = lazy(() => import('./pages/platform/Wallet.jsx'));
const Packages = lazy(() => import('./pages/platform/Packages.jsx'));
const Experiences = lazy(() => import('./pages/platform/Experiences.jsx'));
const Extras = lazy(() => import('./pages/platform/Extras.jsx'));
const Ambassador = lazy(() => import('./pages/platform/Ambassador.jsx'));
const BringArtist = lazy(() => import('./pages/platform/BringArtist.jsx'));
const Assistant = lazy(() => import('./pages/platform/Assistant.jsx'));
const ConfirmIntent = lazy(() => import('./pages/platform/ConfirmIntent.jsx'));
const Squad = lazy(() => import('./pages/platform/Squad.jsx'));
const Community = lazy(() => import('./pages/platform/Community.jsx'));
const Friends = lazy(() => import('./pages/platform/Friends.jsx'));
const Memories = lazy(() => import('./pages/platform/Memories.jsx'));
const Scanner = lazy(() => import('./pages/platform/Scanner.jsx'));
const Admin = lazy(() => import('./pages/platform/Admin.jsx'));
const TenantHome = lazy(() => import('./pages/platform/TenantHome.jsx'));
const Unsubscribe = lazy(() => import('./pages/platform/Unsubscribe.jsx'));
const Accreditation = lazy(() => import('./pages/platform/Accreditation.jsx'));
const OrgOnboarding = lazy(() => import('./pages/organizer/Onboarding.jsx'));
const OrgDashboard = lazy(() => import('./pages/organizer/Dashboard.jsx'));
const OrgEvent = lazy(() => import('./pages/organizer/EventManage.jsx'));
const OrgSettlement = lazy(() => import('./pages/organizer/Settlement.jsx'));
const SeriesNew = lazy(() => import('./pages/organizer/SeriesNew.jsx'));
const SeriesManage = lazy(() => import('./pages/organizer/SeriesManage.jsx'));
const SeriesPage = lazy(() => import('./pages/SeriesPage.jsx'));
const OAuthConsent = lazy(() => import('./pages/OAuthConsent.jsx'));
const BoxOffice = lazy(() => import('./pages/organizer/BoxOffice.jsx'));
const RefundChoice = lazy(() => import('./pages/RefundChoice.jsx'));
const PublicTicket = lazy(() => import('./pages/PublicTicket.jsx'));

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export default function App() {
  const [tenant, setTenant] = useState(null);
  const { pathname } = useLocation();
  useLocale(); // la schimbarea limbii / monedei se re-randează toată aplicația

  useEffect(() => {
    track('page_view');
  }, [pathname]);

  useEffect(() => {
    captureReferral();
    captureUtm();
    initPixels();
    const onConsent = () => initPixels();
    window.addEventListener('nb:consent', onConsent);
    tenantSlug(); // memorează ?tenant= (test) înainte de primul apel
    // serverul deduce magazinul din domeniu (subdomeniul nostru sau domeniul verificat al organizatorului)
    api('/tenant')
      .then(({ tenant: t }) => {
        if (!t) return;
        setTenant(t);
        applyTenantTheme(t);
      })
      .catch(() => {});
    return () => window.removeEventListener('nb:consent', onConsent);
  }, []);

  const bare = pathname.startsWith('/scanner') || pathname.startsWith('/organizator/casa');

  return (
    <TenantContext.Provider value={tenant}>
      <ScrollToTop />
      {!bare && <Header />}
      <main id="main">
        <Suspense fallback={<Loader />}>
        <Routes>
          <Route path="/" element={tenant ? <TenantHome /> : <Home />} />
          <Route path="/events" element={<Events />} />
          <Route path="/event/:slug" element={<EventDetail />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/locations" element={<Locations />} />
          <Route path="/location/promenada" element={<Navigate to="/promenada" replace />} />
          <Route path="/location/:slug" element={<LocationDetail />} />
          <Route path="/promenada" element={<Promenada />} />
          <Route path="/harta" element={<MapPage />} />
          <Route path="/intrebari-frecvente" element={<Faq />} />
          <Route path="/cum-ajungi" element={<HowToGet />} />
          <Route path="/noutati" element={<News />} />
          <Route path="/article/:slug" element={<Article />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/contact/business" element={<BusinessContact />} />
          <Route path="/despre" element={<About />} />
          <Route path="/cariere" element={<Careers />} />
          <Route path="/cariere/:slug" element={<JobDetail />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/comanda/:id" element={<OrderConfirmation />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/profil" element={<Profile />} />
          <Route path="/profile" element={<Navigate to="/profil" replace />} />
          <Route path="/legal/:slug" element={<Legal />} />
          <Route path="/pers-dizabilitati" element={<Accessibility />} />

          <Route path="/platforma" element={<Hub />} />
          <Route path="/presale" element={<Presale />} />
          <Route path="/drop/:id" element={<Drop />} />
          <Route path="/revanzare" element={<Resale />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="/pachete" element={<Packages />} />
          <Route path="/experiente" element={<Experiences />} />
          <Route path="/extra" element={<Extras />} />
          <Route path="/ambasador" element={<Ambassador />} />
          <Route path="/bring-the-artist" element={<BringArtist />} />
          <Route path="/asistent" element={<Assistant />} />
          <Route path="/confirma/:id" element={<ConfirmIntent />} />
          <Route path="/squad" element={<Squad />} />
          <Route path="/squad/:code" element={<Squad />} />
          <Route path="/comunitate" element={<Community />} />
          <Route path="/prieteni" element={<Friends />} />
          <Route path="/amintiri" element={<Memories />} />
          <Route path="/amintiri/:slug" element={<Memories />} />
          <Route path="/scanner" element={<Scanner />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/dezabonare/:token" element={<Unsubscribe />} />
          <Route path="/acreditare" element={<Accreditation />} />
          <Route path="/acreditare/:slug" element={<Accreditation />} />
          <Route path="/organizator" element={<OrgDashboard />} />
          <Route path="/organizator/nou" element={<OrgOnboarding />} />
          <Route path="/organizator/eveniment/:org/:slug" element={<OrgEvent />} />
          <Route path="/organizator/raport/:org/:ev" element={<OrgSettlement />} />
          <Route path="/organizator/serie/nou" element={<SeriesNew />} />
          <Route path="/organizator/serie/:org/:slug" element={<SeriesManage />} />
          <Route path="/serie/:slug" element={<SeriesPage />} />
          <Route path="/oauth/authorize" element={<OAuthConsent />} />
          <Route path="/organizator/casa" element={<BoxOffice />} />
          <Route path="/anulare/:token" element={<RefundChoice />} />
          <Route path="/bilet/:token" element={<PublicTicket />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
      {!bare && <Footer />}
      <CartDrawer />
      {!bare && !pathname.startsWith('/asistent') && <AssistantLauncher />}
      <CookieBanner />
    </TenantContext.Provider>
  );
}
