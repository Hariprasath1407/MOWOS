import crypto from 'crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import {
  hashPassword,
  requireAuth,
  requirePermission,
  requireRole,
  recordAuditLog,
  type AuthedRequest,
} from '../auth.ts';
import { broadcastEvent } from '../realtime.ts';

export const backofficeRoutes = Router();

// --- MENU MANAGEMENT ---

backofficeRoutes.get('/menu', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const categories = db.prepare('SELECT * FROM menu_categories WHERE branch_id = ? ORDER BY sort_order ASC').all(req.staff!.branchId);
  const items = db.prepare('SELECT * FROM menu_items WHERE branch_id = ? ORDER BY sort_order ASC').all(req.staff!.branchId);
  const combos = db.prepare('SELECT * FROM combo_components').all();
  res.json({ categories, items, combos });
});

backofficeRoutes.post('/menu/categories', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, nameTa, sortOrder } = req.body;
  if (!name?.trim()) {
    res.status(400).json({ error: 'Category name required' });
    return;
  }
  const id = `cat_${crypto.randomUUID()}`;
  db.prepare('INSERT INTO menu_categories (id, branch_id, name, name_ta, sort_order) VALUES (?, ?, ?, ?, ?)').run(
    id, req.staff!.branchId, name.trim(), nameTa || '', Number(sortOrder || 99)
  );
  recordAuditLog(req.staff!.branchId, req.staff, 'CREATE_CATEGORY', 'menu_category', id, undefined, { name });
  broadcastEvent('menu_updated', { categoryId: id });
  res.status(201).json({ category: db.prepare('SELECT * FROM menu_categories WHERE id = ?').get(id) });
});

backofficeRoutes.patch('/menu/categories/:id', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, nameTa, sortOrder, isActive } = req.body;
  const ex = db.prepare('SELECT * FROM menu_categories WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!ex) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  db.prepare('UPDATE menu_categories SET name = ?, name_ta = ?, sort_order = ?, is_active = ? WHERE id = ?').run(
    name ?? ex.name, nameTa ?? ex.name_ta, sortOrder ?? ex.sort_order, isActive !== undefined ? (isActive ? 1 : 0) : ex.is_active, req.params.id
  );
  broadcastEvent('menu_updated', { categoryId: req.params.id });
  res.json({ category: db.prepare('SELECT * FROM menu_categories WHERE id = ?').get(req.params.id) });
});

backofficeRoutes.delete('/menu/categories/:id', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const itemsCount = db.prepare('SELECT COUNT(*) AS cnt FROM menu_items WHERE category_id = ?').get(req.params.id) as { cnt: number };
  if (itemsCount.cnt > 0) {
    res.status(400).json({ error: `Cannot delete category with ${itemsCount.cnt} menu items. Move or delete items first.` });
    return;
  }
  db.prepare('DELETE FROM menu_categories WHERE id = ?').run(req.params.id);
  broadcastEvent('menu_updated', {});
  res.json({ ok: true });
});

