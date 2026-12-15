import crypto from 'crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import { createOrderServerSide } from '../services/orderService.ts';
import { broadcastEvent } from '../realtime.ts';

export const publicRoutes = Router();

// GET /api/public/menu — Public menu for Customer QR Portal & Offline Cache
publicRoutes.get('/menu', (_req, res) => {
  const db = getDb();
  const business = db.prepare('SELECT name, software_name, tagline, address, phone FROM businesses LIMIT 1').get();
  const settings = db.prepare('SELECT tax_enabled, tax_label, tax_rate_percent FROM business_settings LIMIT 1').get();
  const categories = db.prepare('SELECT * FROM menu_categories WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const items = db.prepare('SELECT * FROM menu_items WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const combos = db.prepare('SELECT * FROM combo_components').all();
  // Never expose table QR tokens in the public menu payload. Each QR token is a bearer secret.
  const tables: Array<{ id: string; table_number: string; label: string; is_enabled: number }> = [];

  res.json({ business, settings, categories, items, combos, tables });
});

// GET /api/public/table/:qrToken — Resolve table QR and open/join active table session
publicRoutes.get('/table/:qrToken', (req, res) => {
  const db = getDb();
  const { qrToken } = req.params;
  const table = db.prepare('SELECT * FROM tables WHERE qr_token = ?').get(qrToken) as {
    id: string;
    branch_id: string;
    table_number: string;
    label: string;
    is_enabled: number;
    status: string;
  } | undefined;

  if (!table) {
    res.status(404).json({ error: 'Invalid table QR code' });
    return;
  }
  if (!table.is_enabled || table.status === 'disabled') {
    res.status(403).json({ error: 'This table is currently unavailable' });
    return;
  }

  let session = db.prepare("SELECT * FROM table_sessions WHERE table_id = ? AND status = 'active' LIMIT 1").get(table.id) as {
    id: string;
    branch_id: string;
    table_id: string;
    session_token: string;
    status: string;
    bill_requested: number;
    staff_called: number;
    opened_at: string;
  } | undefined;

  if (!session) {
    const sessId = `sess_${crypto.randomUUID()}`;
    const sessToken = crypto.randomBytes(24).toString('hex');
    db.prepare(`
      INSERT INTO table_sessions (id, branch_id, table_id, session_token, status)
      VALUES (?, ?, ?, ?, 'active')
    `).run(sessId, table.branch_id, table.id, sessToken);
    db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(table.id);
    session = db.prepare('SELECT * FROM table_sessions WHERE id = ?').get(sessId) as typeof session;
    broadcastEvent('table_updated', { tableId: table.id, status: 'occupied' });
  }

  const state = getSessionState(session!.id);
  res.json({ table, session, ...state });
});

// GET /api/public/session/:sessionToken — Fetch combined orders & live bill for active session
publicRoutes.get('/session/:sessionToken', (req, res) => {
  const db = getDb();
  const { sessionToken } = req.params;
  const session = db.prepare("SELECT * FROM table_sessions WHERE session_token = ? AND status = 'active'").get(sessionToken) as {
    id: string;
    table_id: string;
    branch_id: string;
    bill_requested: number;
    staff_called: number;
    opened_at: string;
  } | undefined;

  if (!session) {
    res.status(404).json({ error: 'Table session has ended or is invalid' });
    return;
  }

  const table = db.prepare('SELECT id, table_number, label FROM tables WHERE id = ?').get(session.table_id);
  const state = getSessionState(session.id);
  res.json({ table, session, ...state });
});

// POST /api/public/orders — Submit customer QR order (server validates table session & computes prices)
publicRoutes.post('/orders', (req, res) => {
  try {
    const db = getDb();
    const { sessionToken, items, notes, idempotencyKey } = req.body as {
      sessionToken?: string;
      items?: Array<{ menuItemId: string; quantity: number; cookingNotes?: string }>;
      notes?: string;
      idempotencyKey?: string;
    };

    if (!sessionToken) {
      res.status(400).json({ error: 'sessionToken is required' });
      return;
    }

    const session = db.prepare("SELECT * FROM table_sessions WHERE session_token = ? AND status = 'active'").get(sessionToken) as {
      id: string;
      branch_id: string;
      table_id: string;
    } | undefined;

    if (!session) {
      res.status(403).json({ error: 'Table session is closed or invalid. Please re-scan table QR.' });
      return;
    }

    const result = createOrderServerSide({
      branchId: session.branch_id,
      source: 'qr_dine_in',
      tableId: session.table_id,
      sessionId: session.id,
      notes,
      items: items || [],
      idempotencyKey,
      autoAccept: false,
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// POST /api/public/session/:sessionToken/request-bill — Customer requests final bill at table
publicRoutes.post('/session/:sessionToken/request-bill', (req, res) => {
  const db = getDb();
  const { sessionToken } = req.params;
  const session = db.prepare("SELECT * FROM table_sessions WHERE session_token = ? AND status = 'active'").get(sessionToken) as {
    id: string;
    branch_id: string;
    table_id: string;
  } | undefined;

  if (!session) {
    res.status(404).json({ error: 'Active session not found' });
    return;
  }

  db.prepare("UPDATE table_sessions SET bill_requested = 1, bill_requested_at = datetime('now') WHERE id = ?").run(session.id);
  const tbl = db.prepare('SELECT label FROM tables WHERE id = ?').get(session.table_id) as { label: string } | undefined;

  db.prepare(`
    INSERT INTO notifications (id, branch_id, type, title, message, reference_id)
    VALUES (?, ?, 'bill_requested', ?, ?, ?)
  `).run(
    `notif_${crypto.randomUUID()}`,
    session.branch_id,
    'Bill Requested',
    `${tbl?.label || 'Table'} requested the final bill`,
    session.id
  );

  broadcastEvent('bill_requested', { sessionId: session.id, tableId: session.table_id, tableLabel: tbl?.label });
  res.json({ ok: true, message: 'Bill requested. Please complete your payment at the billing counter.' });
});

// POST /api/public/session/:sessionToken/call-staff — Customer calls staff
publicRoutes.post('/session/:sessionToken/call-staff', (req, res) => {
  const db = getDb();
  const { sessionToken } = req.params;
  const session = db.prepare("SELECT * FROM table_sessions WHERE session_token = ? AND status = 'active'").get(sessionToken) as {
    id: string;
    branch_id: string;
    table_id: string;
  } | undefined;

  if (!session) {
    res.status(404).json({ error: 'Active session not found' });
    return;
  }

  db.prepare("UPDATE table_sessions SET staff_called = 1, staff_called_at = datetime('now') WHERE id = ?").run(session.id);
  const tbl = db.prepare('SELECT label FROM tables WHERE id = ?').get(session.table_id) as { label: string } | undefined;

  db.prepare(`
    INSERT INTO notifications (id, branch_id, type, title, message, reference_id)
    VALUES (?, ?, 'staff_called', ?, ?, ?)
  `).run(
    `notif_${crypto.randomUUID()}`,
    session.branch_id,
    'Staff Called',
    `${tbl?.label || 'Table'} is calling for assistance`,
    session.id
  );

  broadcastEvent('staff_called', { sessionId: session.id, tableId: session.table_id, tableLabel: tbl?.label });
  res.json({ ok: true, message: 'Staff has been notified.' });
});

function getSessionState(sessionId: string) {
  const db = getDb();
  const orders = db.prepare('SELECT * FROM orders WHERE session_id = ? ORDER BY created_at ASC').all(sessionId) as Array<{
    id: string;
    branch_id: string;
    status: string;
    subtotal: number;
  }>;

  const orderIds = orders.map((o) => o.id);
  const itemsByOrder: Record<string, unknown[]> = {};
  let validSubtotal = 0;

  for (const oid of orderIds) {
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY created_at ASC').all(oid) as Array<{
      line_total: number;
      status: string;
    }>;
    itemsByOrder[oid] = items;
    for (const it of items) {
      if (it.status !== 'cancelled') {
        validSubtotal += it.line_total;
      }
    }
  }

  const settings = db.prepare('SELECT tax_enabled, tax_label, tax_rate_percent FROM business_settings LIMIT 1').get() as {
    tax_enabled: number;
    tax_label: string;
    tax_rate_percent: number;
  } | undefined;

  const existingBill = db.prepare('SELECT * FROM bills WHERE session_id = ? ORDER BY created_at DESC LIMIT 1').get(sessionId) as {
    subtotal: number;
    discount_amount: number;
    reward_discount: number;
    tax_label: string;
    tax_rate_percent: number;
    tax_amount: number;
    final_amount: number;
    status: string;
  } | undefined;

  const subtotal = existingBill ? existingBill.subtotal : Number(validSubtotal.toFixed(2));
  const discountAmount = existingBill ? existingBill.discount_amount + existingBill.reward_discount : 0;
  const taxRate = existingBill ? existingBill.tax_rate_percent : settings?.tax_enabled ? settings.tax_rate_percent : 0;
  const taxable = Math.max(0, subtotal - discountAmount);
  const taxAmount = existingBill ? existingBill.tax_amount : Number(((taxable * taxRate) / 100).toFixed(2));
  const totalPayable = existingBill ? existingBill.final_amount : Number((taxable + taxAmount).toFixed(2));

  return {
    orders: orders.map((o) => ({ ...o, items: itemsByOrder[o.id] || [] })),
    liveBill: {
      subtotal,
      discountAmount,
      taxLabel: existingBill?.tax_label || settings?.tax_label || 'GST',
      taxRate,
      taxAmount,
      totalPayable,
      paymentStatus: existingBill?.status || 'unpaid',
      paymentNotice: 'Please complete your payment at the billing counter.',
    },
  };
}
