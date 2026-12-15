import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuth } from './AuthContext';
import type { PrintJob } from '../types/mow';
import {
  PRINTER_STATUS_LABELS,
  bridgeApiFetch,
  clearBridgeToken,
  discoverLocalBridge,
  getBridgeToken,
  pairWithBridge,
  type BridgeStatusResponse,
  type DiscoveredWindowsPrinter,
  type PrinterConnectionState,
} from '../services/printerService';

interface PrinterContextValue {
  status: PrinterConnectionState;
  statusLabel: string;
  bridgeReachable: boolean;
  needsPairingPin: boolean;
  discoveredBridgeUrl: string | null;
  activePrinter: DiscoveredWindowsPrinter | null;
  printers: DiscoveredWindowsPrinter[];
  selectedPrinterName: string;
  paperWidth: '58mm' | '80mm';
  autoConnect: boolean;
  lastMessage: string;
  pairWithPin: (pin: string) => Promise<void>;
  connectPrinter: (printerName?: string, width?: '58mm' | '80mm') => Promise<void>;
  disconnectPrinter: () => Promise<void>;
  setPaperWidth: (width: '58mm' | '80mm') => Promise<void>;
  setAutoConnect: (enabled: boolean) => Promise<void>;
  testPrint: () => Promise<boolean>;
  dispatchPrintJob: (job: PrintJob) => Promise<boolean>;
  reprintPrintJob: (jobId: string) => Promise<void>;
  retryFailedJobs: () => Promise<void>;
  refreshDiscovery: () => Promise<void>;
}

const PrinterContext = createContext<PrinterContextValue | undefined>(undefined);