backofficeRoutes.post('/menu/items', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body;
  if (!b.name?.trim() || !b.categoryId || b.price === undefined) {
    res.status(400).json({ error: 'name, categoryId, and price are required' });
    return;
  }
  const id = `item_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO menu_items (
      id, branch_id, category_id, name, name_ta, description, description_ta, price,
      offline_price, online_price, food_cost, veg_type, prep_time_minutes, is_sold_out,
      is_combo, is_active, available_from, available_to, image_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    id, req.staff!.branchId, b.categoryId, b.name.trim(), b.nameTa || '',
    b.description || '', b.descriptionTa || '', Number(b.price),
    b.offlinePrice != null && b.offlinePrice !== '' ? Number(b.offlinePrice) : null,
    b.onlinePrice != null && b.onlinePrice !== '' ? Number(b.onlinePrice) : null,
    Number(b.foodCost || 0), b.vegType || 'veg', Number(b.prepTimeMinutes || 8),
    b.isSoldOut ? 1 : 0, b.isCombo ? 1 : 0, b.availableFrom || '', b.availableTo || '', b.imageUrl || ''
  );

  if (b.isCombo && Array.isArray(b.comboComponents)) {
    const ins = db.prepare('INSERT INTO combo_components (id, combo_item_id, component_name, quantity) VALUES (?, ?, ?, ?)');
    for (const c of b.comboComponents) {
      if (c.componentName) {
        ins.run(`comp_${crypto.randomUUID()}`, id, c.componentName, Number(c.quantity || 1));
      }
    }
  }

  recordAuditLog(req.staff!.branchId, req.staff, 'CREATE_MENU_ITEM', 'menu_item', id, undefined, { name: b.name, price: b.price });
  broadcastEvent('menu_updated', { itemId: id });
  res.status(201).json({ item: db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id) });
});

backofficeRoutes.patch('/menu/items/:id', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const ex = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!ex) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  const b = req.body;
  db.prepare(`
    UPDATE menu_items SET
      category_id = ?, name = ?, name_ta = ?, description = ?, description_ta = ?,
      price = ?, offline_price = ?, online_price = ?, food_cost = ?, veg_type = ?,
      prep_time_minutes = ?, is_sold_out = ?, is_combo = ?, is_active = ?,
      available_from = ?, available_to = ?, image_url = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.categoryId ?? ex.category_id,
    b.name ?? ex.name,
    b.nameTa ?? ex.name_ta,
    b.description ?? ex.description,
    b.descriptionTa ?? ex.description_ta,
    b.price !== undefined ? Number(b.price) : ex.price,
    b.offlinePrice !== undefined ? (b.offlinePrice === '' || b.offlinePrice == null ? null : Number(b.offlinePrice)) : ex.offline_price,
    b.onlinePrice !== undefined ? (b.onlinePrice === '' || b.onlinePrice == null ? null : Number(b.onlinePrice)) : ex.online_price,
    b.foodCost !== undefined ? Number(b.foodCost) : ex.food_cost,
    b.vegType ?? ex.veg_type,
    b.prepTimeMinutes !== undefined ? Number(b.prepTimeMinutes) : ex.prep_time_minutes,
    b.isSoldOut !== undefined ? (b.isSoldOut ? 1 : 0) : ex.is_sold_out,
    b.isCombo !== undefined ? (b.isCombo ? 1 : 0) : ex.is_combo,
    b.isActive !== undefined ? (b.isActive ? 1 : 0) : ex.is_active,
    b.availableFrom ?? ex.available_from,
    b.availableTo ?? ex.available_to,
    b.imageUrl ?? ex.image_url,
    req.params.id
  );

  if (Array.isArray(b.comboComponents)) {
    db.prepare('DELETE FROM combo_components WHERE combo_item_id = ?').run(req.params.id);
    const ins = db.prepare('INSERT INTO combo_components (id, combo_item_id, component_name, quantity) VALUES (?, ?, ?, ?)');
    for (const c of b.comboComponents) {
      if (c.componentName) {
        ins.run(`comp_${crypto.randomUUID()}`, req.params.id, c.componentName, Number(c.quantity || 1));
      }
    }
  }

  recordAuditLog(req.staff!.branchId, req.staff, 'UPDATE_MENU_ITEM', 'menu_item', String(req.params.id), { price: ex.price, name: ex.name }, { price: b.price ?? ex.price, name: b.name ?? ex.name });
  broadcastEvent('menu_updated', { itemId: req.params.id });
  res.json({ item: db.prepare('SELECT * FROM menu_items WHERE id = ?').get(req.params.id) });
});

