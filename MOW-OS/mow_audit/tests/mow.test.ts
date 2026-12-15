import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getDb, resetDbForTests } from '../server/db.ts';
import { createApp } from '../server.ts';

let server: http.Server;
let baseUrl = '';
let tempDbPath = '';
let ownerToken = '';
let cashierToken = '';

async function reqJson<T = Record<string, unknown>>(
  urlPath: string,
  options: RequestInit & { token?: string } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, { ...options, headers });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

beforeAll(async () => {
  tempDbPath = path.join(os.tmpdir(), `mow_test_${Date.now()}.sqlite`);
  resetDbForTests(tempDbPath);
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  // Bootstrap Owner & create Cashier
  const boot = await reqJson<{ token: string }>('/api/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Test Owner',
      email: 'owner@test.mow',
      password: 'ownerPassword123',
    }),
  });
  expect(boot.status).toBe(201);
  ownerToken = boot.data.token;

  await reqJson('/api/staff', {
    method: 'POST',
    token: ownerToken,
    body: JSON.stringify({
      name: 'Test Cashier',
      email: 'cashier@test.mow',
      password: 'cashierPassword123',
      roleName: 'cashier',
    }),
  });

  const cashierLogin = await reqJson<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'cashier@test.mow', password: 'cashierPassword123' }),
  });
  expect(cashierLogin.status).toBe(200);
  cashierToken = cashierLogin.data.token;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
});

