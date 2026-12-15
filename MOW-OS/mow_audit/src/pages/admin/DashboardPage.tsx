import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface DashboardData {
  kpis: {
    todaySales: number;
    todayOrders: number;
    averageBill: number;
    cashCollections: number;
    upiCollections: number;
    activeTables: number;
    pendingOrders: number;
    lowStockCount: number;
  };
  lowStockItems: Array<{ id: string; name: string; current_stock: number; reorder_level: number; unit: string }>;
  dailyTrend: Array<{ day: string; sales: number; bills: number }>;
  categorySales: Array<{ category: string; total: number }>;
  sourceBreakdown: Array<{ source: string; orders: number; total: number }>;
}

export const DashboardPage: React.FC<{ refreshSignal: number }> = ({ refreshSignal }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch<DashboardData>('/api/dashboard')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [refreshSignal]);

  if (loading && !data) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 rounded-2xl bg-[#1C1C1C] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!data) return null;

  const kpiCards = [
    { label: "Today's Sales", value: `₹${data.kpis.todaySales.toFixed(0)}`, accent: true },
    { label: "Today's Orders", value: String(data.kpis.todayOrders) },
    { label: 'Average Bill', value: `₹${data.kpis.averageBill.toFixed(0)}` },
    { label: 'Cash Collections', value: `₹${data.kpis.cashCollections.toFixed(0)}` },
    { label: 'UPI Collections', value: `₹${data.kpis.upiCollections.toFixed(0)}` },
    { label: 'Active Tables', value: String(data.kpis.activeTables) },
    { label: 'Pending Orders', value: String(data.kpis.pendingOrders) },
    { label: 'Low Stock Alerts', value: String(data.kpis.lowStockCount), warn: data.kpis.lowStockCount > 0 },
  ];

  const maxTrend = Math.max(100, ...data.dailyTrend.map((d) => d.sales));
  const maxCat = Math.max(100, ...data.categorySales.map((c) => c.total));

  return (
    <div className="space-y-6">
      {/* Clean 8-KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {kpiCards.map((k) => (
          <div key={k.label} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4">
            <div className="text-xs text-[#A3A3A3]">{k.label}</div>
            <div
              className={`mt-1.5 font-mono-num text-2xl font-bold ${
                k.warn ? 'text-[#EF4444]' : k.accent ? 'text-[#FACC15]' : 'text-white'
              }`}
            >
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Charts: Daily Trend & Category Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5">
          <h2 className="font-display text-base font-bold text-white mb-4">Daily Sales (Last 14 Days)</h2>
          {data.dailyTrend.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#A3A3A3]">
              Completed bills will appear here as your daily sales chart.
            </div>
          ) : (
            <div className="flex items-end gap-2 h-44 pt-4">
              {data.dailyTrend.map((d) => {
                const h = Math.max(8, Math.round((d.sales / maxTrend) * 140));
                return (
                  <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                    <span className="font-mono-num text-[10px] text-[#A3A3A3] truncate">₹{d.sales.toFixed(0)}</span>
                    <div className="w-full max-w-[32px] rounded-t-md bg-[#FACC15]" style={{ height: `${h}px` }} />
                    <span className="font-mono-num text-[10px] text-[#A3A3A3]">{d.day.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5">
          <h2 className="font-display text-base font-bold text-white mb-4">Category Performance</h2>
          {data.categorySales.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#A3A3A3]">No category sales recorded yet.</div>
          ) : (
            <div className="space-y-3">
              {data.categorySales.map((c) => {
                const pct = Math.max(4, Math.round((c.total / maxCat) * 100));
                return (
                  <div key={c.category} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-white font-medium">{c.category}</span>
                      <span className="font-mono-num text-[#FACC15]">₹{c.total.toFixed(0)}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#111111] overflow-hidden">
                      <div className="h-full rounded-full bg-[#FACC15]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Order Source Breakdown & Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5">
          <h2 className="font-display text-base font-bold text-white mb-3">Order Source Breakdown</h2>
          {data.sourceBreakdown.length === 0 ? (
            <p className="text-xs text-[#A3A3A3]">No orders placed yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {data.sourceBreakdown.map((s) => (
                <div key={s.source} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="capitalize text-white">{s.source.replace('_', ' ')}</span>
                  <div className="flex items-center gap-4 font-mono-num">
                    <span className="text-xs text-[#A3A3A3]">{s.orders} orders</span>
                    <span className="font-bold text-[#FACC15]">₹{s.total.toFixed(0)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="h-4 w-4 text-[#FACC15]" />
            <h2 className="font-display text-base font-bold text-white">Low Stock Alerts</h2>
          </div>
          {data.lowStockItems.length === 0 ? (
            <p className="text-xs text-[#22C55E]">All inventory ingredients are above reorder levels.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {data.lowStockItems.map((iv) => (
                <div key={iv.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="text-white">{iv.name}</span>
                  <span className="font-mono-num text-xs font-semibold text-[#EF4444]">
                    {iv.current_stock} {iv.unit} (Min: {iv.reorder_level})
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