backofficeRoutes.post('/menu/import-csv', requireAuth, requirePermission('menu'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { rows } = req.body as {
    rows: Array<{ name: string; category: string; price: number; veg_type?: string; name_ta?: string; food_cost?: number }>;
  };
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'CSV rows required' });
    return;
  }

  let imported = 0;
  db.transaction(() => {
    for (const r of rows) {
      if (!r.name || !r.category || isNaN(Number(r.price))) continue;
      let cat = db.prepare('SELECT id FROM menu_categories WHERE lower(name) = lower(?) AND branch_id = ?').get(r.category.trim(), req.staff!.branchId) as { id: string } | undefined;
      if (!cat) {
        const cid = `cat_${crypto.randomUUID()}`;
        db.prepare('INSERT INTO menu_categories (id, branch_id, name, sort_order) VALUES (?, ?, ?, 99)').run(cid, req.staff!.branchId, r.category.trim());
        cat = { id: cid };
      }
      const existingItem = db.prepare('SELECT id FROM menu_items WHERE lower(name) = lower(?) AND branch_id = ?').get(r.name.trim(), req.staff!.branchId) as { id: string } | undefined;
      if (existingItem) {
        db.prepare('UPDATE menu_items SET price = ?, name_ta = COALESCE(NULLIF(?, ""), name_ta), food_cost = ? WHERE id = ?').run(
          Number(r.price), r.name_ta || '', Number(r.food_cost || 0), existingItem.id
        );
      } else {
        db.prepare(`
          INSERT INTO menu_items (id, branch_id, category_id, name, name_ta, price, food_cost, veg_type)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          `item_${crypto.randomUUID()}`, req.staff!.branchId, cat.id, r.name.trim(),
          r.name_ta || '', Number(r.price), Number(r.food_cost || 0),
          r.veg_type === 'non_veg' || r.veg_type === 'egg' ? r.veg_type : 'veg'
        );
      }
      imported++;
    }
  })();
  broadcastEvent('menu_updated', {});
  res.json({ imported });
});

// --- INVENTORY & RECIPES ---

backofficeRoutes.get('/inventory', requireAuth, requirePermission('inventory'), (req: AuthedRequest, res) => {
  const db = getDb();
  const items = db.prepare(`
    SELECT i.*, s.name AS supplier_name
    FROM inventory_items i
    LEFT JOIN suppliers s ON s.id = i.supplier_id
    WHERE i.branch_id = ?
    ORDER BY i.name ASC
  `).all(req.staff!.branchId);

  const movements = db.prepare(`
    SELECT sm.*, i.name AS item_name, i.unit, st.name AS staff_name
    FROM stock_movements sm
    JOIN inventory_items i ON i.id = sm.inventory_item_id
    LEFT JOIN staff st ON st.id = sm.staff_id
    ORDER BY sm.created_at DESC
    LIMIT 100
  `).all();

  const recipes = db.prepare(`
    SELECT r.id AS recipe_id, r.menu_item_id, m.name AS menu_item_name,
           ri.id AS ingredient_id, ri.inventory_item_id, ii.name AS inventory_name, ii.unit, ri.quantity_per_unit
    FROM recipes r
    JOIN menu_items m ON m.id = r.menu_item_id
    JOIN recipe_ingredients ri ON ri.recipe_id = r.id
    JOIN inventory_items ii ON ii.id = ri.inventory_item_id
  `).all();

  res.json({ items, movements, recipes });
});

backofficeRoutes.post('/inventory/items', requireAuth, requirePermission('inventory'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, category, unit, currentStock, reorderLevel, unitCost, expiryDate, isPreparedBatch, supplierId } = req.body;
  if (!name?.trim()) {
    res.status(400).json({ error: 'Item name required' });
    return;
  }
  const id = `inv_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO inventory_items (id, branch_id, name, category, unit, current_stock, reorder_level, unit_cost, expiry_date, is_prepared_batch, supplier_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, req.staff!.branchId, name.trim(), category || 'Ingredients', unit || 'kg',
    Number(currentStock || 0), Number(reorderLevel || 5), Number(unitCost || 0),
    expiryDate || '', isPreparedBatch ? 1 : 0, supplierId || null
  );
  res.status(201).json({ item: db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id) });
});

backofficeRoutes.post('/inventory/adjust', requireAuth, requirePermission('inventory'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { inventoryItemId, movementType, quantityDelta, notes } = req.body as {
    inventoryItemId: string;
    movementType: 'wastage' | 'adjustment' | 'batch_prep';
    quantityDelta: number;
    notes?: string;
  };
  const delta = Number(quantityDelta);
  if (!inventoryItemId || !delta || isNaN(delta)) {
    res.status(400).json({ error: 'Valid item and quantity required' });
    return;
  }

  db.transaction(() => {
    const inv = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(inventoryItemId) as { id: string; current_stock: number; name: string } | undefined;
    if (!inv) throw new Error('Inventory item not found');
    const actualDelta = movementType === 'wastage' ? -Math.abs(delta) : delta;
    const next = Number((inv.current_stock + actualDelta).toFixed(3));
    db.prepare("UPDATE inventory_items SET current_stock = ?, updated_at = datetime('now') WHERE id = ?").run(next, inv.id);
    db.prepare(`
      INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, balance_after, notes, staff_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(`sm_${crypto.randomUUID()}`, inv.id, movementType, actualDelta, next, notes || '', req.staff!.id);
    recordAuditLog(req.staff!.branchId, req.staff, 'INVENTORY_ADJUST', 'inventory_item', inv.id, { stock: inv.current_stock }, { stock: next, movementType, notes });
  })();

  res.json({ ok: true });
});

backofficeRoutes.post('/inventory/recipes', requireAuth, requirePermission('inventory'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { menuItemId, ingredients } = req.body as {
    menuItemId: string;
    ingredients: Array<{ inventoryItemId: string; quantityPerUnit: number }>;
  };
  if (!menuItemId || !Array.isArray(ingredients)) {
    res.status(400).json({ error: 'menuItemId and ingredients required' });
    return;
  }

  db.transaction(() => {
    let rec = db.prepare('SELECT id FROM recipes WHERE menu_item_id = ?').get(menuItemId) as { id: string } | undefined;
    if (!rec) {
      const recId = `rec_${crypto.randomUUID()}`;
      db.prepare('INSERT INTO recipes (id, menu_item_id) VALUES (?, ?)').run(recId, menuItemId);
      rec = { id: recId };
    }
    db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(rec.id);
    const ins = db.prepare('INSERT INTO recipe_ingredients (id, recipe_id, inventory_item_id, quantity_per_unit) VALUES (?, ?, ?, ?)');
    for (const ing of ingredients) {
      if (ing.inventoryItemId && Number(ing.quantityPerUnit) > 0) {
        ins.run(`ri_${crypto.randomUUID()}`, rec.id, ing.inventoryItemId, Number(ing.quantityPerUnit));
      }
    }
  })();

  res.json({ ok: true });
});

// --- SUPPLIERS & PURCHASES ---

backofficeRoutes.get('/purchases', requireAuth, requirePermission('purchases'), (req: AuthedRequest, res) => {
  const db = getDb();
  const suppliers = db.prepare('SELECT * FROM suppliers WHERE branch_id = ? ORDER BY name ASC').all(req.staff!.branchId);
  const purchases = db.prepare(`
    SELECT p.*, s.name AS supplier_name
    FROM purchases p
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.branch_id = ?
    ORDER BY p.purchase_date DESC, p.created_at DESC
  `).all(req.staff!.branchId) as Array<{ id: string }>;
  const getItems = db.prepare(`
    SELECT pi.*, i.name AS item_name, i.unit
    FROM purchase_items pi
    JOIN inventory_items i ON i.id = pi.inventory_item_id
    WHERE pi.purchase_id = ?
  `);
  res.json({
    suppliers,
    purchases: purchases.map((p) => ({ ...p, items: getItems.all(p.id) })),
  });
});

backofficeRoutes.post('/suppliers', requireAuth, requirePermission('purchases'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, contactPerson, phone, email, address, gstNumber } = req.body;
  if (!name?.trim()) {
    res.status(400).json({ error: 'Supplier name required' });
    return;
  }
  const id = `sup_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO suppliers (id, branch_id, name, contact_person, phone, email, address, gst_number)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.staff!.branchId, name.trim(), contactPerson || '', phone || '', email || '', address || '', gstNumber || '');
  res.status(201).json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) });
});

backofficeRoutes.post('/purchases', requireAuth, requirePermission('purchases'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { supplierId, invoiceNumber, purchaseDate, paidAmount, notes, items, updateStock } = req.body as {
    supplierId: string;
    invoiceNumber?: string;
    purchaseDate: string;
    paidAmount?: number;
    notes?: string;
    updateStock?: boolean;
    items: Array<{ inventoryItemId: string; quantity: number; unitPrice: number }>;
  };
  if (!supplierId || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Supplier and purchase items required' });
    return;
  }

  const purchaseId = `pur_${crypto.randomUUID()}`;
  db.transaction(() => {
    let total = 0;
    for (const it of items) {
      total += Number(it.quantity) * Number(it.unitPrice);
    }
    total = Number(total.toFixed(2));
    const paid = Number(paidAmount || 0);
    const status = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

    db.prepare(`
      INSERT INTO purchases (id, branch_id, supplier_id, invoice_number, purchase_date, total_amount, paid_amount, payment_status, notes, created_by_staff_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(purchaseId, req.staff!.branchId, supplierId, invoiceNumber || '', purchaseDate || new Date().toISOString().slice(0, 10), total, paid, status, notes || '', req.staff!.id);

    const insItem = db.prepare('INSERT INTO purchase_items (id, purchase_id, inventory_item_id, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?)');
    for (const it of items) {
      const qty = Number(it.quantity);
      const price = Number(it.unitPrice);
      const lineTotal = Number((qty * price).toFixed(2));
      insItem.run(`pi_${crypto.randomUUID()}`, purchaseId, it.inventoryItemId, qty, price, lineTotal);

      if (updateStock !== false) {
        const inv = db.prepare('SELECT current_stock FROM inventory_items WHERE id = ?').get(it.inventoryItemId) as { current_stock: number };
        const nextStock = Number((inv.current_stock + qty).toFixed(3));
        db.prepare("UPDATE inventory_items SET current_stock = ?, unit_cost = ?, updated_at = datetime('now') WHERE id = ?").run(nextStock, price, it.inventoryItemId);
        db.prepare(`
          INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, notes, staff_id)
          VALUES (?, ?, 'purchase', ?, ?, 'purchase', ?, ?, ?)
        `).run(`sm_${crypto.randomUUID()}`, it.inventoryItemId, qty, nextStock, purchaseId, `Purchase ${invoiceNumber || purchaseId}`, req.staff!.id);
      }
    }
    recordAuditLog(req.staff!.branchId, req.staff, 'CREATE_PURCHASE', 'purchase', purchaseId, undefined, { total, status });
  })();

  res.status(201).json({ purchase: db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) });
});

backofficeRoutes.patch('/purchases/:id/pay', requireAuth, requirePermission('purchases'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { paidAmount } = req.body;
  const pur = db.prepare('SELECT total_amount FROM purchases WHERE id = ?').get(req.params.id) as { total_amount: number } | undefined;
  if (!pur) {
    res.status(404).json({ error: 'Purchase not found' });
    return;
  }
  const paid = Number(paidAmount);
  const status = paid >= pur.total_amount ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  db.prepare('UPDATE purchases SET paid_amount = ?, payment_status = ? WHERE id = ?').run(paid, status, req.params.id);
  res.json({ ok: true });
});

// --- EXPENSES, LOANS & FINANCE ---

backofficeRoutes.get('/expenses', requireAuth, requirePermission('expenses'), (req: AuthedRequest, res) => {
  const db = getDb();
  const expenses = db.prepare('SELECT * FROM expenses WHERE branch_id = ? ORDER BY expense_date DESC, created_at DESC').all(req.staff!.branchId);
  res.json({ expenses });
});

backofficeRoutes.post('/expenses', requireAuth, requirePermission('expenses'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { category, description, amount, expenseDate, paymentMode, isCapex } = req.body;
  if (!category || !description || !amount) {
    res.status(400).json({ error: 'Category, description, and amount required' });
    return;
  }
  const id = `exp_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO expenses (id, branch_id, category, description, amount, expense_date, payment_mode, is_capex, created_by_staff_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, req.staff!.branchId, category, description, Number(amount),
    expenseDate || new Date().toISOString().slice(0, 10), paymentMode || 'cash',
    isCapex || category === 'Capital Expenditure' ? 1 : 0, req.staff!.id
  );
  recordAuditLog(req.staff!.branchId, req.staff, 'CREATE_EXPENSE', 'expense', id, undefined, { category, amount });
  res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) });
});

