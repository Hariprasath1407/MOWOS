import React, { useEffect, useState, useCallback } from 'react';
import {
  Printer,
  RefreshCw,
  Copy,
  CheckCircle2,
  AlertTriangle,
  PlugZap,
  Unplug,
  KeyRound,
  Search,
} from 'lucide-react';
import type { KotTicket, PrintJob } from '../../types/mow';
import { apiFetch } from '../../lib/api';
import { usePrinter } from '../../contexts/PrinterContext';

export const KitchenKotPage: React.FC<{ refreshSignal: number }> = ({ refreshSignal }) => {
  const {
    status,
    statusLabel,
    bridgeReachable,
    needsPairingPin,
    activePrinter,
    printers,
    selectedPrinterName,
    paperWidth,
    autoConnect,
    lastMessage,
    pairWithPin,
    connectPrinter,
    disconnectPrinter,
    setPaperWidth,
    setAutoConnect,
    testPrint,
    dispatchPrintJob,
    reprintPrintJob,
    retryFailedJobs,
    refreshDiscovery,
  } = usePrinter();

  const [kots, setKots] = useState<KotTicket[]>([]);
  const [printJobs, setPrintJobs] = useState<PrintJob[]>([]);
  const [chosenPrinter, setChosenPrinter] = useState('');
  const [pairingPin, setPairingPin] = useState('');
  const [pairingError, setPairingError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadData = useCallback(async () => {
    const res = await apiFetch<{ kots: KotTicket[]; printJobs: PrintJob[] }>('/api/kot');
    setKots(res.kots);
    setPrintJobs(res.printJobs);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  useEffect(() => {
    if (selectedPrinterName) {
      setChosenPrinter(selectedPrinterName);
    } else if (activePrinter?.name) {
      setChosenPrinter(activePrinter.name);
    }
  }, [selectedPrinterName, activePrinter]);

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairingError('');
    try {
      await pairWithPin(pairingPin);
      setPairingPin('');
    } catch (err) {
      setPairingError((err as Error).message);
    }
  };

  const handleConnect = async () => {
    setActionBusy(true);
    try {
      await connectPrinter(chosenPrinter || activePrinter?.name || '', paperWidth);
      await loadData();
    } finally {
      setActionBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setActionBusy(true);
    try {
      await disconnectPrinter();
    } finally {
      setActionBusy(false);
    }
  };

  const handleTestPrint = async () => {
    setActionBusy(true);
    try {
      await testPrint();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRetryJob = async (job: PrintJob) => {
    await dispatchPrintJob(job);
    await loadData();
  };

  const handleReprintJob = async (jobId: string) => {
    await reprintPrintJob(jobId);
    await loadData();
  };

  const handleReprintKot = async (kotId: string) => {
    const res = await apiFetch<{ printJob: PrintJob }>(`/api/kot/${kotId}/reprint`, { method: 'POST' });
    if (status === 'connected' && res.printJob) {
      await dispatchPrintJob(res.printJob);
    }
    await loadData();
  };

  const badgeTone =
    status === 'connected'
      ? 'bg-[#22C55E]/15 border-[#22C55E]/40 text-[#22C55E]'
      : status === 'failed' || status === 'offline'
        ? 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
        : 'bg-[#FACC15]/15 border-[#FACC15]/40 text-[#FACC15]';

  const pendingOrFailedCount = printJobs.filter((j) => j.status === 'pending' || j.status === 'failed').length;

  return (
    <div className="space-y-6">
      {/* Automatic Thermal Printer Discovery & Control Panel (Zero Manual URL Input) */}
      <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Printer className="h-5 w-5 text-[#FACC15]" />
              <h2 className="font-display text-base font-bold text-white">
                Automatic Thermal Printer Connection (58mm / 80mm ESC/POS)
              </h2>
              <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs font-bold ${badgeTone}`}>
                {statusLabel}
              </span>
            </div>
            <p className="text-xs text-[#A3A3A3]">{lastMessage}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={refreshDiscovery}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#111111] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#FACC15]"
            >
              <Search className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>Rescan Printers</span>
            </button>
            <button
              onClick={handleConnect}
              disabled={actionBusy || !bridgeReachable}
              className="flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-bold text-[#111111] disabled:opacity-40"
            >
              <PlugZap className="h-3.5 w-3.5" />
              <span>Connect</span>
            </button>
            <button
              onClick={handleDisconnect}
              disabled={actionBusy || !bridgeReachable || status === 'offline'}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#111111] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#EF4444] disabled:opacity-40"
            >
              <Unplug className="h-3.5 w-3.5 text-[#EF4444]" />
              <span>Disconnect</span>
            </button>
            <button
              onClick={handleTestPrint}
              disabled={actionBusy || status !== 'connected'}
              className="rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111] disabled:opacity-40"
            >
              Test Print
            </button>
          </div>
        </div>

        {/* Detected Printer Summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-[#111111] border border-white/10 p-3">
            <div className="text-[#A3A3A3] mb-1">Detected / Selected Printer</div>
            <select
              value={chosenPrinter}
              onChange={(e) => {
                const next = e.target.value;
                setChosenPrinter(next);
                const found = printers.find((p) => p.name === next);
                if (found) connectPrinter(next, found.paperWidth);
              }}
              className="w-full rounded-lg border border-white/10 bg-[#1C1C1C] px-2.5 py-1.5 text-xs font-semibold text-white"
            >
              {printers.length === 0 ? (
                <option value={chosenPrinter}>{chosenPrinter || 'No Windows printer detected'}</option>
              ) : (
                printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} {p.isDefault ? '(Default)' : ''} — {p.online ? 'Ready' : 'Offline'} [{p.paperWidth}]
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="rounded-xl bg-[#111111] border border-white/10 p-3">
            <div className="text-[#A3A3A3] mb-1">Paper Width</div>
            <div className="flex items-center gap-2">
              {(['58mm', '80mm'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setPaperWidth(w)}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-bold ${
                    paperWidth === w
                      ? 'bg-[#FACC15] text-[#111111]'
                      : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10 hover:text-white'
                  }`}
                >
                  {w} ({w === '58mm' ? '32 cols' : '48 cols'})
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-[#111111] border border-white/10 p-3 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[#A3A3A3]">Auto-Reconnect &amp; Queue Resume</span>
              <input
                type="checkbox"
                checked={autoConnect}
                onChange={(e) => setAutoConnect(e.target.checked)}
                className="h-4 w-4 accent-[#FACC15]"
              />
            </div>
            <div className="text-[11px] text-[#A3A3A3] mt-1.5">
              Port / Driver: <span className="text-white">{activePrinter?.portName || 'Windows Spooler / USB'}</span>
            </div>
          </div>
        </div>

        {/* Local Pairing PIN prompt if accessed from non-local origin */}
        {needsPairingPin && bridgeReachable && (
          <form onSubmit={handlePair} className="rounded-xl bg-[#FACC15]/10 border border-[#FACC15]/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-white">
              <KeyRound className="h-4 w-4 text-[#FACC15] shrink-0" />
              <span>
                Local Windows Bridge detected. Enter the 6-digit Pairing PIN displayed in the bridge window to authorize printing:
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={6}
                required
                value={pairingPin}
                onChange={(e) => setPairingPin(e.target.value)}
                placeholder="6-digit PIN"
                className="w-28 rounded-lg border border-white/20 bg-[#111111] px-3 py-1.5 text-xs font-mono-num text-white"
              />
              <button type="submit" className="rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111]">
                Authorize Bridge
              </button>
            </div>
            {pairingError && <p className="w-full text-xs text-[#EF4444]">{pairingError}</p>}
          </form>
        )}

        {/* Offline / Windows Bridge Requirement Notice */}
        {(status === 'offline' || status === 'failed') && (
          <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>{statusLabel}:</strong>{' '}
              {bridgeReachable
                ? 'USB thermal printer is disconnected or switched off in Windows. Reconnect the printer cable; queued jobs will auto-resume.'
                : 'Windows Printer Bridge background service is not running on this computer. Run printer-bridge\\install-autostart.bat on Windows POS.'}
            </div>
            {pendingOrFailedCount > 0 && bridgeReachable && status === 'failed' && (
              <button onClick={retryFailedJobs} className="rounded-lg bg-[#FACC15] px-3 py-1 text-xs font-bold text-[#111111]">
                Retry {pendingOrFailedCount} Queued
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* KOT Tickets (NEVER display prices) */}
        <section className="space-y-3">
          <h3 className="font-display text-base font-bold text-white">Kitchen Order Tickets (No Prices Printed)</h3>
          {kots.length === 0 ? (
            <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-8 text-center text-xs text-[#A3A3A3]">
              Accept an order to generate its Kitchen Order Ticket automatically.
            </div>
          ) : (
            kots.map((kot) => {
              const items = JSON.parse(kot.items_json) as Array<{ name: string; quantity: number; notes?: string }>;
              return (
                <div key={kot.id} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <div>
                      <span className="font-mono-num text-sm font-bold text-[#FACC15]">{kot.kot_number}</span>
                      <span className="mx-2 text-[#A3A3A3]">·</span>
                      <span className="text-xs font-semibold text-white">{kot.table_label}</span>
                      <span className="ml-2 text-[11px] text-[#A3A3A3]">({kot.ticket_type})</span>
                    </div>
                    <button
                      onClick={() => handleReprintKot(kot.id)}
                      className="flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs font-medium text-white hover:border-[#FACC15]"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Duplicate Reprint</span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    {items.map((it, idx) => (
                      <div key={idx} className="text-sm text-white">
                        <span className="font-mono-num font-bold text-[#FACC15]">{it.quantity} × </span>
                        <span>{it.name}</span>
                        {it.notes && <div className="text-xs text-[#A3A3A3] pl-6">Note: {it.notes}</div>}
                      </div>
                    ))}
                  </div>

                  <div className="text-[11px] text-[#A3A3A3] pt-1">
                    {new Date(kot.created_at).toLocaleString('en-IN')} · Reprints: {kot.reprint_count}
                  </div>
                </div>
              );
            })
          )}
        </section>

        {/* Persistent Print Job Queue & Recovery */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-white">Persistent Print Queue &amp; Recovery</h3>
            {pendingOrFailedCount > 0 && status === 'connected' && (
              <button
                onClick={async () => {
                  await retryFailedJobs();
                  await loadData();
                }}
                className="flex items-center gap-1 rounded-lg bg-[#FACC15] px-2.5 py-1 text-xs font-bold text-[#111111]"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry All ({pendingOrFailedCount})</span>
              </button>
            )}
          </div>
          {printJobs.length === 0 ? (
            <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-8 text-center text-xs text-[#A3A3A3]">
              No print jobs in queue yet.
            </div>
          ) : (
            printJobs.map((job) => (
              <div key={job.id} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase text-white">{job.job_type}</span>
                    {job.is_duplicate === 1 && (
                      <span className="rounded bg-[#FACC15]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15]">
                        DUPLICATE REPRINT
                      </span>
                    )}
                    <span
                      className={`flex items-center gap-1 text-xs font-semibold ${
                        job.status === 'printed' ? 'text-[#22C55E]' : job.status === 'failed' ? 'text-[#EF4444]' : 'text-[#FACC15]'
                      }`}
                    >
                      {job.status === 'printed' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      {job.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {job.status === 'printed' ? (
                      <button
                        onClick={() => handleReprintJob(job.id)}
                        className="flex items-center gap-1 rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/10 px-2.5 py-1 text-xs font-semibold text-[#FACC15]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Duplicate Reprint</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => handleRetryJob(job)}
                        className="flex items-center gap-1 rounded-lg bg-[#FACC15] px-2.5 py-1 text-xs font-bold text-[#111111]"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{job.status === 'failed' ? 'Retry Print' : 'Print Now'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        const w = window.open('', '_blank', 'width=360,height=600');
                        if (w) {
                          w.document.write(`<pre style="font-family:monospace;font-size:12px;">${job.payload_text}</pre>`);
                          w.document.close();
                          w.print();
                        }
                      }}
                      className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white"
                    >
                      Browser Fallback
                    </button>
                  </div>
                </div>
                <pre className="rounded-lg bg-[#111111] p-2.5 font-mono-num text-[11px] text-[#A3A3A3] whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {job.payload_text}
                </pre>
                <div className="flex items-center justify-between text-[11px] text-[#A3A3A3]">
                  <span>Attempts: {job.attempts}</span>
                  {job.printer_name && <span>Printer: {job.printer_name}</span>}
                </div>
                {job.last_error && <p className="text-[11px] text-[#EF4444]">Last error: {job.last_error}</p>}
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
};
