import React, { useEffect, useState, useCallback } from 'react';
import { Search, CheckCircle, XCircle, Receipt } from 'lucide-react';
import type { Order, OrderStatus } from '../../types/mow';
import { apiFetch } from '../../lib/api';
import { BillingModal } from '../../components/BillingModal';

const STATUS_FLOW: OrderStatus[] = ['new', 'accepted', 'preparing', 'ready', 'served', 'completed'];

export const OrdersPage: React.FC<{ refreshSignal: number }> = ({ refreshSignal }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [billingTarget, setBillingTarget] = useState<{ sessionId?: string; orderId?: string; title: string } | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ orders: Order[] }>(`/api/orders?${qs.toString()}`);
      setOrders(res.orders);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders, refreshSignal]);

  const updateOrderStatus = async (orderId: string, nextStatus: OrderStatus) => {
    let reason = '';
    if (nextStatus === 'cancelled') {
      reason = window.prompt('Enter cancellation reason:') || 'Cancelled by staff';
    }
    await apiFetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, reason }),
    });
    await loadOrders();
  };

  const cancelItem = async (itemId: string) => {
    const reason = window.prompt('Reason for cancelling this item:') || 'Guest requested cancellation';
    await apiFetch(`/api/order-items/${itemId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    await loadOrders();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {(['all', ...STATUS_FLOW, 'cancelled'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold capitalize whitespace-nowrap shrink-0 ${
                statusFilter === st ? 'bg-[#FACC15] text-[#111111]' : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A3A3A3]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order # or table..."
            className="w-full rounded-xl border border-white/10 bg-[#1C1C1C] pl-9 pr-3 py-2 text-xs text-white"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-[#1C1C1C] animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-10 text-center text-sm text-[#A3A3A3]">
          No orders found for the selected filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {orders.map((ord) => {
            const currentIdx = STATUS_FLOW.indexOf(ord.status);
            const nextStatus = currentIdx >= 0 && currentIdx < STATUS_FLOW.length - 1 ? STATUS_FLOW[currentIdx + 1] : null;
            return (
              <div key={ord.id} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-sm font-bold text-white">{ord.order_number}</span>
                      <span className="text-xs text-[#FACC15] font-semibold">
                        {ord.table_label || (ord.daily_token ? `Token #${ord.daily_token}` : ord.source.toUpperCase())}
                      </span>
                    </div>
                    <div className="text-xs text-[#A3A3A3] mt-0.5">
                      {ord.source.replace('_', ' ')} · {new Date(ord.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      {ord.external_order_id ? ` · Ext: ${ord.external_order_id}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`text-xs font-bold uppercase ${
                        ord.status === 'cancelled'
                          ? 'text-[#EF4444]'
                          : ord.status === 'completed' || ord.status === 'ready'
                            ? 'text-[#22C55E]'
                            : 'text-[#FACC15]'
                      }`}
                    >
                      {ord.status}
                    </span>
                    <div className="font-mono-num text-sm font-bold text-white mt-0.5">₹{ord.subtotal.toFixed(0)}</div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {ord.items.map((it) => (
                    <div key={it.id} className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className={it.status === 'cancelled' ? 'line-through text-[#A3A3A3]' : 'text-white'}>
                          {it.quantity} × {it.item_name}
                        </span>
                        {it.cooking_notes && <span className="ml-2 text-[#FACC15]">({it.cooking_notes})</span>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num text-[#A3A3A3]">₹{it.line_total.toFixed(0)}</span>
                        {it.status !== 'cancelled' && ord.status !== 'completed' && ord.status !== 'cancelled' && (
                          <button
                            onClick={() => cancelItem(it.id)}
                            title="Cancel Item"
                            className="text-[#A3A3A3] hover:text-[#EF4444]"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                  {nextStatus && (
                    <button
                      onClick={() => updateOrderStatus(ord.id, nextStatus)}
                      className="flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111]"
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      <span>{nextStatus === 'accepted' ? 'Accept & Print KOT' : `Mark ${nextStatus}`}</span>
                    </button>
                  )}

                  {ord.status !== 'completed' && ord.status !== 'cancelled' && (
                    <button
                      onClick={() =>
                        setBillingTarget({
                          sessionId: ord.session_id || undefined,
                          orderId: ord.session_id ? undefined : ord.id,
                          title: ord.table_label || ord.order_number,
                        })
                      }
                      className="flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-bold text-[#111111]"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      <span>Generate Bill</span>
                    </button>
                  )}

                  {ord.status !== 'completed' && ord.status !== 'cancelled' && (
                    <button
                      onClick={() => updateOrderStatus(ord.id, 'cancelled')}
                      className="ml-auto rounded-lg border border-[#EF4444]/40 px-3 py-1.5 text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/10"
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {billingTarget && (
        <BillingModal
          sessionId={billingTarget.sessionId}
          orderId={billingTarget.orderId}
          title={billingTarget.title}
          onClose={() => setBillingTarget(null)}
          onPaid={loadOrders}
        />
      )}
    </div>
  );
};