export const PrinterProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { staff } = useAuth();
  const [status, setStatus] = useState<PrinterConnectionState>('searching');
  const [bridgeReachable, setBridgeReachable] = useState(false);
  const [needsPairingPin, setNeedsPairingPin] = useState(false);
  const [discoveredBridgeUrl, setDiscoveredBridgeUrl] = useState<string | null>(null);
  const [discoveredBridgeId, setDiscoveredBridgeId] = useState<string | null>(null);
  const [bridgeToken, setBridgeToken] = useState<string | null>(null);
  const [printers, setPrinters] = useState<DiscoveredWindowsPrinter[]>([]);
  const [activePrinter, setActivePrinter] = useState<DiscoveredWindowsPrinter | null>(null);
  const [selectedPrinterName, setSelectedPrinterName] = useState('');
  const [paperWidth, setPaperWidthState] = useState<'58mm' | '80mm'>('80mm');
  const [autoConnect, setAutoConnectState] = useState(true);
  const [lastMessage, setLastMessage] = useState('Searching local Windows thermal printer service...');

  const inFlightJobsRef = useRef<Set<string>>(new Set());
  const wasEverConnectedRef = useRef(false);
  const selectedNameRef = useRef('');
  const paperWidthRef = useRef<'58mm' | '80mm'>('80mm');
  const autoConnectRef = useRef(true);

  useEffect(() => {
    selectedNameRef.current = selectedPrinterName;
  }, [selectedPrinterName]);

  useEffect(() => {
    paperWidthRef.current = paperWidth;
  }, [paperWidth]);

  useEffect(() => {
    autoConnectRef.current = autoConnect;
  }, [autoConnect]);

  const loadPreferences = useCallback(async () => {
    if (!staff) return null;
    try {
      const prefs = await apiFetch<{
        selectedPrinterName: string;
        printerWidth: '58mm' | '80mm';
        autoConnect: boolean;
        localBridgeHint: { pairingCode?: string; port?: number; bridgeId?: string } | null;
      }>('/api/printer/preferences');
      setSelectedPrinterName(prefs.selectedPrinterName);
      setPaperWidthState(prefs.printerWidth);
      setAutoConnectState(prefs.autoConnect);
      return prefs;
    } catch {
      return null;
    }
  }, [staff]);

  const applyBridgeStatus = useCallback((st: BridgeStatusResponse) => {
    setPrinters(st.printers || []);
    setActivePrinter(st.activePrinter || null);
    if (st.selectedPrinterName && !selectedNameRef.current) {
      setSelectedPrinterName(st.selectedPrinterName);
    }

    if (st.manuallyDisconnected) {
      setStatus('offline');
      setLastMessage('Printer manually disconnected.');
      return;
    }

    if (st.connected && st.activePrinter) {
      wasEverConnectedRef.current = true;
      setStatus('connected');
      setLastMessage(`${st.activePrinter.name} (${st.paperWidth}) ready`);
      return;
    }

    if (!st.activePrinter) {
      setStatus('offline');
      setLastMessage(
        st.supportedPlatform
          ? 'Windows Printer Bridge running — no thermal printer detected. Plug in USB printer or install driver.'
          : 'Printer Bridge running — connect a Windows USB thermal printer or configure LAN/share printer.'
      );
      return;
    }

    setStatus('offline');
    setLastMessage(`Detected "${st.activePrinter.name}" is currently offline or unplugged.`);
  }, []);

  const refreshDiscovery = useCallback(async () => {
    if (!staff) return;
    setStatus((prev) => (wasEverConnectedRef.current && prev !== 'connected' ? 'reconnecting' : 'searching'));

    const prefs = await loadPreferences();
    const discovered = await discoverLocalBridge(prefs?.localBridgeHint?.port);

    if (!discovered) {
      setBridgeReachable(false);
      setDiscoveredBridgeUrl(null);
      setDiscoveredBridgeId(null);
      setBridgeToken(null);
      setActivePrinter(null);
      setPrinters([]);
      setStatus(wasEverConnectedRef.current ? 'reconnecting' : 'offline');
      setLastMessage('Windows Printer Bridge service not detected on this device. Jobs remain safely queued.');
      return;
    }

    setBridgeReachable(true);
    setDiscoveredBridgeUrl(discovered.baseUrl);
    setDiscoveredBridgeId(discovered.bridgeId);

    let tok = getBridgeToken(discovered.bridgeId);
    if (!tok && prefs?.localBridgeHint?.pairingCode) {
      try {
        const paired = await pairWithBridge(discovered.baseUrl, prefs.localBridgeHint.pairingCode);
        tok = paired.bridgeToken;
        setNeedsPairingPin(false);
      } catch {
        // Fallback to manual 6-digit PIN if pairing hint mismatch
      }
    }

    if (!tok) {
      setBridgeToken(null);
      setNeedsPairingPin(true);
      setStatus('offline');
      setLastMessage('Local Printer Bridge found — enter 6-digit Pairing PIN shown on the Windows bridge window.');
      return;
    }

    setNeedsPairingPin(false);
    setBridgeToken(tok);

    try {
      let st = await bridgeApiFetch<BridgeStatusResponse>(discovered.baseUrl, tok, '/status');
      // If owner saved a remembered printer & auto-connect is enabled, bind it automatically
      if (
        autoConnectRef.current &&
        !st.manuallyDisconnected &&
        selectedNameRef.current &&
        st.selectedPrinterName !== selectedNameRef.current
      ) {
        await bridgeApiFetch(discovered.baseUrl, tok, '/connect', {
          method: 'POST',
          body: JSON.stringify({
            printerName: selectedNameRef.current,
            paperWidth: paperWidthRef.current,
          }),
        });
        st = await bridgeApiFetch<BridgeStatusResponse>(discovered.baseUrl, tok, '/status');
      }
      applyBridgeStatus(st);
    } catch (err) {
      if ((err as Error & { status?: number }).status === 401) {
        clearBridgeToken(discovered.bridgeId);
        setBridgeToken(null);
        setNeedsPairingPin(true);
        setStatus('offline');
        setLastMessage('Printer Bridge pairing expired — please re-pair.');
      } else {
        setStatus('reconnecting');
        setLastMessage('Reconnecting to Windows Printer Bridge...');
      }
    }
  }, [staff, loadPreferences, applyBridgeStatus]);

  useEffect(() => {
    if (!staff) return;
    refreshDiscovery();
  }, [staff, refreshDiscovery]);

  // Background health monitor + automatic reconnect + queue resume
  useEffect(() => {
    if (!staff) return;
    const interval = setInterval(async () => {
      if (!discoveredBridgeUrl || !bridgeToken) {
        if (autoConnectRef.current) {
          await refreshDiscovery();
        }
        return;
      }
      try {
        const st = await bridgeApiFetch<BridgeStatusResponse>(discoveredBridgeUrl, bridgeToken, '/status', {}, 2500);
        setBridgeReachable(true);
        applyBridgeStatus(st);
      } catch {
        setBridgeReachable(false);
        setStatus((prev) => (prev === 'connected' || wasEverConnectedRef.current ? 'reconnecting' : 'offline'));
        setLastMessage('Printer Bridge connection lost — attempting automatic reconnection...');
        // Try re-discovering in case bridge restarted on another port
        const nextDiscovered = await discoverLocalBridge();
        if (nextDiscovered) {
          await refreshDiscovery();
        } else {
          setStatus('offline');
        }
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [staff, discoveredBridgeUrl, bridgeToken, refreshDiscovery, applyBridgeStatus]);

  const pairWithPin = async (pin: string) => {
    if (!discoveredBridgeUrl || !discoveredBridgeId) {
      throw new Error('No local printer bridge discovered yet');
    }
    const paired = await pairWithBridge(discoveredBridgeUrl, pin.trim());
    setBridgeToken(paired.bridgeToken);
    setNeedsPairingPin(false);
    await refreshDiscovery();
  };

  const connectPrinter = async (printerName?: string, width?: '58mm' | '80mm') => {
    const targetName = printerName ?? selectedNameRef.current;
    const targetWidth = width ?? paperWidthRef.current;

    if (staff) {
      await apiFetch('/api/printer/preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          selectedPrinterName: targetName,
          printerWidth: targetWidth,
          autoConnect: true,
        }),
      });
      setSelectedPrinterName(targetName);
      setPaperWidthState(targetWidth);
      setAutoConnectState(true);
    }

    if (!discoveredBridgeUrl || !bridgeToken) {
      await refreshDiscovery();
      return;
    }

    await bridgeApiFetch(discoveredBridgeUrl, bridgeToken, '/connect', {
      method: 'POST',
      body: JSON.stringify({ printerName: targetName, paperWidth: targetWidth }),
    });
    const st = await bridgeApiFetch<BridgeStatusResponse>(discoveredBridgeUrl, bridgeToken, '/status');
    applyBridgeStatus(st);
  };

  const disconnectPrinter = async () => {
    if (discoveredBridgeUrl && bridgeToken) {
      await bridgeApiFetch(discoveredBridgeUrl, bridgeToken, '/disconnect', { method: 'POST' });
    }
    setStatus('offline');
    setLastMessage('Printer disconnected by operator.');
  };

  const setPaperWidth = async (width: '58mm' | '80mm') => {
    setPaperWidthState(width);
    if (staff) {
      await apiFetch('/api/printer/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ printerWidth: width }),
      });
    }
    if (discoveredBridgeUrl && bridgeToken && status === 'connected') {
      await bridgeApiFetch(discoveredBridgeUrl, bridgeToken, '/connect', {
        method: 'POST',
        body: JSON.stringify({ printerName: selectedNameRef.current, paperWidth: width }),
      });
      const st = await bridgeApiFetch<BridgeStatusResponse>(discoveredBridgeUrl, bridgeToken, '/status');
      applyBridgeStatus(st);
    }
  };

  const setAutoConnect = async (enabled: boolean) => {
    setAutoConnectState(enabled);
    if (staff) {
      await apiFetch('/api/printer/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ autoConnect: enabled }),
      });
    }
  };

  const testPrint = async (): Promise<boolean> => {
    if (!discoveredBridgeUrl || !bridgeToken) {
      setStatus('offline');
      setLastMessage('Printer Offline — start the Windows Printer Bridge before test printing.');
      return false;
    }
    try {
      await bridgeApiFetch(discoveredBridgeUrl, bridgeToken, '/test-print', {
        method: 'POST',
        body: JSON.stringify({
          printerName: selectedNameRef.current || activePrinter?.name,
          paperWidth: paperWidthRef.current,
        }),
      });
      setStatus('connected');
      setLastMessage(`Test print sent (${paperWidthRef.current})`);
      return true;
    } catch (err) {
      setStatus('failed');
      setLastMessage(`Test print failed: ${(err as Error).message}`);
      return false;
    }
  };

  const dispatchPrintJob = useCallback(
    async (job: PrintJob): Promise<boolean> => {
      // Duplicate prevention: do not re-send already printed non-duplicate job
      if (job.status === 'printed' && job.is_duplicate === 0) {
        return true;
      }
      if (inFlightJobsRef.current.has(job.id)) {
        return false;
      }
      if (!discoveredBridgeUrl || !bridgeToken) {
        await apiFetch(`/api/print-jobs/${job.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'failed', error: 'Printer Offline (Windows bridge unreachable)' }),
        }).catch(() => {});
        setStatus('offline');
        return false;
      }

      inFlightJobsRef.current.add(job.id);
      try {
        let parsedTemplate: Record<string, unknown> | undefined;
        try {
          if (job.template_data_json && job.template_data_json !== '{}') {
            parsedTemplate = JSON.parse(job.template_data_json);
          }
        } catch {
          parsedTemplate = undefined;
        }

        const res = await bridgeApiFetch<{ ok: boolean; printerName?: string; duplicatePrevented?: boolean }>(
          discoveredBridgeUrl,
          bridgeToken,
          '/print',
          {
            method: 'POST',
            body: JSON.stringify({
              id: job.id,
              idempotencyKey: job.idempotency_key || job.id,
              jobType: job.job_type,
              isDuplicate: Boolean(job.is_duplicate),
              paperWidth: paperWidthRef.current,
              printerName: selectedNameRef.current || job.printer_name || undefined,
              text: job.payload_text,
              templateData: parsedTemplate,
            }),
          }
        );

        await apiFetch(`/api/print-jobs/${job.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'printed',
            printerName: res.printerName || selectedNameRef.current || '',
          }),
        });
        setStatus('connected');
        setLastMessage(
          res.duplicatePrevented
            ? 'Duplicate print prevented — job already printed.'
            : `Printed ${job.job_type.toUpperCase()} on ${res.printerName || 'thermal printer'}`
        );
        return true;
      } catch (err) {
        const msg = (err as Error).message;
        await apiFetch(`/api/print-jobs/${job.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'failed', error: msg }),
        }).catch(() => {});
        setStatus('failed');
        setLastMessage(`Print Failed: ${msg}`);
        return false;
      } finally {
        inFlightJobsRef.current.delete(job.id);
      }
    },
    [discoveredBridgeUrl, bridgeToken]
  );

  const reprintPrintJob = async (jobId: string) => {
    const res = await apiFetch<{ printJob: PrintJob }>(`/api/print-jobs/${jobId}/reprint`, {
      method: 'POST',
    });
    if (discoveredBridgeUrl && bridgeToken && status === 'connected') {
      await dispatchPrintJob(res.printJob);
    }
  };

  const retryFailedJobs = useCallback(async () => {
    if (!staff || !discoveredBridgeUrl || !bridgeToken || status !== 'connected') return;
    try {
      const { printJobs } = await apiFetch<{ printJobs: PrintJob[] }>('/api/kot');
      const retryable = printJobs.filter((j) => j.status === 'pending' || j.status === 'failed');
      for (const job of retryable) {
        await dispatchPrintJob(job);
      }
    } catch {
      // ignore background retry errors
    }
  }, [staff, discoveredBridgeUrl, bridgeToken, status, dispatchPrintJob]);

  // Auto-dispatch pending/failed queue whenever printer transitions to connected
  useEffect(() => {
    if (status === 'connected' && autoConnect) {
      retryFailedJobs();
    }
  }, [status, autoConnect, retryFailedJobs]);

  return (
    <PrinterContext.Provider
      value={{
        status,
        statusLabel: PRINTER_STATUS_LABELS[status],
        bridgeReachable,
        needsPairingPin,
        discoveredBridgeUrl,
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
      }}
    >
      {children}
    </PrinterContext.Provider>
  );
};

export function usePrinter() {
  const ctx = useContext(PrinterContext);
  if (!ctx) throw new Error('usePrinter must be used inside PrinterProvider');
  return ctx;
}
