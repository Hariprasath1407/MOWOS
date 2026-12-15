import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Bell,
  Receipt,
  CheckCircle2,
  WifiOff,
  X,
  ArrowLeft,
  Clock,
} from 'lucide-react';
import type { DiningTable, Language, MenuCategory, MenuItem, Order, TableSession } from '../../types/mow';
import { t } from '../../i18n/translations';
import { BrandMark, VegIndicator } from '../../components/BrandMark';
import { FoodVisual } from '../../components/FoodVisual';
import { useRealtime } from '../../hooks/useRealtime';
import { useOnlineStatus } from '../../hooks/usePWAInstall';

interface CartEntry {
  item: MenuItem;
  quantity: number;
  cookingNotes: string;
}

interface LiveBill {
  subtotal: number;
  discountAmount: number;
  taxLabel: string;
  taxRate: number;
  taxAmount: number;
  totalPayable: number;
  paymentStatus: string;
  paymentNotice: string;
}

interface CustomerPortalProps {
  initialQrToken?: string;
  onStaffLoginClick: () => void;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({ initialQrToken, onStaffLoginClick }) => {
  const isOnline = useOnlineStatus();
  const [lang, setLang] = useState<Language>('en');
  const [qrToken, setQrToken] = useState<string>(initialQrToken || '');
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [table, setTable] = useState<DiningTable | null>(null);
  const [session, setSession] = useState<TableSession | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [liveBill, setLiveBill] = useState<LiveBill | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [vegFilter, setVegFilter] = useState<'all' | 'veg' | 'non_veg'>('all');
  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const [orderNotes, setOrderNotes] = useState('');
  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');
  const [cartOpen, setCartOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  const loadMenu = useCallback(async () => {
    const res = await fetch('/api/public/menu');
    if (!res.ok) throw new Error('Backend unavailable');
    const data = await res.json();
    setCategories(data.categories || []);
    setItems(data.items || []);
  }, []);

  const loadTableSession = useCallback(async (tokenToLoad: string) => {
    if (!tokenToLoad) return;
    const res = await fetch(`/api/public/table/${encodeURIComponent(tokenToLoad)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not open table session');
    setTable(data.table);
    setSession(data.session);
    setOrders(data.orders || []);
    setLiveBill(data.liveBill || null);
  }, []);

  const refreshActiveSession = useCallback(async () => {
    if (!session?.session_token) return;
    try {
      const res = await fetch(`/api/public/session/${encodeURIComponent(session.session_token)}`);
      if (res.status === 404 && qrToken) {
        // Session was settled and closed -> reload fresh table state
        await loadTableSession(qrToken);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setSession(data.session);
      setOrders(data.orders || []);
      setLiveBill(data.liveBill || null);
    } catch {
      // ignore offline transient refresh errors
    }
  }, [session?.session_token, qrToken, loadTableSession]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setErrorMsg('');
        await loadMenu();
        if (qrToken) {
          await loadTableSession(qrToken);
        }
      } catch (err) {
        if (active) setErrorMsg((err as Error).message || 'Unable to connect to MOW OS');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [qrToken, loadMenu, loadTableSession]);

  useRealtime(
    'all',
    (evType) => {
      if (evType === 'menu_updated') {
        loadMenu().catch(() => {});
      }
      if (['order_created', 'order_updated', 'bill_paid', 'bill_requested', 'table_updated'].includes(evType)) {
        refreshActiveSession();
      }
    },
    Boolean(session?.session_token)
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategory !== 'all' && it.category_id !== selectedCategory) return false;
      if (vegFilter === 'veg' && it.veg_type !== 'veg') return false;
      if (vegFilter === 'non_veg' && it.veg_type === 'veg') return false;
      if (q) {
        const matchEn = it.name.toLowerCase().includes(q) || it.description.toLowerCase().includes(q);
        const matchTa = it.name_ta && it.name_ta.includes(q);
        if (!matchEn && !matchTa) return false;
      }
      return true;
    });
  }, [items, selectedCategory, vegFilter, searchQuery]);

  const cartEntries = Object.values(cart);
  const cartCount = cartEntries.reduce((s, e) => s + e.quantity, 0);
  const cartSubtotal = cartEntries.reduce((s, e) => s + e.item.price * e.quantity, 0);

  const updateCartQty = (item: MenuItem, delta: number) => {
    setCart((prev) => {
      const existing = prev[item.id];
      const nextQty = (existing?.quantity || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return {
        ...prev,
        [item.id]: {
          item,
          quantity: nextQty,
          cookingNotes: existing?.cookingNotes || '',
        },
      };
    });
  };

  const updateCartNote = (itemId: string, note: string) => {
    setCart((prev) => {
      if (!prev[itemId]) return prev;
      return { ...prev, [itemId]: { ...prev[itemId], cookingNotes: note } };
    });
  };

  const handleSubmitOrder = async () => {
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineCustomerWarning'));
      return;
    }
    if (!session?.session_token || cartEntries.length === 0) return;

    try {
      setSubmitting(true);
      setErrorMsg('');
      const idempotencyKey = `cust_${session.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: session.session_token,
          notes: orderNotes,
          idempotencyKey,
          items: cartEntries.map((c) => ({
            menuItemId: c.item.id,
            quantity: c.quantity,
            cookingNotes: c.cookingNotes,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit order');

      setCart({});
      setOrderNotes('');
      setCartOpen(false);
      setActiveTab('orders');
      await refreshActiveSession();
      showToast('Order sent to kitchen!');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestBill = async () => {
    if (!session?.session_token || !isOnline) return;
    try {
      const res = await fetch(`/api/public/session/${encodeURIComponent(session.session_token)}/request-bill`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshActiveSession();
      showToast(t(lang, 'billRequestedNotice'));
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleCallStaff = async () => {
    if (!session?.session_token || !isOnline) return;
    try {
      const res = await fetch(`/api/public/session/${encodeURIComponent(session.session_token)}/call-staff`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast(t(lang, 'staffCalledNotice'));
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  // A table QR token is a bearer secret. Do not publish a list of all tokens or allow
  // customers to select another table from the public landing page.
  if (!qrToken && !loading) {
    return (
      <div className="min-h-screen bg-[#111111] text-white flex flex-col justify-between p-6">
        <div className="mx-auto w-full max-w-lg pt-8">
          <div className="flex items-center gap-3 mb-8">
            <BrandMark size={42} />
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">MEALS ON WHEELS</h1>
              <p className="text-xs text-[#FACC15] font-medium">{t(lang, 'tagline')}</p>
            </div>
          </div>
          <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-6">
            <h2 className="font-display text-lg font-semibold text-white">Scan your table QR code</h2>
            <p className="mt-2 text-sm leading-6 text-[#A3A3A3]">Please scan the QR code placed on your table to view the menu and place your order. Each table has its own secure ordering link.</p>
          </div>
        </div>
        <footer className="mx-auto w-full max-w-lg py-6 flex items-center justify-between text-xs text-[#A3A3A3]">
          <span>MOW OS · Fast Food &amp; Mojito Café</span>
          <button onClick={onStaffLoginClick} className="text-[#FACC15] hover:underline font-medium">Staff POS Login</button>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#111111] text-white pb-24">
      {/* Compact Sticky Mobile-First Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#111111]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size={34} />
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight text-white truncate">
                MEALS ON WHEELS
              </div>
              <div className="text-[11px] text-[#A3A3A3] truncate">
                {table ? `${table.label} · ${t(lang, 'tagline')}` : t(lang, 'tagline')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
              className="rounded-lg border border-white/15 bg-[#1C1C1C] px-2.5 py-1.5 text-xs font-semibold text-white hover:border-[#FACC15] whitespace-nowrap shrink-0"
            >
              {lang === 'en' ? 'தமிழ்' : 'EN'}
            </button>
            <button
              onClick={() => setCartOpen(true)}
              className="relative flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111] whitespace-nowrap shrink-0"
              aria-label="Open Cart"
            >
              <ShoppingBag className="h-4 w-4" />
              <span className="tabular-nums">{cartCount}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Offline Warning Banner for Customer QR */}
      {!isOnline && (
        <div className="mx-auto max-w-3xl px-4 pt-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#FCA5A5]">
            <WifiOff className="h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>{t(lang, 'offlineCustomerWarning')}</span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="mx-auto max-w-3xl px-4 pt-3">
          <div className="flex items-center justify-between rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#FCA5A5]">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg('')} className="ml-2 text-white/80 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#22C55E] px-4 py-2.5 text-sm font-semibold text-[#111111] shadow-lg">
          {toastMsg}
        </div>
      )}

      <main className="mx-auto max-w-3xl px-4 pt-4">
        {/* Segmented Switch: Menu vs Live Table Orders & Bill */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex flex-1 rounded-xl bg-[#1C1C1C] p-1 border border-white/10">
            <button
              onClick={() => setActiveTab('menu')}
              className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'menu' ? 'bg-[#FACC15] text-[#111111]' : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              Menu
            </button>
            <button
              onClick={() => setActiveTab('orders')}
              className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'orders' ? 'bg-[#FACC15] text-[#111111]' : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              {t(lang, 'orderHistory')} {orders.length > 0 ? `(${orders.length})` : ''}
            </button>
          </div>

          <button
            onClick={handleCallStaff}
            disabled={!isOnline}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1C1C1C] px-3 py-2 text-xs font-semibold text-white hover:border-[#FACC15] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Bell className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>{t(lang, 'callStaff')}</span>
          </button>
        </div>

        {activeTab === 'menu' ? (
          <>
            {/* Compact Hero Showcase */}
            <section className="relative overflow-hidden rounded-2xl bg-[#1C1C1C] border border-white/10 mb-5">
              <img
                src="/src/assets/images/mow_hero_combo_1797220307142.jpg"
                alt="MEALS ON WHEELS Signature Burger, Fries and Virgin Mojito"
                referrerPolicy="no-referrer"
                className="h-40 sm:h-52 w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-[#111111]/60 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-4">
                <p className="text-xs font-semibold text-[#FACC15]">
                  {table ? `${table.label} · Active Table Session` : 'MEALS ON WHEELS'}
                </p>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight mt-0.5">
                  {t(lang, 'welcomeCustomer')}
                </h1>
              </div>
            </section>

            {/* Search + Veg/Non-Veg Filter */}
            <div className="flex flex-col sm:flex-row gap-2.5 mb-4">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A3A3A3]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(lang, 'searchMenu')}
                  className="w-full rounded-xl border border-white/10 bg-[#1C1C1C] pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#A3A3A3] focus:border-[#FACC15] focus:outline-none"
                />
              </div>
              <div className="flex rounded-xl bg-[#1C1C1C] p-1 border border-white/10 shrink-0">
                {(['all', 'veg', 'non_veg'] as const).map((vf) => (
                  <button
                    key={vf}
                    onClick={() => setVegFilter(vf)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                      vegFilter === vf ? 'bg-white/10 text-[#FACC15]' : 'text-[#A3A3A3] hover:text-white'
                    }`}
                  >
                    {vf === 'all' ? 'All' : vf === 'veg' ? t(lang, 'veg') : t(lang, 'nonVeg')}
                  </button>
                ))}
              </div>
            </div>

            {/* Horizontal Category Navigation */}
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 mb-4">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-[#FACC15] text-[#111111]'
                    : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10 hover:text-white'
                }`}
              >
                {t(lang, 'allCategories')}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-[#FACC15] text-[#111111]'
                      : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10 hover:text-white'
                  }`}
                >
                  {lang === 'ta' && cat.name_ta ? cat.name_ta : cat.name}
                </button>
              ))}
            </div>

            {/* Menu Product Cards */}
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-32 rounded-xl bg-[#1C1C1C] animate-pulse" />
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-8 text-center text-sm text-[#A3A3A3]">
                No items match your search.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {filteredItems.map((item) => {
                  const inCartQty = cart[item.id]?.quantity || 0;
                  const isSoldOut = Boolean(item.is_sold_out);
                  const displayName = lang === 'ta' && item.name_ta ? item.name_ta : item.name;
                  return (
                    <article
                      key={item.id}
                      className={`flex gap-3 rounded-2xl bg-[#1C1C1C] border border-white/10 p-3 transition-colors ${
                        isSoldOut ? 'opacity-60' : 'hover:border-white/20'
                      }`}
                    >
                      <FoodVisual
                        src={item.image_url}
                        alt={displayName}
                        categoryId={item.category_id}
                        className="h-24 w-24 shrink-0 rounded-xl"
                      />
                      <div className="flex flex-1 flex-col justify-between min-w-0">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <VegIndicator type={item.veg_type} />
                              <h3 className="text-sm font-semibold text-white leading-snug truncate">{displayName}</h3>
                            </div>
                          </div>
                          {item.description && (
                            <p className="mt-1 text-xs text-[#A3A3A3] line-clamp-2 leading-relaxed">{item.description}</p>
                          )}
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span className="font-mono-num text-base font-bold text-[#FACC15]">₹{item.price}</span>

                          {isSoldOut ? (
                            <span className="text-xs font-semibold text-[#EF4444]">{t(lang, 'soldOut')}</span>
                          ) : inCartQty === 0 ? (
                            <button
                              onClick={() => updateCartQty(item, 1)}
                              className="rounded-lg bg-[#FACC15] px-4 py-1.5 text-xs font-bold text-[#111111] hover:bg-[#FACC15]/90 whitespace-nowrap shrink-0"
                            >
                              {t(lang, 'add')}
                            </button>
                          ) : (
                            <div className="flex items-center gap-2 rounded-lg bg-[#111111] border border-[#FACC15]/40 px-1.5 py-1">
                              <button
                                onClick={() => updateCartQty(item, -1)}
                                className="flex h-6 w-6 items-center justify-center rounded text-white hover:bg-white/10"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="font-mono-num min-w-[20px] text-center text-xs font-bold text-[#FACC15]">
                                {inCartQty}
                              </span>
                              <button
                                onClick={() => updateCartQty(item, 1)}
                                className="flex h-6 w-6 items-center justify-center rounded text-white hover:bg-white/10"
                                aria-label="Increase quantity"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Combined Table Orders & Live Bill View */
          <div className="space-y-4">
            {/* Live Table Bill Summary Card */}
            {liveBill && (
              <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div>
                    <h2 className="font-display text-base font-bold text-white">{t(lang, 'liveBill')}</h2>
                    <p className="text-xs text-[#A3A3A3]">
                      {table?.label} · Payment Status:{' '}
                      <span className={liveBill.paymentStatus === 'paid' ? 'text-[#22C55E] font-semibold' : 'text-[#FACC15] font-semibold'}>
                        {liveBill.paymentStatus.toUpperCase()}
                      </span>
                    </p>
                  </div>
                  <Receipt className="h-5 w-5 text-[#FACC15]" />
                </div>

                <div className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between text-[#A3A3A3]">
                    <span>{t(lang, 'subtotal')}</span>
                    <span className="font-mono-num text-white">₹{liveBill.subtotal.toFixed(2)}</span>
                  </div>
                  {liveBill.discountAmount > 0 && (
                    <div className="flex justify-between text-[#22C55E]">
                      <span>{t(lang, 'discount')}</span>
                      <span className="font-mono-num">-₹{liveBill.discountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  {liveBill.taxAmount > 0 && (
                    <div className="flex justify-between text-[#A3A3A3]">
                      <span>
                        {liveBill.taxLabel} ({liveBill.taxRate}%)
                      </span>
                      <span className="font-mono-num text-white">₹{liveBill.taxAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-white/10 pt-2.5 text-base font-bold">
                    <span>{t(lang, 'totalPayable')}</span>
                    <span className="font-mono-num text-[#FACC15]">₹{liveBill.totalPayable.toFixed(2)}</span>
                  </div>
                </div>

                {/* Mandatory Counter-Only Payment Message (NO online payment options) */}
                <div className="mt-4 rounded-xl bg-[#111111] border border-[#FACC15]/30 px-4 py-3 text-xs sm:text-sm text-[#FACC15] font-medium">
                  {t(lang, 'counterPaymentNotice')}
                </div>

                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    onClick={handleRequestBill}
                    disabled={!isOnline || orders.length === 0 || Boolean(session?.bill_requested)}
                    className="flex-1 rounded-xl bg-[#FACC15] px-4 py-2.5 text-xs font-bold text-[#111111] hover:bg-[#FACC15]/90 disabled:opacity-50 whitespace-nowrap"
                  >
                    {session?.bill_requested ? t(lang, 'billRequestedNotice') : t(lang, 'requestFinalBill')}
                  </button>
                  <button
                    onClick={() => setActiveTab('menu')}
                    className="rounded-xl border border-white/15 bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:border-[#FACC15] whitespace-nowrap"
                  >
                    {t(lang, 'placeMoreOrders')}
                  </button>
                </div>
              </section>
            )}

            {/* Orders List */}
            {orders.length === 0 ? (
              <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-8 text-center text-sm text-[#A3A3A3]">
                No orders placed yet for {table?.label}. Browse the menu to place your first order.
              </div>
            ) : (
              orders.map((ord) => (
                <div key={ord.id} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                    <div>
                      <span className="font-mono-num text-xs font-bold text-white">{ord.order_number}</span>
                      <span className="mx-2 text-[#A3A3A3]">·</span>
                      <span className="text-xs text-[#A3A3A3]">
                        {new Date(ord.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        ord.status === 'ready' || ord.status === 'served'
                          ? 'text-[#22C55E]'
                          : ord.status === 'cancelled'
                            ? 'text-[#EF4444]'
                            : 'text-[#FACC15]'
                      }`}
                    >
                      {t(lang, `status_${ord.status}`)}
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {ord.items.map((it) => (
                      <div key={it.id} className="flex items-start justify-between text-sm">
                        <div>
                          <span className={it.status === 'cancelled' ? 'line-through text-[#A3A3A3]' : 'text-white'}>
                            {it.quantity} × {lang === 'ta' && it.item_name_ta ? it.item_name_ta : it.item_name}
                          </span>
                          {it.cooking_notes && (
                            <p className="text-xs text-[#A3A3A3]">Note: {it.cooking_notes}</p>
                          )}
                          {it.status === 'cancelled' && (
                            <p className="text-xs text-[#EF4444]">Cancelled ({it.cancellation_reason || 'Excluded from bill'})</p>
                          )}
                        </div>
                        <span className={`font-mono-num text-sm ${it.status === 'cancelled' ? 'line-through text-[#A3A3A3]' : 'text-white'}`}>
                          ₹{it.line_total.toFixed(0)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {/* Bottom Sticky Cart Bar (Compact <= 15% mobile height) */}
      {cartCount > 0 && !cartOpen && (
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#1C1C1C] px-4 py-3">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#A3A3A3]">
                {cartCount} {cartCount === 1 ? 'item' : 'items'} in cart
              </p>
              <p className="font-mono-num text-base font-bold text-[#FACC15]">₹{cartSubtotal.toFixed(2)}</p>
            </div>
            <button
              onClick={() => setCartOpen(true)}
              className="rounded-xl bg-[#FACC15] px-5 py-2.5 text-sm font-bold text-[#111111] hover:bg-[#FACC15]/90 whitespace-nowrap"
            >
              View Cart &amp; Order
            </button>
          </div>
        </div>
      )}

      {/* Cart Slide-Over / Modal */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#1C1C1C] border border-white/10">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2">
                <button onClick={() => setCartOpen(false)} className="sm:hidden text-[#A3A3A3]">
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <h2 className="font-display text-lg font-bold text-white">
                  {t(lang, 'cart')} · {table?.label}
                </h2>
              </div>
              <button onClick={() => setCartOpen(false)} className="text-[#A3A3A3] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cartEntries.length === 0 ? (
                <p className="text-center text-sm text-[#A3A3A3] py-8">{t(lang, 'emptyCart')}</p>
              ) : (
                <>
                  {cartEntries.map(({ item, quantity, cookingNotes }) => (
                    <div key={item.id} className="border-b border-white/10 pb-3.5 last:border-b-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <VegIndicator type={item.veg_type} />
                          <span className="text-sm font-semibold text-white truncate">
                            {lang === 'ta' && item.name_ta ? item.name_ta : item.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center gap-2 rounded-lg bg-[#111111] px-1.5 py-1">
                            <button onClick={() => updateCartQty(item, -1)} className="p-1 text-white">
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="font-mono-num text-xs font-bold text-[#FACC15]">{quantity}</span>
                            <button onClick={() => updateCartQty(item, 1)} className="p-1 text-white">
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <span className="font-mono-num text-sm font-semibold text-white w-16 text-right">
                            ₹{(item.price * quantity).toFixed(0)}
                          </span>
                          <button
                            onClick={() => updateCartQty(item, -quantity)}
                            className="text-[#A3A3A3] hover:text-[#EF4444]"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={cookingNotes}
                        onChange={(e) => updateCartNote(item.id, e.target.value)}
                        placeholder={t(lang, 'cookingInstructions')}
                        className="mt-2 w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-white placeholder-[#A3A3A3] focus:border-[#FACC15] focus:outline-none"
                      />
                    </div>
                  ))}

                  <div>
                    <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">Order Notes (Optional)</label>
                    <input
                      type="text"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Any special request for the kitchen..."
                      className="w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2 text-sm text-white placeholder-[#A3A3A3] focus:border-[#FACC15] focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>

            {cartEntries.length > 0 && (
              <div className="border-t border-white/10 p-5 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[#A3A3A3]">{t(lang, 'subtotal')}</span>
                  <span className="font-mono-num text-lg font-bold text-[#FACC15]">₹{cartSubtotal.toFixed(2)}</span>
                </div>
                <p className="text-xs text-[#A3A3A3] flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#FACC15]" />
                  <span>{t(lang, 'counterPaymentNotice')}</span>
                </p>
                <button
                  onClick={handleSubmitOrder}
                  disabled={submitting || !isOnline}
                  className="w-full rounded-xl bg-[#FACC15] py-3 text-sm font-bold text-[#111111] hover:bg-[#FACC15]/90 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{submitting ? 'Submitting...' : t(lang, 'placeOrder')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
