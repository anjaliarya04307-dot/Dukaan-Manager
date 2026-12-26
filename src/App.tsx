import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Loader2, WifiOff } from 'lucide-react';
import { initNativeChrome, useAndroidBackButton, useNetworkStatus } from './lib/native';
import { SplashScreen } from './components/common/SplashScreen';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AuthScreen } from './components/auth/AuthScreen';
import { ShopSetupScreen } from './components/auth/ShopSetupScreen';
import { AppShell } from './components/layout/AppShell';
import { NavSection } from './types/models';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ProductsPage = lazy(() =>
  import('./pages/ProductsPage').then((m) => ({ default: m.ProductsPage }))
);
const InventoryPage = lazy(() =>
  import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const BillingPage = lazy(() =>
  import('./pages/BillingPage').then((m) => ({ default: m.BillingPage }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage }))
);
const SuppliersPage = lazy(() =>
  import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage }))
);
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage }))
);
const UdhaarPage = lazy(() =>
  import('./pages/UdhaarPage').then((m) => ({ default: m.UdhaarPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const AssistantPage = lazy(() =>
  import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

interface BillDraft {
  productName?: string;
  quantity?: number;
  customerName?: string;
}

const AuthenticatedApp: React.FC = () => {
  const { firebaseUser, shop, loading } = useAuth();
  const isOnline = useNetworkStatus();
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [billDraft, setBillDraft] = useState<BillDraft | null>(null);

  useEffect(() => {
    void initNativeChrome();
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      void import('./pages/DashboardPage');
    }
  }, [firebaseUser]);

  const handleAndroidBack = useCallback(() => {
    if (activeSection !== 'dashboard') {
      setActiveSection('dashboard');
      return true;
    }
    return false;
  }, [activeSection]);

  useAndroidBackButton(handleAndroidBack);

  const offlineBanner = !isOnline ? (
    <div
      role="status"
      aria-live="polite"
      className="no-print sticky top-0 z-50 bg-[#241b08] border-b border-[#d4af37]/40 text-[#f2dda0] px-4 py-2 text-xs font-medium flex items-center justify-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>You are offline. Viewing cached records — changes will sync when reconnected.</span>
    </div>
  ) : null;

  if (loading) {
    return <SplashScreen message="Opening your shop..." />;
  }

  if (!firebaseUser) {
    return (
      <>
        {offlineBanner}
        <AuthScreen />
      </>
    );
  }

  if (!shop) {
    return (
      <>
        {offlineBanner}
        <ShopSetupScreen />
      </>
    );
  }

  const handlePrepareBillFromAssistant = (draft: BillDraft) => {
    setBillDraft(draft);
    setActiveSection('billing');
  };

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardPage onNavigate={setActiveSection} />;
      case 'products':
        return <ProductsPage />;
      case 'inventory':
        return <InventoryPage />;
      case 'billing':
        return (
          <BillingPage
            draftRequest={billDraft}
            onClearDraft={() => setBillDraft(null)}
          />
        );
      case 'customers':
        return <CustomersPage />;
      case 'suppliers':
        return <SuppliersPage />;
      case 'payments':
        return <PaymentsPage />;
      case 'udhaar':
        return <UdhaarPage />;
      case 'reports':
        return <ReportsPage />;
      case 'assistant':
        return <AssistantPage onPrepareBill={handlePrepareBillFromAssistant} />;
      case 'settings':
        return <SettingsPage />;
    }
  };

  return (
    <>
      {offlineBanner}
      <AppShell activeSection={activeSection} onNavigate={setActiveSection}>
        <Suspense
          fallback={
            <div className="py-16 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" />
            </div>
          }
        >
          {renderSection()}
        </Suspense>
      </AppShell>
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <AuthenticatedApp />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
