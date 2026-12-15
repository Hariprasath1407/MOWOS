import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { getDb } from '../db.ts';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  requireAuth,
  requirePermission,
  requireRole,
  recordAuditLog,
  type AuthedRequest,
} from '../auth.ts';
import {
  createOrderServerSide,
  transitionOrderStatus,
  cancelOrderItem,
  formatKotText,
} from '../services/orderService.ts';
import { generateOrUpdateBill, confirmBillPayment, maskMobileNumber } from '../services/billingService.ts';
import { broadcastEvent } from '../realtime.ts';

export const adminRoutes = Router();

// --- AUTH & BOOTSTRAP ---

adminRoutes.get('/auth/status', (_req, res) => {
  const db = getDb();
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM staff').get() as { cnt: number };
  res.json({
    needsBootstrap: cnt.cnt === 0 && !process.env.MOW_ADMIN_PASSWORD,
    hasEnvAdmin: Boolean(process.env.MOW_ADMIN_PASSWORD),
    staffCount: cnt.cnt,
    mode: 'sqlite',
  });
});

// One-time Owner account bootstrap (locks itself once any staff exists)
adminRoutes.post('/auth/bootstrap', (req, res) => {
  if (process.env.NODE_ENV === 'production' || process.env.MOW_ADMIN_PASSWORD) {
    res.status(403).json({ error: 'Self-service bootstrap is disabled. Use the configured owner credentials.' });
    return;
  }
  const db = getDb();
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM staff').get() as { cnt: number };
  if (cnt.cnt > 0) {
    res.status(403).json({ error: 'Bootstrap is already completed. Please sign in.' });
    return;
  }

  const { name, email, password, phone } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    phone?: string;
  };
  if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
    res.status(400).json({ error: 'Name, valid email, and password (min 6 chars) are required' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const staffId = `staff_${crypto.randomUUID()}`;
  const cleanEmail = email.trim().toLowerCase();

  db.prepare(`
    INSERT INTO staff (id, branch_id, role_id, name, email, phone, password_hash, password_salt)
    VALUES (?, 'branch_mow_main', 'role_owner', ?, ?, ?, ?, ?)
  `).run(staffId, name.trim(), cleanEmail, phone || '', hash, salt);

  const token = signSessionToken({ staffId, roleName: 'owner', branchId: 'branch_mow_main' });
  const perms = JSON.parse(
    (db.prepare("SELECT permissions_json FROM roles WHERE id = 'role_owner'").get() as { permissions_json: string }).permissions_json
  );

  recordAuditLog('branch_mow_main', { id: staffId, name: name.trim(), email: cleanEmail, branchId: 'branch_mow_main', roleName: 'owner', permissions: perms }, 'OWNER_BOOTSTRAP', 'staff', staffId);

  res.status(201).json({
    token,
    staff: { id: staffId, name: name.trim(), email: cleanEmail, branchId: 'branch_mow_main', roleName: 'owner', permissions: perms },
  });
});

adminRoutes.post('/auth/login', (req, res) => {
  const db = getDb();
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();
  let row = db.prepare(`
    SELECT s.*, r.name AS role_name, r.permissions_json
    FROM staff s
    JOIN roles r ON r.id = s.role_id
    WHERE lower(s.email) = ?
  `).get(cleanEmail) as {
    id: string;
    branch_id: string;
    name: string;
    email: string;
    password_hash: string;
    password_salt: string;
    is_active: number;
    role_name: 'owner' | 'manager' | 'cashier';
    permissions_json: string;
  } | undefined;

  // Auto-provision initial Owner from MOW_ADMIN_PASSWORD secret on first login when staff table is empty
  if (!row && cleanEmail === 'owner@mealsonwheels.in' && process.env.MOW_ADMIN_PASSWORD) {
    const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM staff').get() as { cnt: number };
    const envHash = crypto.createHash('sha256').update(process.env.MOW_ADMIN_PASSWORD).digest();
    const inputHash = crypto.createHash('sha256').update(password).digest();
    if (cnt.cnt === 0 && crypto.timingSafeEqual(envHash, inputHash)) {
      const { hash, salt } = hashPassword(password);
      const staffId = `staff_${crypto.randomUUID()}`;
      db.prepare(`
        INSERT INTO staff (id, branch_id, role_id, name, email, phone, password_hash, password_salt)
        VALUES (?, 'branch_mow_main', 'role_owner', 'MOW Owner', ?, '', ?, ?)
      `).run(staffId, cleanEmail, hash, salt);
      row = db.prepare(`
        SELECT s.*, r.name AS role_name, r.permissions_json
        FROM staff s
        JOIN roles r ON r.id = s.role_id
        WHERE s.id = ?
      `).get(staffId) as typeof row;
    }
  }

  if (!row || !verifyPassword(password, row.password_hash, row.password_salt)) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({ error: 'Account is disabled. Contact the owner.' });
    return;
  }

  const settings = db.prepare('SELECT session_timeout_minutes FROM business_settings WHERE branch_id = ?').get(row.branch_id) as { session_timeout_minutes: number } | undefined;
  const ttl = Math.max(30, settings?.session_timeout_minutes || 480);

  db.prepare("UPDATE staff SET last_login_at = datetime('now') WHERE id = ?").run(row.id);
  const token = signSessionToken({ staffId: row.id, roleName: row.role_name, branchId: row.branch_id }, ttl);
  const permissions = JSON.parse(row.permissions_json || '[]');

  recordAuditLog(row.branch_id, { id: row.id, name: row.name, email: row.email, branchId: row.branch_id, roleName: row.role_name, permissions }, 'STAFF_LOGIN', 'staff', row.id);

  res.json({
    token,
    staff: { id: row.id, name: row.name, email: row.email, branchId: row.branch_id, roleName: row.role_name, permissions },
  });
});

