export type Language = 'en' | 'ta';

export type StaffRole = 'owner' | 'manager' | 'cashier';

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  branchId: string;
  roleName: StaffRole;
  permissions: string[];
}

export interface MenuCategory {
  id: string;
  branch_id: string;
  name: string;
  name_ta: string;
  sort_order: number;
  is_active: number;
}

export interface MenuItem {
  id: string;
  branch_id: string;
  category_id: string;
  name: string;
  name_ta: string;
  description: string;
  description_ta: string;
  price: number;
  offline_price: number | null;
  online_price: number | null;
  food_cost: number;
  veg_type: 'veg' | 'non_veg' | 'egg';
  prep_time_minutes: number;
  is_sold_out: number;
  is_combo: number;
  is_active: number;
  available_from: string;
  available_to: string;
  image_url: string;
  sort_order: number;
}

export interface DiningTable {
  id: string;
  branch_id: string;
  table_number: string;
  label: string;
  capacity: number;
  qr_token: string;
  status: 'available' | 'occupied' | 'disabled';
  is_enabled: number;
  activeSession?: TableSession | null;
  runningTotal?: number;
}

export interface TableSession {
  id: string;
  branch_id: string;
  table_id: string;
  session_token: string;
  status: 'active' | 'closed';
  bill_requested: number;
  bill_requested_at: string | null;
  staff_called: number;
  staff_called_at: string | null;
  opened_at: string;
  closed_at: string | null;
}

export type OrderStatus = 'new' | 'accepted' | 'preparing' | 'ready' | 'served' | 'completed' | 'cancelled';

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  item_name_ta: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  cooking_notes: string;
  status: OrderStatus;
  cancellation_reason: string;
  kot_printed: number;
}

export interface Order {
  id: string;
  branch_id: string;
  order_number: string;
  daily_token: number | null;
  source: 'qr_dine_in' | 'pos_dine_in' | 'takeaway' | 'swiggy' | 'zomato';
  table_id: string | null;
  table_label?: string | null;
  session_id: string | null;
  external_order_id: string;
  status: OrderStatus;
  cancellation_reason: string;
  notes: string;
  subtotal: number;
  created_by_name?: string | null;
  created_at: string;
  items: OrderItem[];
}

export interface KotTicket {
  id: string;
  kot_number: string;
  order_id: string;
  ticket_type: 'KOT' | 'INCREMENTAL' | 'CANCELLATION';
  table_label: string;
  source: string;
  items_json: string;
  notes: string;
  reprint_count: number;
  created_at: string;
}

export interface PrintJob {
  id: string;
  job_type: 'kot' | 'receipt' | 'cancellation';
  reference_id: string;
  is_duplicate: number;
  idempotency_key?: string | null;
  payload_text: string;
  template_data_json?: string;
  printer_name?: string;
  status: 'pending' | 'printed' | 'failed';
  attempts: number;
  last_error: string;
  created_at: string;
}

export interface BusinessSettings {
  id: string;
  branch_id: string;
  tax_enabled: number;
  tax_label: string;
  tax_rate_percent: number;
  max_cashier_discount_percent: number;
  stock_deduction_event: 'accepted' | 'completed';
  rewards_enabled: number;
  rewards_min_bill: number;
  rewards_points_to_unlock: number;
  rewards_max_dish_price: number;
  rewards_daily_limit: number;
  rewards_expiry_days: number;
  rewards_refund_reversal: number;
  session_timeout_minutes: number;
  printer_width: '58mm' | '80mm';
  printer_bridge_url: string;
  selected_printer_name?: string;
  printer_auto_connect?: number;
  sound_alerts_enabled: number;
}
