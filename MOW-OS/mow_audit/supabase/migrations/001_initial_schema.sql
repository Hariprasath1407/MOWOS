-- MOW OS (MEALS ON WHEELS) — Supabase PostgreSQL Production Schema & Row Level Security
-- Timezone: Asia/Kolkata | Currency: INR (₹)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Business & Branch Foundation
CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'MEALS ON WHEELS',
  software_name TEXT NOT NULL DEFAULT 'MOW OS',
  tagline TEXT NOT NULL DEFAULT 'Stop. Scan. Eat. Refresh.',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  fssai_number TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Roles, Permissions & Staff Profiles
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE CHECK (name IN ('owner', 'manager', 'cashier')),
  label TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id),
  role_id UUID NOT NULL REFERENCES roles(id),
  full_name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  branch_id UUID NOT NULL REFERENCES branches(id),
  role_id UUID NOT NULL REFERENCES roles(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '',
  salary_monthly NUMERIC(12,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS business_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL UNIQUE REFERENCES branches(id) ON DELETE CASCADE,
  tax_enabled BOOLEAN NOT NULL DEFAULT false,
  tax_label TEXT NOT NULL DEFAULT 'GST',
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  max_cashier_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 10,
  stock_deduction_event TEXT NOT NULL DEFAULT 'accepted' CHECK (stock_deduction_event IN ('accepted', 'completed')),
  rewards_enabled BOOLEAN NOT NULL DEFAULT true,
  rewards_min_bill NUMERIC(10,2) NOT NULL DEFAULT 100,
  rewards_points_to_unlock INTEGER NOT NULL DEFAULT 10,
  rewards_max_dish_price NUMERIC(10,2) NOT NULL DEFAULT 100,
  rewards_daily_limit INTEGER NOT NULL DEFAULT 3,
  rewards_expiry_days INTEGER NOT NULL DEFAULT 180,
  rewards_refund_reversal BOOLEAN NOT NULL DEFAULT true,
  session_timeout_minutes INTEGER NOT NULL DEFAULT 30,
  printer_width TEXT NOT NULL DEFAULT '80mm' CHECK (printer_width IN ('58mm', '80mm')),
  printer_bridge_url TEXT NOT NULL DEFAULT 'http://localhost:9100',
  selected_printer_name TEXT NOT NULL DEFAULT '',
  printer_auto_connect BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tables, QR Tokens & Active Sessions
CREATE TABLE IF NOT EXISTS tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  table_number TEXT NOT NULL,
  label TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 4,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'disabled')),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (branch_id, table_number)
);

CREATE TABLE IF NOT EXISTS qr_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID NOT NULL UNIQUE REFERENCES tables(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(12), 'hex'),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS table_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  table_id UUID NOT NULL REFERENCES tables(id),
  session_token TEXT UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  bill_requested BOOLEAN NOT NULL DEFAULT false,
  bill_requested_at TIMESTAMPTZ,
  staff_called BOOLEAN NOT NULL DEFAULT false,
  staff_called_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);

CREATE INDEX idx_table_sessions_active ON table_sessions(table_id) WHERE status = 'active';

-- 4. Menu, Categories, Images & Combos
CREATE TABLE IF NOT EXISTS menu_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_ta TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES menu_categories(id),
  name TEXT NOT NULL,
  name_ta TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  description_ta TEXT NOT NULL DEFAULT '',
  price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  offline_price NUMERIC(10,2),
  online_price NUMERIC(10,2),
  food_cost NUMERIC(10,2) NOT NULL DEFAULT 0,
  veg_type TEXT NOT NULL DEFAULT 'veg' CHECK (veg_type IN ('veg', 'non_veg', 'egg')),
  prep_time_minutes INTEGER NOT NULL DEFAULT 8,
  is_sold_out BOOLEAN NOT NULL DEFAULT false,
  is_combo BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  available_from TIME,
  available_to TIME,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_item_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS combo_components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  combo_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  component_name TEXT NOT NULL,
  component_item_id UUID REFERENCES menu_items(id),
  quantity INTEGER NOT NULL DEFAULT 1
);