backofficeRoutes.get('/finance', requireAuth, requirePermission('finance'), (req: AuthedRequest, res) => {
  const db = getDb();
  const branchId = req.staff!.branchId;
  const loans = db.prepare('SELECT * FROM loans WHERE branch_id = ? ORDER BY created_at DESC').all(branchId);
  const loanPayments = db.prepare(`
    SELECT lp.*, l.lender_name
    FROM loan_payments lp JOIN loans l ON l.id = lp.loan_id
    ORDER BY lp.payment_date DESC
  `).all();
  const deliveryOrders = db.prepare(`
    SELECT d.*, o.order_number, o.created_at
    FROM delivery_orders d JOIN orders o ON o.id = d.order_id
    WHERE o.branch_id = ?
    ORDER BY o.created_at DESC
  `).all(branchId);

  // Financial breakdown avoiding double-counting purchases vs recipe food cost
  const revRow = db.prepare("SELECT COALESCE(SUM(final_amount), 0) AS revenue FROM bills WHERE branch_id = ? AND status = 'paid'").get(branchId) as { revenue: number };
  const cashRow = db.prepare(`
    SELECT COALESCE(SUM(p.cash_amount), 0) AS cash, COALESCE(SUM(p.upi_amount), 0) AS upi
    FROM payments p JOIN bills b ON b.id = p.bill_id
    WHERE b.branch_id = ? AND p.status = 'completed'
  `).get(branchId) as { cash: number; upi: number };

  // Theoretical COGS (Food Cost) from sold items' configured food_cost
  const cogsRow = db.prepare(`
    SELECT COALESCE(SUM(oi.quantity * m.food_cost), 0) AS food_cost
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN menu_items m ON m.id = oi.menu_item_id
    WHERE o.branch_id = ? AND o.status != 'cancelled' AND oi.status != 'cancelled'
      AND o.id IN (SELECT DISTINCT COALESCE(order_id, o.id) FROM bills WHERE status = 'paid' UNION SELECT o2.id FROM orders o2 JOIN bills b2 ON b2.session_id = o2.session_id WHERE b2.status = 'paid')
  `).get(branchId) as { food_cost: number };

  // Operating expenses exclude 'Ingredients' (to prevent double-counting with COGS) and exclude 'Capital Expenditure'
  const opexRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS opex FROM expenses
    WHERE branch_id = ? AND is_capex = 0 AND category != 'Ingredients'
  `).get(branchId) as { opex: number };
  const capexRow = db.prepare('SELECT COALESCE(SUM(amount), 0) AS capex FROM expenses WHERE branch_id = ? AND is_capex = 1').get(branchId) as { capex: number };
  const purchaseCashOut = db.prepare('SELECT COALESCE(SUM(paid_amount), 0) AS paid FROM purchases WHERE branch_id = ?').get(branchId) as { paid: number };
  const loanRepaidRow = db.prepare(`
    SELECT COALESCE(SUM(lp.principal_paid), 0) AS principal, COALESCE(SUM(lp.interest_paid), 0) AS interest
    FROM loan_payments lp JOIN loans l ON l.id = lp.loan_id WHERE l.branch_id = ?
  `).get(branchId) as { principal: number; interest: number };

  const revenue = Number(revRow.revenue.toFixed(2));
  const foodCost = Number(cogsRow.food_cost.toFixed(2));
  const operatingExpenses = Number((opexRow.opex + loanRepaidRow.interest).toFixed(2));
  const netProfit = Number((revenue - foodCost - operatingExpenses).toFixed(2));

  res.json({
    summary: {
      revenue,
      foodCost,
      operatingExpenses,
      capitalExpenditure: Number(capexRow.capex.toFixed(2)),
      loanPrincipalRepaid: Number(loanRepaidRow.principal.toFixed(2)),
      loanInterestPaid: Number(loanRepaidRow.interest.toFixed(2)),
      ingredientPurchasesPaid: Number(purchaseCashOut.paid.toFixed(2)),
      netProfit,
      cashCollections: Number(cashRow.cash.toFixed(2)),
      upiCollections: Number(cashRow.upi.toFixed(2)),
    },
    loans,
    loanPayments,
    deliveryOrders,
  });
});

backofficeRoutes.post('/finance/loans', requireAuth, requirePermission('finance'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { lenderName, loanType, principalAmount, interestRatePercent, emiAmount, emiDueDay, startDate, notes } = req.body;
  if (!lenderName || !principalAmount) {
    res.status(400).json({ error: 'Lender and principal amount required' });
    return;
  }
  const id = `loan_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO loans (id, branch_id, lender_name, loan_type, principal_amount, interest_rate_percent, emi_amount, emi_due_day, outstanding_principal, start_date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, req.staff!.branchId, lenderName, loanType || 'Business Loan', Number(principalAmount),
    Number(interestRatePercent || 0), Number(emiAmount || 0), Number(emiDueDay || 5),
    Number(principalAmount), startDate || new Date().toISOString().slice(0, 10), notes || ''
  );
  res.status(201).json({ loan: db.prepare('SELECT * FROM loans WHERE id = ?').get(id) });
});

