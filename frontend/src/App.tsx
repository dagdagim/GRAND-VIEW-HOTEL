import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CurrencyProvider } from './context/CurrencyContext';
import { FeedbackHost } from './components/common/Feedback';
import { PublicLayout } from './components/common/PublicLayout';
import { LoadingCards } from './components/common/PageStates';
import { PmsLayout } from './components/common/PmsLayout';
import { canOpen } from './lib/access';

// Every page is loaded when it is first opened, so guests do not download the staff system.
const HomePage = lazy(() => import('./pages/public/HomePage').then((m) => ({ default: m.HomePage })));
const RoomsPage = lazy(() => import('./pages/public/RoomsPage').then((m) => ({ default: m.RoomsPage })));
const BookingPage = lazy(() => import('./pages/public/BookingPage').then((m) => ({ default: m.BookingPage })));
const BookingConfirmationPage = lazy(() => import('./pages/public/BookingConfirmationPage').then((m) => ({ default: m.BookingConfirmationPage })));
const AmenitiesPage = lazy(() => import('./pages/public/AmenitiesPage').then((m) => ({ default: m.AmenitiesPage })));
const OffersPage = lazy(() => import('./pages/public/OffersPage').then((m) => ({ default: m.OffersPage })));
const AboutPage = lazy(() => import('./pages/public/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import('./pages/public/ContactPage').then((m) => ({ default: m.ContactPage })));
const GuestRoomPortalPage = lazy(() => import('./pages/public/GuestRoomPortalPage').then((m) => ({ default: m.GuestRoomPortalPage })));

const PmsLoginPage = lazy(() => import('./pages/pms/PmsLoginPage').then((m) => ({ default: m.PmsLoginPage })));
const PmsDashboardPage = lazy(() => import('./pages/pms/PmsDashboardPage').then((m) => ({ default: m.PmsDashboardPage })));
const PmsFrontDeskPage = lazy(() => import('./pages/pms/PmsFrontDeskPage').then((m) => ({ default: m.PmsFrontDeskPage })));
const PmsReservationsPage = lazy(() => import('./pages/pms/PmsReservationsPage').then((m) => ({ default: m.PmsReservationsPage })));
const PmsTapeChartPage = lazy(() => import('./pages/pms/PmsTapeChartPage').then((m) => ({ default: m.PmsTapeChartPage })));
const PmsRoomsPage = lazy(() => import('./pages/pms/PmsRoomsPage').then((m) => ({ default: m.PmsRoomsPage })));
const PmsGuestsPage = lazy(() => import('./pages/pms/PmsGuestsPage').then((m) => ({ default: m.PmsGuestsPage })));
const PmsHousekeepingPage = lazy(() => import('./pages/pms/PmsHousekeepingPage').then((m) => ({ default: m.PmsHousekeepingPage })));
const PmsMaintenancePage = lazy(() => import('./pages/pms/PmsMaintenancePage').then((m) => ({ default: m.PmsMaintenancePage })));
const PmsRestaurantPage = lazy(() => import('./pages/pms/PmsRestaurantPage').then((m) => ({ default: m.PmsRestaurantPage })));
const PmsBillingPage = lazy(() => import('./pages/pms/PmsBillingPage').then((m) => ({ default: m.PmsBillingPage })));
const PmsCashierPage = lazy(() => import('./pages/pms/PmsCashierPage').then((m) => ({ default: m.PmsCashierPage })));
const PmsNightAuditPage = lazy(() => import('./pages/pms/PmsNightAuditPage').then((m) => ({ default: m.PmsNightAuditPage })));
const PmsReportsPage = lazy(() => import('./pages/pms/PmsReportsPage').then((m) => ({ default: m.PmsReportsPage })));
const PmsStaffPage = lazy(() => import('./pages/pms/PmsStaffPage').then((m) => ({ default: m.PmsStaffPage })));
const PmsSettingsPage = lazy(() => import('./pages/pms/PmsSettingsPage').then((m) => ({ default: m.PmsSettingsPage })));
const PmsAuditLogsPage = lazy(() => import('./pages/pms/PmsAuditLogsPage').then((m) => ({ default: m.PmsAuditLogsPage })));

const FullScreenLoader: React.FC<{ label: string }> = ({ label }) => (
  <div role="status" className="flex min-h-screen flex-col items-center justify-center gap-3 bg-stone-50">
    <div className="h-9 w-9 animate-spin rounded-full border-2 border-gold border-t-transparent" />
    <span className="text-sm text-stone-600">{label}</span>
  </div>
);

/** Start each page at the top, or at the section named in the link. */
const ScrollManager: React.FC = () => {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    // The section may still be loading, so look for it for a short while.
    let tries = 0;
    const timer = window.setInterval(() => {
      const target = document.getElementById(hash.slice(1));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (target || ++tries > 20) window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, [pathname, hash]);

  return null;
};

/** Staff pages: signed-in users only, and only the pages their role may open. */
const PmsShell: React.FC = () => {
  const { user, isLoading } = useAuth();
  const { pathname } = useLocation();

  if (isLoading) return <FullScreenLoader label="Checking your session…" />;
  if (!user) return <Navigate to="/pms/login" replace />;
  if (!canOpen(pathname, user.role)) return <Navigate to="/pms/dashboard" replace />;

  return (
    <PmsLayout>
      <Suspense fallback={<LoadingCards />}>
        <Outlet />
      </Suspense>
    </PmsLayout>
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <CurrencyProvider>
        <AuthProvider>
          <ScrollManager />
          <FeedbackHost />
          <Suspense fallback={<FullScreenLoader label="Loading…" />}>
            <Routes>
              {/* Public website and online booking */}
              <Route element={<PublicLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/rooms" element={<RoomsPage />} />
                <Route path="/booking" element={<BookingPage />} />
                <Route path="/booking/confirmation/:bookingNumber" element={<BookingConfirmationPage />} />
                <Route path="/amenities" element={<AmenitiesPage />} />
                <Route path="/offers" element={<OffersPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/contact" element={<ContactPage />} />
              </Route>

              {/* In-room guest portal (QR code and passcode) */}
              <Route path="/room/:roomNumber" element={<GuestRoomPortalPage />} />
              <Route path="/room-portal" element={<GuestRoomPortalPage />} />

              {/* Staff system */}
              <Route path="/pms/login" element={<PmsLoginPage />} />
              <Route path="/pms" element={<Navigate to="/pms/dashboard" replace />} />
              <Route element={<PmsShell />}>
                <Route path="/pms/dashboard" element={<PmsDashboardPage />} />
                <Route path="/pms/front-desk" element={<PmsFrontDeskPage />} />
                <Route path="/pms/reservations" element={<PmsReservationsPage />} />
                <Route path="/pms/calendar" element={<PmsTapeChartPage />} />
                <Route path="/pms/rooms" element={<PmsRoomsPage />} />
                <Route path="/pms/guests" element={<PmsGuestsPage />} />
                <Route path="/pms/housekeeping" element={<PmsHousekeepingPage />} />
                <Route path="/pms/maintenance" element={<PmsMaintenancePage />} />
                <Route path="/pms/restaurant" element={<PmsRestaurantPage />} />
                <Route path="/pms/billing" element={<PmsBillingPage />} />
                <Route path="/pms/cashier" element={<PmsCashierPage />} />
                <Route path="/pms/night-audit" element={<PmsNightAuditPage />} />
                <Route path="/pms/reports" element={<PmsReportsPage />} />
                <Route path="/pms/staff" element={<PmsStaffPage />} />
                <Route path="/pms/settings" element={<PmsSettingsPage />} />
                <Route path="/pms/audit-logs" element={<PmsAuditLogsPage />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </CurrencyProvider>
    </BrowserRouter>
  );
};

export default App;
