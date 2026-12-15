'use strict';

const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { buildEscPosJobBuffer, formatKotPlainText, formatReceiptPlainText } = require('./templates');

const DEFAULT_PORTS = [9100, 9101, 9102];

function inferPrinterWidth(name = '', driverName = '') {
  const combined = `${name} ${driverName}`.toLowerCase();
  if (/(^|[^0-9])58(\s*mm)?([^0-9]|$)|pos-?58|xp-?58|rp-?58|mtp-?2|58mm/.test(combined)) {
    return '58mm';
  }
  return '80mm';
}

function isThermalPrinter(printer) {
  const combined = `${printer.Name || ''} ${printer.DriverName || ''} ${printer.PortName || ''}`.toLowerCase();
  if (/microsoft print to pdf|onenote|xps document|fax|send to onenote/.test(combined)) {
    return false;
  }
  return /usb|pos|thermal|esc|58|80|tm-|rp-|xprinter|epson|star|tvs|rongta|bixolon|citizen|sewoo|munbyn|generic \/ text|receipt/.test(
    combined
  );
}

function defaultWindowsPrinterEnumerator() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      const envList = [];
      if (process.env.PRINTER_HOST) {
        envList.push({
          name: `LAN ESC/POS (${process.env.PRINTER_HOST})`,
          driverName: 'ESC/POS Network',
          portName: `${process.env.PRINTER_HOST}:${process.env.PRINTER_PORT || 9100}`,
          isDefault: true,
          isThermal: true,
          paperWidth: inferPrinterWidth(process.env.PRINTER_HOST),
          online: true,
          transport: 'tcp',
          target: `${process.env.PRINTER_HOST}:${process.env.PRINTER_PORT || 9100}`,
        });
      }
      if (process.env.WINDOWS_PRINTER_SHARE) {
        envList.push({
          name: process.env.WINDOWS_PRINTER_SHARE,
          driverName: 'Windows Printer Share',
          portName: process.env.WINDOWS_PRINTER_SHARE,
          isDefault: envList.length === 0,
          isThermal: true,
          paperWidth: inferPrinterWidth(process.env.WINDOWS_PRINTER_SHARE),
          online: true,
          transport: 'windows_share',
          target: process.env.WINDOWS_PRINTER_SHARE,
        });
      }
      resolve({
        supportedPlatform: false,
        platform: process.platform,
        printers: envList,
      });
      return;
    }

    const psCmd =
      "Get-CimInstance Win32_Printer | Select-Object Name,DriverName,PortName,Default,PrinterStatus,WorkOffline | ConvertTo-Json -Depth 2";
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { timeout: 6000 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          resolve({ supportedPlatform: true, platform: 'win32', printers: [], error: err ? err.message : 'No printers found' });
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const raw = Array.isArray(parsed) ? parsed : [parsed];
          const printers = raw
            .filter((p) => p && p.Name)
            .map((p) => {
              const online = !Boolean(p.WorkOffline) && Number(p.PrinterStatus) !== 7;
              return {
                name: String(p.Name),
                driverName: String(p.DriverName || ''),
                portName: String(p.PortName || ''),
                isDefault: Boolean(p.Default),
                isThermal: isThermalPrinter(p),
                paperWidth: inferPrinterWidth(p.Name, p.DriverName),
                online,
                transport: 'windows_spooler',
                target: String(p.Name),
              };
            });
          resolve({ supportedPlatform: true, platform: 'win32', printers });
        } catch (parseErr) {
          resolve({ supportedPlatform: true, platform: 'win32', printers: [], error: parseErr.message });
        }
      }
    );
  });
}

