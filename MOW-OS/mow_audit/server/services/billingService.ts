import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDb } from '../db.ts';
import { recordAuditLog, type AuthedStaff } from '../auth.ts';
import { broadcastEvent } from '../realtime.ts';

export function maskMobileNumber(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${digits.slice(0, 2)}****${digits.slice(-4)}`;
}

export function formatReceiptText(params: {
  businessName: string;
  address: string;
  phone: string;
  fssai: string;
  billNumber: string;
  dateTime: string;
  tableOrToken: string;
  items: Array<{ item_name: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  discountAmount: number;
  rewardDiscount: number;
  taxLabel: string;
  taxRate: number;
  taxAmount: number;
  finalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  maskedMobile?: string;
  pointsEarned?: number;
  pointsBalance?: number;
  isDuplicate?: boolean;
  paperWidth?: '58mm' | '80mm';
}): string {
  const width = params.paperWidth === '58mm' ? 32 : 48;
  const center = (s: string) => {
    const clean = s.slice(0, width);
    const pad = Math.max(0, Math.floor((width - clean.length) / 2));
    return ' '.repeat(pad) + clean;
  };
  const twoCol = (left: string, right: string) => {
    const maxL = Math.max(1, width - right.length - 1);
    const l = left.slice(0, maxL);
    return `${l}${' '.repeat(Math.max(1, width - l.length - right.length))}${right}`;
  };

  const lines: string[] = [];
  lines.push('='.repeat(width));
  lines.push(center(params.businessName));
  lines.push(center('Stop. Scan. Eat. Refresh.'));
  if (params.isDuplicate) {
    lines.push(center('*** DUPLICATE REPRINT ***'));
  }
  if (params.address) lines.push(params.address.slice(0, width));
  if (params.phone) lines.push(center(`Ph: ${params.phone}`));
  if (params.fssai) lines.push(center(`FSSAI: ${params.fssai}`));
  lines.push('='.repeat(width));
  lines.push(`Bill: ${params.billNumber}`);
  lines.push(`Date: ${params.dateTime}`);
  lines.push(`Ref:  ${params.tableOrToken}`);
  lines.push('-'.repeat(width));
  lines.push(width <= 32 ? 'Item              Qty     Amount' : 'Item                          Qty         Amount');
  lines.push('-'.repeat(width));
  const nameCol = width - 4 - 10;
  for (const it of params.items) {
    const name = it.item_name.slice(0, nameCol).padEnd(nameCol, ' ');
    const qty = String(it.quantity).padStart(4, ' ');
    const amt = `Rs.${it.line_total.toFixed(0)}`.padStart(10, ' ');
    lines.push(`${name}${qty}${amt}`);
  }
  lines.push('-'.repeat(width));
  lines.push(twoCol('Subtotal:', `Rs.${params.subtotal.toFixed(2)}`));
  if (params.discountAmount > 0) {
    lines.push(twoCol('Discount:', `-Rs.${params.discountAmount.toFixed(2)}`));
  }
  if (params.rewardDiscount > 0) {
    lines.push(twoCol('MOW Rewards:', `-Rs.${params.rewardDiscount.toFixed(2)}`));
  }
  if (params.taxAmount > 0) {
    lines.push(twoCol(`${params.taxLabel} (${params.taxRate}%):`, `Rs.${params.taxAmount.toFixed(2)}`));
  }
  lines.push('='.repeat(width));
  lines.push(twoCol('TOTAL PAYABLE:', `Rs.${params.finalAmount.toFixed(2)}`));
  lines.push('='.repeat(width));
  lines.push(`Payment: ${params.paymentMethod.toUpperCase()} | ${params.paymentStatus.toUpperCase()}`);
  if (params.maskedMobile) {
    lines.push('-'.repeat(width));
    lines.push(center('MOW REWARDS (Eat. Earn. Repeat.)'));
    lines.push(twoCol('Member:', params.maskedMobile));
    lines.push(twoCol('Points Earned:', `+${params.pointsEarned ?? 0}`));
    lines.push(twoCol('Points Balance:', `${params.pointsBalance ?? 0}`));
  }
  lines.push('-'.repeat(width));
  lines.push(center('Thank you! Visit Again!'));
  lines.push('='.repeat(width));
  return lines.join('\n');
}

export function generateOrUpdateBill(params: {
  branchId: string;
  sessionId?: string | null;
  orderId?: string | null;
  discountPercent?: number;
  discountAmount?: number;
  discountReason?: string;
  customerMobile?: string;
  redeemMenuItemId?: string;
  staff: AuthedStaff;
}) {
  const db = getDb();

  return db.transaction(() => {
    const settings = db.prepare('SELECT * FROM business_settings WHERE branch_id = ?').get(params.branchId) as {
      tax_enabled: number;
      tax_label: string;
      tax_rate_percent: number;
      max_cashier_discount_percent: number;
      rewards_enabled: number;
      rewards_points_to_unlock: number;
      rewards_max_dish_price: number;
    };

    let validItems: Array<{
      id: string;
      order_id: string;
      menu_item_id: string;
      item_name: string;
      quantity: number;
      unit_price: number;
      line_total: number;
    }> = [];
    let tableId: string | null = null;

    if (params.sessionId) {
      const sess = db.prepare('SELECT * FROM table_sessions WHERE id = ?').get(params.sessionId) as { id: string; table_id: string; status: string } | undefined;
      if (!sess) throw new Error('Table session not found');
      tableId = sess.table_id;
      validItems = db.prepare(`
        SELECT oi.id, oi.order_id, oi.menu_item_id, oi.item_name, oi.quantity, oi.unit_price, oi.line_total
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.session_id = ? AND o.status != 'cancelled' AND oi.status != 'cancelled'
      `).all(params.sessionId) as typeof validItems;
    } else if (params.orderId) {
      const ord = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.orderId) as { id: string; table_id: string | null } | undefined;
      if (!ord) throw new Error('Order not found');
      tableId = ord.table_id;
      validItems = db.prepare(`
        SELECT oi.id, oi.order_id, oi.menu_item_id, oi.item_name, oi.quantity, oi.unit_price, oi.line_total
        FROM order_items oi
        WHERE oi.order_id = ? AND oi.status != 'cancelled'
      `).all(params.orderId) as typeof validItems;
    } else {
      throw new Error('sessionId or orderId is required');
    }

    if (validItems.length === 0) {
      throw new Error('No billable non-cancelled items found');
    }

    const subtotal = Number(validItems.reduce((acc, it) => acc + it.line_total, 0).toFixed(2));

    // Calculate discount with cashier cap enforcement
    let discountAmount = 0;
    if (params.discountAmount && params.discountAmount > 0) {
      discountAmount = Number(params.discountAmount);
    } else if (params.discountPercent && params.discountPercent > 0) {
      discountAmount = Number(((subtotal * params.discountPercent) / 100).toFixed(2));
    }
    const maxCashierDiscount = Number(((subtotal * (settings?.max_cashier_discount_percent ?? 10)) / 100).toFixed(2));
    if (params.staff.roleName === 'cashier' && discountAmount > maxCashierDiscount) {
      throw new Error(`Cashier discount cannot exceed ${settings?.max_cashier_discount_percent ?? 10}% (₹${maxCashierDiscount})`);
    }
    if (discountAmount > subtotal) discountAmount = subtotal;

    // Optional MOW Rewards customer & redemption check
    let customerId: string | null = null;
    let rewardDiscount = 0;
    let redeemItem: { id: string; name: string; price: number } | null = null;

    if (params.customerMobile && params.customerMobile.trim()) {
      const cleanMobile = params.customerMobile.replace(/\D/g, '');
      if (cleanMobile.length < 10) throw new Error('Valid 10-digit mobile number required for MOW Rewards');
      let cust = db.prepare('SELECT * FROM customers WHERE mobile_number = ?').get(cleanMobile) as {
        id: string;
        points_balance: number;
      } | undefined;
      if (!cust) {
        const newCustId = `cust_${crypto.randomUUID()}`;
        db.prepare(`
          INSERT INTO customers (id, branch_id, mobile_number, masked_mobile, consent_given)
          VALUES (?, ?, ?, ?, 1)
        `).run(newCustId, params.branchId, cleanMobile, maskMobileNumber(cleanMobile));
        cust = { id: newCustId, points_balance: 0 };
      }
      customerId = cust.id;

      if (params.redeemMenuItemId && settings?.rewards_enabled) {
        const pointsNeeded = settings.rewards_points_to_unlock || 10;
        const maxDishPrice = settings.rewards_max_dish_price || 100;
        if (cust.points_balance < pointsNeeded) {
          throw new Error(`Customer needs ${pointsNeeded} points to redeem a reward (has ${cust.points_balance})`);
        }
        const mItem = db.prepare('SELECT id, name, price FROM menu_items WHERE id = ?').get(params.redeemMenuItemId) as { id: string; name: string; price: number } | undefined;
        if (!mItem) throw new Error('Reward dish not found');
        if (mItem.price > maxDishPrice) {
          throw new Error(`Reward dish price (₹${mItem.price}) exceeds ₹${maxDishPrice} limit`);
        }
        // Check if item is actually in the bill
        const inBill = validItems.find((vi) => vi.menu_item_id === mItem.id);
        if (!inBill) {
          throw new Error(`Add '${mItem.name}' to the order before redeeming it as a reward`);
        }
        redeemItem = mItem;
        rewardDiscount = Math.min(mItem.price, subtotal - discountAmount);
      }
    }

    const taxableBase = Math.max(0, Number((subtotal - discountAmount - rewardDiscount).toFixed(2)));
    const taxRate = settings?.tax_enabled ? Number(settings.tax_rate_percent || 0) : 0;
    const taxAmount = Number(((taxableBase * taxRate) / 100).toFixed(2));
    const finalAmount = Number((taxableBase + taxAmount).toFixed(2));

    // Reuse existing pending bill if one exists for this session/order
    const existingPending = params.sessionId
      ? (db.prepare("SELECT id, bill_number FROM bills WHERE session_id = ? AND status = 'pending' LIMIT 1").get(params.sessionId) as { id: string; bill_number: string } | undefined)
      : (db.prepare("SELECT id, bill_number FROM bills WHERE order_id = ? AND status = 'pending' LIMIT 1").get(params.orderId) as { id: string; bill_number: string } | undefined);

    let billId: string;
    let billNumber: string;

    if (existingPending) {
      billId = existingPending.id;
      billNumber = existingPending.bill_number;
      db.prepare(`
        UPDATE bills SET
          customer_id = ?, subtotal = ?, discount_amount = ?, discount_reason = ?,
          reward_discount = ?, tax_label = ?, tax_rate_percent = ?, tax_amount = ?,
          final_amount = ?, created_by_staff_id = ?
        WHERE id = ?
      `).run(
        customerId, subtotal, discountAmount, params.discountReason || '',
        rewardDiscount, settings?.tax_label || 'GST', taxRate, taxAmount,
        finalAmount, params.staff.id, billId
      );
      db.prepare('DELETE FROM bill_items WHERE bill_id = ?').run(billId);
    } else {
      billId = `bill_${crypto.randomUUID()}`;
      const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM bills WHERE date(created_at) = date('now')").get() as { cnt: number };
      const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      billNumber = `BILL-${todayStr}-${String((countRow.cnt || 0) + 1).padStart(4, '0')}`;
      db.prepare(`
        INSERT INTO bills (
          id, branch_id, bill_number, session_id, order_id, table_id, customer_id,
          subtotal, discount_amount, discount_reason, reward_discount, tax_label, tax_rate_percent,
          tax_amount, final_amount, status, created_by_staff_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(
        billId, params.branchId, billNumber, params.sessionId ?? null, params.orderId ?? null,
        tableId, customerId, subtotal, discountAmount, params.discountReason || '',
        rewardDiscount, settings?.tax_label || 'GST', taxRate, taxAmount, finalAmount, params.staff.id
      );
    }

    const insertBI = db.prepare(`
      INSERT INTO bill_items (id, bill_id, order_item_id, item_name, quantity, unit_price, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const vi of validItems) {
      insertBI.run(`bi_${crypto.randomUUID()}`, billId, vi.id, vi.item_name, vi.quantity, vi.unit_price, vi.line_total);
    }

    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(billId);
    return { bill, items, redeemItem };
  })();
}

export function confirmBillPayment(params: {
  billId: string;
  paymentMethod: 'cash' | 'upi' | 'split';
  cashAmount: number;
  upiAmount: number;
  upiVerified: boolean;
  upiReference?: string;
  idempotencyKey: string;
  redeemMenuItemId?: string;
  staff: AuthedStaff;
}) {
  const db = getDb();

  const res = db.transaction(() => {
    if (!params.idempotencyKey) {
      throw new Error('idempotencyKey is required');
    }

    // Prevent duplicate payment via idempotencyKey
    const existingPayment = db.prepare('SELECT id FROM payments WHERE idempotency_key = ?').get(params.idempotencyKey);
    if (existingPayment) {
      const err = new Error('Duplicate payment confirmation rejected');
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(params.billId) as {
      id: string;
      branch_id: string;
      bill_number: string;
      session_id: string | null;
      order_id: string | null;
      table_id: string | null;
      customer_id: string | null;
      subtotal: number;
      discount_amount: number;
      reward_discount: number;
      tax_label: string;
      tax_rate_percent: number;
      tax_amount: number;
      final_amount: number;
      status: string;
    } | undefined;
    if (!bill) throw new Error('Bill not found');

    // Prevent paying an already paid bill
    if (bill.status === 'paid') {
      const err = new Error('Bill is already paid — duplicate payment rejected');
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }
    if (bill.status === 'voided' || bill.status === 'refunded') {
      throw new Error(`Cannot pay a ${bill.status} bill`);
    }

    const cashAmt = Number(params.cashAmount || 0);
    const upiAmt = Number(params.upiAmount || 0);
    if (cashAmt < 0 || upiAmt < 0) throw new Error('Payment amounts cannot be negative');

    const totalPaid = Number((cashAmt + upiAmt).toFixed(2));
    if (Math.abs(totalPaid - bill.final_amount) > 0.01) {
      throw new Error(`Payment amount (₹${totalPaid}) must match bill total (₹${bill.final_amount})`);
    }

    if ((params.paymentMethod === 'upi' || params.paymentMethod === 'split') && upiAmt > 0 && !params.upiVerified) {
      throw new Error('Cashier must manually verify UPI receipt before confirming payment');
    }

    const paymentId = `pay_${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO payments (
        id, bill_id, payment_method, cash_amount, upi_amount, total_paid,
        upi_verified, upi_reference, status, idempotency_key, processed_by_staff_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
    `).run(
      paymentId,
      bill.id,
      params.paymentMethod,
      cashAmt,
      upiAmt,
      totalPaid,
      params.upiVerified ? 1 : 0,
      params.upiReference || '',
      params.idempotencyKey,
      params.staff.id
    );

    db.prepare("UPDATE bills SET status = 'paid', paid_at = datetime('now') WHERE id = ?").run(bill.id);

    // MOW Rewards: Redemption & Point Earning
    let pointsEarned = 0;
    let pointsBalance = 0;
    let maskedMobile: string | undefined;

    const settings = db.prepare('SELECT * FROM business_settings WHERE branch_id = ?').get(bill.branch_id) as {
      rewards_enabled: number;
      rewards_min_bill: number;
      rewards_points_to_unlock: number;
      rewards_max_dish_price: number;
      rewards_daily_limit: number;
      rewards_expiry_days: number;
    };

    if (bill.customer_id && settings?.rewards_enabled) {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(bill.customer_id) as {
        id: string;
        masked_mobile: string;
        points_balance: number;
        total_visits: number;
        total_spent: number;
      };
      maskedMobile = cust.masked_mobile;
      pointsBalance = cust.points_balance;

      // Handle reward redemption if reward_discount > 0 or redeemMenuItemId specified
      const ptsRequired = settings.rewards_points_to_unlock || 10;
      if (bill.reward_discount > 0 && params.redeemMenuItemId) {
        if (pointsBalance < ptsRequired) {
          throw new Error('Insufficient MOW Rewards points for redemption');
        }
        const mItem = db.prepare('SELECT id, name, price FROM menu_items WHERE id = ?').get(params.redeemMenuItemId) as { id: string; name: string; price: number } | undefined;
        if (mItem && mItem.price <= (settings.rewards_max_dish_price || 100)) {
          const redemptionId = `red_${crypto.randomUUID()}`;
          db.prepare(`
            INSERT INTO reward_redemptions (id, customer_id, bill_id, menu_item_id, item_name, discount_value, points_deducted)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(redemptionId, cust.id, bill.id, mItem.id, mItem.name, bill.reward_discount, ptsRequired);

          pointsBalance -= ptsRequired;
          db.prepare(`
            INSERT INTO loyalty_ledger (id, customer_id, bill_id, redemption_id, entry_type, points_delta, balance_after, notes)
            VALUES (?, ?, ?, ?, 'redeem', ?, ?, ?)
          `).run(`ll_${crypto.randomUUID()}`, cust.id, bill.id, redemptionId, -ptsRequired, pointsBalance, `Redeemed ${mItem.name}`);
        }
      }

      // Earn 1 point per eligible paid visit >= rewards_min_bill (₹100)
      const minBill = settings.rewards_min_bill ?? 100;
      if (bill.final_amount >= minBill) {
        const earnedToday = db.prepare(`
          SELECT COUNT(*) AS cnt FROM loyalty_ledger
          WHERE customer_id = ? AND entry_type = 'earn' AND date(created_at) = date('now')
        `).get(cust.id) as { cnt: number };

        if ((earnedToday.cnt || 0) < (settings.rewards_daily_limit || 3)) {
          pointsEarned = 1;
          pointsBalance += 1;
          const expDate = new Date(Date.now() + (settings.rewards_expiry_days || 180) * 86400000).toISOString();
          db.prepare(`
            INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, balance_after, notes, expires_at)
            VALUES (?, ?, ?, 'earn', 1, ?, ?, ?)
          `).run(`ll_${crypto.randomUUID()}`, cust.id, bill.id, pointsBalance, `Bill ${bill.bill_number} (₹${bill.final_amount})`, expDate);
        }
      }

      db.prepare(`
        UPDATE customers
        SET points_balance = ?, total_visits = total_visits + 1, total_spent = total_spent + ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(pointsBalance, bill.final_amount, cust.id);
    }

    // Close active table session, invalidate token, and release table
    if (bill.session_id) {
      db.prepare(`
        UPDATE table_sessions
        SET status = 'closed', session_token = NULL, bill_requested = 0, staff_called = 0, closed_at = datetime('now')
        WHERE id = ?
      `).run(bill.session_id);

      db.prepare("UPDATE orders SET status = 'completed', updated_at = datetime('now') WHERE session_id = ? AND status != 'cancelled'").run(bill.session_id);
      db.prepare("UPDATE order_items SET status = 'served' WHERE order_id IN (SELECT id FROM orders WHERE session_id = ?) AND status != 'cancelled'").run(bill.session_id);
    } else if (bill.order_id) {
      db.prepare("UPDATE orders SET status = 'completed', updated_at = datetime('now') WHERE id = ? AND status != 'cancelled'").run(bill.order_id);
    }

    if (bill.table_id) {
      db.prepare("UPDATE tables SET status = 'available' WHERE id = ?").run(bill.table_id);
    }

    // Queue final customer thermal receipt print job
    const biz = db.prepare('SELECT * FROM businesses LIMIT 1').get() as {
      name: string;
      address: string;
      phone: string;
      fssai_number: string;
    };
    const billItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(bill.id) as Array<{
      item_name: string;
      quantity: number;
      unit_price: number;
      line_total: number;
    }>;
    const tblRow = bill.table_id ? (db.prepare('SELECT label FROM tables WHERE id = ?').get(bill.table_id) as { label: string } | undefined) : undefined;

    const printerCfg = db.prepare('SELECT printer_width, selected_printer_name FROM business_settings WHERE branch_id = ?').get(bill.branch_id) as {
      printer_width?: '58mm' | '80mm';
      selected_printer_name?: string;
    } | undefined;

    const receiptTemplateData = {
      businessName: biz?.name || 'MEALS ON WHEELS',
      address: biz?.address || '',
      phone: biz?.phone || '',
      fssai: biz?.fssai_number || '',
      billNumber: bill.bill_number,
      dateTime: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      tableOrToken: tblRow?.label || 'Takeaway / Counter',
      items: billItems,
      subtotal: bill.subtotal,
      discountAmount: bill.discount_amount,
      rewardDiscount: bill.reward_discount,
      taxLabel: bill.tax_label,
      taxRate: bill.tax_rate_percent,
      taxAmount: bill.tax_amount,
      finalAmount: bill.final_amount,
      paymentMethod: params.paymentMethod,
      paymentStatus: 'PAID',
      maskedMobile,
      pointsEarned,
      pointsBalance,
      isDuplicate: false,
    };

    const receiptText = formatReceiptText({
      ...receiptTemplateData,
      paperWidth: printerCfg?.printer_width || '80mm',
    });

    const printJobId = `pj_${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO print_jobs (id, branch_id, job_type, reference_id, is_duplicate, idempotency_key, payload_text, template_data_json, printer_name, status)
      VALUES (?, ?, 'receipt', ?, 0, ?, ?, ?, ?, 'pending')
    `).run(printJobId, bill.branch_id, bill.id, `receipt_${bill.id}`, receiptText, JSON.stringify(receiptTemplateData), printerCfg?.selected_printer_name || '');

    recordAuditLog(bill.branch_id, params.staff, 'CONFIRM_PAYMENT', 'bill', bill.id, { status: 'pending' }, {
      status: 'paid',
      paymentMethod: params.paymentMethod,
      totalPaid,
      pointsEarned,
    });

    return {
      bill: db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id),
      payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId),
      receiptText,
      receiptTemplateData,
      printJobId,
      rewards: maskedMobile ? { maskedMobile, pointsEarned, pointsBalance } : null,
    };
  })();

  broadcastEvent('bill_paid', res);
  broadcastEvent('print_job_created', { printJobId: res.printJobId, jobType: 'receipt' });
  return res;
}
