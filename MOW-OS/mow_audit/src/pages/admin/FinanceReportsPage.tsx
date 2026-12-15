import React, { useEffect, useState, useCallback } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';

interface FinanceData {
  summary: {
    revenue: number;
    foodCost: number;
    operatingExpenses: number;
    capitalExpenditure: number;
    loanPrincipalRepaid: number;
    loanInterestPaid: number;
    ingredientPurchasesPaid: number;
    netProfit: number;
    cashCollections: number;
    upiCollections: number;
  };
  loans: Array<{ id: string; lender_name: string; loan_type: string; principal_amount: number; emi_amount: number; emi_due_day: number; outstanding_principal: number }>;
  deliveryOrders: Array<{ id: string; order_number: string; platform: string; external_order_id: string; gross_amount: number; commission_amount: number; packaging_charges: number; net_settlement: number; settlement_status: string }>;
}

interface ReportsData {
  salesRows: Array<{ bill_number: string; created_at: string; subtotal: number; discount_amount: number; tax_amount: number; final_amount: number; payment_method: string; status: string }>;
  bestSelling: Array<{ item_name: string; category: string; qty_sold: number; revenue: number; est_food_cost: number }>;
  peakHours: Array<{ hour: string; orders: number; revenue: number }>;
  wastage: Array<{ name: string; unit: string; qty_wasted: number; wastage_value: number }>;
  stockValuation: Array<{ name: string; unit: string; current_stock: number; stock_value: number }>;
  expenseReport: Array<{ category: string; entries: number; total: number }>;
}

