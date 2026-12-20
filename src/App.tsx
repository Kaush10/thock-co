import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import ScrollToTop from './components/ScrollToTop';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { PageWipe } from './components/PageWipe';
import { RouteMeta } from './components/RouteMeta';
import { NotFoundPage } from './pages/NotFoundPage';
import './styles/system.css';
import './styles/globals.css';

const BuildsPage = lazy(() => import('./pages/BuildsPage').then((m) => ({ default: m.BuildsPage })));
const CommissionsPage = lazy(() => import('./pages/CommissionsPage').then((m) => ({ default: m.CommissionsPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const BuildPage = lazy(() => import('./pages/BuildPage').then((m) => ({ default: m.BuildPage })));
// Design system reference, development builds only.
const SystemPage = import.meta.env.DEV
  ? lazy(() => import('./pages/SystemPage').then((m) => ({ default: m.SystemPage })))
  : null;

export default function App() {
  return (
    <Router>
      <PageWipe />
      <RouteMeta />
      <ScrollToTop />
      <a href="#main" className="skip-link">skip to content</a>
      <div className="min-h-screen flex flex-col">
        <Navbar />
        <main id="main" className="flex-1">
          <Suspense fallback={<div className="min-h-screen" />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/builds" element={<BuildsPage />} />
              <Route path="/builds/:slug" element={<BuildPage />} />
              <Route path="/commissions" element={<CommissionsPage />} />
              {/* Old addresses from when the site was a build service */}
              <Route path="/keyboards" element={<Navigate to="/builds" replace />} />
              <Route path="/keyboards/:slug" element={<OldBuildRedirect />} />
              <Route path="/build-service" element={<Navigate to="/commissions" replace />} />
              <Route path="/about" element={<AboutPage />} />
              {SystemPage && <Route path="/system" element={<SystemPage />} />}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </main>
        <ConditionalFooter />
      </div>
    </Router>
  );
}

function OldBuildRedirect() {
  const { slug } = useParams();
  return <Navigate to={`/builds/${slug}`} replace />;
}

function ConditionalFooter() {
  const location = useLocation();
  if (location.pathname === '/') return null;
  return <Footer />;
}