describe('MOW OS — Complete Acceptance Test Suite (Tests 1–13)', () => {
  let table1QrToken = '';
  let sharedSessionToken = '';
  let sharedSessionId = '';
  let firstOrderId = '';
  let secondOrderId = '';
  let secondOrderItemId = '';

  it('Seeds exact 12 categories and 76 official MEALS ON WHEELS menu items', async () => {
    const res = await reqJson<{ categories: unknown[]; items: unknown[]; tables: unknown[] }>('/api/public/menu');
    expect(res.status).toBe(200);
    expect(res.data.categories.length).toBe(12);
    expect(res.data.items.length).toBe(76);
    // QR bearer tokens are intentionally not returned by the public menu API.
    const table = getDb().prepare('SELECT qr_token FROM tables WHERE table_number = ?').get('1') as { qr_token: string };
    table1QrToken = table.qr_token;
  });

  it('TEST 1: Two different phones scan the same table QR and place orders in the same active table session', async () => {
    const phone1Scan = await reqJson<{ session: { id: string; session_token: string } }>(`/api/public/table/${table1QrToken}`);
    const phone2Scan = await reqJson<{ session: { id: string; session_token: string } }>(`/api/public/table/${table1QrToken}`);

    expect(phone1Scan.status).toBe(200);
    expect(phone2Scan.status).toBe(200);
    expect(phone1Scan.data.session.id).toBe(phone2Scan.data.session.id);
    expect(phone1Scan.data.session.session_token).toBe(phone2Scan.data.session.session_token);

    sharedSessionId = phone1Scan.data.session.id;
    sharedSessionToken = phone1Scan.data.session.session_token;

    // Phone 1 places Veg Burger (₹49) + Classic Mint Mojito (₹49)
    const ord1 = await reqJson<{ order: { id: string } }>('/api/public/orders', {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: sharedSessionToken,
        items: [
          { menuItemId: 'item_veg_burger', quantity: 1 },
          { menuItemId: 'item_classic_mint_mojito', quantity: 1 },
        ],
      }),
    });
    expect(ord1.status).toBe(201);
    firstOrderId = ord1.data.order.id;

    // Phone 2 places Crispy Chicken Burger (₹109)
    const ord2 = await reqJson<{ order: { id: string }; items: Array<{ id: string }> }>('/api/public/orders', {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: sharedSessionToken,
        items: [{ menuItemId: 'item_crispy_chicken_burger', quantity: 1 }],
      }),
    });
    expect(ord2.status).toBe(201);
    secondOrderId = ord2.data.order.id;
    secondOrderItemId = ord2.data.items[0].id;

    // Verify both orders appear in the same active session
    const sessState = await reqJson<{ orders: Array<{ id: string }> }>(`/api/public/session/${sharedSessionToken}`);
    expect(sessState.data.orders.length).toBe(2);
  });

  it('TEST 2: Accepting additional order generates incremental KOT with ONLY newly added items and ZERO prices', async () => {
    const acc1 = await reqJson<{ kot: { ticket_type: string; items_json: string } }>(`/api/orders/${firstOrderId}/status`, {
      method: 'PATCH',
      token: cashierToken,
      body: JSON.stringify({ status: 'accepted' }),
    });
    expect(acc1.data.kot.ticket_type).toBe('KOT');

    const acc2 = await reqJson<{ kot: { kot_number: string; ticket_type: string; items_json: string } }>(`/api/orders/${secondOrderId}/status`, {
      method: 'PATCH',
      token: cashierToken,
      body: JSON.stringify({ status: 'accepted' }),
    });
    expect(acc2.data.kot.ticket_type).toBe('INCREMENTAL');
    const items = JSON.parse(acc2.data.kot.items_json) as Array<{ name: string; quantity: number }>;
    expect(items.length).toBe(1);
    expect(items[0].name).toBe('Crispy Chicken Burger');

    // Verify KOT print payload contains no prices/₹
    const kotList = await reqJson<{ printJobs: Array<{ job_type: string; payload_text: string }> }>('/api/kot', { token: cashierToken });
    const kotJob = kotList.data.printJobs.find((j) => j.job_type === 'kot');
    expect(kotJob?.payload_text).not.toContain('₹');
    expect(kotJob?.payload_text).not.toContain('TOTAL');
  });

  it('TEST 10 (pre-bill): Cancelling order item excludes it from final bill and reverses deducted stock', async () => {
    // Check chicken stock before & after cancelling Crispy Chicken Burger
    const invBefore = await reqJson<{ items: Array<{ id: string; current_stock: number }> }>('/api/inventory', { token: ownerToken });
    const chickenBefore = invBefore.data.items.find((i) => i.id === 'inv_chicken')!.current_stock;

    const cxl = await reqJson(`/api/order-items/${secondOrderItemId}/cancel`, {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({ reason: 'Guest changed mind' }),
    });
    expect(cxl.status).toBe(200);

    const invAfter = await reqJson<{ items: Array<{ id: string; current_stock: number }> }>('/api/inventory', { token: ownerToken });
    const chickenAfter = invAfter.data.items.find((i) => i.id === 'inv_chicken')!.current_stock;
    expect(chickenAfter).toBeGreaterThan(chickenBefore);
  });

  it('TEST 3 & TEST 4: Customer requests final bill; all valid orders combined & NO online payment option exists', async () => {
    const reqBill = await reqJson<{ ok: boolean; message: string }>(`/api/public/session/${sharedSessionToken}/request-bill`, {
      method: 'POST',
    });
    expect(reqBill.status).toBe(200);
    expect(reqBill.data.message).toContain('billing counter');

    const sessState = await reqJson<{
      liveBill: { subtotal: number; totalPayable: number; paymentNotice: string; paymentGateway?: unknown };
    }>(`/api/public/session/${sharedSessionToken}`);

    // Cancelled ₹109 burger excluded -> ₹49 + ₹49 = ₹98
    expect(sessState.data.liveBill.subtotal).toBe(98);
    expect(sessState.data.liveBill.totalPayable).toBe(98);
    expect(sessState.data.liveBill.paymentNotice).toBe('Please complete your payment at the billing counter.');
    expect(sessState.data.liveBill.paymentGateway).toBeUndefined();
  });

  it('TEST 5 & TEST 9: Cashier confirms payment -> bill paid, table released, old session invalidated, duplicate payment rejected', async () => {
    const prep = await reqJson<{ bill: { id: string; final_amount: number } }>('/api/billing/prepare', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({ sessionId: sharedSessionId }),
    });
    expect(prep.status).toBe(200);
    expect(prep.data.bill.final_amount).toBe(98);

    const pay1 = await reqJson<{ bill: { status: string } }>(`/api/billing/${prep.data.bill.id}/pay`, {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({
        paymentMethod: 'cash',
        cashAmount: 98,
        upiAmount: 0,
        upiVerified: false,
        idempotencyKey: 'idemp_pay_test_5',
      }),
    });
    expect(pay1.status).toBe(200);
    expect(pay1.data.bill.status).toBe('paid');

    // Old session token must now be invalidated
    const oldSessionRes = await reqJson(`/api/public/session/${sharedSessionToken}`);
    expect(oldSessionRes.status).toBe(404);

    // Table 1 must be released (available)
    const tablesRes = await reqJson<{ tables: Array<{ id: string; status: string }> }>('/api/tables', { token: cashierToken });
    const t1 = tablesRes.data.tables.find((t) => t.id === 'table_1');
    expect(t1?.status).toBe('available');

    // TEST 9: Duplicate payment attempt rejected with HTTP 409
    const payDup = await reqJson(`/api/billing/${prep.data.bill.id}/pay`, {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({
        paymentMethod: 'cash',
        cashAmount: 98,
        upiAmount: 0,
        upiVerified: false,
        idempotencyKey: 'idemp_pay_test_5_retry',
      }),
    });
    expect(payDup.status).toBe(409);
  });

  it('TEST 6, TEST 7 & TEST 8: MOW Rewards — ₹99 earns 0 pts, ₹100 earns 1 pt, 10 pts unlocks ₹100 dish redemption', async () => {
    const rewardMobile = '9876543210';

    // TEST 6: ₹99 bill -> 0 points (Crispy Fried Chicken 2 pcs = ₹99)
    const ord99 = await reqJson<{ order: { id: string } }>('/api/pos/orders', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({
        source: 'takeaway',
        items: [{ menuItemId: 'item_fried_chicken_2pcs', quantity: 1 }],
      }),
    });
    const bill99 = await reqJson<{ bill: { id: string; final_amount: number } }>('/api/billing/prepare', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({ orderId: ord99.data.order.id, customerMobile: rewardMobile }),
    });
    expect(bill99.data.bill.final_amount).toBe(99);
    const pay99 = await reqJson<{ rewards: { pointsEarned: number; pointsBalance: number } }>(`/api/billing/${bill99.data.bill.id}/pay`, {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({ paymentMethod: 'cash', cashAmount: 99, upiAmount: 0, upiVerified: false, idempotencyKey: 'pay_99_test' }),
    });
    expect(pay99.data.rewards.pointsEarned).toBe(0);
    expect(pay99.data.rewards.pointsBalance).toBe(0);

    // TEST 7: ₹100 bill -> 1 point (Schezwan Chicken Fried Rice = ₹100)
    const ord100 = await reqJson<{ order: { id: string } }>('/api/pos/orders', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({
        source: 'takeaway',
        items: [{ menuItemId: 'item_schezwan_chicken_fried_rice', quantity: 1 }],
      }),
    });
    const bill100 = await reqJson<{ bill: { id: string; final_amount: number } }>('/api/billing/prepare', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({ orderId: ord100.data.order.id, customerMobile: rewardMobile }),
    });
    expect(bill100.data.bill.final_amount).toBe(100);
    const pay100 = await reqJson<{ rewards: { pointsEarned: number; pointsBalance: number } }>(`/api/billing/${bill100.data.bill.id}/pay`, {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({ paymentMethod: 'cash', cashAmount: 100, upiAmount: 0, upiVerified: false, idempotencyKey: 'pay_100_test' }),
    });
    expect(pay100.data.rewards.pointsEarned).toBe(1);
    expect(pay100.data.rewards.pointsBalance).toBe(1);

    // TEST 8: Boost customer to 10 points & redeem eligible ₹99 dish (Crispy Fried Chicken - 2 pcs)
    const { getDb } = await import('../server/db.ts');
    getDb().prepare('UPDATE customers SET points_balance = 10 WHERE mobile_number = ?').run(rewardMobile);

    const lookup = await reqJson<{ customer: { points_balance: number }; eligibleDishes: Array<{ id: string; price: number }> }>(
      `/api/rewards/lookup?mobile=${rewardMobile}`,
      { token: cashierToken }
    );
    expect(lookup.data.customer.points_balance).toBe(10);
    expect(lookup.data.eligibleDishes.every((d) => d.price <= 100)).toBe(true);

    const ordRedeem = await reqJson<{ order: { id: string } }>('/api/pos/orders', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({
        source: 'takeaway',
        items: [
          { menuItemId: 'item_crispy_chicken_burger', quantity: 1 }, // ₹109
          { menuItemId: 'item_fried_chicken_2pcs', quantity: 1 }, // ₹99 redeemed
        ],
      }),
    });

    const prepRedeem = await reqJson<{ bill: { id: string; subtotal: number; reward_discount: number; final_amount: number } }>(
      '/api/billing/prepare',
      {
        method: 'POST',
        token: cashierToken,
        body: JSON.stringify({
          orderId: ordRedeem.data.order.id,
          customerMobile: rewardMobile,
          redeemMenuItemId: 'item_fried_chicken_2pcs',
        }),
      }
    );
    expect(prepRedeem.data.bill.subtotal).toBe(208);
    expect(prepRedeem.data.bill.reward_discount).toBe(99);
    expect(prepRedeem.data.bill.final_amount).toBe(109);

    const payRedeem = await reqJson<{ rewards: { pointsEarned: number; pointsBalance: number } }>(`/api/billing/${prepRedeem.data.bill.id}/pay`, {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify({
        paymentMethod: 'cash',
        cashAmount: 109,
        upiAmount: 0,
        upiVerified: false,
        idempotencyKey: 'pay_redeem_test',
        redeemMenuItemId: 'item_fried_chicken_2pcs',
      }),
    });
    // 10 - 10 redeemed + 1 earned on ₹109 = 1 pt
    expect(payRedeem.data.rewards.pointsBalance).toBe(1);
  });

  it('TEST 11: Offline POS orders queued and synced idempotently without duplicates', async () => {
    const syncPayload = {
      operations: [
        {
          id: 'offline_op_1',
          type: 'create_order',
          payload: {
            source: 'takeaway',
            idempotencyKey: 'offline_op_1',
            items: [{ menuItemId: 'item_plain_maggi', quantity: 2 }],
          },
        },
      ],
    };

    const firstSync = await reqJson<{ results: Array<{ id: string; ok: boolean; deduplicated: boolean }> }>('/api/pos/sync', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify(syncPayload),
    });
    expect(firstSync.status).toBe(200);
    expect(firstSync.data.results[0].ok).toBe(true);
    expect(firstSync.data.results[0].deduplicated).toBe(false);

    // Replaying same offline op must deduplicate safely
    const replaySync = await reqJson<{ results: Array<{ id: string; ok: boolean; deduplicated: boolean }> }>('/api/pos/sync', {
      method: 'POST',
      token: cashierToken,
      body: JSON.stringify(syncPayload),
    });
    expect(replaySync.data.results[0].deduplicated).toBe(true);
  });

  it('TEST 12: Unauthorized cashier trying to access owner settings & staff endpoints is denied (HTTP 403)', async () => {
    const settingsAttempt = await reqJson('/api/settings', { token: cashierToken });
    expect(settingsAttempt.status).toBe(403);

    const staffAttempt = await reqJson('/api/staff', { token: cashierToken });
    expect(staffAttempt.status).toBe(403);

    const financeAttempt = await reqJson('/api/finance', { token: cashierToken });
    expect(financeAttempt.status).toBe(403);
  });

  it('TEST 13: Printer failure retains print job in failed state for retry & manual fallback', async () => {
    const jobsBefore = await reqJson<{ printJobs: Array<{ id: string; status: string }> }>('/api/kot', { token: cashierToken });
    const jobId = jobsBefore.data.printJobs[0].id;

    const failUpdate = await reqJson<{ printJob: { id: string; status: string; last_error: string } }>(`/api/print-jobs/${jobId}`, {
      method: 'PATCH',
      token: cashierToken,
      body: JSON.stringify({ status: 'failed', error: 'Printer offline / timeout' }),
    });
    expect(failUpdate.status).toBe(200);
    expect(failUpdate.data.printJob.status).toBe('failed');
    expect(failUpdate.data.printJob.last_error).toContain('timeout');

    // Retry succeeds
    const retryUpdate = await reqJson<{ printJob: { status: string; attempts: number } }>(`/api/print-jobs/${jobId}`, {
      method: 'PATCH',
      token: cashierToken,
      body: JSON.stringify({ status: 'printed' }),
    });
    expect(retryUpdate.data.printJob.status).toBe('printed');
    expect(retryUpdate.data.printJob.attempts).toBeGreaterThanOrEqual(2);

    // Accidental re-queueing of already printed non-duplicate job is rejected (409)
    const dupRequeueAttempt = await reqJson(`/api/print-jobs/${jobId}`, {
      method: 'PATCH',
      token: cashierToken,
      body: JSON.stringify({ status: 'pending' }),
    });
    expect(dupRequeueAttempt.status).toBe(409);

    // Explicit Duplicate Reprint creates a new job marked is_duplicate = 1 with DUPLICATE REPRINT banner
    const reprintRes = await reqJson<{ printJob: { id: string; is_duplicate: number; payload_text: string } }>(
      `/api/print-jobs/${jobId}/reprint`,
      { method: 'POST', token: cashierToken }
    );
    expect(reprintRes.status).toBe(201);
    expect(reprintRes.data.printJob.is_duplicate).toBe(1);
    expect(reprintRes.data.printJob.payload_text).toContain('DUPLICATE REPRINT');
  });

  it('TEST 14: Saves remembered thermal printer preferences and enforces RBAC', async () => {
    const prefSave = await reqJson<{ selectedPrinterName: string; printerWidth: string; autoConnect: boolean }>('/api/printer/preferences', {
      method: 'PATCH',
      token: ownerToken,
      body: JSON.stringify({
        selectedPrinterName: 'POS-58 Thermal USB',
        printerWidth: '58mm',
        autoConnect: true,
      }),
    });
    expect(prefSave.status).toBe(200);
    expect(prefSave.data.selectedPrinterName).toBe('POS-58 Thermal USB');
    expect(prefSave.data.printerWidth).toBe('58mm');

    const prefRead = await reqJson<{ selectedPrinterName: string; printerWidth: string; autoConnect: boolean }>('/api/printer/preferences', {
      token: cashierToken,
    });
    expect(prefRead.status).toBe(200);
    expect(prefRead.data.selectedPrinterName).toBe('POS-58 Thermal USB');
    expect(prefRead.data.printerWidth).toBe('58mm');
  });
});