adminRoutes.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ staff: req.staff });
});

adminRoutes.post('/auth/unlock', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const { password } = req.body as { password?: string };
  if (!password) {
    res.status(400).json({ error: 'Password required to unlock' });
    return;
  }
  const row = db.prepare('SELECT password_hash, password_salt FROM staff WHERE id = ?').get(req.staff!.id) as { password_hash: string; password_salt: string };
  if (!row || !verifyPassword(password, row.password_hash, row.password_salt)) {
    res.status(401).json({ error: 'Incorrect password' });
    return;
  }
  res.json({ unlocked: true });
});

// --- POS & ORDERS ---

adminRoutes.get('/pos/bootstrap', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const branchId = req.staff!.branchId;
  const categories = db.prepare('SELECT * FROM menu_categories WHERE branch_id = ? ORDER BY sort_order ASC').all(branchId);
  const items = db.prepare('SELECT * FROM menu_items WHERE branch_id = ? ORDER BY sort_order ASC').all(branchId);
  const tables = db.prepare('SELECT * FROM tables WHERE branch_id = ? ORDER BY CAST(table_number AS INTEGER) ASC, table_number ASC').all(branchId);
  const activeSessions = db.prepare("SELECT * FROM table_sessions WHERE branch_id = ? AND status = 'active'").all(branchId);
  const settings = db.prepare('SELECT * FROM business_settings WHERE branch_id = ?').get(branchId);
  const business = db.prepare('SELECT * FROM businesses LIMIT 1').get();
  const notifications = db.prepare('SELECT * FROM notifications WHERE branch_id = ? AND is_read = 0 ORDER BY created_at DESC LIMIT 20').all(branchId);

  res.json({ categories, items, tables, activeSessions, settings, business, notifications });
});