export const FinanceReportsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [tab, setTab] = useState<'finance' | 'reports'>(hasPermission('finance') ? 'finance' : 'reports');
  const [finance, setFinance] = useState<FinanceData | null>(null);
  const [reports, setReports] = useState<ReportsData | null>(null);
  const [fromDate, setFromDate] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [lender, setLender] = useState('');
  const [principal, setPrincipal] = useState('');
  const [emi, setEmi] = useState('');

  const loadData = useCallback(async () => {
    if (hasPermission('finance')) {
      apiFetch<FinanceData>('/api/finance').then(setFinance).catch(() => {});
    }
    if (hasPermission('reports')) {
      apiFetch<ReportsData>(`/api/reports?from=${fromDate}&to=${toDate}`).then(setReports).catch(() => {});
    }
  }, [hasPermission, fromDate, toDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/finance/loans', {
      method: 'POST',
      body: JSON.stringify({ lenderName: lender, principalAmount: Number(principal), emiAmount: Number(emi || 0) }),
    });
    setLender('');
    setPrincipal('');
    setEmi('');
    await loadData();
  };

  const handleSettleDelivery = async (id: string) => {
    await apiFetch(`/api/finance/delivery/${id}/settle`, { method: 'PATCH' });
    await loadData();
  };

  const exportCsv = (excelCompatible = false) => {
    if (!reports) return;
    const sep = excelCompatible ? '\t' : ',';
    const header = ['Bill #', 'Date', 'Subtotal', 'Discount', 'Tax', 'Final', 'Method', 'Status'].join(sep);
    const body = reports.salesRows
      .map((r) => [r.bill_number, r.created_at, r.subtotal, r.discount_amount, r.tax_amount, r.final_amount, r.payment_method || '', r.status].join(sep))
      .join('\n');
    const blob = new Blob([header + '\n' + body], {
      type: excelCompatible ? 'application/vnd.ms-excel' : 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = excelCompatible ? `mow-sales-${fromDate}.xls` : `mow-sales-${fromDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex rounded-xl bg-[#1C1C1C] p-1 border border-white/10">
          {hasPermission('finance') && (
            <button
              onClick={() => setTab('finance')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold ${tab === 'finance' ? 'bg-[#FACC15] text-[#111111]' : 'text-[#A3A3A3]'}`}
            >
              Finance, Loans &amp; Settlements
            </button>
          )}
          {hasPermission('reports') && (
            <button
              onClick={() => setTab('reports')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold ${tab === 'reports' ? 'bg-[#FACC15] text-[#111111]' : 'text-[#A3A3A3]'}`}
            >
              Analytics &amp; Export Reports
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border border-white/10 bg-[#1C1C1C] px-2.5 py-1.5 text-white" />
          <span className="text-[#A3A3A3]">to</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border border-white/10 bg-[#1C1C1C] px-2.5 py-1.5 text-white" />
        </div>
      </div>

      {tab === 'finance' && finance && (
        <div className="space-y-6">
          {/* P&L Summary avoiding double-counting purchases and food cost */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: 'Total Revenue', val: finance.summary.revenue, color: 'text-[#FACC15]' },
              { label: 'Recipe Food Cost (COGS)', val: finance.summary.foodCost, color: 'text-white' },
              { label: 'Operating Expenses', val: finance.summary.operatingExpenses, color: 'text-white' },
              { label: 'Net Operating Profit', val: finance.summary.netProfit, color: finance.summary.netProfit >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]' },
              { label: 'Cash Collections', val: finance.summary.cashCollections, color: 'text-white' },
              { label: 'UPI Collections', val: finance.summary.upiCollections, color: 'text-white' },
              { label: 'Capital Expenditure', val: finance.summary.capitalExpenditure, color: 'text-[#A3A3A3]' },
              { label: 'Ingredient Purchases (Cash Out)', val: finance.summary.ingredientPurchasesPaid, color: 'text-[#A3A3A3]' },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4">
                <div className="text-xs text-[#A3A3A3]">{item.label}</div>
                <div className={`mt-1 font-mono-num text-xl font-bold ${item.color}`}>₹{item.val.toFixed(0)}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Loans & Initial Investment */}
            <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
              <h3 className="font-display text-base font-bold text-white">Loans &amp; Initial Investment</h3>
              <form onSubmit={handleAddLoan} className="flex flex-wrap gap-2 text-xs">
                <input required value={lender} onChange={(e) => setLender(e.target.value)} placeholder="Lender / Investor" className="flex-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
                <input required type="number" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="Principal ₹" className="w-28 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
                <input type="number" value={emi} onChange={(e) => setEmi(e.target.value)} placeholder="EMI ₹" className="w-24 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
                <button type="submit" className="rounded-lg bg-[#FACC15] px-4 py-2 font-bold text-[#111111]">Add</button>
              </form>
              <div className="divide-y divide-white/10 text-xs">
                {finance.loans.length === 0 ? (
                  <p className="text-[#A3A3A3] py-4">No loans recorded.</p>
                ) : (
                  finance.loans.map((l) => (
                    <div key={l.id} className="py-2.5 flex justify-between">
                      <div>
                        <span className="font-semibold text-white">{l.lender_name}</span>
                        <div className="text-[11px] text-[#A3A3A3]">EMI: ₹{l.emi_amount} · Due day {l.emi_due_day}</div>
                      </div>
                      <div className="text-right font-mono-num">
                        <div className="text-[#FACC15] font-bold">Out: ₹{l.outstanding_principal}</div>
                        <div className="text-[11px] text-[#A3A3A3]">Total: ₹{l.principal_amount}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Swiggy / Zomato Delivery Settlements */}
            <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
              <h3 className="font-display text-base font-bold text-white">Swiggy / Zomato Settlements</h3>
              <div className="divide-y divide-white/10 text-xs max-h-72 overflow-y-auto">
                {finance.deliveryOrders.length === 0 ? (
                  <p className="text-[#A3A3A3] py-4">No manual Swiggy/Zomato orders recorded yet.</p>
                ) : (
                  finance.deliveryOrders.map((d) => (
                    <div key={d.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-white uppercase">{d.platform}</span> ·{' '}
                        <span className="font-mono-num text-[#A3A3A3]">{d.external_order_id}</span>
                        <div className="text-[11px] text-[#A3A3A3]">
                          Gross ₹{d.gross_amount} · Comm -₹{d.commission_amount} · Net ₹{d.net_settlement}
                        </div>
                      </div>
                      {d.settlement_status === 'settled' ? (
                        <span className="text-[#22C55E] font-semibold">Settled</span>
                      ) : (
                        <button onClick={() => handleSettleDelivery(d.id)} className="rounded bg-[#FACC15] px-2.5 py-1 text-[11px] font-bold text-[#111111]">
                          Mark Settled
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'reports' && reports && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 no-print">
            <button onClick={() => exportCsv(false)} className="flex items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#111111]">
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button onClick={() => exportCsv(true)} className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1C1C1C] px-4 py-2 text-xs font-semibold text-white">
              <Download className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>Export Excel (.xls)</span>
            </button>
            <button onClick={() => window.print()} className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1C1C1C] px-4 py-2 text-xs font-semibold text-white">
              <Printer className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>Print / PDF Report</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5">
              <h3 className="font-display text-sm font-bold text-white mb-3">Best-Selling Items</h3>
              <div className="space-y-2 text-xs">
                {reports.bestSelling.slice(0, 10).map((b) => (
                  <div key={b.item_name} className="flex justify-between border-b border-white/10 pb-1.5">
                    <span className="text-white">{b.item_name}</span>
                    <span className="font-mono-num text-[#FACC15]">{b.qty_sold} sold · ₹{b.revenue.toFixed(0)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5">
              <h3 className="font-display text-sm font-bold text-white mb-3">Peak Hours &amp; Wastage</h3>
              <div className="space-y-2 text-xs">
                {reports.peakHours.map((ph) => (
                  <div key={ph.hour} className="flex justify-between border-b border-white/10 pb-1.5">
                    <span className="font-mono-num text-white">{ph.hour}:00</span>
                    <span className="font-mono-num text-[#A3A3A3]">{ph.orders} orders · ₹{ph.revenue.toFixed(0)}</span>
                  </div>
                ))}
                {reports.wastage.length > 0 && (
                  <div className="pt-2">
                    <div className="text-[#EF4444] font-semibold mb-1">Wastage Summary</div>
                    {reports.wastage.map((w) => (
                      <div key={w.name} className="flex justify-between text-[#A3A3A3]">
                        <span>{w.name}</span>
                        <span className="font-mono-num">{w.qty_wasted} {w.unit} (₹{w.wastage_value.toFixed(0)})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
