import React, { useEffect, useState, useCallback } from 'react';
import QRCode from 'qrcode';
import { Plus, QrCode, Download, ArrowRightLeft, Receipt, Power, ExternalLink, X } from 'lucide-react';
import type { DiningTable } from '../../types/mow';
import { apiFetch } from '../../lib/api';
import { BillingModal } from '../../components/BillingModal';

export const TablesPage: React.FC<{ refreshSignal: number; onOpenCustomerQr: (qrToken: string) => void }> = ({
  refreshSignal,
  onOpenCustomerQr,
}) => {
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [newNumber, setNewNumber] = useState('');
  const [newCapacity, setNewCapacity] = useState('4');
  const [qrPreview, setQrPreview] = useState<{ table: DiningTable; dataUrl: string; url: string } | null>(null);
  const [transferFrom, setTransferFrom] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [billingTarget, setBillingTarget] = useState<{ sessionId: string; title: string } | null>(null);
  const [error, setError] = useState('');

  const loadTables = useCallback(async () => {
    const res = await apiFetch<{ tables: DiningTable[] }>('/api/tables');
    setTables(res.tables);
  }, []);

  useEffect(() => {
    loadTables();
  }, [loadTables, refreshSignal]);

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/tables', {
        method: 'POST',
        body: JSON.stringify({ tableNumber: newNumber, capacity: Number(newCapacity || 4) }),
      });
      setNewNumber('');
      await loadTables();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleShowQr = async (tbl: DiningTable) => {
    const url = `${window.location.origin}/customer?table=${encodeURIComponent(tbl.qr_token)}`;
    const dataUrl = await QRCode.toDataURL(url, {
      width: 360,
      margin: 2,
      color: { dark: '#111111', light: '#FFFFFF' },
    });
    setQrPreview({ table: tbl, dataUrl, url });
  };

  const handleToggleEnable = async (tbl: DiningTable) => {
    await apiFetch(`/api/tables/${tbl.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isEnabled: !tbl.is_enabled }),
    });
    await loadTables();
  };

  const handleOpenCloseSession = async (tbl: DiningTable) => {
    if (tbl.activeSession) {
      await apiFetch(`/api/tables/${tbl.id}/close-session`, { method: 'POST' });
    } else {
      await apiFetch(`/api/tables/${tbl.id}/open-session`, { method: 'POST' });
    }
    await loadTables();
  };

  const handleTransfer = async () => {
    if (!transferFrom || !transferTo) return;
    setError('');
    try {
      await apiFetch('/api/tables/transfer', {
        method: 'POST',
        body: JSON.stringify({ fromTableId: transferFrom, toTableId: transferTo }),
      });
      setTransferFrom('');
      setTransferTo('');
      await loadTables();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 px-4 py-3 text-xs text-[#FCA5A5]">{error}</div>
      )}

      {/* Top Controls: Add Table + Table Transfer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateTable} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Table Number</label>
            <input
              type="text"
              required
              value={newNumber}
              onChange={(e) => setNewNumber(e.target.value)}
              placeholder="e.g. 7"
              className="w-28 rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Seats</label>
            <input
              type="number"
              min="1"
              value={newCapacity}
              onChange={(e) => setNewCapacity(e.target.value)}
              className="w-20 rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#111111]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Table</span>
          </button>
        </form>

        <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[140px]">
            <label className="block text-xs text-[#A3A3A3] mb-1">Transfer From (Occupied)</label>
            <select
              value={transferFrom}
              onChange={(e) => setTransferFrom(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-xs text-white"
            >
              <option value="">Select source...</option>
              {tables
                .filter((t) => t.activeSession)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} (₹{t.runningTotal || 0})
                  </option>
                ))}
            </select>
          </div>
          <div className="flex-1 min-w-[140px]">
            <label className="block text-xs text-[#A3A3A3] mb-1">To Table (Available)</label>
            <select
              value={transferTo}
              onChange={(e) => setTransferTo(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-xs text-white"
            >
              <option value="">Select target...</option>
              {tables
                .filter((t) => !t.activeSession && t.is_enabled)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
            </select>
          </div>
          <button
            onClick={handleTransfer}
            disabled={!transferFrom || !transferTo}
            className="flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
          >
            <ArrowRightLeft className="h-4 w-4 text-[#FACC15]" />
            <span>Transfer</span>
          </button>
        </div>
      </div>

      {/* Tables Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {tables.map((tbl) => {
          const occupied = Boolean(tbl.activeSession);
          return (
            <div
              key={tbl.id}
              className={`rounded-2xl border p-4 space-y-3 ${
                !tbl.is_enabled
                  ? 'border-white/5 bg-[#1C1C1C]/50 opacity-60'
                  : occupied
                    ? 'border-[#FACC15]/50 bg-[#1C1C1C]'
                    : 'border-white/10 bg-[#1C1C1C]'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">{tbl.label}</h3>
                  <p className="text-xs text-[#A3A3A3]">
                    {tbl.capacity} Seats ·{' '}
                    <span className={occupied ? 'text-[#FACC15] font-semibold' : tbl.is_enabled ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                      {!tbl.is_enabled ? 'Disabled' : occupied ? 'Occupied' : 'Available'}
                    </span>
                  </p>
                </div>
                {occupied && (
                  <div className="text-right">
                    <span className="text-[11px] text-[#A3A3A3]">Running Bill</span>
                    <div className="font-mono-num text-base font-bold text-[#FACC15]">₹{(tbl.runningTotal || 0).toFixed(0)}</div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                <button
                  onClick={() => handleShowQr(tbl)}
                  className="flex items-center gap-1.5 rounded-lg bg-[#111111] border border-white/10 px-3 py-1.5 text-xs font-medium text-white hover:border-[#FACC15]"
                >
                  <QrCode className="h-3.5 w-3.5 text-[#FACC15]" />
                  <span>QR Code</span>
                </button>
                <button
                  onClick={() => onOpenCustomerQr(tbl.qr_token)}
                  className="flex items-center gap-1.5 rounded-lg bg-[#111111] border border-white/10 px-3 py-1.5 text-xs font-medium text-[#A3A3A3] hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open Portal</span>
                </button>
                {occupied && tbl.activeSession && (
                  <button
                    onClick={() => setBillingTarget({ sessionId: tbl.activeSession!.id, title: tbl.label })}
                    className="flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-bold text-[#111111]"
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    <span>Settle Bill</span>
                  </button>
                )}
                <button
                  onClick={() => handleOpenCloseSession(tbl)}
                  className="rounded-lg bg-white/5 px-3 py-1.5 text-xs font-medium text-[#A3A3A3] hover:text-white"
                >
                  {occupied ? 'Close Session' : 'Open Session'}
                </button>
                <button
                  onClick={() => handleToggleEnable(tbl)}
                  title={tbl.is_enabled ? 'Disable Table' : 'Enable Table'}
                  className="ml-auto rounded-lg p-1.5 text-[#A3A3A3] hover:text-white"
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* QR Code Download & Print Modal */}
      {qrPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#1C1C1C] border border-white/10 p-6 text-center">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-white">MEALS ON WHEELS · {qrPreview.table.label}</h3>
              <button onClick={() => setQrPreview(null)} className="text-[#A3A3A3] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mx-auto inline-block rounded-2xl bg-white p-4">
              <img src={qrPreview.dataUrl} alt={`QR Code for ${qrPreview.table.label}`} className="h-56 w-56" />
              <div className="mt-2 text-xs font-bold text-[#111111]">SCAN TO ORDER · {qrPreview.table.label.toUpperCase()}</div>
              <div className="text-[10px] text-neutral-600">Stop. Scan. Eat. Refresh.</div>
            </div>
            <p className="mt-3 text-[11px] text-[#A3A3A3] break-all">{qrPreview.url}</p>
            <div className="mt-4 flex gap-2">
              <a
                href={qrPreview.dataUrl}
                download={`MOW-${qrPreview.table.label.replace(/\s+/g, '-')}-QR.png`}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-2.5 text-xs font-bold text-[#111111]"
              >
                <Download className="h-4 w-4" />
                <span>Download PNG</span>
              </a>
              <button
                onClick={() => window.print()}
                className="flex-1 rounded-xl border border-white/15 bg-[#111111] py-2.5 text-xs font-semibold text-white"
              >
                Print Card
              </button>
            </div>
          </div>
        </div>
      )}

      {billingTarget && (
        <BillingModal
          sessionId={billingTarget.sessionId}
          title={billingTarget.title}
          onClose={() => setBillingTarget(null)}
          onPaid={loadTables}
        />
      )}
    </div>
  );
};
