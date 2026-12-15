import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDb } from '../db.ts';
import { recordAuditLog, type AuthedStaff } from '../auth.ts';
import { broadcastEvent } from '../realtime.ts';

export function formatKotText(params: {
  kotNumber: string;
  ticketType: 'KOT' | 'INCREMENTAL' | 'CANCELLATION';
  tableLabel: string;
  source: string;
  items: Array<{ name: string; quantity: number; notes?: string }>;
  notes?: string;
  isDuplicate?: boolean;
  createdAt: string;
  paperWidth?: '58mm' | '80mm';
}): string {
  const width = params.paperWidth === '58mm' ? 32 : 48;
  const center = (s: string) => {
    const clean = s.slice(0, width);
    const pad = Math.max(0, Math.floor((width - clean.length) / 2));
    return ' '.repeat(pad) + clean;
  };
  const lines: string[] = [];
  lines.push('='.repeat(width));
  lines.push(center('MEALS ON WHEELS'));
  lines.push(center('MOW OS'));
  if (params.isDuplicate) {
    lines.push(center('*** DUPLICATE REPRINT ***'));
  }
  if (params.ticketType === 'CANCELLATION') {
    lines.push(center('*** CANCELLATION TICKET ***'));
  } else if (params.ticketType === 'INCREMENTAL') {
    lines.push(center('*** ADDITIONAL ORDER KOT ***'));
  } else {
    lines.push(center('KITCHEN ORDER TICKET'));
  }
  lines.push('='.repeat(width));
  lines.push(`KOT: ${params.kotNumber}`);
  lines.push(`Time: ${params.createdAt}`);
  lines.push(`Table/Token: ${params.tableLabel}`);
  lines.push(`Source: ${params.source.toUpperCase()}`);
  lines.push('-'.repeat(width));
  // NEVER print prices or totals on KOT
  for (const item of params.items) {
    lines.push(`${String(item.quantity).padStart(2, ' ')} x ${item.name}`);
    if (item.notes) {
      lines.push(`     Note: ${item.notes}`);
    }
  }
  if (params.notes) {
    lines.push('-'.repeat(width));
    lines.push(`Order Note: ${params.notes}`);
  }
  lines.push('='.repeat(width));
  return lines.join('\n');
}

export function deductInventoryForOrder(
  db: Database.Database,
  orderId: string,
  staffId?: string
): void {
  const items = db.prepare(`
    SELECT oi.id, oi.menu_item_id, oi.quantity, oi.stock_deducted, oi.status
    FROM order_items oi
    WHERE oi.order_id = ? AND oi.status != 'cancelled' AND oi.stock_deducted = 0
  `).all(orderId) as Array<{
    id: string;
    menu_item_id: string;
    quantity: number;
    stock_deducted: number;
    status: string;
  }>;

  const getRecipeIngs = db.prepare(`
    SELECT ri.inventory_item_id, ri.quantity_per_unit
    FROM recipes r
    JOIN recipe_ingredients ri ON ri.recipe_id = r.id
    WHERE r.menu_item_id = ?
  `);

  const getInv = db.prepare('SELECT id, current_stock, name, reorder_level, branch_id FROM inventory_items WHERE id = ?');
  const updateInv = db.prepare('UPDATE inventory_items SET current_stock = ?, updated_at = datetime(\'now\') WHERE id = ?');
  const insertMove = db.prepare(`
    INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, idempotency_key, notes, staff_id)
    VALUES (?, ?, 'sale_deduction', ?, ?, 'order_item', ?, ?, ?, ?)
  `);
  const markDeducted = db.prepare('UPDATE order_items SET stock_deducted = 1 WHERE id = ?');

  for (const oi of items) {
    const ings = getRecipeIngs.all(oi.menu_item_id) as Array<{ inventory_item_id: string; quantity_per_unit: number }>;
    for (const ing of ings) {
      const idempKey = `deduct_${oi.id}_${ing.inventory_item_id}`;
      const existingMove = db.prepare('SELECT id FROM stock_movements WHERE idempotency_key = ?').get(idempKey);
      if (existingMove) continue;

      const inv = getInv.get(ing.inventory_item_id) as {
        id: string;
        current_stock: number;
        name: string;
        reorder_level: number;
        branch_id: string;
      } | undefined;
      if (!inv) continue;

      const delta = -(ing.quantity_per_unit * oi.quantity);
      const nextStock = Number((inv.current_stock + delta).toFixed(3));
      updateInv.run(nextStock, inv.id);
      insertMove.run(
        `sm_${crypto.randomUUID()}`,
        inv.id,
        delta,
        nextStock,
        oi.id,
        idempKey,
        `Auto deduction for order ${orderId}`,
        staffId ?? null
      );

      if (nextStock <= inv.reorder_level) {
        db.prepare(`
          INSERT INTO notifications (id, branch_id, type, title, message, reference_id)
          VALUES (?, ?, 'low_stock', ?, ?, ?)
        `).run(
          `notif_${crypto.randomUUID()}`,
          inv.branch_id,
          'Low Stock Alert',
          `${inv.name} is low (${nextStock} remaining)`,
          inv.id
        );
      }
    }
    markDeducted.run(oi.id);
  }
}

