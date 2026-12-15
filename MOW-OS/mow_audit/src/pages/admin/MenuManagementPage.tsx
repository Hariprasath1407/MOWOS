import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Download, Upload, Edit3, X } from 'lucide-react';
import type { MenuCategory, MenuItem } from '../../types/mow';
import { apiFetch } from '../../lib/api';
import { VegIndicator } from '../../components/BrandMark';

export const MenuManagementPage: React.FC = () => {
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [selectedCat, setSelectedCat] = useState('all');
  const [search, setSearch] = useState('');

  const [editingItem, setEditingItem] = useState<Partial<MenuItem> | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [newCatTa, setNewCatTa] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const loadMenu = useCallback(async () => {
    const res = await apiFetch<{ categories: MenuCategory[]; items: MenuItem[] }>('/api/menu');
    setCategories(res.categories);
    setItems(res.items);
  }, []);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  const handleToggleSoldOut = async (item: MenuItem) => {
    await apiFetch(`/api/menu/items/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isSoldOut: !item.is_sold_out }),
    });
    await loadMenu();
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const body = {
      categoryId: editingItem.category_id,
      name: editingItem.name,
      nameTa: editingItem.name_ta,
      description: editingItem.description,
      price: Number(editingItem.price),
      offlinePrice: editingItem.offline_price,
      onlinePrice: editingItem.online_price,
      foodCost: Number(editingItem.food_cost || 0),
      vegType: editingItem.veg_type || 'veg',
      prepTimeMinutes: Number(editingItem.prep_time_minutes || 8),
      imageUrl: editingItem.image_url || '',
      isCombo: Boolean(editingItem.is_combo),
    };
    if (editingItem.id) {
      await apiFetch(`/api/menu/items/${editingItem.id}`, { method: 'PATCH', body: JSON.stringify(body) });
    } else {
      await apiFetch('/api/menu/items', { method: 'POST', body: JSON.stringify(body) });
    }
    setEditingItem(null);
    await loadMenu();
    setStatusMsg('Menu item saved & synced live.');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await apiFetch('/api/menu/categories', {
      method: 'POST',
      body: JSON.stringify({ name: newCatName, nameTa: newCatTa }),
    });
    setNewCatName('');
    setNewCatTa('');
    await loadMenu();
  };

  const handleExportCsv = () => {
    const header = 'name,category,price,veg_type,name_ta,food_cost\n';
    const catMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
    const rows = items
      .map(
        (i) =>
          `"${i.name.replace(/"/g, '""')}","${catMap[i.category_id] || ''}",${i.price},${i.veg_type},"${(i.name_ta || '').replace(/"/g, '""')}",${i.food_cost}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mow-menu-export.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const rows = lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      return {
        name: cols[0],
        category: cols[1],
        price: Number(cols[2]),
        veg_type: cols[3] || 'veg',
        name_ta: cols[4] || '',
        food_cost: Number(cols[5] || 0),
      };
    });
    const res = await apiFetch<{ imported: number }>('/api/menu/import-csv', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    setStatusMsg(`Imported/updated ${res.imported} menu items from CSV.`);
    await loadMenu();
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingItem) return;
    const reader = new FileReader();
    reader.onload = () => {
      setEditingItem({ ...editingItem, image_url: String(reader.result || '') });
    };
    reader.readAsDataURL(file);
  };

  const filtered = items.filter((it) => {
    if (selectedCat !== 'all' && it.category_id !== selectedCat) return false;
    if (search.trim() && !it.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 px-4 py-2.5 text-xs font-semibold text-[#22C55E]">
          {statusMsg}
        </div>
      )}

      {/* Actions Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              setEditingItem({
                category_id: categories[0]?.id || '',
                veg_type: 'veg',
                prep_time_minutes: 8,
                price: 50,
                food_cost: 20,
              })
            }
            className="flex items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#111111]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Item</span>
          </button>
          <button
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1C1C1C] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Download className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>Export CSV</span>
          </button>
          <label className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1C1C1C] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
            <Upload className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>Import CSV</span>
            <input type="file" accept=".csv" onChange={handleImportCsv} className="hidden" />
          </label>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search menu items..."
          className="w-full sm:w-64 rounded-xl border border-white/10 bg-[#1C1C1C] px-3.5 py-2 text-xs text-white"
        />
      </div>

      {/* Category Filter + Add Category */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setSelectedCat('all')}
          className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
            selectedCat === 'all' ? 'bg-[#FACC15] text-[#111111]' : 'bg-[#1C1C1C] text-[#A3A3A3]'
          }`}
        >
          All ({items.length})
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            onClick={() => setSelectedCat(c.id)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
              selectedCat === c.id ? 'bg-[#FACC15] text-[#111111]' : 'bg-[#1C1C1C] text-[#A3A3A3]'
            }`}
          >
            {c.name}
          </button>
        ))}

        <form onSubmit={handleAddCategory} className="ml-auto flex gap-1.5">
          <input
            type="text"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="New category"
            className="w-32 rounded-lg border border-white/10 bg-[#1C1C1C] px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={newCatTa}
            onChange={(e) => setNewCatTa(e.target.value)}
            placeholder="தமிழ்"
            className="w-24 rounded-lg border border-white/10 bg-[#1C1C1C] px-2.5 py-1.5 text-xs text-white"
          />
          <button type="submit" className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white">
            + Cat
          </button>
        </form>
      </div>

      {/* Menu Table */}
      <div className="overflow-x-auto rounded-2xl bg-[#1C1C1C] border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-[#A3A3A3]">
            <tr>
              <th className="px-4 py-3 font-semibold">Item</th>
              <th className="px-4 py-3 font-semibold">Tamil Name</th>
              <th className="px-4 py-3 font-semibold text-right">Price</th>
              <th className="px-4 py-3 font-semibold text-right">Food Cost</th>
              <th className="px-4 py-3 font-semibold">Prep</th>
              <th className="px-4 py-3 font-semibold">Availability</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {filtered.map((item) => (
              <tr key={item.id} className="hover:bg-white/[0.02]">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <VegIndicator type={item.veg_type} />
                    <span className="font-semibold text-white">{item.name}</span>
                  </div>
                </td>
                <td className="px-4 py-3 text-[#A3A3A3]">{item.name_ta || '—'}</td>
                <td className="px-4 py-3 text-right font-mono-num font-bold text-[#FACC15]">₹{item.price}</td>
                <td className="px-4 py-3 text-right font-mono-num text-[#A3A3A3]">₹{item.food_cost}</td>
                <td className="px-4 py-3 font-mono-num text-[#A3A3A3]">{item.prep_time_minutes}m</td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => handleToggleSoldOut(item)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      item.is_sold_out ? 'bg-[#EF4444]/15 text-[#EF4444]' : 'bg-[#22C55E]/15 text-[#22C55E]'
                    }`}
                  >
                    {item.is_sold_out ? 'Sold Out' : 'Available'}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => setEditingItem(item)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/15"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add/Edit Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleSaveItem}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1C1C1C] border border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">{editingItem.id ? 'Edit Menu Item' : 'New Menu Item'}</h3>
              <button type="button" onClick={() => setEditingItem(null)} className="text-[#A3A3A3]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-[#A3A3A3] mb-1">Category</label>
                <select
                  value={editingItem.category_id || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, category_id: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#A3A3A3] mb-1">Item Name (English)</label>
                <input
                  required
                  type="text"
                  value={editingItem.name || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, name: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[#A3A3A3] mb-1">Item Name (Tamil)</label>
                <input
                  type="text"
                  value={editingItem.name_ta || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, name_ta: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[#A3A3A3] mb-1">Selling Price (₹)</label>
                <input
                  required
                  type="number"
                  min="0"
                  value={editingItem.price ?? 0}
                  onChange={(e) => setEditingItem({ ...editingItem, price: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white"
                />
              </div>
              <div>
                <label className="block text-[#A3A3A3] mb-1">Food Cost (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={editingItem.food_cost ?? 0}
                  onChange={(e) => setEditingItem({ ...editingItem, food_cost: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white"
                />
              </div>
              <div>
                <label className="block text-[#A3A3A3] mb-1">Veg / Non-Veg</label>
                <select
                  value={editingItem.veg_type || 'veg'}
                  onChange={(e) => setEditingItem({ ...editingItem, veg_type: e.target.value as 'veg' | 'non_veg' | 'egg' })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
                >
                  <option value="veg">Veg</option>
                  <option value="egg">Egg</option>
                  <option value="non_veg">Non-Veg</option>
                </select>
              </div>
              <div>
                <label className="block text-[#A3A3A3] mb-1">Prep Time (min)</label>
                <input
                  type="number"
                  min="1"
                  value={editingItem.prep_time_minutes ?? 8}
                  onChange={(e) => setEditingItem({ ...editingItem, prep_time_minutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[#A3A3A3] mb-1">Description</label>
                <input
                  type="text"
                  value={editingItem.description || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[#A3A3A3] mb-1">Food Image Upload or URL</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingItem.image_url || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, image_url: e.target.value })}
                    placeholder="/src/assets/images/..."
                    className="flex-1 rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
                  />
                  <label className="rounded-xl bg-white/10 px-3 py-2 font-semibold text-white cursor-pointer">
                    Upload
                    <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                  </label>
                </div>
              </div>
            </div>

            <button type="submit" className="w-full rounded-xl bg-[#FACC15] py-2.5 text-sm font-bold text-[#111111]">
              Save Changes
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
