import React, { useEffect, useState } from 'react';
import { Save, Printer } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { usePrinter } from '../../contexts/PrinterContext';
import type { BusinessSettings } from '../../types/mow';

export const SettingsPage: React.FC = () => {
  const { statusLabel, printers, activePrinter, connectPrinter, disconnectPrinter, testPrint } = usePrinter();
  const [business, setBusiness] = useState<{ address: string; phone: string; fssai_number: string; tagline: string } | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    apiFetch<{ business: typeof business; settings: BusinessSettings }>('/api/settings').then((res) => {
      setBusiness(res.business);
      setSettings(res.settings);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !settings) return;
    await apiFetch('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ business, settings }),
    });
    if (settings.selected_printer_name) {
      await connectPrinter(settings.selected_printer_name, settings.printer_width);
    }
    setSavedMsg('Settings saved.');
    setTimeout(() => setSavedMsg(''), 3000);
  };

  if (!business || !settings) return <div className="h-48 rounded-2xl bg-[#1C1C1C] animate-pulse" />;

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-6 text-xs">
      {savedMsg && <div className="rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 px-4 py-2.5 text-[#22C55E] font-semibold">{savedMsg}</div>}

      <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-white">MEALS ON WHEELS Business Details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[#A3A3A3] mb-1">FSSAI Number</label>
            <input value={business.fssai_number} onChange={(e) => setBusiness({ ...business, fssai_number: e.target.value })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Contact Phone</label>
            <input value={business.phone} onChange={(e) => setBusiness({ ...business, phone: e.target.value })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[#A3A3A3] mb-1">Cart / Outlet Address</label>
            <input value={business.address} onChange={(e) => setBusiness({ ...business, address: e.target.value })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
          </div>
        </div>
      </section>

      <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-white">Tax, Billing &amp; Inventory Configuration</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex items-center gap-2 text-white cursor-pointer">
            <input type="checkbox" checked={Boolean(settings.tax_enabled)} onChange={(e) => setSettings({ ...settings, tax_enabled: e.target.checked ? 1 : 0 })} />
            <span>Enable Tax / GST on Bills</span>
          </label>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Tax Label</label>
            <input value={settings.tax_label} onChange={(e) => setSettings({ ...settings, tax_label: e.target.value })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Tax Rate (%)</label>
            <input type="number" step="0.1" value={settings.tax_rate_percent} onChange={(e) => setSettings({ ...settings, tax_rate_percent: Number(e.target.value) })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Max Cashier Discount (%)</label>
            <input type="number" value={settings.max_cashier_discount_percent} onChange={(e) => setSettings({ ...settings, max_cashier_discount_percent: Number(e.target.value) })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Deduct Recipe Stock On</label>
            <select value={settings.stock_deduction_event} onChange={(e) => setSettings({ ...settings, stock_deduction_event: e.target.value as 'accepted' | 'completed' })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white">
              <option value="accepted">Order Accepted</option>
              <option value="completed">Order Completed</option>
            </select>
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Thermal Printer Width</label>
            <select value={settings.printer_width} onChange={(e) => setSettings({ ...settings, printer_width: e.target.value as '58mm' | '80mm' })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white">
              <option value="80mm">80mm Thermal</option>
              <option value="58mm">58mm Thermal</option>
            </select>
          </div>
        </div>
      </section>

      <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 text-[#FACC15]" />
            <h2 className="font-display text-base font-bold text-white">Automatic Thermal Printer Setup</h2>
          </div>
          <span className="text-xs font-semibold text-[#FACC15]">{statusLabel}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[#A3A3A3] mb-1">Remembered Thermal Printer</label>
            <select
              value={settings.selected_printer_name || ''}
              onChange={(e) => setSettings({ ...settings, selected_printer_name: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white"
            >
              <option value="">Auto-detect Windows default thermal printer</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} ({p.paperWidth})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end gap-2">
            <label className="flex items-center gap-2 text-white cursor-pointer pb-2">
              <input
                type="checkbox"
                checked={settings.printer_auto_connect !== 0}
                onChange={(e) => setSettings({ ...settings, printer_auto_connect: e.target.checked ? 1 : 0 })}
              />
              <span>Auto-connect &amp; auto-print on startup</span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => connectPrinter(settings.selected_printer_name || activePrinter?.name, settings.printer_width)}
            className="rounded-lg bg-[#22C55E] px-3 py-1.5 font-bold text-[#111111]"
          >
            Connect
          </button>
          <button
            type="button"
            onClick={() => disconnectPrinter()}
            className="rounded-lg border border-white/15 bg-[#111111] px-3 py-1.5 font-semibold text-white"
          >
            Disconnect
          </button>
          <button
            type="button"
            onClick={() => testPrint()}
            className="rounded-lg bg-[#FACC15] px-3 py-1.5 font-bold text-[#111111]"
          >
            Test Print
          </button>
        </div>

        <div className="rounded-xl bg-[#111111] border border-white/10 p-3 text-[11px] text-[#A3A3A3] space-y-1">
          <div className="font-semibold text-white">Windows Background Printer Service Setup</div>
          <div>1. Connect your USB 58mm or 80mm thermal printer and install its Windows driver.</div>
          <div>2. Run <code className="text-[#FACC15]">printer-bridge\install-autostart.bat</code> once so the local bridge starts automatically with Windows.</div>
          <div>3. MOW OS discovers the bridge automatically on localhost with zero manual URL entry.</div>
        </div>
      </section>

      <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-white">MOW Rewards Safeguards</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-[#A3A3A3] mb-1">Min Bill for 1 Pt (₹)</label>
            <input type="number" value={settings.rewards_min_bill} onChange={(e) => setSettings({ ...settings, rewards_min_bill: Number(e.target.value) })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Points to Unlock</label>
            <input type="number" value={settings.rewards_points_to_unlock} onChange={(e) => setSettings({ ...settings, rewards_points_to_unlock: Number(e.target.value) })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Max Dish Price (₹)</label>
            <input type="number" value={settings.rewards_max_dish_price} onChange={(e) => setSettings({ ...settings, rewards_max_dish_price: Number(e.target.value) })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
          <div>
            <label className="block text-[#A3A3A3] mb-1">Daily Earn Limit</label>
            <input type="number" value={settings.rewards_daily_limit} onChange={(e) => setSettings({ ...settings, rewards_daily_limit: Number(e.target.value) })} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
          </div>
        </div>
      </section>

      <button type="submit" className="flex items-center gap-2 rounded-xl bg-[#FACC15] px-6 py-3 text-sm font-bold text-[#111111]">
        <Save className="h-4 w-4" />
        <span>Save Changes</span>
      </button>
    </form>
  );
};