export function reverseInventoryForOrderItem(
  db: Database.Database,
  orderItemId: string,
  staffId?: string,
  reason = 'Item cancelled'
): void {
  const oi = db.prepare('SELECT id, menu_item_id, quantity, stock_deducted FROM order_items WHERE id = ?').get(orderItemId) as {
    id: string;
    menu_item_id: string;
    quantity: number;
    stock_deducted: number;
  } | undefined;
  if (!oi || !oi.stock_deducted) return;

  const ings = db.prepare(`
    SELECT ri.inventory_item_id, ri.quantity_per_unit
    FROM recipes r
    JOIN recipe_ingredients ri ON ri.recipe_id = r.id
    WHERE r.menu_item_id = ?
  `).all(oi.menu_item_id) as Array<{ inventory_item_id: string; quantity_per_unit: number }>;

  for (const ing of ings) {
    const idempKey = `reverse_${oi.id}_${ing.inventory_item_id}`;
    const existing = db.prepare('SELECT id FROM stock_movements WHERE idempotency_key = ?').get(idempKey);
    if (existing) continue;

    const inv = db.prepare('SELECT id, current_stock FROM inventory_items WHERE id = ?').get(ing.inventory_item_id) as {
      id: string;
      current_stock: number;
    } | undefined;
    if (!inv) continue;

    const delta = Number((ing.quantity_per_unit * oi.quantity).toFixed(3));
    const nextStock = Number((inv.current_stock + delta).toFixed(3));
    db.prepare('UPDATE inventory_items SET current_stock = ?, updated_at = datetime(\'now\') WHERE id = ?').run(nextStock, inv.id);
    db.prepare(`
      INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, idempotency_key, notes, staff_id)
      VALUES (?, ?, 'reversal', ?, ?, 'order_item', ?, ?, ?, ?)
    `).run(
      `sm_${crypto.randomUUID()}`,
      inv.id,
      delta,
      nextStock,
      oi.id,
      idempKey,
      reason,
      staffId ?? null
    );
  }
}

export interface CreateOrderItemInput {
  menuItemId: string;
  quantity: number;
  cookingNotes?: string;
}