-- 5. Orders, Order Items, Status History, KOT & Print Jobs
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  order_number TEXT NOT NULL UNIQUE,
  daily_token INTEGER,
  source TEXT NOT NULL CHECK (source IN ('qr_dine_in', 'pos_dine_in', 'takeaway', 'swiggy', 'zomato')),
  table_id UUID REFERENCES tables(id),
  session_id UUID REFERENCES table_sessions(id),
  external_order_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled')),
  cancellation_reason TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_by UUID REFERENCES staff(id),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  item_name TEXT NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total NUMERIC(10,2) NOT NULL,
  cooking_notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
  cancellation_reason TEXT DEFAULT '',
  kot_printed BOOLEAN NOT NULL DEFAULT false,
  stock_deducted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by UUID REFERENCES staff(id),
  reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kot_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  kot_number TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  ticket_type TEXT NOT NULL DEFAULT 'KOT' CHECK (ticket_type IN ('KOT', 'INCREMENTAL', 'CANCELLATION')),
  table_label TEXT NOT NULL,
  source TEXT NOT NULL,
  items JSONB NOT NULL,
  notes TEXT DEFAULT '',
  reprint_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS print_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  job_type TEXT NOT NULL CHECK (job_type IN ('kot', 'receipt', 'cancellation')),
  reference_id UUID NOT NULL,
  is_duplicate BOOLEAN NOT NULL DEFAULT false,
  idempotency_key TEXT UNIQUE,
  payload_text TEXT NOT NULL,
  template_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  printer_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Customers, Bills, Payments, Refunds & MOW Rewards
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  mobile_number TEXT NOT NULL UNIQUE,
  masked_mobile TEXT NOT NULL,
  name TEXT DEFAULT '',
  consent_given BOOLEAN NOT NULL DEFAULT true,
  points_balance INTEGER NOT NULL DEFAULT 0,
  total_visits INTEGER NOT NULL DEFAULT 0,
  total_spent NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  bill_number TEXT NOT NULL UNIQUE,
  session_id UUID REFERENCES table_sessions(id),
  order_id UUID REFERENCES orders(id),
  table_id UUID REFERENCES tables(id),
  customer_id UUID REFERENCES customers(id),
  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount_reason TEXT DEFAULT '',
  reward_discount NUMERIC(10,2) NOT NULL DEFAULT 0,
  tax_label TEXT NOT NULL DEFAULT 'GST',
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  final_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'voided', 'refunded')),
  created_by UUID REFERENCES staff(id),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bill_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES order_items(id),
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL,
  line_total NUMERIC(10,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES bills(id),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'split')),
  cash_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  upi_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  total_paid NUMERIC(10,2) NOT NULL,
  upi_verified BOOLEAN NOT NULL DEFAULT false,
  upi_reference TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'refunded')),
  idempotency_key TEXT NOT NULL UNIQUE,
  processed_by UUID REFERENCES staff(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES bills(id),
  payment_id UUID REFERENCES payments(id),
  amount NUMERIC(10,2) NOT NULL,
  reason TEXT NOT NULL,
  refunded_by UUID NOT NULL REFERENCES staff(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id),
  bill_id UUID REFERENCES bills(id),
  redemption_id UUID,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('earn', 'redeem', 'reversal', 'adjustment')),
  points_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  notes TEXT DEFAULT '',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_loyalty_unique_bill_entry ON loyalty_ledger(bill_id, entry_type)
  WHERE bill_id IS NOT NULL AND entry_type IN ('earn', 'redeem');

