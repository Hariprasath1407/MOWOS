import React, { useEffect, useState, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface Supplier {
  id: string;
  name: string;
  contact_person: string;
  phone: string;
  address: string;
}

interface Purchase {
  id: string;
  supplier_name: string;
  invoice_number: string;
  purchase_date: string;
  total_amount: number;
  paid_amount: number;
  payment_status: string;
  items: Array<{ id: string; item_name: string; quantity: number; unit: string; unit_price: number; line_total: number }>;
}

export const PurchasesPage: React.FC = () => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [invItems, setInvItems] = useState<Array<{ id: string; name: string; unit: string }>>([]);

  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');

  const [selSupId, setSelSupId] = useState('');
  const [invItemId, setInvItemId] = useState('');
  const [qty, setQty] = useState('5');
  const [unitPrice, setUnitPrice] = useState('200');
  const [paidAmt, setPaidAmt] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');

  const loadAll = useCallback(async () => {
    const [pRes, iRes] = await Promise.all([
      apiFetch<{ suppliers: Supplier[]; purchases: Purchase[] }>('/api/purchases'),
      apiFetch<{ items: Array<{ id: string; name: string; unit: string }> }>('/api/inventory'),
    ]);
    setSuppliers(pRes.suppliers);
    setPurchases(pRes.purchases);
    setInvItems(iRes.items);
    if (!selSupId && pRes.suppliers[0]) setSelSupId(pRes.suppliers[0].id);
    if (!invItemId && iRes.items[0]) setInvItemId(iRes.items[0].id);
  }, [selSupId, invItemId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/suppliers', {
      method: 'POST',
      body: JSON.stringify({ name: supName, phone: supPhone }),
    });
    setSupName('');
    setSupPhone('');
    await loadAll();
  };

  const handleRecordPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const total = Number(qty) * Number(unitPrice);
    await apiFetch('/api/purchases', {
      method: 'POST',
      body: JSON.stringify({
        supplierId: selSupId,
        invoiceNumber: invoiceNo,
        purchaseDate: new Date().toISOString().slice(0, 10),
        paidAmount: paidAmt === '' ? total : Number(paidAmt),
        updateStock: true,
        items: [{ inventoryItemId: invItemId, quantity: Number(qty), unitPrice: Number(unitPrice) }],
      }),
    });
    setInvoiceNo('');
    setPaidAmt('');
    await loadAll();
  };

  const markPaid = async (p: Purchase) => {
    await apiFetch(`/api/purchases/${p.id}/pay`, {
      method: 'PATCH',
      body: JSON.stringify({ paidAmount: p.total_amount }),
    });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleRecordPurchase} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-bold text-white">Record Purchase (Auto-Updates Stock)</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A3A3A3] mb-1">Supplier</label>
              <select value={selSupId} onChange={(e) => setSelSupId(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white">
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A3A3A3] mb-1">Ingredient</label>
              <select value={invItemId} onChange={(e) => setInvItemId(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white">
                {invItems.map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A3A3A3] mb-1">Quantity</label>
              <input required type="number" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
            </div>
            <div>
              <label className="block text-[#A3A3A3] mb-1">Unit Price ₹</label>
              <input required type="number" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
            </div>
            <div>
              <label className="block text-[#A3A3A3] mb-1">Invoice #</label>
              <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-[#A3A3A3] mb-1">Paid Amount ₹</label>
              <input type="number" step="0.01" value={paidAmt} onChange={(e) => setPaidAmt(e.target.value)} placeholder={`Full: ₹${(Number(qty) * Number(unitPrice)).toFixed(0)}`} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
            </div>
          </div>
          <button type="submit" className="flex items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2.5 font-bold text-[#111111]">
            <Plus className="h-4 w-4" />
            <span>Save Purchase &amp; Add Stock</span>
          </button>
        </form>

        <form onSubmit={handleAddSupplier} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-bold text-white">Suppliers ({suppliers.length})</h2>
          <div className="flex gap-2">
            <input required value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Supplier Name" className="flex-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
            <input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="Phone" className="w-36 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
            <button type="submit" className="rounded-lg bg-white/10 px-4 py-2 font-semibold text-white">Add</button>
          </div>
          <div className="divide-y divide-white/10 max-h-40 overflow-y-auto">
            {suppliers.map((s) => (
              <div key={s.id} className="py-2 flex justify-between">
                <span className="font-medium text-white">{s.name}</span>
                <span className="text-[#A3A3A3]">{s.phone}</span>
              </div>
            ))}
          </div>
        </form>
      </div>

      {/* Purchase History */}
      <div className="overflow-x-auto rounded-2xl bg-[#1C1C1C] border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-[#A3A3A3]">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Supplier</th>
              <th className="px-4 py-3">Items</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right">Outstanding</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {purchases.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-[#A3A3A3]">No purchases recorded yet.</td></tr>
            ) : (
              purchases.map((p) => {
                const due = Math.max(0, p.total_amount - p.paid_amount);
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono-num text-[#A3A3A3]">{p.purchase_date}</td>
                    <td className="px-4 py-3 font-semibold text-white">{p.supplier_name}</td>
                    <td className="px-4 py-3 text-[#A3A3A3]">{p.items.map((it) => `${it.quantity} ${it.unit} ${it.item_name}`).join(', ')}</td>
                    <td className="px-4 py-3 text-right font-mono-num text-white">₹{p.total_amount.toFixed(0)}</td>
                    <td className="px-4 py-3 text-right font-mono-num text-[#EF4444]">₹{due.toFixed(0)}</td>
                    <td className="px-4 py-3">
                      {p.payment_status === 'paid' ? (
                        <span className="text-[#22C55E] font-semibold">Paid</span>
                      ) : (
                        <button onClick={() => markPaid(p)} className="rounded bg-[#FACC15] px-2.5 py-1 text-[11px] font-bold text-[#111111]">
                          Mark Paid
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