export function createOrderServerSide(params: {
  branchId: string;
  source: 'qr_dine_in' | 'pos_dine_in' | 'takeaway' | 'swiggy' | 'zomato';
  tableId?: string | null;
  sessionId?: string | null;
  externalOrderId?: string;
  deliveryCommission?: number;
  deliveryPackaging?: number;
  notes?: string;
  items: CreateOrderItemInput[];
  staff?: AuthedStaff;
  idempotencyKey?: string;
  autoAccept?: boolean;
}) {
  const db = getDb();

  if (params.idempotencyKey) {
    const existing = db.prepare('SELECT * FROM orders WHERE idempotency_key = ?').get(params.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) {
      const existingItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(existing.id);
      return { order: existing, items: existingItems, deduplicated: true };
    }
  }

  if (!params.items || params.items.length === 0) {
    throw new Error('Order must contain at least one item');
  }

  const result = db.transaction(() => {
    const orderId = `ord_${crypto.randomUUID()}`;
    const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM orders WHERE date(created_at) = date('now')").get() as { cnt: number };
    const seq = (countRow.cnt || 0) + 1;
    const orderNumber = `MOW-${todayStr}-${String(seq).padStart(4, '0')}`;

    let dailyToken: number | null = null;
    if (params.source === 'takeaway') {
      const tokRow = db.prepare("SELECT COALESCE(MAX(daily_token), 0) AS max_tok FROM orders WHERE source = 'takeaway' AND date(created_at) = date('now')").get() as { max_tok: number };
      dailyToken = (tokRow.max_tok || 0) + 1;
    }

    // Server-side price lookup (never trust client price)
    const getMenu = db.prepare('SELECT * FROM menu_items WHERE id = ? AND is_active = 1');
    const resolvedItems: Array<{
      id: string;
      menuItemId: string;
      name: string;
      nameTa: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
      cookingNotes: string;
    }> = [];

    let subtotal = 0;
    for (const reqItem of params.items) {
      const qty = Math.floor(Number(reqItem.quantity));
      if (!qty || qty <= 0 || qty > 100) {
        throw new Error('Invalid item quantity');
      }
      const menuItem = getMenu.get(reqItem.menuItemId) as {
        id: string;
        name: string;
        name_ta: string;
        price: number;
        offline_price: number | null;
        online_price: number | null;
        is_sold_out: number;
      } | undefined;
      if (!menuItem) {
        throw new Error(`Menu item not found: ${reqItem.menuItemId}`);
      }
      if (menuItem.is_sold_out) {
        throw new Error(`Item is sold out: ${menuItem.name}`);
      }

      let unitPrice = menuItem.price;
      if ((params.source === 'swiggy' || params.source === 'zomato') && menuItem.online_price != null) {
        unitPrice = menuItem.online_price;
      } else if (params.source !== 'swiggy' && params.source !== 'zomato' && menuItem.offline_price != null) {
        unitPrice = menuItem.offline_price;
      }

      const lineTotal = Number((unitPrice * qty).toFixed(2));
      subtotal = Number((subtotal + lineTotal).toFixed(2));
      resolvedItems.push({
        id: `oi_${crypto.randomUUID()}`,
        menuItemId: menuItem.id,
        name: menuItem.name,
        nameTa: menuItem.name_ta || '',
        unitPrice,
        quantity: qty,
        lineTotal,
        cookingNotes: (reqItem.cookingNotes || '').slice(0, 200),
      });
    }

    // Ensure session exists if dine-in
    let sessionId = params.sessionId ?? null;
    if (params.tableId && !sessionId) {
      const activeSession = db.prepare("SELECT id FROM table_sessions WHERE table_id = ? AND status = 'active' LIMIT 1").get(params.tableId) as { id: string } | undefined;
      if (activeSession) {
        sessionId = activeSession.id;
      } else {
        sessionId = `sess_${crypto.randomUUID()}`;
        const sessionToken = crypto.randomBytes(24).toString('hex');
        db.prepare(`
          INSERT INTO table_sessions (id, branch_id, table_id, session_token, status)
          VALUES (?, ?, ?, ?, 'active')
        `).run(sessionId, params.branchId, params.tableId, sessionToken);
        db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(params.tableId);
      }
    }

    const initialStatus = params.autoAccept ? 'accepted' : 'new';

    db.prepare(`
      INSERT INTO orders (
        id, branch_id, order_number, daily_token, source, table_id, session_id,
        external_order_id, status, notes, subtotal, created_by_staff_id, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      params.branchId,
      orderNumber,
      dailyToken,
      params.source,
      params.tableId ?? null,
      sessionId,
      params.externalOrderId || '',
      initialStatus,
      (params.notes || '').slice(0, 300),
      subtotal,
      params.staff?.id ?? null,
      params.idempotencyKey ?? null
    );

    const insertOI = db.prepare(`
      INSERT INTO order_items (id, order_id, menu_item_id, item_name, item_name_ta, unit_price, quantity, line_total, cooking_notes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const ri of resolvedItems) {
      insertOI.run(ri.id, orderId, ri.menuItemId, ri.name, ri.nameTa, ri.unitPrice, ri.quantity, ri.lineTotal, ri.cookingNotes, initialStatus);
    }

    db.prepare(`
      INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by_staff_id, reason)
      VALUES (?, ?, NULL, ?, ?, ?)
    `).run(`osh_${crypto.randomUUID()}`, orderId, initialStatus, params.staff?.id ?? null, 'Order created');

    if (params.source === 'swiggy' || params.source === 'zomato') {
      const comm = Number(params.deliveryCommission || 0);
      const pack = Number(params.deliveryPackaging || 0);
      const net = Number((subtotal + pack - comm).toFixed(2));
      db.prepare(`
        INSERT INTO delivery_orders (id, order_id, platform, external_order_id, gross_amount, commission_amount, packaging_charges, net_settlement)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(`del_${crypto.randomUUID()}`, orderId, params.source, params.externalOrderId || orderNumber, subtotal, comm, pack, net);
    }

    // Create notification for incoming QR orders
    if (params.source === 'qr_dine_in') {
      const tbl = params.tableId ? (db.prepare('SELECT label FROM tables WHERE id = ?').get(params.tableId) as { label: string } | undefined) : undefined;
      db.prepare(`
        INSERT INTO notifications (id, branch_id, type, title, message, reference_id)
        VALUES (?, ?, 'new_qr_order', ?, ?, ?)
      `).run(
        `notif_${crypto.randomUUID()}`,
        params.branchId,
        'New QR Order',
        `${tbl?.label || 'Table'} placed ${orderNumber} (${resolvedItems.length} items)`,
        orderId
      );
    }

    let kot: Record<string, unknown> | null = null;
    if (params.autoAccept) {
      kot = generateKotForOrder(db, orderId, params.staff);
      const settings = db.prepare('SELECT stock_deduction_event FROM business_settings WHERE branch_id = ?').get(params.branchId) as { stock_deduction_event: string } | undefined;
      if (!settings || settings.stock_deduction_event === 'accepted') {
        deductInventoryForOrder(db, orderId, params.staff?.id);
      }
    }

    recordAuditLog(params.branchId, params.staff, 'CREATE_ORDER', 'order', orderId, undefined, { orderNumber, source: params.source, subtotal });

    const createdOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>;
    const createdItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
    return { order: createdOrder, items: createdItems, kot, deduplicated: false };
  })();

  if (!result.deduplicated) {
    broadcastEvent('order_created', { order: result.order, items: result.items });
  }
  return result;
}

export function generateKotForOrder(db: Database.Database, orderId: string, staff?: AuthedStaff): Record<string, unknown> | null {
  const order = db.prepare(`
    SELECT o.*, t.label AS table_label
    FROM orders o
    LEFT JOIN tables t ON t.id = o.table_id
    WHERE o.id = ?
  `).get(orderId) as {
    id: string;
    branch_id: string;
    order_number: string;
    daily_token: number | null;
    source: string;
    table_id: string | null;
    session_id: string | null;
    external_order_id: string;
    table_label: string | null;
    notes: string;
  } | undefined;
  if (!order) throw new Error('Order not found');

  // Select ONLY unprinted, non-cancelled items for this order
  const unprintedItems = db.prepare(`
    SELECT id, item_name, quantity, cooking_notes
    FROM order_items
    WHERE order_id = ? AND kot_printed = 0 AND status != 'cancelled'
  `).all(orderId) as Array<{ id: string; item_name: string; quantity: number; cooking_notes: string }>;

  if (unprintedItems.length === 0) {
    return null;
  }

  // Check if this session already had previous KOTs -> if so, mark INCREMENTAL
  let isIncremental = false;
  if (order.session_id) {
    const prevKots = db.prepare(`
      SELECT COUNT(*) AS cnt FROM kot_tickets k
      JOIN orders o ON o.id = k.order_id
      WHERE o.session_id = ? AND o.id != ?
    `).get(order.session_id, order.id) as { cnt: number };
    if ((prevKots.cnt || 0) > 0) isIncremental = true;
  }

  const kotCountRow = db.prepare("SELECT COUNT(*) AS cnt FROM kot_tickets WHERE date(created_at) = date('now')").get() as { cnt: number };
  const kotNum = `KOT-${String((kotCountRow.cnt || 0) + 1).padStart(4, '0')}`;
  const ticketType: 'KOT' | 'INCREMENTAL' = isIncremental ? 'INCREMENTAL' : 'KOT';

  const tableLabel = order.table_label
    ? order.table_label
    : order.daily_token
      ? `Token #${order.daily_token}`
      : order.external_order_id
        ? `${order.source.toUpperCase()} #${order.external_order_id}`
        : order.order_number;

  const kotItems = unprintedItems.map((i) => ({
    name: i.item_name,
    quantity: i.quantity,
    notes: i.cooking_notes || '',
  }));

  const kotId = `kot_${crypto.randomUUID()}`;
  const nowStr = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  db.prepare(`
    INSERT INTO kot_tickets (id, branch_id, kot_number, order_id, ticket_type, table_label, source, items_json, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(kotId, order.branch_id, kotNum, order.id, ticketType, tableLabel, order.source, JSON.stringify(kotItems), order.notes || '');

  const markPrinted = db.prepare('UPDATE order_items SET kot_printed = 1 WHERE id = ?');
  for (const ui of unprintedItems) {
    markPrinted.run(ui.id);
  }

  const printerCfg = db.prepare('SELECT printer_width, selected_printer_name FROM business_settings WHERE branch_id = ?').get(order.branch_id) as {
    printer_width?: '58mm' | '80mm';
    selected_printer_name?: string;
  } | undefined;

  const templateData = {
    kotNumber: kotNum,
    ticketType,
    tableLabel,
    source: order.source,
    items: kotItems,
    notes: order.notes,
    isDuplicate: false,
    createdAt: nowStr,
  };

  const payloadText = formatKotText({
    ...templateData,
    paperWidth: printerCfg?.printer_width || '80mm',
  });

  const jobId = `pj_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO print_jobs (id, branch_id, job_type, reference_id, is_duplicate, idempotency_key, payload_text, template_data_json, printer_name, status)
    VALUES (?, ?, 'kot', ?, 0, ?, ?, ?, ?, 'pending')
  `).run(jobId, order.branch_id, kotId, `kot_${kotId}`, payloadText, JSON.stringify(templateData), printerCfg?.selected_printer_name || '');

  recordAuditLog(order.branch_id, staff, 'GENERATE_KOT', 'kot_ticket', kotId, undefined, { kotNum, ticketType, itemCount: kotItems.length });
  broadcastEvent('print_job_created', { printJobId: jobId, jobType: 'kot' });

  return db.prepare('SELECT * FROM kot_tickets WHERE id = ?').get(kotId) as Record<string, unknown>;
}

export function transitionOrderStatus(
  orderId: string,
  nextStatus: 'accepted' | 'preparing' | 'ready' | 'served' | 'completed' | 'cancelled',
  staff: AuthedStaff,
  reason = ''
) {
  const db = getDb();
  const res = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as {
      id: string;
      branch_id: string;
      status: string;
      table_id: string | null;
      session_id: string | null;
    } | undefined;
    if (!order) throw new Error('Order not found');

    const prevStatus = order.status;
    db.prepare("UPDATE orders SET status = ?, cancellation_reason = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextStatus,
      nextStatus === 'cancelled' ? reason : '',
      orderId
    );

    if (nextStatus === 'cancelled') {
      const items = db.prepare("SELECT id, item_name, quantity, stock_deducted FROM order_items WHERE order_id = ? AND status != 'cancelled'").all(orderId) as Array<{
        id: string;
        item_name: string;
        quantity: number;
        stock_deducted: number;
      }>;
      for (const it of items) {
        db.prepare("UPDATE order_items SET status = 'cancelled', cancellation_reason = ? WHERE id = ?").run(reason, it.id);
        if (it.stock_deducted) {
          reverseInventoryForOrderItem(db, it.id, staff.id, reason || 'Order cancelled');
        }
      }
      // Generate cancellation KOT if previous KOT existed
      const prevKot = db.prepare('SELECT table_label, source FROM kot_tickets WHERE order_id = ? LIMIT 1').get(orderId) as { table_label: string; source: string } | undefined;
      if (prevKot && items.length > 0) {
        const kotCountRow = db.prepare("SELECT COUNT(*) AS cnt FROM kot_tickets WHERE date(created_at) = date('now')").get() as { cnt: number };
        const kotNum = `KOT-CXL-${String((kotCountRow.cnt || 0) + 1).padStart(4, '0')}`;
        const kotId = `kot_${crypto.randomUUID()}`;
        const cxlItems = items.map((i) => ({ name: i.item_name, quantity: i.quantity, notes: reason }));
        db.prepare(`
          INSERT INTO kot_tickets (id, branch_id, kot_number, order_id, ticket_type, table_label, source, items_json, notes)
          VALUES (?, ?, ?, ?, 'CANCELLATION', ?, ?, ?, ?)
        `).run(kotId, order.branch_id, kotNum, orderId, prevKot.table_label, prevKot.source, JSON.stringify(cxlItems), reason);

        const nowCxlStr = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        const printerCfg = db.prepare('SELECT printer_width, selected_printer_name FROM business_settings WHERE branch_id = ?').get(order.branch_id) as {
          printer_width?: '58mm' | '80mm';
          selected_printer_name?: string;
        } | undefined;
        const cxlData = {
          kotNumber: kotNum,
          ticketType: 'CANCELLATION' as const,
          tableLabel: prevKot.table_label,
          source: prevKot.source,
          items: cxlItems,
          notes: reason,
          isDuplicate: false,
          createdAt: nowCxlStr,
        };
        const payloadText = formatKotText({ ...cxlData, paperWidth: printerCfg?.printer_width || '80mm' });
        const cxlJobId = `pj_${crypto.randomUUID()}`;
        db.prepare(`
          INSERT INTO print_jobs (id, branch_id, job_type, reference_id, is_duplicate, idempotency_key, payload_text, template_data_json, printer_name, status)
          VALUES (?, ?, 'cancellation', ?, 0, ?, ?, ?, ?, 'pending')
        `).run(cxlJobId, order.branch_id, kotId, `cxl_${kotId}`, payloadText, JSON.stringify(cxlData), printerCfg?.selected_printer_name || '');
        broadcastEvent('print_job_created', { printJobId: cxlJobId, jobType: 'cancellation' });
      }
    } else {
      db.prepare("UPDATE order_items SET status = ? WHERE order_id = ? AND status != 'cancelled'").run(nextStatus, orderId);
    }

    db.prepare(`
      INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by_staff_id, reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(`osh_${crypto.randomUUID()}`, orderId, prevStatus, nextStatus, staff.id, reason);

    let kot: Record<string, unknown> | null = null;
    const settings = db.prepare('SELECT stock_deduction_event FROM business_settings WHERE branch_id = ?').get(order.branch_id) as { stock_deduction_event: string } | undefined;

    if (nextStatus === 'accepted') {
      kot = generateKotForOrder(db, orderId, staff);
      if (!settings || settings.stock_deduction_event === 'accepted') {
        deductInventoryForOrder(db, orderId, staff.id);
      }
    } else if (nextStatus === 'completed') {
      if (settings?.stock_deduction_event === 'completed') {
        deductInventoryForOrder(db, orderId, staff.id);
      }
    }

    recordAuditLog(order.branch_id, staff, 'ORDER_STATUS_CHANGE', 'order', orderId, { status: prevStatus }, { status: nextStatus, reason });
    const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const updatedItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
    return { order: updatedOrder, items: updatedItems, kot };
  })();

  broadcastEvent('order_updated', res);
  return res;
}

export function cancelOrderItem(orderItemId: string, staff: AuthedStaff, reason: string) {
  const db = getDb();
  const res = db.transaction(() => {
    const oi = db.prepare('SELECT * FROM order_items WHERE id = ?').get(orderItemId) as {
      id: string;
      order_id: string;
      item_name: string;
      quantity: number;
      line_total: number;
      status: string;
      kot_printed: number;
      stock_deducted: number;
    } | undefined;
    if (!oi) throw new Error('Order item not found');
    if (oi.status === 'cancelled') throw new Error('Item already cancelled');

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(oi.order_id) as {
      id: string;
      branch_id: string;
      subtotal: number;
      source: string;
      table_id: string | null;
    };

    db.prepare("UPDATE order_items SET status = 'cancelled', cancellation_reason = ? WHERE id = ?").run(reason, orderItemId);

    // Recalculate order subtotal excluding cancelled items
    const sumRow = db.prepare("SELECT COALESCE(SUM(line_total), 0) AS total FROM order_items WHERE order_id = ? AND status != 'cancelled'").get(order.id) as { total: number };
    db.prepare("UPDATE orders SET subtotal = ?, updated_at = datetime('now') WHERE id = ?").run(Number(sumRow.total.toFixed(2)), order.id);

    if (oi.stock_deducted) {
      reverseInventoryForOrderItem(db, oi.id, staff.id, reason || 'Item cancelled');
    }

    if (oi.kot_printed) {
      const prevKot = db.prepare('SELECT table_label, source FROM kot_tickets WHERE order_id = ? LIMIT 1').get(order.id) as { table_label: string; source: string } | undefined;
      const kotCountRow = db.prepare("SELECT COUNT(*) AS cnt FROM kot_tickets WHERE date(created_at) = date('now')").get() as { cnt: number };
      const kotNum = `KOT-CXL-${String((kotCountRow.cnt || 0) + 1).padStart(4, '0')}`;
      const kotId = `kot_${crypto.randomUUID()}`;
      const tblLabel = prevKot?.table_label || order.source;
      const itemsArr = [{ name: oi.item_name, quantity: oi.quantity, notes: reason }];
      db.prepare(`
        INSERT INTO kot_tickets (id, branch_id, kot_number, order_id, ticket_type, table_label, source, items_json, notes)
        VALUES (?, ?, ?, ?, 'CANCELLATION', ?, ?, ?, ?)
      `).run(kotId, order.branch_id, kotNum, order.id, tblLabel, order.source, JSON.stringify(itemsArr), reason);

      const nowCxlStr = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
      const printerCfg = db.prepare('SELECT printer_width, selected_printer_name FROM business_settings WHERE branch_id = ?').get(order.branch_id) as {
        printer_width?: '58mm' | '80mm';
        selected_printer_name?: string;
      } | undefined;
      const cxlData = {
        kotNumber: kotNum,
        ticketType: 'CANCELLATION' as const,
        tableLabel: tblLabel,
        source: order.source,
        items: itemsArr,
        notes: reason,
        isDuplicate: false,
        createdAt: nowCxlStr,
      };
      const payloadText = formatKotText({ ...cxlData, paperWidth: printerCfg?.printer_width || '80mm' });
      const cxlJobId = `pj_${crypto.randomUUID()}`;
      db.prepare(`
        INSERT INTO print_jobs (id, branch_id, job_type, reference_id, is_duplicate, idempotency_key, payload_text, template_data_json, printer_name, status)
        VALUES (?, ?, 'cancellation', ?, 0, ?, ?, ?, ?, 'pending')
      `).run(cxlJobId, order.branch_id, kotId, `cxl_${kotId}`, payloadText, JSON.stringify(cxlData), printerCfg?.selected_printer_name || '');
      broadcastEvent('print_job_created', { printJobId: cxlJobId, jobType: 'cancellation' });
    }

    recordAuditLog(order.branch_id, staff, 'CANCEL_ORDER_ITEM', 'order_item', orderItemId, { status: oi.status }, { status: 'cancelled', reason });
    return { orderId: order.id, newSubtotal: Number(sumRow.total.toFixed(2)) };
  })();

  broadcastEvent('order_updated', res);
  return res;
}
