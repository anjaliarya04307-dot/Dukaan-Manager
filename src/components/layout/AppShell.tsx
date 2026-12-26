import React, { useState } from 'react';
import {
  LayoutDashboard,
  Package,
  Boxes,
  ReceiptIndianRupee,
  Users,
  Truck,
  Wallet,
  BookOpenCheck,
  BarChart3,
  Mic,
  Settings,
  Menu,
  X,
  Sun,
  Moon,
  Crown,
} from 'lucide-react';
import { NavSection } from '../../types/models';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { BrandLogo } from '../common/BrandLogo';
import { PWAInstallButton } from '../common/PWAInstallButton';

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'billing', label: 'Billing', shortLabel: 'Billing', icon: ReceiptIndianRupee },
  { id: 'products', label: 'Products', shortLabel: 'Products', icon: Package },
  { id: 'inventory', label: 'Inventory', shortLabel: 'Stock', icon: Boxes },
  { id: 'customers', label: 'Customers', shortLabel: 'Customers', icon: Users },
  { id: 'suppliers', label: 'Suppliers', shortLabel: 'Suppliers', icon: Truck },
  { id: 'payments', label: 'Payments', shortLabel: 'Payments', icon: Wallet },
  { id: 'udhaar', label: 'Udhaar', shortLabel: 'Udhaar', icon: BookOpenCheck },
  { id: 'reports', label: 'Reports', shortLabel: 'Reports', icon: BarChart3 },
  { id: 'assistant', label: 'BETU AI', shortLabel: 'BETU AI', icon: Mic },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

const MOBILE_TABS: NavSection[] = ['dashboard', 'billing', 'udhaar', 'products', 'assistant'];

interface AppShellProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ activeSection, onNavigate, children }) => {
  const { shop } = useAuth();
  const { theme, toggleTheme, planTier } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeItem = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];
  const isPremium = planTier === 'premium';

  const handleSelect = (id: NavSection) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  const navBtnClass = (active: boolean, mobile = false) =>
    `w-full ${mobile ? 'min-h-[46px] px-3.5' : 'min-h-[42px] px-3'} flex items-center gap-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
      active
        ? isPremium
          ? 'bg-gradient-to-r from-[#d4af37] via-[#e5c76b] to-[#b68c1d] text-[#090a0d] font-semibold'
          : 'bg-[#9a7412]/12 dark:bg-[#d4af37]/16 text-[#7c5b0b] dark:text-[#f2dda0] border border-[#9a7412]/30 dark:border-[#d4af37]/35 font-semibold'
        : 'text-[#3f4452] dark:text-[#c9cdd4] hover:bg-black/5 dark:hover:bg-white/[0.05] hover:text-[#14151a] dark:hover:text-white'
    }`;

  return (
    <div className="min-h-screen bg-[#f7f5f0] dark:bg-[#08090c] text-[#14151a] dark:text-[#f5f6f8] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white dark:bg-[#0d0f14] border-r dm-hairline no-print">
        <div className="h-16 px-4 border-b dm-hairline flex items-center gap-3">
          <BrandLogo src={shop?.logoUrl} alt={shop?.shopName || 'Dukaan Manager'} size="md" />
          <div className="min-w-0">
            <p className="font-display font-bold text-sm truncate leading-tight text-[#14151a] dark:text-[#f5f6f8]">
              Dukaan Manager
            </p>
            <p className="text-[11px] text-[#5a5e6b] dark:text-[#a6aab5] truncate leading-tight mt-0.5">
              {shop?.shopName}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={navBtnClass(active)}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active
                      ? isPremium
                        ? 'text-[#090a0d]'
                        : 'text-[#9a7412] dark:text-[#d4af37]'
                      : item.id === 'assistant'
                        ? 'text-[#9a7412] dark:text-[#d4af37]'
                        : ''
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t dm-hairline space-y-2.5">
          {isPremium ? (
            <div className="px-2.5 py-2 rounded-xl dm-card-premium flex items-center gap-2 text-xs">
              <Crown className="w-3.5 h-3.5 text-[#9a7412] dark:text-[#e8c96b] shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold text-[#7c5b0b] dark:text-[#f2dda0] truncate">
                  Premium Edition
                </p>
                <p className="text-[11px] text-[#5a5e6b] dark:text-[#a6aab5] truncate">
                  Powered by BETU AI
                </p>
              </div>
            </div>
          ) : (
            <p className="px-2 text-[11px] text-[#5a5e6b] dark:text-[#8b909d]">
              Standard Edition · Powered by BETU AI
            </p>
          )}
          <PWAInstallButton />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-[2px]" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[84vw] bg-white dark:bg-[#0d0f14] h-full pt-safe pb-safe flex flex-col border-r dm-hairline">
            <div className="h-14 px-4 border-b dm-hairline flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo src={shop?.logoUrl} alt={shop?.shopName || 'Dukaan Manager'} size="sm" />
                <div className="min-w-0">
                  <p className="font-display font-bold text-sm truncate leading-tight">Dukaan Manager</p>
                  <p className="text-[11px] text-[#5a5e6b] dark:text-[#a6aab5] truncate leading-tight">
                    {shop?.shopName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Mobile navigation">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={navBtnClass(active, true)}
                  >
                    <Icon
                      className={`w-5 h-5 shrink-0 ${
                        active && isPremium ? 'text-[#090a0d]' : item.id === 'assistant' ? 'text-[#9a7412] dark:text-[#d4af37]' : ''
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t dm-hairline space-y-2">
              <p className="px-2 text-[11px] text-[#5a5e6b] dark:text-[#8b909d]">
                {isPremium ? 'Premium Edition' : 'Standard Edition'} · Powered by BETU AI
              </p>
              <PWAInstallButton />
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Top Header (56px mobile, 64px desktop) */}
        <header className="sticky top-0 z-30 pt-safe bg-[#f7f5f0]/95 dark:bg-[#08090c]/95 backdrop-blur-md border-b dm-hairline no-print">
          <div className="h-14 lg:h-16 px-3 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open menu"
                className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Menu className="w-5 h-5" />
              </button>
              <BrandLogo
                src={shop?.logoUrl}
                alt="Dukaan Manager"
                size="xs"
                className="lg:hidden"
              />
              <h1 className="font-display font-bold text-base sm:text-lg truncate whitespace-nowrap">
                {activeItem.label}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:block">
                <PWAInstallButton compact />
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border dm-hairline bg-white dark:bg-[#101218] text-[#14151a] dark:text-[#e8c96b] hover:border-[#d4af37]/50 transition-colors"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8 max-w-7xl w-full mx-auto min-w-0 overflow-x-clip">
          {children}
        </main>

        {/* Mobile Bottom Thumb-Zone Navigation (60px height + Android safe area) */}
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-[#f7f5f0]/95 dark:bg-[#08090c]/95 backdrop-blur-md border-t dm-hairline no-print"
          aria-label="Quick navigation"
        >
          <div className="h-[60px] grid grid-cols-5">
            {MOBILE_TABS.map((id) => {
              const item = NAV_ITEMS.find((n) => n.id === id)!;
              const Icon = item.icon;
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelect(id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'text-[#9a7412] dark:text-[#e8c96b]'
                      : 'text-[#5a5e6b] dark:text-[#9ca3af]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="truncate">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>

      </div>
    </div>
  );
};
