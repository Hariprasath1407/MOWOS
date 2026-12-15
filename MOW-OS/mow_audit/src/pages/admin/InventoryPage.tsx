import React, { useEffect, useState, useCallback } from 'react';
import { Plus, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface InventoryItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  reorder_level: number;
  unit_cost: number;
  expiry_date: string;
  is_prepared_batch: number;
  supplier_name?: string;
}

interface StockMovement {
  id: string;
  item_name: string;
  unit: string;
  movement_type: string;
  quantity_delta: number;
  balance_after: number;
  notes: string;
  staff_name?: string;
  created_at: string;
}

export const InventoryPage: React.FC = () => {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [showAdd, setShowAdd] = useState(false);

  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [stock, setStock] = useState('10');
  const [reorder, setReorder] = useState('3');
  const [cost, setCost] = useState('100');
  const [expiry, setExpiry] = useState('');
  const [isBatch, setIsBatch] = useState(false);

  const [adjItemId, setAdjItemId] = useState('');
  const [adjType, setAdjType] = useState<'wastage' | 'adjustment' | 'batch_prep'>('wastage');
  const [adjQty, setAdjQty] = useState('');
  const [adjNotes, setAdjNotes] = useState('');

  const loadData = useCallback(async () => {
    const res = await apiFetch<{ items: InventoryItem[]; movements: StockMovement[] }>('/api/inventory');
    setItems(res.items);
    setMovements(res.movements);
    if (!adjItemId && res.items.length > 0) setAdjItemId(res.items[0].id);
  }, [adjItemId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/inventory/items', {
      method: 'POST',
      body: JSON.stringify({
        name,
        unit,
        currentStock: Number(stock),
        reorderLevel: Number(reorder),
        unitCost: Number(cost),
        expiryDate: expiry,
        isPreparedBatch: isBatch,
      }),
    });
    setName('');
    setShowAdd(false);
    await loadData();
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify({
        inventoryItemId: adjItemId,
        movementType: adjType,
        quantityDelta: Number(adjQty),
        notes: adjNotes,
      }),
    });
    setAdjQty('');
    setAdjNotes('');
    await loadData();
  };

  const totalValuation = items.reduce((s, i) => s + i.current_stock * i.unit_cost, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs text-[#A3A3A3]">Total Inventory Valuation</span>
          <div className="font-mono-num text-2xl font-bold text-[#FACC15]">₹{totalValuation.toFixed(2)}</div>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="flex items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#111111]"
        >
          <Plus className="h-4 w-4" />
          <span>Add Ingredient / Batch</span>
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleAddItem} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end text-xs">
          <div className="col-span-2">
            <label className="block text-[#A3A3A3] mb-1">Material Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Unit</label>
            <input value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Stock</label>
            <input type="number" step="0.01" value={stock} onChange={(e) => setStock(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Unit Cost ₹</label>
            <input type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <button type="submit" className="rounded-lg bg-[#22C55E] py-2 font-bold text-[#111111]">
            Save
          </button>
          <div className="col-span-2">
            <label className="block text-[#A3A3A3] mb-1">Expiry Date (Optional)</label>
            <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Reorder Min</label>
            <input type="number" step="0.1" value={reorder} onChange={(e) => setReorder(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <label className="col-span-2 flex items-center gap-2 text-white cursor-pointer">
            <input type="checkbox" checked={isBatch} onChange={(e) => setIsBatch(e.target.checked)} />
            <span>Prepared Batch Item</span>
          </label>
        </form>
      )}

      {/* Wastage / Stock Adjustment Form */}
      <form onSubmit={handleAdjust} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 flex flex-wrap items-end gap-3 text-xs">
        <div className="flex-1 min-w-[160px]">
          <label className="block text-[#A3A3A3] mb-1">Ingredient</label>
          <select value={adjItemId} onChange={(e) => setAdjItemId(e.target.value)} className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white">
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.current_stock} {i.unit})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Type</label>
          <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'wastage' | 'adjustment' | 'batch_prep')} className="rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white">
            <option value="wastage">Wastage (-)</option>
            <option value="adjustment">Adjustment (+/-)</option>
            <option value="batch_prep">Prepared Batch (+)</option>
          </select>
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Quantity</label>
          <input required type="number" step="0.01" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="w-24 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
        </div>
        <div className="flex-1 min-w-[140px]">
          <label className="block text-[#A3A3A3] mb-1">Notes</label>
          <input value={adjNotes} onChange={(e) => setAdjNotes(e.target.value)} placeholder="Reason..." className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-white" />
        </div>
        <button type="submit" className="rounded-xl bg-[#FACC15] px-4 py-2 font-bold text-[#111111]">
          Update Stock
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Inventory Table */}
        <div className="lg:col-span-2 overflow-x-auto rounded-2xl bg-[#1C1C1C] border border-white/10">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-[#A3A3A3]">
              <tr>
                <th className="px-4 py-3">Ingredient</th>
                <th className="px-4 py-3 text-right">Stock</th>
                <th className="px-4 py-3 text-right">Unit Cost</th>
                <th className="px-4 py-3 text-right">Value</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {items.map((it) => {
                const low = it.current_stock <= it.reorder_level;
                return (
                  <tr key={it.id}>
                    <td className="px-4 py-3 font-semibold text-white">
                      {it.name}
                      {it.expiry_date && <div className="text-[11px] font-normal text-[#A3A3A3]">Exp: {it.expiry_date}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num text-white">
                      {it.current_stock} {it.unit}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num text-[#A3A3A3]">₹{it.unit_cost}</td>
                    <td className="px-4 py-3 text-right font-mono-num text-[#FACC15]">₹{(it.current_stock * it.unit_cost).toFixed(0)}</td>
                    <td className="px-4 py-3">
                      {low ? (
                        <span className="inline-flex items-center gap-1 text-[#EF4444] font-semibold">
                          <AlertTriangle className="h-3.5 w-3.5" /> Low
                        </span>
                      ) : (
                        <span className="text-[#22C55E]">OK</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Stock Movements History */}
        <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-white">Recent Stock Movements</h3>
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
            {movements.length === 0 ? (
              <p className="text-xs text-[#A3A3A3]">No movements recorded yet.</p>
            ) : (
              movements.map((m) => (
                <div key={m.id} className="border-b border-white/10 pb-2 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className="text-white">{m.item_name}</span>
                    <span className={`font-mono-num ${m.quantity_delta >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta} {m.unit}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#A3A3A3] mt-0.5">
                    {m.movement_type.replace('_', ' ')} · Bal: {m.balance_after} {m.unit}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