backofficeRoutes.post('/finance/loans/:id/pay', requireAuth, requirePermission('finance'), (req: AuthedRequest, res) => {
  const db = getDb();
  const { paymentDate, principalPaid, interestPaid, notes } = req.body;
  const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(req.params.id) as { id: string; outstanding_principal: number } | undefined;
  if (!loan) {
    res.status(404).json({ error: 'Loan not found' });
    return;
  }
  const prin = Number(principalPaid || 0);
  const intr = Number(interestPaid || 0);
  const total = Number((prin + intr).toFixed(2));
  db.transaction(() => {
    db.prepare(`
      INSERT INTO loan_payments (id, loan_id, payment_date, principal_paid, interest_paid, total_paid, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(`lp_${crypto.randomUUID()}`, loan.id, paymentDate || new Date().toISOString().slice(0, 10), prin, intr, total, notes || '');
    db.prepare('UPDATE loans SET outstanding_principal = MAX(0, outstanding_principal - ?) WHERE id = ?').run(prin, loan.id);
  })();
  res.json({ ok: true });
});

backofficeRoutes.patch('/finance/delivery/:id/settle', requireAuth, requirePermission('finance'), (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare("UPDATE delivery_orders SET settlement_status = 'settled', settled_at = datetime('now') WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// --- DASHBOARD & REPORTS ---

backofficeRoutes.get('/dashboard', requireAuth, requirePermission('dashboard'), (req: AuthedRequest, res) => {
  const db = getDb();
  const branchId = req.staff!.branchId;

  const todaySales = db.prepare(`
    SELECT COUNT(*) AS bill_count, COALESCE(SUM(final_amount), 0) AS total_sales
    FROM bills WHERE branch_id = ? AND status = 'paid' AND date(paid_at) = date('now')
  `).get(branchId) as { bill_count: number; total_sales: number };

  const todayOrders = db.prepare(`
    SELECT COUNT(*) AS cnt FROM orders WHERE branch_id = ? AND status != 'cancelled' AND date(created_at) = date('now')
  `).get(branchId) as { cnt: number };

  const todayPayments = db.prepare(`
    SELECT COALESCE(SUM(p.cash_amount), 0) AS cash, COALESCE(SUM(p.upi_amount), 0) AS upi
    FROM payments p JOIN bills b ON b.id = p.bill_id
    WHERE b.branch_id = ? AND p.status = 'completed' AND date(p.created_at) = date('now')
  `).get(branchId) as { cash: number; upi: number };

  const activeTables = db.prepare("SELECT COUNT(*) AS cnt FROM tables WHERE branch_id = ? AND status = 'occupied'").get(branchId) as { cnt: number };
  const pendingOrders = db.prepare("SELECT COUNT(*) AS cnt FROM orders WHERE branch_id = ? AND status IN ('new', 'accepted', 'preparing', 'ready')").get(branchId) as { cnt: number };
  const lowStockItems = db.prepare('SELECT id, name, current_stock, reorder_level, unit FROM inventory_items WHERE branch_id = ? AND current_stock <= reorder_level').all(branchId);

  const dailyTrend = db.prepare(`
    SELECT date(paid_at) AS day, COALESCE(SUM(final_amount), 0) AS sales, COUNT(*) AS bills
    FROM bills WHERE branch_id = ? AND status = 'paid' AND date(paid_at) >= date('now', '-13 days')
    GROUP BY date(paid_at) ORDER BY day ASC
  `).all(branchId);

  const categorySales = db.prepare(`
    SELECT mc.name AS category, COALESCE(SUM(oi.line_total), 0) AS total
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN menu_items m ON m.id = oi.menu_item_id
    JOIN menu_categories mc ON mc.id = m.category_id
    WHERE o.branch_id = ? AND o.status != 'cancelled' AND oi.status != 'cancelled'
    GROUP BY mc.id ORDER BY total DESC LIMIT 8
  `).all(branchId);

  const sourceBreakdown = db.prepare(`
    SELECT source, COUNT(*) AS orders, COALESCE(SUM(subtotal), 0) AS total
    FROM orders WHERE branch_id = ? AND status != 'cancelled'
    GROUP BY source
  `).all(branchId);

  res.json({
    kpis: {
      todaySales: Number(todaySales.total_sales.toFixed(2)),
      todayOrders: todayOrders.cnt,
      averageBill: todaySales.bill_count > 0 ? Number((todaySales.total_sales / todaySales.bill_count).toFixed(2)) : 0,
      cashCollections: Number(todayPayments.cash.toFixed(2)),
      upiCollections: Number(todayPayments.upi.toFixed(2)),
      activeTables: activeTables.cnt,
      pendingOrders: pendingOrders.cnt,
      lowStockCount: lowStockItems.length,
    },
    lowStockItems,
    dailyTrend,
    categorySales,
    sourceBreakdown,
  });
});

backofficeRoutes.get('/reports', requireAuth, requirePermission('reports'), (req: AuthedRequest, res) => {
  const db = getDb();
  const branchId = req.staff!.branchId;
  const from = String(req.query.from || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const to = String(req.query.to || new Date().toISOString().slice(0, 10));

  const salesRows = db.prepare(`
    SELECT b.bill_number, b.created_at, b.subtotal, b.discount_amount, b.reward_discount, b.tax_amount, b.final_amount, b.status,
           p.payment_method, p.cash_amount, p.upi_amount
    FROM bills b
    LEFT JOIN payments p ON p.bill_id = b.id
    WHERE b.branch_id = ? AND date(b.created_at) BETWEEN date(?) AND date(?)
    ORDER BY b.created_at DESC
  `).all(branchId, from, to);

  const bestSelling = db.prepare(`
    SELECT oi.item_name, mc.name AS category, SUM(oi.quantity) AS qty_sold, SUM(oi.line_total) AS revenue,
           SUM(oi.quantity * m.food_cost) AS est_food_cost
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN menu_items m ON m.id = oi.menu_item_id
    JOIN menu_categories mc ON mc.id = m.category_id
    WHERE o.branch_id = ? AND o.status != 'cancelled' AND oi.status != 'cancelled'
      AND date(o.created_at) BETWEEN date(?) AND date(?)
    GROUP BY oi.menu_item_id ORDER BY qty_sold DESC
  `).all(branchId, from, to);

  const peakHours = db.prepare(`
    SELECT strftime('%H', created_at) AS hour, COUNT(*) AS orders, COALESCE(SUM(subtotal), 0) AS revenue
    FROM orders WHERE branch_id = ? AND status != 'cancelled' AND date(created_at) BETWEEN date(?) AND date(?)
    GROUP BY hour ORDER BY hour ASC
  `).all(branchId, from, to);

  const wastage = db.prepare(`
    SELECT i.name, i.unit, ABS(SUM(sm.quantity_delta)) AS qty_wasted, ABS(SUM(sm.quantity_delta * i.unit_cost)) AS wastage_value
    FROM stock_movements sm
    JOIN inventory_items i ON i.id = sm.inventory_item_id
    WHERE i.branch_id = ? AND sm.movement_type = 'wastage' AND date(sm.created_at) BETWEEN date(?) AND date(?)
    GROUP BY i.id
  `).all(branchId, from, to);

  const stockValuation = db.prepare(`
    SELECT name, category, unit, current_stock, unit_cost, ROUND(current_stock * unit_cost, 2) AS stock_value
    FROM inventory_items WHERE branch_id = ? ORDER BY stock_value DESC
  `).all(branchId);

  const expenseReport = db.prepare(`
    SELECT category, COUNT(*) AS entries, SUM(amount) AS total
    FROM expenses WHERE branch_id = ? AND date(expense_date) BETWEEN date(?) AND date(?)
    GROUP BY category ORDER BY total DESC
  `).all(branchId, from, to);

  res.json({ from, to, salesRows, bestSelling, peakHours, wastage, stockValuation, expenseReport });
});

// --- STAFF MANAGEMENT & AUDIT LOGS (Owner only) ---

backofficeRoutes.get('/staff', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const staff = db.prepare(`
    SELECT s.id, s.name, s.email, s.phone, s.salary_monthly, s.is_active, s.last_login_at, s.created_at,
           r.id AS role_id, r.name AS role_name, r.label AS role_label
    FROM staff s JOIN roles r ON r.id = s.role_id
    WHERE s.branch_id = ? ORDER BY s.created_at ASC
  `).all(req.staff!.branchId);
  const roles = db.prepare('SELECT * FROM roles').all();
  const attendance = db.prepare('SELECT * FROM staff_attendance ORDER BY work_date DESC LIMIT 100').all();
  const salaryPayments = db.prepare('SELECT sp.*, s.name AS staff_name FROM staff_salary_payments sp JOIN staff s ON s.id = sp.staff_id ORDER BY sp.paid_at DESC LIMIT 100').all();
  res.json({ staff, roles, attendance, salaryPayments });
});

backofficeRoutes.post('/staff', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, email, phone, password, roleName, salaryMonthly } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
    res.status(400).json({ error: 'Name, email, and password (min 6 chars) are required' });
    return;
  }
  const role = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName || 'cashier') as { id: string } | undefined;
  if (!role) {
    res.status(400).json({ error: 'Invalid role' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const id = `staff_${crypto.randomUUID()}`;
  try {
    db.prepare(`
      INSERT INTO staff (id, branch_id, role_id, name, email, phone, password_hash, password_salt, salary_monthly)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.staff!.branchId, role.id, name.trim(), email.trim().toLowerCase(), phone || '', hash, salt, Number(salaryMonthly || 0));
    recordAuditLog(req.staff!.branchId, req.staff, 'CREATE_STAFF', 'staff', id, undefined, { email, roleName });
    res.status(201).json({ id });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

backofficeRoutes.patch('/staff/:id', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, phone, roleName, salaryMonthly, isActive, newPassword } = req.body;
  const ex = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!ex) {
    res.status(404).json({ error: 'Staff not found' });
    return;
  }
  let roleId = ex.role_id as string;
  if (roleName) {
    const r = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName) as { id: string } | undefined;
    if (r) roleId = r.id;
  }

  db.prepare(`
    UPDATE staff SET name = ?, phone = ?, role_id = ?, salary_monthly = ?, is_active = ? WHERE id = ?
  `).run(
    name ?? ex.name, phone ?? ex.phone, roleId,
    salaryMonthly !== undefined ? Number(salaryMonthly) : ex.salary_monthly,
    isActive !== undefined ? (isActive ? 1 : 0) : ex.is_active,
    req.params.id
  );

  if (newPassword && newPassword.length >= 6) {
    const { hash, salt } = hashPassword(newPassword);
    db.prepare('UPDATE staff SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, req.params.id);
  }
  recordAuditLog(req.staff!.branchId, req.staff, 'UPDATE_STAFF', 'staff', String(req.params.id), { isActive: ex.is_active }, { isActive, roleName });
  res.json({ ok: true });
});

backofficeRoutes.patch('/roles/:roleId/permissions', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { permissions } = req.body as { permissions: string[] };
  if (!Array.isArray(permissions)) {
    res.status(400).json({ error: 'permissions array required' });
    return;
  }
  db.prepare('UPDATE roles SET permissions_json = ? WHERE id = ?').run(JSON.stringify(permissions), req.params.roleId);
  recordAuditLog(req.staff!.branchId, req.staff, 'UPDATE_ROLE_PERMS', 'role', String(req.params.roleId), undefined, permissions);
  res.json({ ok: true });
});

