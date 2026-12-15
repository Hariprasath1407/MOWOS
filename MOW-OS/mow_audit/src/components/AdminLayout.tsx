import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  ClipboardList,
  Grid2x2,
  Printer,
  Utensils,
  Award,
  Boxes,
  Truck,
  Receipt,
  PieChart,
  Users,
  Settings,
  LogOut,
  Lock,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Menu,
  X,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';
import { usePrinter } from '../contexts/PrinterContext';
import { t } from '../i18n/translations';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { apiFetch } from '../lib/api';

export type AdminSection =
  | 'dashboard'
  | 'pos'
  | 'orders'
  | 'tables'
  | 'kitchen'
  | 'menu'
  | 'rewards'
  | 'inventory'
  | 'purchases'
  | 'expenses'
  | 'finance'
  | 'staff'
  | 'settings';

interface AdminLayoutProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  soundMuted: boolean;
  onToggleSound: () => void;
  offlineQueueCount: number;
  onSyncOffline: () => void;
  onOpenCustomerPreview: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: AdminSection; perm: string; icon: React.ComponentType<{ className?: string }>; labelKey: string }> = [
  { id: 'dashboard', perm: 'dashboard', icon: LayoutDashboard, labelKey: 'nav_dashboard' },
  { id: 'pos', perm: 'pos', icon: ShoppingCart, labelKey: 'nav_pos' },
  { id: 'orders', perm: 'orders', icon: ClipboardList, labelKey: 'nav_orders' },
  { id: 'tables', perm: 'tables', icon: Grid2x2, labelKey: 'nav_tables' },
  { id: 'kitchen', perm: 'kitchen', icon: Printer, labelKey: 'nav_kitchen' },
  { id: 'menu', perm: 'menu', icon: Utensils, labelKey: 'nav_menu' },
  { id: 'rewards', perm: 'rewards', icon: Award, labelKey: 'nav_rewards' },
  { id: 'inventory', perm: 'inventory', icon: Boxes, labelKey: 'nav_inventory' },
  { id: 'purchases', perm: 'purchases', icon: Truck, labelKey: 'nav_purchases' },
  { id: 'expenses', perm: 'expenses', icon: Receipt, labelKey: 'nav_expenses' },
  { id: 'finance', perm: 'finance', icon: PieChart, labelKey: 'nav_finance' },
  { id: 'staff', perm: 'staff', icon: Users, labelKey: 'nav_staff' },
  { id: 'settings', perm: 'settings', icon: Settings, labelKey: 'nav_settings' },
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  activeSection,
  onSelectSection,
  soundMuted,
  onToggleSound,
  offlineQueueCount,
  onSyncOffline,
  onOpenCustomerPreview,
  children,
}) => {
  const { staff, language, setLanguage, isLocked, setIsLocked, logout, hasPermission } = useAuth();
  const { status: printerStatus, statusLabel: printerStatusLabel } = usePrinter();
  const isOnline = useOnlineStatus();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');

  const visibleNav = NAV_ITEMS.filter((n) => {
    if (n.id === 'finance' && (hasPermission('finance') || hasPermission('reports'))) return true;
    return hasPermission(n.perm);
  });

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    try {
      await apiFetch('/api/auth/unlock', {
        method: 'POST',
        body: JSON.stringify({ password: unlockPassword }),
      });
      setUnlockPassword('');
      setIsLocked(false);
    } catch (err) {
      setUnlockError((err as Error).message);
    }
  };

  return (
    <div className="min-h-screen bg-[#111111] text-white flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-white/10 bg-[#161616]">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
          <BrandMark size={34} />
          <div className="min-w-0">
            <div className="font-display text-sm font-bold tracking-tight text-white truncate">MEALS ON WHEELS</div>
            <div className="text-[11px] text-[#FACC15] font-semibold">MOW OS</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectSection(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#FACC15] text-[#111111] font-bold'
                    : 'text-[#A3A3A3] hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{t(language, item.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-2.5">
          <button
            onClick={onOpenCustomerPreview}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#1C1C1C] px-3 py-2 text-xs font-semibold text-white hover:border-[#FACC15]"
          >
            <QrCode className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>Customer QR View</span>
          </button>
          <div className="flex items-center justify-between text-xs text-[#A3A3A3] pt-1">
            <div className="min-w-0">
              <div className="font-semibold text-white truncate">{staff?.name}</div>
              <div className="capitalize">{staff?.roleName}</div>
            </div>
            <button
              onClick={logout}
              title="Sign Out"
              className="rounded-lg p-2 text-[#A3A3A3] hover:bg-white/5 hover:text-[#EF4444]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 bg-[#161616] border-r border-white/10 flex flex-col h-full">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <BrandMark size={30} />
                <span className="font-display text-sm font-bold text-white">MOW OS</span>
              </div>
              <button onClick={() => setMobileMenuOpen(false)} className="text-[#A3A3A3]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap ${
                      active ? 'bg-[#FACC15] text-[#111111] font-bold' : 'text-[#A3A3A3] hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{t(language, item.labelKey)}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4">
              <button onClick={logout} className="w-full flex items-center justify-center gap-2 rounded-xl bg-white/5 py-2 text-xs font-semibold text-[#EF4444]">
                <LogOut className="h-4 w-4" />
                <span>Sign Out ({staff?.name})</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-zone Top Utility Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-white/10 bg-[#111111]/95 backdrop-blur px-4 sm:px-6 py-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-white/10 bg-[#1C1C1C] p-2 text-white"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="font-display text-base font-bold text-white truncate">
              {t(language, NAV_ITEMS.find((n) => n.id === activeSection)?.labelKey || 'nav_dashboard')}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {offlineQueueCount > 0 && isOnline && (
              <button
                onClick={onSyncOffline}
                className="flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111] whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sync {offlineQueueCount} Offline</span>
              </button>
            )}

            {hasPermission('kitchen') && (
              <button
                onClick={() => onSelectSection('kitchen')}
                title="Open Thermal Printer & KOT Panel"
                className={`hidden md:inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  printerStatus === 'connected'
                    ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]'
                    : printerStatus === 'failed' || printerStatus === 'offline'
                      ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                      : 'border-[#FACC15]/40 bg-[#FACC15]/10 text-[#FACC15]'
                }`}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{printerStatusLabel}</span>
              </button>
            )}

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                isOnline ? 'text-[#22C55E]' : 'text-[#EF4444]'
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span>{isOnline ? 'Online' : 'Offline Mode'}</span>
            </span>

            <button
              onClick={onToggleSound}
              title={soundMuted ? 'Unmute Order Alerts' : 'Mute Order Alerts'}
              className="rounded-lg border border-white/15 bg-[#1C1C1C] p-2 text-[#A3A3A3] hover:text-white"
            >
              {soundMuted ? <VolumeX className="h-4 w-4 text-[#EF4444]" /> : <Volume2 className="h-4 w-4 text-[#FACC15]" />}
            </button>

            <button
              onClick={() => setLanguage(language === 'en' ? 'ta' : 'en')}
              className="rounded-lg border border-white/15 bg-[#1C1C1C] px-2.5 py-1.5 text-xs font-semibold text-white hover:border-[#FACC15] whitespace-nowrap"
            >
              {language === 'en' ? 'தமிழ்' : 'EN'}
            </button>

            <PWAInstallButton />

            <button
              onClick={() => setIsLocked(true)}
              title="Lock Screen"
              className="rounded-lg border border-white/15 bg-[#1C1C1C] p-2 text-[#A3A3A3] hover:text-[#FACC15]"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">{children}</main>
      </div>

      {/* Session Lock Screen Overlay */}
      {isLocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#1C1C1C] border border-white/10 p-6">
            <div className="flex items-center gap-2.5 text-[#FACC15] mb-3">
              <Lock className="h-5 w-5" />
              <span className="font-display text-lg font-bold text-white">POS Locked</span>
            </div>
            <p className="text-sm text-[#A3A3A3] mb-4">
              Signed in as <strong className="text-white">{staff?.name}</strong> ({staff?.roleName}). Enter your password to resume.
            </p>
            {unlockError && <p className="mb-3 text-xs text-[#EF4444]">{unlockError}</p>}
            <form onSubmit={handleUnlock} className="space-y-3">
              <input
                type="password"
                required
                autoFocus
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white focus:border-[#FACC15] focus:outline-none"
              />
              <div className="flex gap-2">
                <button type="submit" className="flex-1 rounded-xl bg-[#FACC15] py-2.5 text-sm font-bold text-[#111111]">
                  Unlock
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-xl border border-white/15 bg-[#111111] px-4 py-2.5 text-xs font-semibold text-[#A3A3A3] hover:text-white"
                >
                  Sign Out
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
