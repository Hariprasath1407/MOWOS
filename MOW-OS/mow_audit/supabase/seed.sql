-- MOW OS (MEALS ON WHEELS) — Official Menu & Seed Data for Supabase PostgreSQL

INSERT INTO businesses (name, software_name, tagline, address, phone, fssai_number)
VALUES ('MEALS ON WHEELS', 'MOW OS', 'Stop. Scan. Eat. Refresh.', 'Food Cart Hub, Main Road, Tamil Nadu', '+91 98765 43210', '12426000000000')
ON CONFLICT DO NOTHING;

INSERT INTO roles (name, label, permissions) VALUES
  ('owner', 'Owner / Admin', '["dashboard","pos","orders","tables","kitchen","menu","rewards","inventory","purchases","expenses","finance","reports","staff","settings","audit_logs","refunds"]'::jsonb),
  ('manager', 'Manager', '["dashboard","pos","orders","tables","kitchen","menu","rewards","inventory","purchases","expenses","reports"]'::jsonb),
  ('cashier', 'Cashier', '["pos","orders","tables","kitchen","rewards"]'::jsonb)
ON CONFLICT (name) DO NOTHING;

-- Branch + Categories + 76 Menu Items seed helper
DO $$
DECLARE
  v_biz_id UUID;
  v_branch_id UUID;
  c_burgers UUID;
  c_chicken UUID;
  c_sandwich UUID;
  c_fries UUID;
  c_momos UUID;
  c_maggi UUID;
  c_rice UUID;
  c_mojito UUID;
  c_juice UUID;
  c_shake UUID;
  c_hot UUID;
  c_combo UUID;