backofficeRoutes.post('/staff/attendance', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { staffId, workDate, status, notes } = req.body;
  db.prepare(`
    INSERT INTO staff_attendance (id, staff_id, work_date, status, check_in, notes)
    VALUES (?, ?, ?, ?, datetime('now'), ?)
    ON CONFLICT(staff_id, work_date) DO UPDATE SET status = excluded.status, notes = excluded.notes
  `).run(`att_${crypto.randomUUID()}`, staffId, workDate || new Date().toISOString().slice(0, 10), status, notes || '');
  res.json({ ok: true });
});

backofficeRoutes.post('/staff/salary', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { staffId, monthLabel, amount, notes } = req.body;
  db.prepare(`
    INSERT INTO staff_salary_payments (id, staff_id, month_label, amount, notes)
    VALUES (?, ?, ?, ?, ?)
  `).run(`sal_${crypto.randomUUID()}`, staffId, monthLabel, Number(amount), notes || '');
  res.json({ ok: true });
});

backofficeRoutes.get('/audit-logs', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const logs = db.prepare('SELECT * FROM audit_logs WHERE branch_id = ? ORDER BY created_at DESC LIMIT 200').all(req.staff!.branchId);
  res.json({ logs });
});

// --- BUSINESS SETTINGS (Owner only) ---

