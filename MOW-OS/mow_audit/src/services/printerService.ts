export type PrinterConnectionState = 'searching' | 'connected' | 'offline' | 'failed' | 'reconnecting';

export const PRINTER_STATUS_LABELS: Record<PrinterConnectionState, string> = {
  searching: 'Searching for Printer',
  connected: 'Printer Connected',
  offline: 'Printer Offline',
  failed: 'Print Failed',
  reconnecting: 'Reconnecting',
};

export interface DiscoveredWindowsPrinter {
  name: string;
  driverName: string;
  portName: string;
  isDefault: boolean;
  isThermal: boolean;
  paperWidth: '58mm' | '80mm';
  online: boolean;
  transport: 'windows_spooler' | 'windows_share' | 'tcp';
  target: string;
}

export interface BridgeStatusResponse {
  ok: boolean;
  bridgeId: string;
  platform: string;
  supportedPlatform: boolean;
  manuallyDisconnected: boolean;
  connected: boolean;
  selectedPrinterName: string;
  activePrinter: DiscoveredWindowsPrinter | null;
  paperWidth: '58mm' | '80mm';
  printers: DiscoveredWindowsPrinter[];
  pendingQueueCount: number;
}

const TOKEN_STORAGE_KEY = 'mow_bridge_pairing_tokens';
const BASE_CANDIDATE_PORTS = [9100, 9101, 9102];

function getSavedTokens(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveBridgeToken(bridgeId: string, token: string): void {
  const tokens = getSavedTokens();
  tokens[bridgeId] = token;
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

export function getBridgeToken(bridgeId: string): string | null {
  return getSavedTokens()[bridgeId] || null;
}

export function clearBridgeToken(bridgeId: string): void {
  const tokens = getSavedTokens();
  delete tokens[bridgeId];
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 1200): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface DiscoveredBridge {
  baseUrl: string;
  bridgeId: string;
  version: string;
}

export async function discoverLocalBridge(hintPort?: number): Promise<DiscoveredBridge | null> {
  const ports = hintPort && !BASE_CANDIDATE_PORTS.includes(hintPort) ? [hintPort, ...BASE_CANDIDATE_PORTS] : BASE_CANDIDATE_PORTS;
  const origins: string[] = [];
  for (const p of ports) {
    origins.push(`http://127.0.0.1:${p}`);
    if (p === 9100) origins.push(`http://localhost:${p}`);
  }

  for (const baseUrl of origins) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/discover`, { method: 'GET' }, 950);
      if (!res.ok) continue;
      const data = (await res.json()) as { ok?: boolean; service?: string; bridgeId?: string; version?: string };
      if (data.ok && data.service === 'mow-os-printer-bridge' && data.bridgeId) {
        return {
          baseUrl,
          bridgeId: data.bridgeId,
          version: data.version || '2.0.0',
        };
      }
    } catch {
      // probe next candidate port
    }
  }
  return null;
}

export async function pairWithBridge(
  baseUrl: string,
  pairingCode: string,
  clientName = 'MOW OS POS'
): Promise<{ bridgeToken: string; bridgeId: string; selectedPrinterName: string; paperWidth: '58mm' | '80mm' }> {
  const res = await fetchWithTimeout(
    `${baseUrl}/pair`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode, clientName }),
    },
    3000
  );
  const data = await res.json();
  if (!res.ok || !data.bridgeToken) {
    throw new Error(data.error || 'Bridge pairing rejected');
  }
  saveBridgeToken(data.bridgeId, data.bridgeToken);
  return data;
}

export async function bridgeApiFetch<T>(
  baseUrl: string,
  token: string,
  path: string,
  options: RequestInit = {},
  timeoutMs = 5000
): Promise<T> {
  const res = await fetchWithTimeout(
    `${baseUrl}${path}`,
    {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'X-MOW-Bridge-Token': token,
        ...(options.headers || {}),
      },
    },
    timeoutMs
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Bridge error (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}
