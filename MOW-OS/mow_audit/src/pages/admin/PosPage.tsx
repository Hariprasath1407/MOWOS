import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Clock,
  Receipt,
  CheckCircle2,
  Bell,
  WifiOff,
  Printer,
} from 'lucide-react';
import type { BusinessSettings, DiningTable, MenuCategory, MenuItem, TableSession } from '../../types/mow';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { usePrinter } from '../../contexts/PrinterContext';
import { VegIndicator } from '../../components/BrandMark';
import { BillingModal } from '../../components/BillingModal';
import { useOnlineStatus } from '../../hooks/usePWAInstall';
import { cacheMenuData, enqueueOfflineOp, getCachedMenuData } from '../../lib/offlineDb';

interface PosCartItem {
  item: MenuItem;
  quantity: number;
  cookingNotes: string;
}

interface PosPageProps {
  onOrderCreated: () => void;
  refreshSignal: number;
}

export const PosPage: React.FC<PosPageProps> = ({ onOrderCreated, refreshSignal }) => {
  const { staff } = useAuth();
  const { status: printerStatus, statusLabel: printerStatusLabel, activePrinter, selectedPrinterName, paperWidth } = usePrinter();
  const isOnline = useOnlineStatus();

  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [activeSessions, setActiveSessions] = useState<TableSession[]>([]);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [nowClock, setNowClock] = useState(() => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));

  const [selectedCat, setSelectedCat] = useState('all');
  const [search, setSearch] = useState('');
  const [orderSource, setOrderSource] = useState<'pos_dine_in' | 'takeaway' | 'swiggy' | 'zomato'>('pos_dine_in');
  const [selectedTableId, setSelectedTableId] = useState('');
  const [externalOrderId, setExternalOrderId] = useState('');
  const [deliveryCommission, setDeliveryCommission] = useState('0');
  const [deliveryPackaging, setDeliveryPackaging] = useState('0');
  const [orderNotes, setOrderNotes] = useState('');
  const [cart, setCart] = useState<Record<string, PosCartItem>>({});

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [billingTarget, setBillingTarget] = useState<{ sessionId?: string; orderId?: string; title: string } | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<{
        categories: MenuCategory[];
        items: MenuItem[];
        tables: DiningTable[];
        activeSessions: TableSession[];
        settings: BusinessSettings;
      }>('/api/pos/bootstrap');
      setCategories(data.categories);
      setItems(data.items);
      setTables(data.tables);
      setActiveSessions(data.activeSessions);
      setSettings(data.settings);
      await cacheMenuData({ categories: data.categories, items: data.items, tables: data.tables });
    } catch {
      const cached = await getCachedMenuData();
      if (cached) {
        setCategories(cached.categories);
        setItems(cached.items);
        setTables(cached.tables);
      }
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap, refreshSignal]);

  useEffect(() => {
    const tmr = setInterval(() => {
      setNowClock(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(tmr);
  }, []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (!it.is_active) return false;
      if (selectedCat !== 'all' && it.category_id !== selectedCat) return false;
      if (q && !it.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, selectedCat, search]);

  const getEffectivePrice = (it: MenuItem) => {
    if ((orderSource === 'swiggy' || orderSource === 'zomato') && it.online_price != null) return it.online_price;
    if (orderSource !== 'swiggy' && orderSource !== 'zomato' && it.offline_price != null) return it.offline_price;
    return it.price;
  };

  const cartList = Object.values(cart);
  const subtotal = cartList.reduce((acc, c) => acc + getEffectivePrice(c.item) * c.quantity, 0);
  const taxRate = settings?.tax_enabled ? settings.tax_rate_percent : 0;
  const taxAmount = Number(((subtotal * taxRate) / 100).toFixed(2));
  const finalTotal = Number((subtotal + taxAmount).toFixed(2));

  const addItem = (item: MenuItem) => {
    if (item.is_sold_out) return;
    setCart((prev) => {
      const ex = prev[item.id];
      return {
        ...prev,
        [item.id]: {
          item,
          quantity: (ex?.quantity || 0) + 1,
          cookingNotes: ex?.cookingNotes || '',
        },
      };
    });
  };

  const adjustQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const ex = prev[itemId];
      if (!ex) return prev;
      const next = ex.quantity + delta;
      if (next <= 0) {
        const cp = { ...prev };
        delete cp[itemId];
        return cp;
      }
      return { ...prev, [itemId]: { ...ex, quantity: next } };
    });
  };

  const billRequests = activeSessions.filter((s) => s.bill_requested === 1 || s.staff_called === 1);

  const handleSubmitOrder = async (openBillAfter = false) => {
    if (cartList.length === 0) return;
    if (orderSource === 'pos_dine_in' && !selectedTableId) {
      setFeedback({ type: 'err', text: 'Please select a table for Dine-in order' });
      return;
    }
    if ((orderSource === 'swiggy' || orderSource === 'zomato') && !externalOrderId.trim()) {
      setFeedback({ type: 'err', text: 'Enter Swiggy/Zomato External Order ID' });
      return;
    }

    const idempotencyKey = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const payload = {
      source: orderSource,
      tableId: orderSource === 'pos_dine_in' ? selectedTableId : undefined,
      externalOrderId: orderSource === 'swiggy' || orderSource === 'zomato' ? externalOrderId.trim() : undefined,
      deliveryCommission: Number(deliveryCommission || 0),
      deliveryPackaging: Number(deliveryPackaging || 0),
      notes: orderNotes,
      idempotencyKey,
      autoAccept: true,
      items: cartList.map((c) => ({
        menuItemId: c.item.id,
        quantity: c.quantity,
        cookingNotes: c.cookingNotes,
      })),
    };

    if (!isOnline) {
      if (openBillAfter) {
        setFeedback({ type: 'err', text: 'Immediate billing requires connection, or queue order offline first.' });
        return;
      }
      await enqueueOfflineOp({
        id: idempotencyKey,
        type: 'create_order',
        payload,
        createdAt: new Date().toISOString(),
        status: 'queued',
      });
      setCart({});
      setOrderNotes('');
      setFeedback({ type: 'ok', text: 'Offline Mode: Order queued locally and will sync when reconnected.' });
      onOrderCreated();
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ order: { id: string; order_number: string; daily_token: number | null; session_id: string | null } }>('/api/pos/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCart({});
      setOrderNotes('');
      setExternalOrderId('');
      await loadBootstrap();
      onOrderCreated();
      setFeedback({
        type: 'ok',
        text: `${res.order.order_number}${res.order.daily_token ? ` (Token #${res.order.daily_token})` : ''} sent to KOT!`,
      });
      if (openBillAfter) {
        setBillingTarget({
          sessionId: res.order.session_id || undefined,
          orderId: res.order.session_id ? undefined : res.order.id,
          title: res.order.order_number,
        });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top POS Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#1C1C1C] border border-white/10 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[#A3A3A3]">
          <span className="font-mono-num text-white font-semibold flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-[#FACC15]" />
            {nowClock}
          </span>
          <span>·</span>
          <span>
            Cashier: <strong className="text-white">{staff?.name}</strong>
          </span>
          <span>·</span>
          <span>
            Active Tables: <strong className="text-[#FACC15] font-mono-num">{activeSessions.length}</strong>
          </span>
          <span>·</span>
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              printerStatus === 'connected'
                ? 'text-[#22C55E]'
                : printerStatus === 'failed' || printerStatus === 'offline'
                  ? 'text-[#EF4444]'
                  : 'text-[#FACC15]'
            }`}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{printerStatusLabel}</span>
            {(activePrinter?.name || selectedPrinterName) && (
              <span className="text-[#A3A3A3] font-normal">
                ({activePrinter?.name || selectedPrinterName} · {paperWidth})
              </span>
            )}
          </span>
        </div>

        {billRequests.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {billRequests.map((br) => {
              const tbl = tables.find((tb) => tb.id === br.table_id);
              return (
                <button
                  key={br.id}
                  onClick={() =>
                    setBillingTarget({
                      sessionId: br.id,
                      title: tbl?.label || 'Table Bill',
                    })
                  }
                  className="flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1 text-xs font-bold text-[#111111]"
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>{br.bill_requested ? `Bill Req: ${tbl?.label}` : `Call: ${tbl?.label}`}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-xl bg-[#FACC15]/15 border border-[#FACC15]/40 px-4 py-2.5 text-xs font-medium text-[#FACC15]">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Offline POS Active — Cached menu loaded. Dine-in / Takeaway orders will queue safely in IndexedDB.</span>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-2.5 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-[#22C55E]/15 border border-[#22C55E]/40 text-[#22C55E]'
              : 'bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#FCA5A5]'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {feedback.text}
          </span>
          <button onClick={() => setFeedback(null)} className="text-white/70 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Desktop 2-Column POS Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT SECTION: Categories, Search & Menu Grid */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A3A3A3]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Quick search menu item..."
              className="w-full rounded-xl border border-white/10 bg-[#1C1C1C] pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#A3A3A3] focus:border-[#FACC15] focus:outline-none"
            />
          </div>

          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              onClick={() => setSelectedCat('all')}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                selectedCat === 'all' ? 'bg-[#FACC15] text-[#111111]' : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10'
              }`}
            >
              All ({items.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCat(cat.id)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  selectedCat === cat.id
                    ? 'bg-[#FACC15] text-[#111111]'
                    : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10 hover:text-white'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {filteredItems.map((it) => {
              const effPrice = getEffectivePrice(it);
              const soldOut = Boolean(it.is_sold_out);
              const qty = cart[it.id]?.quantity || 0;
              return (
                <button
                  key={it.id}
                  onClick={() => addItem(it)}
                  disabled={soldOut}
                  className={`relative flex flex-col justify-between rounded-xl border p-3 text-left transition-colors min-h-[104px] ${
                    soldOut
                      ? 'border-white/5 bg-[#1C1C1C]/40 opacity-50 cursor-not-allowed'
                      : qty > 0
                        ? 'border-[#FACC15] bg-[#1C1C1C]'
                        : 'border-white/10 bg-[#1C1C1C] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <VegIndicator type={it.veg_type} />
                    {qty > 0 && (
                      <span className="font-mono-num text-xs font-bold text-[#111111] bg-[#FACC15] rounded px-1.5 py-0.5">
                        {qty}
                      </span>
                    )}
                  </div>
                  <div className="mt-2">
                    <div className="text-xs font-semibold text-white line-clamp-2 leading-snug">{it.name}</div>
                    <div className="mt-1 flex items-center justify-between">
                      <span className="font-mono-num text-sm font-bold text-[#FACC15]">₹{effPrice}</span>
                      {soldOut && <span className="text-[10px] font-semibold text-[#EF4444]">Sold Out</span>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT SECTION: Order Type, Cart & Billing */}
        <div className="lg:col-span-5 xl:col-span-4 rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 space-y-4 lg:sticky lg:top-20">
          {/* Order Type Selector */}
          <div>
            <label className="block text-xs font-semibold text-[#A3A3A3] mb-2">Order Type</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'pos_dine_in', label: 'POS Dine-in' },
                  { id: 'takeaway', label: 'Takeaway' },
                  { id: 'swiggy', label: 'Swiggy Entry' },
                  { id: 'zomato', label: 'Zomato Entry' },
                ] as const
              ).map((ot) => (
                <button
                  key={ot.id}
                  onClick={() => setOrderSource(ot.id)}
                  className={`rounded-lg py-2 text-xs font-semibold ${
                    orderSource === ot.id
                      ? 'bg-[#FACC15] text-[#111111]'
                      : 'bg-[#111111] text-[#A3A3A3] border border-white/10 hover:text-white'
                  }`}
                >
                  {ot.label}
                </button>
              ))}
            </div>
          </div>

          {/* Table or External Order Fields */}
          {orderSource === 'pos_dine_in' && (
            <div>
              <label className="block text-xs font-semibold text-[#A3A3A3] mb-1.5">Select Table</label>
              <div className="flex gap-2">
                <select
                  value={selectedTableId}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                  className="flex-1 rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white"
                >
                  <option value="">Choose a table...</option>
                  {tables
                    .filter((t) => t.is_enabled)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({t.status})
                      </option>
                    ))}
                </select>
                {selectedTableId && activeSessions.find((s) => s.table_id === selectedTableId) && (
                  <button
                    onClick={() => {
                      const sess = activeSessions.find((s) => s.table_id === selectedTableId);
                      const tbl = tables.find((t) => t.id === selectedTableId);
                      if (sess) setBillingTarget({ sessionId: sess.id, title: tbl?.label || 'Table' });
                    }}
                    className="rounded-xl border border-[#FACC15]/50 bg-[#FACC15]/10 px-3 py-2 text-xs font-bold text-[#FACC15] whitespace-nowrap"
                  >
                    Settle Bill
                  </button>
                )}
              </div>
            </div>
          )}

          {(orderSource === 'swiggy' || orderSource === 'zomato') && (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-3">
                <label className="block text-xs text-[#A3A3A3] mb-1">External Order ID</label>
                <input
                  type="text"
                  value={externalOrderId}
                  onChange={(e) => setExternalOrderId(e.target.value)}
                  placeholder="e.g. SWG-884210"
                  className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">Commission ₹</label>
                <input
                  type="number"
                  value={deliveryCommission}
                  onChange={(e) => setDeliveryCommission(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#111111] px-2.5 py-1.5 text-xs font-mono-num text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">Packaging ₹</label>
                <input
                  type="number"
                  value={deliveryPackaging}
                  onChange={(e) => setDeliveryPackaging(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#111111] px-2.5 py-1.5 text-xs font-mono-num text-white"
                />
              </div>
              <div className="flex flex-col justify-end text-right">
                <span className="text-[11px] text-[#A3A3A3]">Est. Net</span>
                <span className="font-mono-num text-xs font-bold text-[#22C55E]">
                  ₹{(subtotal + Number(deliveryPackaging || 0) - Number(deliveryCommission || 0)).toFixed(0)}
                </span>
              </div>
            </div>
          )}

          {/* Cart Items */}
          <div className="border-t border-white/10 pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#A3A3A3]">Current Cart ({cartList.length})</span>
              {cartList.length > 0 && (
                <button onClick={() => setCart({})} className="text-xs text-[#EF4444] hover:underline">
                  Clear
                </button>
              )}
            </div>

            {cartList.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#A3A3A3]">Click menu items on the left to add to order.</div>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1">
                {cartList.map(({ item, quantity, cookingNotes }) => (
                  <div key={item.id} className="rounded-xl bg-[#111111] border border-white/5 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">{item.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button onClick={() => adjustQty(item.id, -1)} className="rounded bg-white/10 p-1 text-white">
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="font-mono-num text-xs font-bold text-[#FACC15] w-4 text-center">{quantity}</span>
                        <button onClick={() => adjustQty(item.id, 1)} className="rounded bg-white/10 p-1 text-white">
                          <Plus className="h-3 w-3" />
                        </button>
                        <span className="font-mono-num text-xs font-semibold text-white w-12 text-right">
                          ₹{(getEffectivePrice(item) * quantity).toFixed(0)}
                        </span>
                        <button onClick={() => adjustQty(item.id, -quantity)} className="text-[#A3A3A3] hover:text-[#EF4444]">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={cookingNotes}
                      onChange={(e) =>
                        setCart((prev) => ({ ...prev, [item.id]: { ...prev[item.id], cookingNotes: e.target.value } }))
                      }
                      placeholder="Item cooking note..."
                      className="mt-1.5 w-full rounded bg-[#1C1C1C] px-2.5 py-1 text-[11px] text-white placeholder-[#A3A3A3] focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <input
            type="text"
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            placeholder="Overall order note..."
            className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-xs text-white placeholder-[#A3A3A3]"
          />

          {/* Totals */}
          <div className="border-t border-white/10 pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#A3A3A3]">
              <span>Subtotal</span>
              <span className="font-mono-num text-white">₹{subtotal.toFixed(2)}</span>
            </div>
            {taxAmount > 0 && (
              <div className="flex justify-between text-[#A3A3A3]">
                <span>
                  {settings?.tax_label} ({taxRate}%)
                </span>
                <span className="font-mono-num text-white">₹{taxAmount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold pt-1">
              <span>Total</span>
              <span className="font-mono-num text-[#FACC15]">₹{finalTotal.toFixed(2)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => handleSubmitOrder(false)}
              disabled={submitting || cartList.length === 0}
              className="rounded-xl bg-[#FACC15] py-3 text-xs font-bold text-[#111111] hover:bg-[#FACC15]/90 disabled:opacity-50"
            >
              {submitting ? 'Sending...' : 'Place & Print KOT'}
            </button>
            <button
              onClick={() => handleSubmitOrder(true)}
              disabled={submitting || cartList.length === 0}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#22C55E] py-3 text-xs font-bold text-[#111111] hover:bg-[#22C55E]/90 disabled:opacity-50"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>Order &amp; Bill</span>
            </button>
          </div>
        </div>
      </div>

      {billingTarget && (
        <BillingModal
          sessionId={billingTarget.sessionId}
          orderId={billingTarget.orderId}
          title={billingTarget.title}
          onClose={() => setBillingTarget(null)}
          onPaid={() => {
            loadBootstrap();
            onOrderCreated();
          }}
        />
      )}
    </div>
  );
};