BEGIN
  SELECT id INTO v_biz_id FROM businesses LIMIT 1;
  INSERT INTO branches (business_id, name, code) VALUES (v_biz_id, 'Main Cart — Flagship', 'MOW-01')
  ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_branch_id;

  INSERT INTO business_settings (branch_id, tax_enabled, tax_rate_percent) VALUES (v_branch_id, false, 0)
  ON CONFLICT (branch_id) DO NOTHING;

  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Burgers', 'பர்கர்கள்', 1) RETURNING id INTO c_burgers;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Fried Chicken', 'ஃப்ரைடு சிக்கன்', 2) RETURNING id INTO c_chicken;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Sandwiches', 'சாண்ட்விச்', 3) RETURNING id INTO c_sandwich;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'French Fries', 'பிரெஞ்சு ஃப்ரைஸ்', 4) RETURNING id INTO c_fries;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Momos', 'மோமோஸ்', 5) RETURNING id INTO c_momos;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Maggi & Yippee', 'மேகி & இப்பீ', 6) RETURNING id INTO c_maggi;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Fried Rice & Noodles', 'ஃப்ரைடு ரைஸ் & நூடுல்ஸ்', 7) RETURNING id INTO c_rice;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Virgin Mojitos', 'விர்ஜின் மொஜிடோ', 8) RETURNING id INTO c_mojito;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Fresh Juices', 'ஃபிரெஷ் ஜூஸ்', 9) RETURNING id INTO c_juice;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Milkshakes', 'மில்க்‌ஷேக்', 10) RETURNING id INTO c_shake;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Hot Beverages', 'சூடான பானங்கள்', 11) RETURNING id INTO c_hot;
  INSERT INTO menu_categories (branch_id, name, name_ta, sort_order) VALUES (v_branch_id, 'Combo Offers', 'காம்போ சலுகைகள்', 12) RETURNING id INTO c_combo;

  INSERT INTO menu_items (branch_id, category_id, name, price, veg_type) VALUES
    (v_branch_id, c_burgers, 'Veg Burger', 49, 'veg'),
    (v_branch_id, c_burgers, 'Egg Burger', 59, 'egg'),
    (v_branch_id, c_burgers, 'Cheese Burger', 69, 'veg'),
    (v_branch_id, c_burgers, 'Chicken Burger', 89, 'non_veg'),
    (v_branch_id, c_burgers, 'Crispy Chicken Burger', 109, 'non_veg'),
    (v_branch_id, c_burgers, 'Crispy Chicken Cheese Burger', 129, 'non_veg'),
    (v_branch_id, c_chicken, 'Crispy Fried Chicken - 1 pc', 59, 'non_veg'),
    (v_branch_id, c_chicken, 'Crispy Fried Chicken - 2 pcs', 99, 'non_veg'),
    (v_branch_id, c_chicken, 'Crispy Fried Chicken - 4 pcs', 189, 'non_veg'),
    (v_branch_id, c_chicken, 'Chicken Popcorn', 79, 'non_veg'),
    (v_branch_id, c_chicken, 'Chicken Strips - 3 pcs', 89, 'non_veg'),
    (v_branch_id, c_chicken, 'Chicken Strips - 4 pcs', 99, 'non_veg'),
    (v_branch_id, c_sandwich, 'Veg Sandwich', 39, 'veg'),
    (v_branch_id, c_sandwich, 'Veg Cheese Sandwich', 59, 'veg'),
    (v_branch_id, c_sandwich, 'Egg Sandwich', 49, 'egg'),
    (v_branch_id, c_sandwich, 'Chicken Sandwich', 79, 'non_veg'),
    (v_branch_id, c_sandwich, 'Chicken Cheese Sandwich', 99, 'non_veg'),
    (v_branch_id, c_sandwich, 'Bread Omelette', 35, 'egg'),
    (v_branch_id, c_sandwich, 'Cheese Bread Omelette', 50, 'egg'),
    (v_branch_id, c_fries, 'Classic French Fries', 59, 'veg'),
    (v_branch_id, c_fries, 'Peri Peri Fries', 69, 'veg'),
    (v_branch_id, c_fries, 'Cheese Fries', 89, 'veg'),
    (v_branch_id, c_fries, 'Chicken Loaded Fries', 119, 'non_veg'),
    (v_branch_id, c_momos, 'Veg Steamed Momos - 5 pcs', 60, 'veg'),
    (v_branch_id, c_momos, 'Veg Fried Momos - 5 pcs', 70, 'veg'),
    (v_branch_id, c_momos, 'Chicken Steamed Momos - 5 pcs', 80, 'non_veg'),
    (v_branch_id, c_momos, 'Chicken Fried Momos - 5 pcs', 90, 'non_veg'),
    (v_branch_id, c_maggi, 'Plain Maggi', 30, 'veg'),
    (v_branch_id, c_maggi, 'Veg Maggi', 40, 'veg'),
    (v_branch_id, c_maggi, 'Egg Maggi', 45, 'egg'),
    (v_branch_id, c_maggi, 'Cheese Maggi', 60, 'veg'),
    (v_branch_id, c_maggi, 'Chicken Maggi', 70, 'non_veg'),
    (v_branch_id, c_maggi, 'Plain Yippee', 30, 'veg'),
    (v_branch_id, c_maggi, 'Veg Yippee', 40, 'veg'),
    (v_branch_id, c_maggi, 'Egg Yippee', 45, 'egg'),
    (v_branch_id, c_maggi, 'Cheese Yippee', 60, 'veg'),
    (v_branch_id, c_maggi, 'Chicken Yippee', 70, 'non_veg'),
    (v_branch_id, c_rice, 'Veg Fried Rice', 70, 'veg'),
    (v_branch_id, c_rice, 'Egg Fried Rice', 80, 'egg'),
    (v_branch_id, c_rice, 'Chicken Fried Rice', 90, 'non_veg'),
    (v_branch_id, c_rice, 'Schezwan Chicken Fried Rice', 100, 'non_veg'),
    (v_branch_id, c_rice, 'Veg Noodles', 70, 'veg'),
    (v_branch_id, c_rice, 'Egg Noodles', 80, 'egg'),
    (v_branch_id, c_rice, 'Chicken Noodles', 90, 'non_veg'),
    (v_branch_id, c_rice, 'Schezwan Chicken Noodles', 100, 'non_veg'),
    (v_branch_id, c_mojito, 'Classic Mint Mojito', 49, 'veg'),
    (v_branch_id, c_mojito, 'Blue Lagoon', 59, 'veg'),
    (v_branch_id, c_mojito, 'Green Apple Mojito', 59, 'veg'),
    (v_branch_id, c_mojito, 'Strawberry Mojito', 59, 'veg'),
    (v_branch_id, c_mojito, 'Watermelon Mojito', 59, 'veg'),
    (v_branch_id, c_mojito, 'Passion Fruit Mojito', 69, 'veg'),
    (v_branch_id, c_juice, 'Fresh Lime', 25, 'veg'),
    (v_branch_id, c_juice, 'Lemon Mint', 35, 'veg'),
    (v_branch_id, c_juice, 'Watermelon Juice', 40, 'veg'),
    (v_branch_id, c_juice, 'Muskmelon Juice', 40, 'veg'),
    (v_branch_id, c_juice, 'Pineapple Juice', 50, 'veg'),
    (v_branch_id, c_juice, 'Orange Juice', 60, 'veg'),
    (v_branch_id, c_shake, 'Vanilla Milkshake', 59, 'veg'),
    (v_branch_id, c_shake, 'Chocolate Milkshake', 69, 'veg'),
    (v_branch_id, c_shake, 'Strawberry Milkshake', 69, 'veg'),
    (v_branch_id, c_shake, 'Oreo Milkshake', 79, 'veg'),
    (v_branch_id, c_shake, 'KitKat Milkshake', 89, 'veg'),
    (v_branch_id, c_shake, 'Cold Coffee', 59, 'veg'),
    (v_branch_id, c_hot, 'Tea', 15, 'veg'),
    (v_branch_id, c_hot, 'Ginger Tea', 15, 'veg'),
    (v_branch_id, c_hot, 'Lemon Tea', 15, 'veg'),
    (v_branch_id, c_hot, 'Black Tea', 15, 'veg'),
    (v_branch_id, c_hot, 'Coffee', 20, 'veg'),
    (v_branch_id, c_hot, 'Black Coffee', 15, 'veg'),
    (v_branch_id, c_hot, 'Boost', 20, 'veg'),
    (v_branch_id, c_hot, 'Horlicks', 20, 'veg'),
    (v_branch_id, c_combo, 'Budget Combo', 129, 'veg'),
    (v_branch_id, c_combo, 'Crispy Combo', 199, 'non_veg'),
    (v_branch_id, c_combo, 'Chicken Crunch Combo', 179, 'non_veg'),
    (v_branch_id, c_combo, 'Café Combo', 169, 'veg'),
    (v_branch_id, c_combo, 'Couple Combo', 329, 'non_veg');
END $$;