adminRoutes.post('/pos/orders', requireAuth, requirePermission('pos'), (req: AuthedRequest, res) => {
  try {
    const { source, tableId, externalOrderId, deliveryCommission, deliveryPackaging, notes, items, idempotencyKey, autoAccept } = req.body;
    const result = createOrderServerSide({
      branchId: req.staff!.branchId,
      source,
      tableId,
      externalOrderId,
      deliveryCommission,
      deliveryPackaging,
      notes,
      items,
      staff: req.staff,
      idempotencyKey,
      autoAccept: autoAccept !== false,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Offline sync queue endpoint
adminRoutes.post('/pos/sync', requireAuth, requirePermission('pos'), (req: AuthedRequest, res) => {
  const { operations } = req.body as {
    operations: Array<{
      id: string;
      type: 'create_order';
      payload: Record<string, unknown>;
    }>;
  };
  if (!Array.isArray(operations)) {
    res.status(400).json({ error: 'operations array required' });
    return;
  }

  const results: Array<{ id: string; ok: boolean; deduplicated?: boolean; error?: string }> = [];
  for (const op of operations) {
    try {
      if (op.type === 'create_order') {
        const p = op.payload as {
          source: 'pos_dine_in' | 'takeaway' | 'swiggy' | 'zomato';
          tableId?: string;
          externalOrderId?: string;
          notes?: string;
          items: Array<{ menuItemId: string; quantity: number; cookingNotes?: string }>;
          idempotencyKey: string;
        };
        const out = createOrderServerSide({
          branchId: req.staff!.branchId,
          source: p.source,
          tableId: p.tableId,
          externalOrderId: p.externalOrderId,
          notes: p.notes,
          items: p.items,
          staff: req.staff,
          idempotencyKey: p.idempotencyKey || op.id,
          autoAccept: true,
        });
        results.push({ id: op.id, ok: true, deduplicated: Boolean(out.deduplicated) });
      }
    } catch (err) {
      results.push({ id: op.id, ok: false, error: (err as Error).message });
    }
  }
  res.json({ results });
});

adminRoutes.get('/orders', requireAuth, requirePermission('orders'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { status, search } = req.query as { status?: string; search?: string };
  let sql = `
    SELECT o.*, t.label AS table_label, s.name AS created_by_name
    FROM orders o
    LEFT JOIN tables t ON t.id = o.table_id
    LEFT JOIN staff s ON s.id = o.created_by_staff_id
    WHERE o.branch_id = ?
  `;
  const params: unknown[] = [req.staff!.branchId];
  if (status && status !== 'all') {
    sql += ' AND o.status = ?';
    params.push(status);
  }
  if (search) {
    sql += ' AND (o.order_number LIKE ? OR o.external_order_id LIKE ? OR t.label LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY o.created_at DESC LIMIT 150';

  const orders = db.prepare(sql).all(...params) as Array<{ id: string }>;
  const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY created_at ASC');
  const enriched = orders.map((o) => ({ ...o, items: getItems.all(o.id) }));
  res.json({ orders: enriched });
});

adminRoutes.patch('/orders/:orderId/status', requireAuth, requirePermission('orders'), (req: AuthedRequest, res) => {
  try {
    const { status, reason } = req.body as { status: 'accepted' | 'preparing' | 'ready' | 'served' | 'completed' | 'cancelled'; reason?: string };
    const result = transitionOrderStatus(String(req.params.orderId), status, req.staff!, reason || '');
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

adminRoutes.post('/order-items/:itemId/cancel', requireAuth, requirePermission('orders'), (req: AuthedRequest, res) => {
  try {
    const { reason } = req.body as { reason?: string };
    const result = cancelOrderItem(String(req.params.itemId), req.staff!, reason || 'Cancelled by staff');
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

adminRoutes.patch('/order-items/:itemId/status', requireAuth, requirePermission('orders'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { status } = req.body as { status: string };
  const valid = ['new', 'accepted', 'preparing', 'ready', 'served'];
  if (!valid.includes(status)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  db.prepare('UPDATE order_items SET status = ? WHERE id = ?').run(status, req.params.itemId);
  broadcastEvent('order_updated', { orderItemId: req.params.itemId, status });
  res.json({ ok: true });
});

// --- TABLES & SESSIONS ---

adminRoutes.get('/tables', requireAuth, requirePermission('tables'), (req: AuthedRequest, res) => {
  const db = getDb();
  const tables = db.prepare('SELECT * FROM tables WHERE branch_id = ? ORDER BY CAST(table_number AS INTEGER) ASC, table_number ASC').all(req.staff!.branchId) as Array<{ id: string }>;
  const getSession = db.prepare("SELECT * FROM table_sessions WHERE table_id = ? AND status = 'active' LIMIT 1");
  const getSessionTotal = db.prepare(`
    SELECT COALESCE(SUM(oi.line_total), 0) AS total
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.session_id = ? AND o.status != 'cancelled' AND oi.status != 'cancelled'
  `);

  const enriched = tables.map((t) => {
    const sess = getSession.get(t.id) as { id: string } | undefined;
    const runningTotal = sess ? (getSessionTotal.get(sess.id) as { total: number }).total : 0;
    return { ...t, activeSession: sess || null, runningTotal };
  });
  res.json({ tables: enriched });
});

adminRoutes.post('/tables', requireAuth, requirePermission('tables'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { tableNumber, label, capacity } = req.body as { tableNumber: string; label?: string; capacity?: number };
  if (!tableNumber?.trim()) {
    res.status(400).json({ error: 'Table number required' });
    return;
  }
  const id = `table_${crypto.randomUUID()}`;
  const qrToken = `mow_t${tableNumber.trim()}_${crypto.randomBytes(6).toString('hex')}`;
  try {
    db.prepare(`
      INSERT INTO tables (id, branch_id, table_number, label, capacity, qr_token)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, req.staff!.branchId, tableNumber.trim(), label?.trim() || `Table ${tableNumber.trim()}`, capacity || 4, qrToken);
    recordAuditLog(req.staff!.branchId, req.staff, 'CREATE_TABLE', 'table', id, undefined, { tableNumber });
    res.status(201).json({ table: db.prepare('SELECT * FROM tables WHERE id = ?').get(id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

adminRoutes.patch('/tables/:tableId', requireAuth, requirePermission('tables'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { tableNumber, label, capacity, isEnabled, regenerateQr } = req.body;
  const existing = db.prepare('SELECT * FROM tables WHERE id = ?').get(req.params.tableId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Table not found' });
    return;
  }
  const nextQr = regenerateQr ? `mow_t_${crypto.randomBytes(8).toString('hex')}` : existing.qr_token;
  const enabledVal = isEnabled !== undefined ? (isEnabled ? 1 : 0) : existing.is_enabled;
  const statusVal = enabledVal === 0 ? 'disabled' : existing.status === 'disabled' ? 'available' : existing.status;

  db.prepare(`
    UPDATE tables SET table_number = ?, label = ?, capacity = ?, is_enabled = ?, status = ?, qr_token = ?
    WHERE id = ?
  `).run(
    tableNumber ?? existing.table_number,
    label ?? existing.label,
    capacity ?? existing.capacity,
    enabledVal,
    statusVal,
    nextQr,
    req.params.tableId
  );
  res.json({ table: db.prepare('SELECT * FROM tables WHERE id = ?').get(req.params.tableId) });
});

adminRoutes.post('/tables/:tableId/open-session', requireAuth, requirePermission('tables'), (req: AuthedRequest, res) => {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM table_sessions WHERE table_id = ? AND status = 'active'").get(req.params.tableId);
  if (existing) {
    res.json({ session: existing });
    return;
  }
  const sessId = `sess_${crypto.randomUUID()}`;
  const sessToken = crypto.randomBytes(24).toString('hex');
  db.prepare(`
    INSERT INTO table_sessions (id, branch_id, table_id, session_token, status)
    VALUES (?, ?, ?, ?, 'active')
  `).run(sessId, req.staff!.branchId, req.params.tableId, sessToken);
  db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(req.params.tableId);
  broadcastEvent('table_updated', { tableId: req.params.tableId, status: 'occupied' });
  res.status(201).json({ session: db.prepare('SELECT * FROM table_sessions WHERE id = ?').get(sessId) });
});

adminRoutes.post('/tables/:tableId/close-session', requireAuth, requirePermission('tables'), (req: AuthedRequest, res) => {
  const db = getDb();
  const sess = db.prepare("SELECT * FROM table_sessions WHERE table_id = ? AND status = 'active'").get(req.params.tableId) as { id: string } | undefined;
  if (sess) {
    db.prepare("UPDATE table_sessions SET status = 'closed', session_token = NULL, closed_at = datetime('now') WHERE id = ?").run(sess.id);
  }
  db.prepare("UPDATE tables SET status = 'available' WHERE id = ?").run(req.params.tableId);
  recordAuditLog(req.staff!.branchId, req.staff, 'CLOSE_TABLE_SESSION', 'table', String(req.params.tableId));
  broadcastEvent('table_updated', { tableId: req.params.tableId, status: 'available' });
  res.json({ ok: true });
});

adminRoutes.post('/tables/transfer', requireAuth, requirePermission('tables'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { fromTableId, toTableId } = req.body as { fromTableId: string; toTableId: string };
  if (!fromTableId || !toTableId || fromTableId === toTableId) {
    res.status(400).json({ error: 'Valid source and target tables required' });
    return;
  }

  try {
    db.transaction(() => {
      const sess = db.prepare("SELECT * FROM table_sessions WHERE table_id = ? AND status = 'active'").get(fromTableId) as { id: string } | undefined;
      if (!sess) throw new Error('Source table has no active session');
      const targetOccupied = db.prepare("SELECT id FROM table_sessions WHERE table_id = ? AND status = 'active'").get(toTableId);
      if (targetOccupied) throw new Error('Target table already has an active session');

      db.prepare('UPDATE table_sessions SET table_id = ? WHERE id = ?').run(toTableId, sess.id);
      db.prepare('UPDATE orders SET table_id = ? WHERE session_id = ?').run(toTableId, sess.id);
      db.prepare("UPDATE tables SET status = 'available' WHERE id = ?").run(fromTableId);
      db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(toTableId);
      recordAuditLog(req.staff!.branchId, req.staff, 'TABLE_TRANSFER', 'table_session', sess.id, { fromTableId }, { toTableId });
    })();
    broadcastEvent('table_updated', { fromTableId, toTableId });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// --- KOT & PRINTING ---

adminRoutes.get('/kot', requireAuth, requirePermission('kitchen'), (req: AuthedRequest, res) => {
  const db = getDb();
  const kots = db.prepare('SELECT * FROM kot_tickets WHERE branch_id = ? ORDER BY created_at DESC LIMIT 80').all(req.staff!.branchId);
  const printJobs = db.prepare('SELECT * FROM print_jobs WHERE branch_id = ? ORDER BY created_at DESC LIMIT 80').all(req.staff!.branchId);
  res.json({ kots, printJobs });
});

adminRoutes.get('/printer/preferences', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const settings = db
    .prepare('SELECT printer_width, selected_printer_name, printer_auto_connect FROM business_settings WHERE branch_id = ?')
    .get(req.staff!.branchId) as
    | { printer_width: '58mm' | '80mm'; selected_printer_name: string; printer_auto_connect: number }
    | undefined;

  let localBridgeHint: { pairingCode?: string; port?: number; bridgeId?: string } | null = null;
  try {
    const cfgFile = path.resolve(process.cwd(), 'printer-bridge', 'data', 'bridge-config.json');
    if (fs.existsSync(cfgFile)) {
      const raw = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
      localBridgeHint = {
        pairingCode: raw.pairingCode,
        port: raw.port,
        bridgeId: raw.bridgeId,
      };
    }
  } catch {
    localBridgeHint = null;
  }

  res.json({
    selectedPrinterName: settings?.selected_printer_name || '',
    printerWidth: settings?.printer_width || '80mm',
    autoConnect: settings ? Boolean(settings.printer_auto_connect) : true,
    localBridgeHint,
  });
});

adminRoutes.patch('/printer/preferences', requireAuth, (req: AuthedRequest, res) => {
  if (req.staff!.roleName !== 'owner' && !req.staff!.permissions.includes('kitchen') && !req.staff!.permissions.includes('pos')) {
    res.status(403).json({ error: 'Insufficient permissions to update printer preferences' });
    return;
  }
  const db = getDb();
  const { selectedPrinterName, printerWidth, autoConnect } = req.body as {
    selectedPrinterName?: string;
    printerWidth?: '58mm' | '80mm';
    autoConnect?: boolean;
  };
  const current = db
    .prepare('SELECT printer_width, selected_printer_name, printer_auto_connect FROM business_settings WHERE branch_id = ?')
    .get(req.staff!.branchId) as { printer_width: '58mm' | '80mm'; selected_printer_name: string; printer_auto_connect: number };

  const nextPrinter = selectedPrinterName !== undefined ? String(selectedPrinterName).slice(0, 200) : current.selected_printer_name;
  const nextWidth = printerWidth === '58mm' || printerWidth === '80mm' ? printerWidth : current.printer_width;
  const nextAuto = autoConnect !== undefined ? (autoConnect ? 1 : 0) : current.printer_auto_connect;

  db.prepare(`
    UPDATE business_settings
    SET selected_printer_name = ?, printer_width = ?, printer_auto_connect = ?, updated_at = datetime('now')
    WHERE branch_id = ?
  `).run(nextPrinter, nextWidth, nextAuto, req.staff!.branchId);

  recordAuditLog(req.staff!.branchId, req.staff, 'UPDATE_PRINTER_PREFS', 'business_settings', req.staff!.branchId, current, {
    selectedPrinterName: nextPrinter,
    printerWidth: nextWidth,
    autoConnect: Boolean(nextAuto),
  });

  res.json({
    selectedPrinterName: nextPrinter,
    printerWidth: nextWidth,
    autoConnect: Boolean(nextAuto),
  });
});

adminRoutes.post('/kot/:kotId/reprint', requireAuth, requirePermission('kitchen'), (req: AuthedRequest, res) => {
  const db = getDb();
  const kot = db.prepare('SELECT * FROM kot_tickets WHERE id = ?').get(req.params.kotId) as {
    id: string;
    branch_id: string;
    kot_number: string;
    ticket_type: 'KOT' | 'INCREMENTAL' | 'CANCELLATION';
    table_label: string;
    source: string;
    items_json: string;
    notes: string;
    reprint_count: number;
  } | undefined;
  if (!kot) {
    res.status(404).json({ error: 'KOT not found' });
    return;
  }

  const printerCfg = db.prepare('SELECT printer_width, selected_printer_name FROM business_settings WHERE branch_id = ?').get(kot.branch_id) as {
    printer_width?: '58mm' | '80mm';
    selected_printer_name?: string;
  } | undefined;

  db.prepare('UPDATE kot_tickets SET reprint_count = reprint_count + 1 WHERE id = ?').run(kot.id);
  const templateData = {
    kotNumber: kot.kot_number,
    ticketType: kot.ticket_type,
    tableLabel: kot.table_label,
    source: kot.source,
    items: JSON.parse(kot.items_json),
    notes: kot.notes,
    isDuplicate: true,
    createdAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
  };
  const payloadText = formatKotText({
    ...templateData,
    paperWidth: printerCfg?.printer_width || '80mm',
  });

  const jobId = `pj_${crypto.randomUUID()}`;
  const idempKey = `reprint_kot_${kot.id}_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO print_jobs (id, branch_id, job_type, reference_id, is_duplicate, idempotency_key, payload_text, template_data_json, printer_name, status)
    VALUES (?, ?, 'kot', ?, 1, ?, ?, ?, ?, 'pending')
  `).run(jobId, kot.branch_id, kot.id, idempKey, payloadText, JSON.stringify(templateData), printerCfg?.selected_printer_name || '');

  broadcastEvent('print_job_created', { printJobId: jobId, jobType: 'kot', isDuplicate: true });
  res.json({ printJob: db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(jobId) });
});

adminRoutes.post('/print-jobs/:jobId/reprint', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const orig = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(req.params.jobId) as {
    id: string;
    branch_id: string;
    job_type: 'kot' | 'receipt' | 'cancellation';
    reference_id: string;
    payload_text: string;
    template_data_json: string;
  } | undefined;
  if (!orig) {
    res.status(404).json({ error: 'Print job not found' });
    return;
  }

  let tpl: Record<string, unknown> = {};
  try {
    tpl = JSON.parse(orig.template_data_json || '{}');
  } catch {
    tpl = {};
  }
  tpl.isDuplicate = true;

  const nextPayloadText = orig.payload_text.includes('DUPLICATE REPRINT')
    ? orig.payload_text
    : `*** DUPLICATE REPRINT ***\n${orig.payload_text}`;

  const printerCfg = db.prepare('SELECT selected_printer_name FROM business_settings WHERE branch_id = ?').get(orig.branch_id) as {
    selected_printer_name?: string;
  } | undefined;

  if (orig.job_type === 'kot') {
    db.prepare('UPDATE kot_tickets SET reprint_count = reprint_count + 1 WHERE id = ?').run(orig.reference_id);
  }

  const newJobId = `pj_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO print_jobs (id, branch_id, job_type, reference_id, is_duplicate, idempotency_key, payload_text, template_data_json, printer_name, status)
    VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 'pending')
  `).run(
    newJobId,
    orig.branch_id,
    orig.job_type,
    orig.reference_id,
    `reprint_${orig.id}_${crypto.randomUUID()}`,
    nextPayloadText,
    JSON.stringify(tpl),
    printerCfg?.selected_printer_name || ''
  );

  broadcastEvent('print_job_created', { printJobId: newJobId, jobType: orig.job_type, isDuplicate: true });
  res.status(201).json({ printJob: db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(newJobId) });
});

adminRoutes.patch('/print-jobs/:jobId', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const { status, error, printerName } = req.body as { status: 'pending' | 'printed' | 'failed'; error?: string; printerName?: string };
  const existing = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(req.params.jobId) as {
    id: string;
    status: string;
    is_duplicate: number;
  } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Print job not found' });
    return;
  }

  // Prevent accidental duplicate re-queueing of an already printed non-duplicate job
  if (existing.status === 'printed' && existing.is_duplicate === 0 && status === 'pending') {
    res.status(409).json({
      error: 'Job already printed. Use Duplicate Reprint to intentionally print another copy.',
    });
    return;
  }

  db.prepare(`
    UPDATE print_jobs
    SET status = ?, last_error = ?, printer_name = COALESCE(NULLIF(?, ''), printer_name), attempts = attempts + 1, updated_at = datetime('now')
    WHERE id = ?
  `).run(status, error || '', printerName || '', req.params.jobId);
  res.json({ printJob: db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(req.params.jobId) });
});

// --- BILLING, PAYMENTS, REFUNDS & MOW REWARDS ---

adminRoutes.post('/billing/prepare', requireAuth, requirePermission('pos'), (req: AuthedRequest, res) => {
  try {
    const result = generateOrUpdateBill({
      branchId: req.staff!.branchId,
      sessionId: req.body.sessionId,
      orderId: req.body.orderId,
      discountPercent: req.body.discountPercent,
      discountAmount: req.body.discountAmount,
      discountReason: req.body.discountReason,
      customerMobile: req.body.customerMobile,
      redeemMenuItemId: req.body.redeemMenuItemId,
      staff: req.staff!,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

adminRoutes.post('/billing/:billId/pay', requireAuth, requirePermission('pos'), (req: AuthedRequest, res) => {
  try {
    const result = confirmBillPayment({
      billId: String(req.params.billId),
      paymentMethod: req.body.paymentMethod,
      cashAmount: Number(req.body.cashAmount || 0),
      upiAmount: Number(req.body.upiAmount || 0),
      upiVerified: Boolean(req.body.upiVerified),
      upiReference: req.body.upiReference,
      idempotencyKey: req.body.idempotencyKey,
      redeemMenuItemId: req.body.redeemMenuItemId,
      staff: req.staff!,
    });
    res.json(result);
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 400;
    res.status(status).json({ error: (err as Error).message });
  }
});

adminRoutes.get('/bills', requireAuth, requirePermission('orders'), (req: AuthedRequest, res) => {
  const db = getDb();
  const bills = db.prepare(`
    SELECT b.*, t.label AS table_label, p.payment_method, p.cash_amount, p.upi_amount, c.masked_mobile
    FROM bills b
    LEFT JOIN tables t ON t.id = b.table_id
    LEFT JOIN payments p ON p.bill_id = b.id AND p.status = 'completed'
    LEFT JOIN customers c ON c.id = b.customer_id
    WHERE b.branch_id = ?
    ORDER BY b.created_at DESC
    LIMIT 100
  `).all(req.staff!.branchId);
  res.json({ bills });
});

adminRoutes.post('/bills/:billId/refund', requireAuth, requireRole(['owner', 'manager']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { reason } = req.body as { reason: string };
  if (!reason?.trim()) {
    res.status(400).json({ error: 'Refund reason is required' });
    return;
  }

  try {
    db.transaction(() => {
      const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(req.params.billId) as {
        id: string;
        branch_id: string;
        customer_id: string | null;
        final_amount: number;
        status: string;
      } | undefined;
      if (!bill) throw new Error('Bill not found');
      if (bill.status !== 'paid') throw new Error('Only paid bills can be refunded');

      const payment = db.prepare("SELECT * FROM payments WHERE bill_id = ? AND status = 'completed' LIMIT 1").get(bill.id) as { id: string } | undefined;
      if (payment) {
        db.prepare("UPDATE payments SET status = 'refunded' WHERE id = ?").run(payment.id);
      }

      db.prepare("UPDATE bills SET status = 'refunded' WHERE id = ?").run(bill.id);
      db.prepare(`
        INSERT INTO refunds (id, bill_id, payment_id, amount, reason, refunded_by_staff_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(`ref_${crypto.randomUUID()}`, bill.id, payment?.id ?? null, bill.final_amount, reason.trim(), req.staff!.id);

      // Reverse earned loyalty points if policy enabled
      const settings = db.prepare('SELECT rewards_refund_reversal FROM business_settings WHERE branch_id = ?').get(bill.branch_id) as { rewards_refund_reversal: number } | undefined;
      if (bill.customer_id && settings?.rewards_refund_reversal) {
        const earned = db.prepare("SELECT points_delta FROM loyalty_ledger WHERE bill_id = ? AND entry_type = 'earn'").get(bill.id) as { points_delta: number } | undefined;
        if (earned && earned.points_delta > 0) {
          const cust = db.prepare('SELECT points_balance FROM customers WHERE id = ?').get(bill.customer_id) as { points_balance: number };
          const nextBal = Math.max(0, cust.points_balance - earned.points_delta);
          db.prepare('UPDATE customers SET points_balance = ? WHERE id = ?').run(nextBal, bill.customer_id);
          db.prepare(`
            INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, balance_after, notes)
            VALUES (?, ?, ?, 'reversal', ?, ?, ?)
          `).run(`ll_${crypto.randomUUID()}`, bill.customer_id, bill.id, -earned.points_delta, nextBal, `Refund reversal: ${reason}`);
        }
      }

      recordAuditLog(bill.branch_id, req.staff, 'BILL_REFUND', 'bill', bill.id, { status: 'paid' }, { status: 'refunded', reason });
    })();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// MOW Rewards lookup & list
adminRoutes.get('/rewards/lookup', requireAuth, requirePermission('rewards'), (req: AuthedRequest, res) => {
  const db = getDb();
  const mobile = String(req.query.mobile || '').replace(/\D/g, '');
  if (mobile.length < 10) {
    res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });
    return;
  }
  const customer = db.prepare('SELECT * FROM customers WHERE mobile_number = ?').get(mobile) as Record<string, unknown> | undefined;
  const settings = db.prepare('SELECT * FROM business_settings WHERE branch_id = ?').get(req.staff!.branchId) as {
    rewards_points_to_unlock: number;
    rewards_max_dish_price: number;
  };
  const eligibleDishes = db.prepare('SELECT id, name, price FROM menu_items WHERE branch_id = ? AND is_active = 1 AND is_sold_out = 0 AND price <= ? ORDER BY price DESC').all(
    req.staff!.branchId,
    settings?.rewards_max_dish_price ?? 100
  );
  res.json({
    customer: customer || { mobile_number: mobile, masked_mobile: maskMobileNumber(mobile), points_balance: 0, isNew: true },
    pointsToUnlock: settings?.rewards_points_to_unlock ?? 10,
    eligibleDishes,
  });
});

adminRoutes.get('/rewards/customers', requireAuth, requirePermission('rewards'), (req: AuthedRequest, res) => {
  const db = getDb();
  const customers = db.prepare(`
    SELECT id, masked_mobile, name, points_balance, total_visits, total_spent, created_at
    FROM customers WHERE branch_id = ? ORDER BY updated_at DESC LIMIT 100
  `).all(req.staff!.branchId);
  const ledger = db.prepare(`
    SELECT ll.*, c.masked_mobile
    FROM loyalty_ledger ll
    JOIN customers c ON c.id = ll.customer_id
    ORDER BY ll.created_at DESC LIMIT 100
  `).all();
  res.json({ customers, ledger });
});

// --- NOTIFICATIONS ---

adminRoutes.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE branch_id = ?').run(req.staff!.branchId);
  res.json({ ok: true });
});
