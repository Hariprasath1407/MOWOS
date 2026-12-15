import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

let dbInstance: Database.Database | null = null;

export function getDbPath(): string {
  if (process.env.MOW_DB_PATH) {
    return process.env.MOW_DB_PATH;
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, 'mow_os.sqlite');
}

export function getDb(): Database.Database {
  if (!dbInstance) {
    const dbPath = getDbPath();
    dbInstance = new Database(dbPath);
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('foreign_keys = ON');
    initSchema(dbInstance);
  }
  return dbInstance;
}

export function resetDbForTests(customPath: string): Database.Database {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  process.env.MOW_DB_PATH = customPath;
  return getDb();
}

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      software_name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      fssai_number TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      permissions_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      role_id TEXT NOT NULL REFERENCES roles(id),
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      salary_monthly REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_attendance (
      id TEXT PRIMARY KEY,
      staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('present', 'half_day', 'absent', 'leave')),
      check_in TEXT,
      check_out TEXT,
      notes TEXT DEFAULT '',
      UNIQUE(staff_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS staff_salary_payments (
      id TEXT PRIMARY KEY,
      staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      month_label TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_at TEXT NOT NULL DEFAULT (datetime('now')),
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS business_settings (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL UNIQUE REFERENCES branches(id),
      tax_enabled INTEGER NOT NULL DEFAULT 0,
      tax_label TEXT NOT NULL DEFAULT 'GST',
      tax_rate_percent REAL NOT NULL DEFAULT 0,
      max_cashier_discount_percent REAL NOT NULL DEFAULT 10,
      stock_deduction_event TEXT NOT NULL DEFAULT 'accepted' CHECK(stock_deduction_event IN ('accepted', 'completed')),
      rewards_enabled INTEGER NOT NULL DEFAULT 1,
      rewards_min_bill REAL NOT NULL DEFAULT 100,
      rewards_points_to_unlock INTEGER NOT NULL DEFAULT 10,
      rewards_max_dish_price REAL NOT NULL DEFAULT 100,
      rewards_daily_limit INTEGER NOT NULL DEFAULT 3,
      rewards_expiry_days INTEGER NOT NULL DEFAULT 180,
      rewards_refund_reversal INTEGER NOT NULL DEFAULT 1,
      session_timeout_minutes INTEGER NOT NULL DEFAULT 30,
      printer_width TEXT NOT NULL DEFAULT '80mm' CHECK(printer_width IN ('58mm', '80mm')),
      printer_bridge_url TEXT NOT NULL DEFAULT 'http://localhost:9100',
      selected_printer_name TEXT NOT NULL DEFAULT '',
      printer_auto_connect INTEGER NOT NULL DEFAULT 1,
      sound_alerts_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tables (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      table_number TEXT NOT NULL,
      label TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 4,
      qr_token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'occupied', 'disabled')),
      is_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(branch_id, table_number)
    );

    CREATE TABLE IF NOT EXISTS table_sessions (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      table_id TEXT NOT NULL REFERENCES tables(id),
      session_token TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'closed')),
      bill_requested INTEGER NOT NULL DEFAULT 0,
      bill_requested_at TEXT,
      staff_called INTEGER NOT NULL DEFAULT 0,
      staff_called_at TEXT,
      opened_at TEXT NOT NULL DEFAULT (datetime('now')),
      closed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_table_sessions_active ON table_sessions(table_id, status);

    CREATE TABLE IF NOT EXISTS menu_categories (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      name TEXT NOT NULL,
      name_ta TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      category_id TEXT NOT NULL REFERENCES menu_categories(id),
      name TEXT NOT NULL,
      name_ta TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      description_ta TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL,
      offline_price REAL,
      online_price REAL,
      food_cost REAL NOT NULL DEFAULT 0,
      veg_type TEXT NOT NULL DEFAULT 'veg' CHECK(veg_type IN ('veg', 'non_veg', 'egg')),
      prep_time_minutes INTEGER NOT NULL DEFAULT 8,
      is_sold_out INTEGER NOT NULL DEFAULT 0,
      is_combo INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      available_from TEXT DEFAULT '',
      available_to TEXT DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS combo_components (
      id TEXT PRIMARY KEY,
      combo_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
      component_name TEXT NOT NULL,
      component_item_id TEXT REFERENCES menu_items(id),
      quantity INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      order_number TEXT NOT NULL UNIQUE,
      daily_token INTEGER,
      source TEXT NOT NULL CHECK(source IN ('qr_dine_in', 'pos_dine_in', 'takeaway', 'swiggy', 'zomato')),
      table_id TEXT REFERENCES tables(id),
      session_id TEXT REFERENCES table_sessions(id),
      external_order_id TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled')),
      cancellation_reason TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      subtotal REAL NOT NULL DEFAULT 0,
      created_by_staff_id TEXT REFERENCES staff(id),
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_orders_session ON orders(session_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
      item_name TEXT NOT NULL,
      item_name_ta TEXT NOT NULL DEFAULT '',
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      line_total REAL NOT NULL,
      cooking_notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
      cancellation_reason TEXT DEFAULT '',
      kot_printed INTEGER NOT NULL DEFAULT 0,
      stock_deducted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      changed_by_staff_id TEXT REFERENCES staff(id),
      reason TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS kot_tickets (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      kot_number TEXT NOT NULL UNIQUE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      ticket_type TEXT NOT NULL DEFAULT 'KOT' CHECK(ticket_type IN ('KOT', 'INCREMENTAL', 'CANCELLATION')),
      table_label TEXT NOT NULL,
      source TEXT NOT NULL,
      items_json TEXT NOT NULL,
      notes TEXT DEFAULT '',
      reprint_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      job_type TEXT NOT NULL CHECK(job_type IN ('kot', 'receipt', 'cancellation')),
      reference_id TEXT NOT NULL,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT UNIQUE,
      payload_text TEXT NOT NULL,
      template_data_json TEXT NOT NULL DEFAULT '{}',
      printer_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'printed', 'failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      mobile_number TEXT NOT NULL UNIQUE,
      masked_mobile TEXT NOT NULL,
      name TEXT DEFAULT '',
      consent_given INTEGER NOT NULL DEFAULT 1,
      points_balance INTEGER NOT NULL DEFAULT 0,
      total_visits INTEGER NOT NULL DEFAULT 0,
      total_spent REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bills (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      bill_number TEXT NOT NULL UNIQUE,
      session_id TEXT REFERENCES table_sessions(id),
      order_id TEXT REFERENCES orders(id),
      table_id TEXT REFERENCES tables(id),
      customer_id TEXT REFERENCES customers(id),
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      discount_reason TEXT DEFAULT '',
      reward_discount REAL NOT NULL DEFAULT 0,
      tax_label TEXT NOT NULL DEFAULT 'GST',
      tax_rate_percent REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      final_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'voided', 'refunded')),
      created_by_staff_id TEXT REFERENCES staff(id),
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bill_items (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
      order_item_id TEXT NOT NULL REFERENCES order_items(id),
      item_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL REFERENCES bills(id),
      payment_method TEXT NOT NULL CHECK(payment_method IN ('cash', 'upi', 'split')),
      cash_amount REAL NOT NULL DEFAULT 0,
      upi_amount REAL NOT NULL DEFAULT 0,
      total_paid REAL NOT NULL,
      upi_verified INTEGER NOT NULL DEFAULT 0,
      upi_reference TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'refunded')),
      idempotency_key TEXT NOT NULL UNIQUE,
      processed_by_staff_id TEXT REFERENCES staff(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL REFERENCES bills(id),
      payment_id TEXT REFERENCES payments(id),
      amount REAL NOT NULL,
      reason TEXT NOT NULL,
      refunded_by_staff_id TEXT NOT NULL REFERENCES staff(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_ledger (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id),
      bill_id TEXT REFERENCES bills(id),
      redemption_id TEXT,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('earn', 'redeem', 'reversal', 'adjustment')),
      points_delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      notes TEXT DEFAULT '',
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_unique_earn_bill
      ON loyalty_ledger(bill_id, entry_type) WHERE bill_id IS NOT NULL AND entry_type IN ('earn', 'redeem');

    CREATE TABLE IF NOT EXISTS reward_redemptions (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id),
      bill_id TEXT NOT NULL REFERENCES bills(id),
      menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
      item_name TEXT NOT NULL,
      discount_value REAL NOT NULL,
      points_deducted INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(bill_id)
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      name TEXT NOT NULL,
      contact_person TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      gst_number TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Ingredients',
      unit TEXT NOT NULL DEFAULT 'kg',
      current_stock REAL NOT NULL DEFAULT 0,
      reorder_level REAL NOT NULL DEFAULT 5,
      unit_cost REAL NOT NULL DEFAULT 0,
      expiry_date TEXT DEFAULT '',
      is_prepared_batch INTEGER NOT NULL DEFAULT 0,
      supplier_id TEXT REFERENCES suppliers(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY,
      menu_item_id TEXT NOT NULL UNIQUE REFERENCES menu_items(id) ON DELETE CASCADE,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id TEXT PRIMARY KEY,
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      quantity_per_unit REAL NOT NULL CHECK(quantity_per_unit > 0),
      UNIQUE(recipe_id, inventory_item_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL CHECK(movement_type IN ('purchase', 'sale_deduction', 'wastage', 'adjustment', 'reversal', 'batch_prep')),
      quantity_delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      reference_type TEXT DEFAULT '',
      reference_id TEXT DEFAULT '',
      idempotency_key TEXT UNIQUE,
      notes TEXT DEFAULT '',
      staff_id TEXT REFERENCES staff(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      supplier_id TEXT NOT NULL REFERENCES suppliers(id),
      invoice_number TEXT DEFAULT '',
      purchase_date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK(payment_status IN ('paid', 'partial', 'unpaid')),
      notes TEXT DEFAULT '',
      created_by_staff_id TEXT REFERENCES staff(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id TEXT PRIMARY KEY,
      purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      category TEXT NOT NULL CHECK(category IN ('Ingredients', 'LPG', 'Electricity', 'Salaries', 'Transport', 'Packaging', 'Maintenance', 'Delivery commissions', 'Capital Expenditure', 'Other expenses')),
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'cash',
      is_capex INTEGER NOT NULL DEFAULT 0,
      created_by_staff_id TEXT REFERENCES staff(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loans (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      lender_name TEXT NOT NULL,
      loan_type TEXT NOT NULL DEFAULT 'Initial Investment / Loan',
      principal_amount REAL NOT NULL,
      interest_rate_percent REAL NOT NULL DEFAULT 0,
      emi_amount REAL NOT NULL DEFAULT 0,
      emi_due_day INTEGER NOT NULL DEFAULT 5,
      outstanding_principal REAL NOT NULL,
      start_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loan_payments (
      id TEXT PRIMARY KEY,
      loan_id TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
      payment_date TEXT NOT NULL,
      principal_paid REAL NOT NULL,
      interest_paid REAL NOT NULL,
      total_paid REAL NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_orders (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      platform TEXT NOT NULL CHECK(platform IN ('swiggy', 'zomato')),
      external_order_id TEXT NOT NULL,
      gross_amount REAL NOT NULL,
      commission_amount REAL NOT NULL DEFAULT 0,
      packaging_charges REAL NOT NULL DEFAULT 0,
      net_settlement REAL NOT NULL,
      settlement_status TEXT NOT NULL DEFAULT 'pending' CHECK(settlement_status IN ('pending', 'settled')),
      settled_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      reference_id TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      staff_id TEXT REFERENCES staff(id),
      staff_name TEXT DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      previous_value TEXT DEFAULT '',
      new_value TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe migrations for pre-existing SQLite databases
  const settingsCols = (db.prepare("PRAGMA table_info('business_settings')").all() as Array<{ name: string }>).map((c) => c.name);
  if (!settingsCols.includes('selected_printer_name')) {
    db.exec("ALTER TABLE business_settings ADD COLUMN selected_printer_name TEXT NOT NULL DEFAULT ''");
  }
  if (!settingsCols.includes('printer_auto_connect')) {
    db.exec('ALTER TABLE business_settings ADD COLUMN printer_auto_connect INTEGER NOT NULL DEFAULT 1');
  }

  const printJobCols = (db.prepare("PRAGMA table_info('print_jobs')").all() as Array<{ name: string }>).map((c) => c.name);
  if (!printJobCols.includes('idempotency_key')) {
    db.exec('ALTER TABLE print_jobs ADD COLUMN idempotency_key TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_print_jobs_idemp ON print_jobs(idempotency_key) WHERE idempotency_key IS NOT NULL');
  }
  if (!printJobCols.includes('template_data_json')) {
    db.exec("ALTER TABLE print_jobs ADD COLUMN template_data_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!printJobCols.includes('printer_name')) {
    db.exec("ALTER TABLE print_jobs ADD COLUMN printer_name TEXT NOT NULL DEFAULT ''");
  }
}