function sendRawToWindowsSpooler(printerName, payloadBuffer) {
  return new Promise((resolve, reject) => {
    const tmpDir = process.env.TEMP || process.env.TMP || osTmpDir();
    const binPath = path.join(tmpDir, `mow_escpos_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.bin`);
    fs.writeFileSync(binPath, payloadBuffer);

    const safePrinter = String(printerName).replace(/'/g, "''");
    const safeBin = binPath.replace(/'/g, "''");

    const psScript = `
$code = @"
using System;
using System.Runtime.InteropServices;
public class MowRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

  public static void SendBytes(string printerName, byte[] bytes) {
    IntPtr hPrinter;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
      throw new Exception("OpenPrinter failed for " + printerName + " (err " + Marshal.GetLastWin32Error() + ")");
    }
    try {
      var di = new DOCINFOA { pDocName = "MOW OS Thermal Receipt", pDataType = "RAW" };
      if (!StartDocPrinter(hPrinter, 1, di)) throw new Exception("StartDocPrinter failed");
      try {
        if (!StartPagePrinter(hPrinter)) throw new Exception("StartPagePrinter failed");
        IntPtr pUnmanaged = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, pUnmanaged, bytes.Length);
        try {
          int written;
          if (!WritePrinter(hPrinter, pUnmanaged, bytes.Length, out written)) throw new Exception("WritePrinter failed");
        } finally {
          Marshal.FreeCoTaskMem(pUnmanaged);
        }
        EndPagePrinter(hPrinter);
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
  }
}
"@
Add-Type -TypeDefinition $code
$bytes = [System.IO.File]::ReadAllBytes('${safeBin}')
[MowRawPrinter]::SendBytes('${safePrinter}', $bytes)
`;

    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000 },
      (err, _stdout, stderr) => {
        try {
          fs.unlinkSync(binPath);
        } catch {}
        if (err) {
          reject(new Error(stderr?.trim() || err.message));
        } else {
          resolve({ transport: 'windows_spooler', target: printerName });
        }
      }
    );
  });
}

function osTmpDir() {
  return require('os').tmpdir();
}

function defaultSendToPrinter(printer, payloadBuffer) {
  return new Promise((resolve, reject) => {
    if (!printer) {
      reject(new Error('No printer selected or detected'));
      return;
    }
    if (!printer.online) {
      reject(new Error(`Printer "${printer.name}" is currently offline`));
      return;
    }
    if (printer.transport === 'tcp') {
      const [host, portStr] = String(printer.target || '').split(':');
      const port = Number(portStr || 9100);
      const client = new net.Socket();
      client.setTimeout(4000);
      client.connect(port, host, () => {
        client.write(payloadBuffer, () => {
          client.end();
          resolve({ transport: 'tcp', target: printer.target });
        });
      });
      client.on('error', (err) => reject(err));
      client.on('timeout', () => {
        client.destroy();
        reject(new Error('Printer TCP timeout'));
      });
      return;
    }

    if (printer.transport === 'windows_share' && process.platform === 'win32') {
      const tmpFile = path.join(osTmpDir(), `mow_print_${Date.now()}.bin`);
      fs.writeFileSync(tmpFile, payloadBuffer);
      execFile('cmd.exe', ['/c', 'copy', '/b', tmpFile, printer.target], (err) => {
        try {
          fs.unlinkSync(tmpFile);
        } catch {}
        if (err) reject(err);
        else resolve({ transport: 'windows_share', target: printer.target });
      });
      return;
    }

    if (printer.transport === 'windows_spooler' && process.platform === 'win32') {
      sendRawToWindowsSpooler(printer.target, payloadBuffer).then(resolve).catch(reject);
      return;
    }

    reject(new Error('Physical ESC/POS printing requires the Windows Printer Bridge running on a Windows machine with a connected printer.'));
  });
}