backofficeRoutes.get('/settings', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const business = db.prepare('SELECT * FROM businesses LIMIT 1').get();
  const settings = db.prepare('SELECT * FROM business_settings WHERE branch_id = ?').get(req.staff!.branchId);
  res.json({ business, settings });
});

backofficeRoutes.patch('/settings', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body;
  db.transaction(() => {
    if (b.business) {
      db.prepare(`
        UPDATE businesses SET address = ?, phone = ?, fssai_number = ?, tagline = ? WHERE id = 'biz_mow_01'
      `).run(b.business.address || '', b.business.phone || '', b.business.fssai_number || '', b.business.tagline || 'Stop. Scan. Eat. Refresh.');
    }
    if (b.settings) {
      const s = b.settings;
      db.prepare(`
        UPDATE business_settings SET
          tax_enabled = ?, tax_label = ?, tax_rate_percent = ?,
          max_cashier_discount_percent = ?, stock_deduction_event = ?,
          rewards_enabled = ?, rewards_min_bill = ?, rewards_points_to_unlock = ?,
          rewards_max_dish_price = ?, rewards_daily_limit = ?, rewards_expiry_days = ?,
          rewards_refund_reversal = ?, session_timeout_minutes = ?,
          printer_width = ?, printer_bridge_url = ?, selected_printer_name = ?, printer_auto_connect = ?, sound_alerts_enabled = ?,
          updated_at = datetime('now')
        WHERE branch_id = ?
      `).run(
        s.tax_enabled ? 1 : 0, s.tax_label || 'GST', Number(s.tax_rate_percent || 0),
        Number(s.max_cashier_discount_percent || 10), s.stock_deduction_event === 'completed' ? 'completed' : 'accepted',
        s.rewards_enabled ? 1 : 0, Number(s.rewards_min_bill || 100), Number(s.rewards_points_to_unlock || 10),
        Number(s.rewards_max_dish_price || 100), Number(s.rewards_daily_limit || 3), Number(s.rewards_expiry_days || 180),
        s.rewards_refund_reversal ? 1 : 0, Number(s.session_timeout_minutes || 30),
        s.printer_width === '58mm' ? '58mm' : '80mm', s.printer_bridge_url || 'http://localhost:9100',
        s.selected_printer_name ?? '', s.printer_auto_connect !== undefined ? (s.printer_auto_connect ? 1 : 0) : 1,
        s.sound_alerts_enabled ? 1 : 0, req.staff!.branchId
      );
    }
    recordAuditLog(req.staff!.branchId, req.staff, 'UPDATE_SETTINGS', 'business_settings', req.staff!.branchId, undefined, b);
  })();
  res.json({
    business: db.prepare('SELECT * FROM businesses LIMIT 1').get(),
    settings: db.prepare('SELECT * FROM business_settings WHERE branch_id = ?').get(req.staff!.branchId),
  });
});