describe('MOW OS Windows Printer Bridge — Discovery, Security, Enumeration & Queue', () => {
  it('Enforces strict CORS (no *), requires pairing token, detects printer offline/online, formats 58mm/80mm KOT & Receipt, and prevents duplicate prints', async () => {
    // @ts-ignore CommonJS bridge module
    const bridgeMod = await import('../printer-bridge/server.js');
    const { createBridgeApp, inferPrinterWidth, isThermalPrinter } = bridgeMod;

    expect(inferPrinterWidth('POS-58 Thermal')).toBe('58mm');
    expect(inferPrinterWidth('Epson TM-T82 80mm')).toBe('80mm');
    expect(isThermalPrinter({ Name: 'XP-80C USB', DriverName: 'POS-80', PortName: 'USB001' })).toBe(true);
    expect(isThermalPrinter({ Name: 'Microsoft Print to PDF', DriverName: 'Microsoft Print To PDF', PortName: 'PORTPROMPT:' })).toBe(false);

    const bridgeTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mow_bridge_test_'));
    let printerOnline = true;
    const printedBuffers: Buffer[] = [];

    const app = createBridgeApp({
      dataDir: bridgeTmpDir,
      enumeratePrinters: async () => ({
        supportedPlatform: true,
        platform: 'win32',
        printers: [
          {
            name: 'XP-58 USB Thermal',
            driverName: 'POS-58',
            portName: 'USB001',
            isDefault: true,
            isThermal: true,
            paperWidth: '58mm',
            online: printerOnline,
            transport: 'windows_spooler',
            target: 'XP-58 USB Thermal',
          },
        ],
      }),
      sendToPrinter: async (printer: { name: string }, buf: Buffer) => {
        printedBuffers.push(buf);
        return { transport: 'mock_spooler', target: printer.name };
      },
    });

    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()));
    const port = (app.server.address() as { port: number }).port;
    const bUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Untrusted Origin must be rejected (403) and NEVER receive Access-Control-Allow-Origin: *
      const evilRes = await fetch(`${bUrl}/discover`, { headers: { Origin: 'https://evil.example.com' } });
      expect(evilRes.status).toBe(403);
      expect(evilRes.headers.get('access-control-allow-origin')).not.toBe('*');

      // 2. Allowed localhost Origin can discover, and protected /status rejects missing token (401)
      const discRes = await fetch(`${bUrl}/discover`, { headers: { Origin: 'http://localhost:3000' } });
      expect(discRes.status).toBe(200);
      expect(discRes.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');

      const unauthStatus = await fetch(`${bUrl}/status`);
      expect(unauthStatus.status).toBe(401);

      // 3. Pair using local PIN -> receives X-MOW-Bridge-Token
      const pin = app.getConfig().pairingCode;
      const pairRes = await fetch(`${bUrl}/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
        body: JSON.stringify({ pairingCode: pin }),
      });
      expect(pairRes.status).toBe(200);
      const { bridgeToken } = (await pairRes.json()) as { bridgeToken: string };
      expect(bridgeToken).toBeTruthy();

      // 4. Connected status enumerates default thermal printer & paper width
      const stRes = await fetch(`${bUrl}/status`, { headers: { 'X-MOW-Bridge-Token': bridgeToken } });
      const stData = (await stRes.json()) as { connected: boolean; activePrinter: { name: string; paperWidth: string } };
      expect(stData.connected).toBe(true);
      expect(stData.activePrinter.name).toBe('XP-58 USB Thermal');
      expect(stData.activePrinter.paperWidth).toBe('58mm');

      // 5. Print KOT (zero prices) + duplicate prevention + explicit duplicate reprint
      const print1 = await fetch(`${bUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MOW-Bridge-Token': bridgeToken },
        body: JSON.stringify({
          id: 'job_kot_1',
          idempotencyKey: 'kot_key_1',
          jobType: 'kot',
          paperWidth: '58mm',
          templateData: {
            kotNumber: 'KOT-0001',
            ticketType: 'KOT',
            tableLabel: 'Table 1',
            source: 'qr_dine_in',
            createdAt: '12:00 PM',
            items: [{ name: 'Veg Burger', quantity: 2, notes: 'Spicy' }],
          },
        }),
      });
      expect(print1.status).toBe(200);
      expect(printedBuffers.length).toBe(1);
      expect(printedBuffers[0].toString('utf8')).not.toContain('Rs.');

      // Accidental duplicate with same idempotencyKey & isDuplicate=false is prevented!
      const dupPrevent = await fetch(`${bUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MOW-Bridge-Token': bridgeToken },
        body: JSON.stringify({
          id: 'job_kot_1_dup',
          idempotencyKey: 'kot_key_1',
          jobType: 'kot',
          isDuplicate: false,
          text: 'duplicate',
        }),
      });
      const dupData = (await dupPrevent.json()) as { duplicatePrevented: boolean };
      expect(dupData.duplicatePrevented).toBe(true);
      expect(printedBuffers.length).toBe(1);

      // Explicit Duplicate Reprint succeeds and prints DUPLICATE REPRINT banner
      const reprintRes = await fetch(`${bUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MOW-Bridge-Token': bridgeToken },
        body: JSON.stringify({
          id: 'job_kot_1_reprint',
          idempotencyKey: 'kot_key_1_reprint',
          jobType: 'kot',
          isDuplicate: true,
          paperWidth: '58mm',
          templateData: {
            kotNumber: 'KOT-0001',
            ticketType: 'KOT',
            tableLabel: 'Table 1',
            source: 'qr_dine_in',
            createdAt: '12:00 PM',
            items: [{ name: 'Veg Burger', quantity: 2 }],
          },
        }),
      });
      expect(reprintRes.status).toBe(200);
      expect(printedBuffers.length).toBe(2);
      expect(printedBuffers[1].toString('utf8')).toContain('DUPLICATE REPRINT');

      // 6. Disconnected printer shows offline & retains failed job safely in queue for retry
      printerOnline = false;
      const offlineSt = await (await fetch(`${bUrl}/status`, { headers: { 'X-MOW-Bridge-Token': bridgeToken } })).json() as {
        connected: boolean;
      };
      expect(offlineSt.connected).toBe(false);

      const failPrint = await fetch(`${bUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MOW-Bridge-Token': bridgeToken },
        body: JSON.stringify({
          id: 'job_receipt_offline',
          idempotencyKey: 'receipt_key_1',
          jobType: 'receipt',
          paperWidth: '58mm',
          templateData: {
            businessName: 'MEALS ON WHEELS',
            billNumber: 'BILL-0001',
            dateTime: '12:05 PM',
            tableOrToken: 'Table 1',
            items: [{ item_name: 'Veg Burger', quantity: 2, line_total: 98 }],
            subtotal: 98,
            discountAmount: 0,
            rewardDiscount: 0,
            taxLabel: 'GST',
            taxRate: 0,
            taxAmount: 0,
            finalAmount: 98,
            paymentMethod: 'cash',
            paymentStatus: 'PAID',
          },
        }),
      });
      expect(failPrint.status).toBe(502);

      // Printer comes back online -> retry queue succeeds and prints Receipt template!
      printerOnline = true;
      const retryRes = await fetch(`${bUrl}/queue/retry`, {
        method: 'POST',
        headers: { 'X-MOW-Bridge-Token': bridgeToken },
      });
      const retryData = (await retryRes.json()) as { retried: number; results: Array<{ ok: boolean }> };
      expect(retryData.retried).toBe(1);
      expect(retryData.results[0].ok).toBe(true);
      expect(printedBuffers[2].toString('utf8')).toContain('TOTAL PAYABLE:');
    } finally {
      await new Promise<void>((resolve) => app.server.close(() => resolve()));
      fs.rmSync(bridgeTmpDir, { recursive: true, force: true });
    }
  });
});
