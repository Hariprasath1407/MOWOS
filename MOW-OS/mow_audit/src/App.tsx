import React, { useEffect, useState, useCallback } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { PrinterProvider, usePrinter } from './contexts/PrinterContext';
import { CustomerPortal } from './pages/customer/CustomerPortal';
import { LoginPage } from './pages/auth/LoginPage';
import { AdminLayout, type AdminSection } from './components/AdminLayout';
import { DashboardPage } from './pages/admin/DashboardPage';
import { PosPage } from './pages/admin/PosPage';
import { OrdersPage } from './pages/admin/OrdersPage';
import { TablesPage } from './pages/admin/TablesPage';
import { KitchenKotPage } from './pages/admin/KitchenKotPage';
import { MenuManagementPage } from './pages/admin/MenuManagementPage';
import { RewardsPage } from './pages/admin/RewardsPage';
import { InventoryPage } from './pages/admin/InventoryPage';
import { PurchasesPage } from './pages/admin/PurchasesPage';
import { ExpensesPage } from './pages/admin/ExpensesPage';
import { FinanceReportsPage } from './pages/admin/FinanceReportsPage';
import { StaffPage } from './pages/admin/StaffPage';
import { SettingsPage } from './pages/admin/SettingsPage';
import { useRealtime } from './hooks/useRealtime';
import { getQueuedOfflineOps, removeQueuedOfflineOp } from './lib/offlineDb';
import { apiFetch } from './lib/api';

function playOrderBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ignore autoplay restriction
  }
}

const MowAppShell: React.FC = () => {
  const { staff, hasPermission } = useAuth();
  const { retryFailedJobs } = usePrinter();
  const [viewMode, setViewMode] = useState<'customer' | 'admin'>(() => {
    const p = window.location.pathname;
    const q = new URLSearchParams(window.location.search);
    if (p.startsWith('/customer') || q.has('table')) return 'customer';
    return 'admin';
  });
  const [customerQrToken, setCustomerQrToken] = useState<string>(() => {
    return new URLSearchParams(window.location.search).get('table') || '';
  });

  const [activeSection, setActiveSection] = useState<AdminSection>('pos');
  const [soundMuted, setSoundMuted] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  // Set default landing section based on role
  useEffect(() => {
    if (!staff) return;
    if (staff.roleName === 'owner' || staff.roleName === 'manager') {
      setActiveSection('dashboard');
    } else {
      setActiveSection('pos');
    }
  }, [staff]);

  const refreshQueueCount = useCallback(async () => {
    const ops = await getQueuedOfflineOps();
    setOfflineQueueCount(ops.length);
  }, []);

  useEffect(() => {
    refreshQueueCount();
  }, [refreshQueueCount, refreshSignal]);

  const handleSyncOffline = useCallback(async () => {
    const ops = await getQueuedOfflineOps();
    if (ops.length === 0) return;
    try {
      const res = await apiFetch<{ results: Array<{ id: string; ok: boolean }> }>('/api/pos/sync', {
        method: 'POST',
        body: JSON.stringify({ operations: ops }),
      });
      for (const r of res.results) {
        if (r.ok) await removeQueuedOfflineOp(r.id);
      }
      await refreshQueueCount();
      setRefreshSignal((s) => s + 1);
    } catch {
      // keep queued for next retry
    }
  }, [refreshQueueCount]);

  useEffect(() => {
    const onOnline = () => {
      if (staff) handleSyncOffline();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [staff, handleSyncOffline]);

  useRealtime(
    'all',
    (evType) => {
      setRefreshSignal((s) => s + 1);
      if (evType === 'print_job_created') {
        retryFailedJobs();
      }
      if (!soundMuted && (evType === 'order_created' || evType === 'bill_requested' || evType === 'staff_called')) {
        playOrderBeep();
      }
    },
    Boolean(staff) && viewMode === 'admin'
  );

  if (viewMode === 'customer') {
    return (
      <CustomerPortal
        initialQrToken={customerQrToken}
        onStaffLoginClick={() => {
          window.history.replaceState({}, '', '/');
          setViewMode('admin');
        }}
      />
    );
  }

  if (!staff) {
    return (
      <LoginPage
        onOpenCustomerPortal={() => {
          window.history.replaceState({}, '', '/customer');
          setViewMode('customer');
        }}
      />
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return hasPermission('dashboard') ? <DashboardPage refreshSignal={refreshSignal} /> : <PosPage onOrderCreated={() => setRefreshSignal((s) => s + 1)} refreshSignal={refreshSignal} />;
      case 'pos':
        return <PosPage onOrderCreated={() => setRefreshSignal((s) => s + 1)} refreshSignal={refreshSignal} />;
      case 'orders':
        return <OrdersPage refreshSignal={refreshSignal} />;
      case 'tables':
        return (
          <TablesPage
            refreshSignal={refreshSignal}
            onOpenCustomerQr={(tok) => {
              setCustomerQrToken(tok);
              window.history.replaceState({}, '', `/customer?table=${encodeURIComponent(tok)}`);
              setViewMode('customer');
            }}
          />
        );
      case 'kitchen':
        return <KitchenKotPage refreshSignal={refreshSignal} />;
      case 'menu':
        return hasPermission('menu') ? <MenuManagementPage /> : null;
      case 'rewards':
        return <RewardsPage />;
      case 'inventory':
        return hasPermission('inventory') ? <InventoryPage /> : null;
      case 'purchases':
        return hasPermission('purchases') ? <PurchasesPage /> : null;
      case 'expenses':
        return hasPermission('expenses') ? <ExpensesPage /> : null;
      case 'finance':
        return hasPermission('finance') || hasPermission('reports') ? <FinanceReportsPage /> : null;
      case 'staff':
        return staff.roleName === 'owner' ? <StaffPage /> : null;
      case 'settings':
        return staff.roleName === 'owner' ? <SettingsPage /> : null;
      default:
        return null;
    }
  };

  return (
    <AdminLayout
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      soundMuted={soundMuted}
      onToggleSound={() => setSoundMuted((m) => !m)}
      offlineQueueCount={offlineQueueCount}
      onSyncOffline={handleSyncOffline}
      onOpenCustomerPreview={() => {
        window.history.replaceState({}, '', '/customer');
        setViewMode('customer');
      }}
    >
      {renderSection()}
    </AdminLayout>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <PrinterProvider>
        <MowAppShell />
      </PrinterProvider>
    </AuthProvider>
  );
}