function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createBridgeApp(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const configPath = path.join(dataDir, 'bridge-config.json');
  const queuePath = path.join(dataDir, 'queue.json');

  const enumeratePrinters = options.enumeratePrinters || defaultWindowsPrinterEnumerator;
  const sendToPrinter = options.sendToPrinter || defaultSendToPrinter;

  function loadConfig() {
    if (fs.existsSync(configPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return parsed;
      } catch {}
    }
    const fresh = {
      bridgeId: `mow_bridge_${crypto.randomBytes(6).toString('hex')}`,
      pairingCode: String(crypto.randomInt(100000, 999999)),
      selectedPrinterName: '',
      paperWidth: '',
      manuallyDisconnected: false,
      pairedTokens: [],
      allowedOrigins: [],
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(configPath, JSON.stringify(fresh, null, 2));
    return fresh;
  }

  let config = loadConfig();

  function saveConfig() {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  }

  function loadQueueState() {
    if (fs.existsSync(queuePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
        return {
          jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
          printedKeys: Array.isArray(parsed.printedKeys) ? parsed.printedKeys : [],
        };
      } catch {}
    }
    return { jobs: [], printedKeys: [] };
  }

  let queueState = loadQueueState();

  function saveQueueState() {
    // Keep last 500 printed idempotency keys to bound file growth
    if (queueState.printedKeys.length > 500) {
      queueState.printedKeys = queueState.printedKeys.slice(-500);
    }
    if (queueState.jobs.length > 250) {
      queueState.jobs = queueState.jobs.slice(-250);
    }
    fs.writeFileSync(queuePath, JSON.stringify(queueState, null, 2));
  }

  function getStaticAllowedOrigins() {
    const base = [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ];
    if (process.env.APP_URL) base.push(process.env.APP_URL.replace(/\/+$/, ''));
    if (process.env.ALLOWED_ORIGINS) {
      for (const o of process.env.ALLOWED_ORIGINS.split(',')) {
        if (o.trim()) base.push(o.trim().replace(/\/+$/, ''));
      }
    }
    if (Array.isArray(options.allowedOrigins)) {
      for (const o of options.allowedOrigins) {
        if (o) base.push(String(o).replace(/\/+$/, ''));
      }
    }
    return new Set([...base, ...(config.allowedOrigins || [])]);
  }

  function isOriginAllowed(origin, allowPinPairingOrigin = false) {
    if (!origin) return true; // Direct same-host / curl / server-side local check
    const clean = origin.replace(/\/+$/, '');
    if (getStaticAllowedOrigins().has(clean)) return true;
    // Allow local loopback ports explicitly
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(clean)) return true;
    // During explicit /pair with valid pairing PIN, allow trusted HTTPS MOW OS origin to pair itself
    if (allowPinPairingOrigin && /^https:\/\/[a-z0-9.-]+\.run\.app$/i.test(clean)) return true;
    return false;
  }

  function applyStrictCors(req, res, allowPinPairingOrigin = false) {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, allowPinPairingOrigin)) {
      return false;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.headers['access-control-request-private-network'] === 'true') {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-MOW-Bridge-Token');
    return true;
  }

  function isTokenAuthorized(req) {
    const token = req.headers['x-mow-bridge-token'];
    if (!token) return false;
    return (config.pairedTokens || []).some((entry) => safeEqualHex(entry.token, token));
  }

  function selectActivePrinter(printers) {
    if (!printers || printers.length === 0) return null;
    if (config.selectedPrinterName) {
      const remembered = printers.find((p) => p.name === config.selectedPrinterName);
      if (remembered) return remembered;
    }
    const defaultThermal = printers.find((p) => p.isDefault && p.isThermal);
    if (defaultThermal) return defaultThermal;
    const anyThermalOnline = printers.find((p) => p.isThermal && p.online);
    if (anyThermalOnline) return anyThermalOnline;
    const anyDefault = printers.find((p) => p.isDefault);
    return anyDefault || printers[0];
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
        if (data.length > 512 * 1024) {
          reject(new Error('Payload too large'));
          req.destroy();
        }
      });
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  function sendJson(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  async function processSinglePrintJob(jobInput) {
    const idempotencyKey = String(jobInput.idempotencyKey || '');
    const isDuplicate = Boolean(jobInput.isDuplicate);

    if (idempotencyKey && !isDuplicate && queueState.printedKeys.includes(idempotencyKey)) {
      return {
        ok: true,
        duplicatePrevented: true,
        message: 'Duplicate print prevented — job already printed. Use Duplicate Reprint to print again.',
      };
    }

    const enumResult = await enumeratePrinters();
    const printers = enumResult.printers || [];
    const targetName = jobInput.printerName || config.selectedPrinterName;
    const targetPrinter =
      (targetName ? printers.find((p) => p.name === targetName) : null) || selectActivePrinter(printers);

    const paperWidth = jobInput.paperWidth || config.paperWidth || targetPrinter?.paperWidth || '80mm';
    const queueItem = {
      id: jobInput.id || `bq_${crypto.randomUUID()}`,
      idempotencyKey,
      jobType: jobInput.jobType || 'kot',
      isDuplicate,
      paperWidth,
      printerName: targetPrinter?.name || targetName || '',
      text: jobInput.text || '',
      templateData: jobInput.templateData || null,
      status: 'pending',
      attempts: Number(jobInput.attempts || 0) + 1,
      lastError: '',
      createdAt: jobInput.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (config.manuallyDisconnected) {
      queueItem.status = 'failed';
      queueItem.lastError = 'Printer manually disconnected';
      upsertQueueJob(queueItem);
      return { ok: false, error: queueItem.lastError, queueItem };
    }

    if (!targetPrinter || !targetPrinter.online) {
      queueItem.status = 'failed';
      queueItem.lastError = targetPrinter
        ? `Printer "${targetPrinter.name}" is offline`
        : 'No thermal printer detected on Windows';
      upsertQueueJob(queueItem);
      return { ok: false, error: queueItem.lastError, queueItem };
    }

    try {
      const escPosBuffer = buildEscPosJobBuffer({
        jobType: queueItem.jobType,
        isDuplicate: queueItem.isDuplicate,
        paperWidth,
        text: queueItem.text,
        templateData: queueItem.templateData,
      });
      const result = await sendToPrinter(targetPrinter, escPosBuffer);
      queueItem.status = 'printed';
      queueItem.lastError = '';
      queueItem.updatedAt = new Date().toISOString();
      if (idempotencyKey && !isDuplicate && !queueState.printedKeys.includes(idempotencyKey)) {
        queueState.printedKeys.push(idempotencyKey);
      }
      upsertQueueJob(queueItem);
      return { ok: true, result, printerName: targetPrinter.name, paperWidth, queueItem };
    } catch (err) {
      queueItem.status = 'failed';
      queueItem.lastError = err.message;
      queueItem.updatedAt = new Date().toISOString();
      upsertQueueJob(queueItem);
      return { ok: false, error: err.message, queueItem };
    }
  }

  function upsertQueueJob(job) {
    const idx = queueState.jobs.findIndex((j) => j.id === job.id);
    if (idx >= 0) queueState.jobs[idx] = job;
    else queueState.jobs.push(job);
    saveQueueState();
  }

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const isPairRoute = urlPath === '/pair';

    if (!applyStrictCors(req, res, isPairRoute)) {
      sendJson(res, 403, { error: 'Origin not allowed by MOW OS Printer Bridge security policy' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Safe local discovery endpoint (no sensitive printer commands executed, never uses '*')
    if (urlPath === '/discover' && req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        service: 'mow-os-printer-bridge',
        bridgeId: config.bridgeId,
        version: '2.0.0',
        requiresPairing: true,
      });
      return;
    }

    // Local pairing endpoint: validates 6-digit pairingCode -> issues bearer token
    if (urlPath === '/pair' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (!safeEqualHex(body.pairingCode, config.pairingCode)) {
          sendJson(res, 401, { error: 'Invalid bridge pairing code' });
          return;
        }
        const token = crypto.randomBytes(24).toString('hex');
        const callerOrigin = req.headers.origin ? String(req.headers.origin).replace(/\/+$/, '') : '';
        if (callerOrigin && !config.allowedOrigins.includes(callerOrigin)) {
          config.allowedOrigins.push(callerOrigin);
        }
        config.pairedTokens = [
          ...(config.pairedTokens || []).slice(-9),
          { token, label: String(body.clientName || 'MOW OS POS'), pairedAt: new Date().toISOString() },
        ];
        saveConfig();
        sendJson(res, 200, {
          ok: true,
          bridgeToken: token,
          bridgeId: config.bridgeId,
          selectedPrinterName: config.selectedPrinterName,
          paperWidth: config.paperWidth,
        });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    // Every operational endpoint requires paired bridge token
    if (!isTokenAuthorized(req)) {
      sendJson(res, 401, { error: 'Unauthorized: valid X-MOW-Bridge-Token required' });
      return;
    }

    if (urlPath === '/status' && req.method === 'GET') {
      const enumResult = await enumeratePrinters();
      const printers = enumResult.printers || [];
      const activePrinter = selectActivePrinter(printers);
      const isConnected = !config.manuallyDisconnected && Boolean(activePrinter && activePrinter.online);
      sendJson(res, 200, {
        ok: true,
        bridgeId: config.bridgeId,
        platform: enumResult.platform,
        supportedPlatform: enumResult.supportedPlatform,
        manuallyDisconnected: Boolean(config.manuallyDisconnected),
        connected: isConnected,
        selectedPrinterName: config.selectedPrinterName || activePrinter?.name || '',
        activePrinter: activePrinter
          ? {
              name: activePrinter.name,
              driverName: activePrinter.driverName,
              portName: activePrinter.portName,
              isDefault: activePrinter.isDefault,
              isThermal: activePrinter.isThermal,
              online: activePrinter.online,
              paperWidth: config.paperWidth || activePrinter.paperWidth || '80mm',
            }
          : null,
        paperWidth: config.paperWidth || activePrinter?.paperWidth || '80mm',
        printers,
        pendingQueueCount: queueState.jobs.filter((j) => j.status !== 'printed').length,
      });
      return;
    }

    if (urlPath === '/printers' && req.method === 'GET') {
      const enumResult = await enumeratePrinters();
      const printers = enumResult.printers || [];
      const activePrinter = selectActivePrinter(printers);
      sendJson(res, 200, {
        ok: true,
        printers,
        defaultThermalPrinter: activePrinter?.name || '',
        selectedPrinterName: config.selectedPrinterName,
        paperWidth: config.paperWidth,
      });
      return;
    }

    if (urlPath === '/connect' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const enumResult = await enumeratePrinters();
        const printers = enumResult.printers || [];
        if (body.printerName) {
          config.selectedPrinterName = String(body.printerName);
        } else if (!config.selectedPrinterName) {
          const best = selectActivePrinter(printers);
          if (best) config.selectedPrinterName = best.name;
        }
        if (body.paperWidth === '58mm' || body.paperWidth === '80mm') {
          config.paperWidth = body.paperWidth;
        } else if (config.selectedPrinterName) {
          const found = printers.find((p) => p.name === config.selectedPrinterName);
          if (found) config.paperWidth = found.paperWidth;
        }
        config.manuallyDisconnected = false;
        saveConfig();
        const activePrinter = selectActivePrinter(printers);
        sendJson(res, 200, {
          ok: true,
          connected: Boolean(activePrinter && activePrinter.online),
          selectedPrinterName: config.selectedPrinterName,
          paperWidth: config.paperWidth,
          activePrinter,
        });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    if (urlPath === '/disconnect' && req.method === 'POST') {
      config.manuallyDisconnected = true;
      saveConfig();
      sendJson(res, 200, { ok: true, connected: false, manuallyDisconnected: true });
      return;
    }

    if (urlPath === '/test-print' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const paperWidth = body.paperWidth === '58mm' || body.paperWidth === '80mm' ? body.paperWidth : config.paperWidth || '80mm';
        const width = paperWidth === '58mm' ? 32 : 48;
        const rule = '='.repeat(width);
        const testText = [
          rule,
          '        MEALS ON WHEELS         '.slice(0, width),
          '    MOW OS THERMAL TEST PRINT   '.slice(0, width),
          rule,
          `Time: ${new Date().toLocaleString('en-IN')}`,
          `Paper Width: ${paperWidth} ESC/POS`,
          `Printer: ${body.printerName || config.selectedPrinterName || 'Default'}`,
          'Status: Printer Connected',
          rule,
        ].join('\n');

        const outcome = await processSinglePrintJob({
          id: `test_${Date.now()}`,
          idempotencyKey: '',
          jobType: 'test',
          isDuplicate: true,
          paperWidth,
          printerName: body.printerName || config.selectedPrinterName,
          text: testText,
        });

        if (!outcome.ok) {
          sendJson(res, 502, { ok: false, error: outcome.error });
          return;
        }
        sendJson(res, 200, outcome);
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.message });
      }
      return;
    }

    if (urlPath === '/print' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (!body.text && !body.templateData) {
          sendJson(res, 400, { error: 'text or templateData required' });
          return;
        }
        const outcome = await processSinglePrintJob({
          id: body.id,
          idempotencyKey: body.idempotencyKey,
          jobType: body.jobType || 'kot',
          isDuplicate: Boolean(body.isDuplicate),
          paperWidth: body.paperWidth,
          printerName: body.printerName,
          text: body.text,
          templateData: body.templateData,
        });
        if (!outcome.ok) {
          sendJson(res, 502, outcome);
          return;
        }
        sendJson(res, 200, outcome);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    if (urlPath === '/queue' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, jobs: queueState.jobs.slice(-50).reverse() });
      return;
    }

    if (urlPath === '/queue/retry' && req.method === 'POST') {
      const pending = queueState.jobs.filter((j) => j.status === 'failed' || j.status === 'pending');
      const results = [];
      for (const job of pending) {
        const out = await processSinglePrintJob(job);
        results.push({ id: job.id, ok: out.ok, error: out.error });
      }
      sendJson(res, 200, { ok: true, retried: results.length, results });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  return {
    server,
    getConfig: () => config,
    getQueueState: () => queueState,
    isOriginAllowed,
    inferPrinterWidth,
    formatKotPlainText,
    formatReceiptPlainText,
  };
}

function listenOnAvailablePort(server, ports = DEFAULT_PORTS) {
  return new Promise((resolve, reject) => {
    const candidates = process.env.BRIDGE_PORT ? [Number(process.env.BRIDGE_PORT), ...ports] : ports;
    let idx = 0;

    function tryNext() {
      if (idx >= candidates.length) {
        reject(new Error('No available port found for MOW OS Printer Bridge'));
        return;
      }
      const port = candidates[idx++];
      const onError = (err) => {
        if (err.code === 'EADDRINUSE') {
          tryNext();
        } else {
          reject(err);
        }
      };
      server.once('error', onError);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError);
        resolve(port);
      });
    }
    tryNext();
  });
}

if (require.main === module) {
  const { server, getConfig } = createBridgeApp();
  listenOnAvailablePort(server)
    .then((port) => {
      const cfg = getConfig();
      cfg.port = port;
      fs.writeFileSync(path.join(__dirname, 'data', 'bridge-config.json'), JSON.stringify(cfg, null, 2));
      console.log('====================================================');
      console.log('  MEALS ON WHEELS — MOW OS Printer Bridge v2.0');
      console.log(`  Listening locally ONLY at http://127.0.0.1:${port}`);
      console.log(`  Local Pairing PIN: ${cfg.pairingCode}`);
      console.log('  Bound to loopback 127.0.0.1 (No public internet access)');
      console.log('====================================================');
    })
    .catch((err) => {
      console.error('Failed to start MOW OS Printer Bridge:', err);
      process.exit(1);
    });
}

module.exports = {
  createBridgeApp,
  listenOnAvailablePort,
  inferPrinterWidth,
  isThermalPrinter,
};