CREATE TABLE IF NOT EXISTS reward_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id),
  bill_id UUID NOT NULL UNIQUE REFERENCES bills(id),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  item_name TEXT NOT NULL,
  discount_value NUMERIC(10,2) NOT NULL,
  points_deducted INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Inventory, Recipes, Suppliers, Purchases, Expenses, Loans & Delivery
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  name TEXT NOT NULL,
  contact_person TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  gst_number TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Ingredients',
  unit TEXT NOT NULL DEFAULT 'kg',
  current_stock NUMERIC(12,3) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(12,3) NOT NULL DEFAULT 5,
  unit_cost NUMERIC(10,2) NOT NULL DEFAULT 0,
  expiry_date DATE,
  is_prepared_batch BOOLEAN NOT NULL DEFAULT false,
  supplier_id UUID REFERENCES suppliers(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL UNIQUE REFERENCES menu_items(id) ON DELETE CASCADE,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity_per_unit NUMERIC(12,4) NOT NULL CHECK (quantity_per_unit > 0),
  UNIQUE (recipe_id, inventory_item_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'sale_deduction', 'wastage', 'adjustment', 'reversal', 'batch_prep')),
  quantity_delta NUMERIC(12,3) NOT NULL,
  balance_after NUMERIC(12,3) NOT NULL,
  reference_type TEXT DEFAULT '',
  reference_id TEXT DEFAULT '',
  idempotency_key TEXT UNIQUE,
  notes TEXT DEFAULT '',
  staff_id UUID REFERENCES staff(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  invoice_number TEXT DEFAULT '',
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES staff(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id),
  quantity NUMERIC(12,3) NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL,
  line_total NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_mode TEXT NOT NULL DEFAULT 'cash',
  is_capex BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES staff(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  lender_name TEXT NOT NULL,
  loan_type TEXT NOT NULL DEFAULT 'Business Loan',
  principal_amount NUMERIC(12,2) NOT NULL,
  interest_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  emi_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  emi_due_day INTEGER NOT NULL DEFAULT 5,
  outstanding_principal NUMERIC(12,2) NOT NULL,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loan_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id UUID NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  principal_paid NUMERIC(12,2) NOT NULL,
  interest_paid NUMERIC(12,2) NOT NULL,
  total_paid NUMERIC(12,2) NOT NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('swiggy', 'zomato')),
  external_order_id TEXT NOT NULL,
  gross_amount NUMERIC(10,2) NOT NULL,
  commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  packaging_charges NUMERIC(10,2) NOT NULL DEFAULT 0,
  net_settlement NUMERIC(10,2) NOT NULL,
  settlement_status TEXT NOT NULL DEFAULT 'pending' CHECK (settlement_status IN ('pending', 'settled')),
  settled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  reference_id TEXT DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  staff_id UUID REFERENCES staff(id),
  staff_name TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable Row Level Security (RLS)
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Public read access ONLY for active menu & categories (customer portal)
CREATE POLICY "Public read active categories" ON menu_categories FOR SELECT USING (is_active = true);
CREATE POLICY "Public read active menu items" ON menu_items FOR SELECT USING (is_active = true);

-- Staff access helper function
CREATE OR REPLACE FUNCTION is_active_staff() RETURNS BOOLEAN AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_active = true);
$$ LANGUAGE sql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION is_owner() RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles p JOIN roles r ON r.id = p.role_id
    WHERE p.id = auth.uid() AND p.is_active = true AND r.name = 'owner'
  );
$$ LANGUAGE sql SECURITY DEFINER;

-- Staff policies
CREATE POLICY "Staff read orders" ON orders FOR SELECT USING (is_active_staff());
CREATE POLICY "Staff write orders" ON orders FOR ALL USING (is_active_staff());
CREATE POLICY "Staff read bills" ON bills FOR SELECT USING (is_active_staff());
CREATE POLICY "Owner manage settings" ON business_settings FOR ALL USING (is_owner());
CREATE POLICY "Owner read audit logs" ON audit_logs FOR SELECT USING (is_owner());
