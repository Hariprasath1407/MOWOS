import crypto from 'crypto';
import type Database from 'better-sqlite3';

const IMG_BURGERS = '/src/assets/images/cat_burgers_1797220308774.jpg';
const IMG_CHICKEN = '/src/assets/images/cat_fried_chicken_1797220307921.jpg';
const IMG_SANDWICH_FRIES = '/src/assets/images/cat_sandwiches_fries_1797220308551.jpg';
const IMG_MOMOS_NOODLES = '/src/assets/images/cat_momos_noodles_1797220308562.jpg';
const IMG_MOJITOS_SHAKES = '/src/assets/images/cat_mojitos_shakes_1797220308862.jpg';
const IMG_HERO_COMBO = '/src/assets/images/mow_hero_combo_1797220307142.jpg';

export function seedDatabase(db: Database.Database): void {
  const existingBusiness = db.prepare('SELECT id FROM businesses LIMIT 1').get();
  if (existingBusiness) return;

  const businessId = 'biz_mow_01';
  const branchId = 'branch_mow_main';

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO businesses (id, name, software_name, tagline, address, phone, fssai_number)
      VALUES (?, 'MEALS ON WHEELS', 'MOW OS', 'Stop. Scan. Eat. Refresh.', 'Food Cart Hub, Main Road, Tamil Nadu', '+91 98765 43210', '12426000000000')
    `).run(businessId);

    db.prepare(`
      INSERT INTO branches (id, business_id, name, code, address)
      VALUES (?, ?, 'Main Cart — Flagship', 'MOW-01', 'Food Cart Hub, Main Road')
    `).run(branchId, businessId);

    db.prepare(`
      INSERT INTO business_settings (id, branch_id, tax_enabled, tax_label, tax_rate_percent)
      VALUES ('settings_main', ?, 0, 'GST', 0)
    `).run(branchId);

    // Roles & Permissions
    const roles = [
      {
        id: 'role_owner',
        name: 'owner',
        label: 'Owner / Admin',
        perms: [
          'dashboard', 'pos', 'orders', 'tables', 'kitchen', 'menu', 'rewards',
          'inventory', 'purchases', 'expenses', 'finance', 'reports', 'staff', 'settings', 'audit_logs', 'refunds',
        ],
      },
      {
        id: 'role_manager',
        name: 'manager',
        label: 'Manager',
        perms: [
          'dashboard', 'pos', 'orders', 'tables', 'kitchen', 'menu', 'rewards',
          'inventory', 'purchases', 'expenses', 'reports',
        ],
      },
      {
        id: 'role_cashier',
        name: 'cashier',
        label: 'Cashier',
        perms: ['pos', 'orders', 'tables', 'kitchen', 'rewards'],
      },
    ];

    const insertRole = db.prepare('INSERT INTO roles (id, name, label, permissions_json) VALUES (?, ?, ?, ?)');
    for (const r of roles) {
      insertRole.run(r.id, r.name, r.label, JSON.stringify(r.perms));
    }

    // Tables 1..6 with cryptographically random QR tokens
    const insertTable = db.prepare(`
      INSERT INTO tables (id, branch_id, table_number, label, capacity, qr_token, status, is_enabled)
      VALUES (?, ?, ?, ?, 4, ?, 'available', 1)
    `);
    for (let i = 1; i <= 6; i++) {
      const qrToken = `mow_t${i}_${crypto.randomBytes(6).toString('hex')}`;
      insertTable.run(`table_${i}`, branchId, String(i), `Table ${i}`, qrToken);
    }

    // 12 Official Categories
    const categories = [
      { id: 'cat_burgers', name: 'Burgers', name_ta: 'பர்கர்கள்', sort: 1 },
      { id: 'cat_fried_chicken', name: 'Fried Chicken', name_ta: 'ஃப்ரைடு சிக்கன்', sort: 2 },
      { id: 'cat_sandwiches', name: 'Sandwiches', name_ta: 'சாண்ட்விச்', sort: 3 },
      { id: 'cat_fries', name: 'French Fries', name_ta: 'பிரெஞ்சு ஃப்ரைஸ்', sort: 4 },
      { id: 'cat_momos', name: 'Momos', name_ta: 'மோமோஸ்', sort: 5 },
      { id: 'cat_maggi_yippee', name: 'Maggi & Yippee', name_ta: 'மேகி & இப்பீ', sort: 6 },
      { id: 'cat_rice_noodles', name: 'Fried Rice & Noodles', name_ta: 'ஃப்ரைடு ரைஸ் & நூடுல்ஸ்', sort: 7 },
      { id: 'cat_mojitos', name: 'Virgin Mojitos', name_ta: 'விர்ஜின் மொஜிடோ', sort: 8 },
      { id: 'cat_juices', name: 'Fresh Juices', name_ta: 'ஃபிரெஷ் ஜூஸ்', sort: 9 },
      { id: 'cat_milkshakes', name: 'Milkshakes', name_ta: 'மில்க்‌ஷேக்', sort: 10 },
      { id: 'cat_hot_beverages', name: 'Hot Beverages', name_ta: 'சூடான பானங்கள்', sort: 11 },
      { id: 'cat_combos', name: 'Combo Offers', name_ta: 'காம்போ சலுகைகள்', sort: 12 },
    ];

    const insertCat = db.prepare(`
      INSERT INTO menu_categories (id, branch_id, name, name_ta, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `);
    for (const c of categories) {
      insertCat.run(c.id, branchId, c.name, c.name_ta, c.sort);
    }

    // Exact 76 Official Menu Items (no invented items or prices)
    const items: Array<{
      id: string;
      cat: string;
      name: string;
      ta: string;
      desc: string;
      price: number;
      cost: number;
      veg: 'veg' | 'non_veg' | 'egg';
      prep: number;
      img: string;
      combo?: boolean;
      components?: string[];
    }> = [
      // 1. BURGERS
      { id: 'item_veg_burger', cat: 'cat_burgers', name: 'Veg Burger', ta: 'வெஜ் பர்கர்', desc: 'Crispy vegetable patty with fresh lettuce and signature mayo.', price: 49, cost: 20, veg: 'veg', prep: 7, img: IMG_BURGERS },
      { id: 'item_egg_burger', cat: 'cat_burgers', name: 'Egg Burger', ta: 'முட்டை பர்கர்', desc: 'Griddled spiced egg patty with crunchy onion and burger sauce.', price: 59, cost: 24, veg: 'egg', prep: 7, img: IMG_BURGERS },
      { id: 'item_cheese_burger', cat: 'cat_burgers', name: 'Cheese Burger', ta: 'சீஸ் பர்கர்', desc: 'Veg patty layered with melted cheddar cheese slice and pickles.', price: 69, cost: 28, veg: 'veg', prep: 8, img: IMG_BURGERS },
      { id: 'item_chicken_burger', cat: 'cat_burgers', name: 'Chicken Burger', ta: 'சிக்கன் பர்கர்', desc: 'Juicy minced chicken patty with crisp veggies and garlic sauce.', price: 89, cost: 38, veg: 'non_veg', prep: 9, img: IMG_BURGERS },
      { id: 'item_crispy_chicken_burger', cat: 'cat_burgers', name: 'Crispy Chicken Burger', ta: 'கிரிஸ்பி சிக்கன் பர்கர்', desc: 'Crunchy southern-fried chicken fillet in a toasted brioche bun.', price: 109, cost: 48, veg: 'non_veg', prep: 10, img: IMG_BURGERS },
      { id: 'item_crispy_chicken_cheese_burger', cat: 'cat_burgers', name: 'Crispy Chicken Cheese Burger', ta: 'கிரிஸ்பி சிக்கன் சீஸ் பர்கர்', desc: 'Crunchy fried chicken fillet topped with rich melted cheese.', price: 129, cost: 56, veg: 'non_veg', prep: 10, img: IMG_BURGERS },

      // 2. FRIED CHICKEN
      { id: 'item_fried_chicken_1pc', cat: 'cat_fried_chicken', name: 'Crispy Fried Chicken - 1 pc', ta: 'கிரிஸ்பி ஃப்ரைடு சிக்கன் - 1 துண்டு', desc: 'Golden spiced crunchy fried chicken piece.', price: 59, cost: 27, veg: 'non_veg', prep: 8, img: IMG_CHICKEN },
      { id: 'item_fried_chicken_2pcs', cat: 'cat_fried_chicken', name: 'Crispy Fried Chicken - 2 pcs', ta: 'கிரிஸ்பி ஃப்ரைடு சிக்கன் - 2 துண்டுகள்', desc: 'Two pieces of signature crispy fried chicken.', price: 99, cost: 50, veg: 'non_veg', prep: 10, img: IMG_CHICKEN },
      { id: 'item_fried_chicken_4pcs', cat: 'cat_fried_chicken', name: 'Crispy Fried Chicken - 4 pcs', ta: 'கிரிஸ்பி ஃப்ரைடு சிக்கன் - 4 துண்டுகள்', desc: 'Four pieces family pack of signature crispy fried chicken.', price: 189, cost: 96, veg: 'non_veg', prep: 12, img: IMG_CHICKEN },
      { id: 'item_chicken_popcorn', cat: 'cat_fried_chicken', name: 'Chicken Popcorn', ta: 'சிக்கன் பாப்கார்ன்', desc: 'Bite-sized crunchy chicken popcorn with house seasoning.', price: 79, cost: 34, veg: 'non_veg', prep: 8, img: IMG_CHICKEN },
      { id: 'item_chicken_strips_3pcs', cat: 'cat_fried_chicken', name: 'Chicken Strips - 3 pcs', ta: 'சிக்கன் ஸ்ட்ரிப்ஸ் - 3 துண்டுகள்', desc: 'Three tender boneless crispy chicken strips with dip.', price: 89, cost: 39, veg: 'non_veg', prep: 9, img: IMG_CHICKEN },
      { id: 'item_chicken_strips_4pcs', cat: 'cat_fried_chicken', name: 'Chicken Strips - 4 pcs', ta: 'சிக்கன் ஸ்ட்ரிப்ஸ் - 4 துண்டுகள்', desc: 'Four boneless crispy chicken strips (owner-editable draft: Strips/Wings).', price: 99, cost: 46, veg: 'non_veg', prep: 10, img: IMG_CHICKEN },

      // 3. SANDWICHES
      { id: 'item_veg_sandwich', cat: 'cat_sandwiches', name: 'Veg Sandwich', ta: 'வெஜ் சாண்ட்விச்', desc: 'Toasted sandwich with fresh cucumber, tomato, and mint chutney.', price: 39, cost: 15, veg: 'veg', prep: 6, img: IMG_SANDWICH_FRIES },
      { id: 'item_veg_cheese_sandwich', cat: 'cat_sandwiches', name: 'Veg Cheese Sandwich', ta: 'வெஜ் சீஸ் சாண்ட்விச்', desc: 'Grilled veg sandwich packed with melted cheese.', price: 59, cost: 24, veg: 'veg', prep: 7, img: IMG_SANDWICH_FRIES },
      { id: 'item_egg_sandwich', cat: 'cat_sandwiches', name: 'Egg Sandwich', ta: 'முட்டை சாண்ட்விச்', desc: 'Fluffy seasoned egg filling in golden toasted bread.', price: 49, cost: 20, veg: 'egg', prep: 6, img: IMG_SANDWICH_FRIES },
      { id: 'item_chicken_sandwich', cat: 'cat_sandwiches', name: 'Chicken Sandwich', ta: 'சிக்கன் சாண்ட்விச்', desc: 'Shredded pepper chicken tossed in creamy mayo, grilled crisp.', price: 79, cost: 34, veg: 'non_veg', prep: 8, img: IMG_SANDWICH_FRIES },
      { id: 'item_chicken_cheese_sandwich', cat: 'cat_sandwiches', name: 'Chicken Cheese Sandwich', ta: 'சிக்கன் சீஸ் சாண்ட்விச்', desc: 'Spiced grilled chicken and melted mozzarella in toasted bread.', price: 99, cost: 44, veg: 'non_veg', prep: 9, img: IMG_SANDWICH_FRIES },
      { id: 'item_bread_omelette', cat: 'cat_sandwiches', name: 'Bread Omelette', ta: 'பிரெட் ஆம்லெட்', desc: 'Street-style toasted bread omelette with onion and pepper.', price: 35, cost: 14, veg: 'egg', prep: 5, img: IMG_SANDWICH_FRIES },
      { id: 'item_cheese_bread_omelette', cat: 'cat_sandwiches', name: 'Cheese Bread Omelette', ta: 'சீஸ் பிரெட் ஆம்லெட்', desc: 'Classic street bread omelette folded with melted cheese.', price: 50, cost: 21, veg: 'egg', prep: 6, img: IMG_SANDWICH_FRIES },

      // 4. FRENCH FRIES
      { id: 'item_classic_fries', cat: 'cat_fries', name: 'Classic French Fries', ta: 'கிளாசிக் பிரெஞ்சு ஃப்ரைஸ்', desc: 'Golden crispy salted potato fries.', price: 59, cost: 20, veg: 'veg', prep: 6, img: IMG_SANDWICH_FRIES },
      { id: 'item_peri_peri_fries', cat: 'cat_fries', name: 'Peri Peri Fries', ta: 'பெரி பெரி ஃப்ரைஸ்', desc: 'Crispy fries tossed in tangy spicy peri-peri seasoning.', price: 69, cost: 23, veg: 'veg', prep: 6, img: IMG_SANDWICH_FRIES },
      { id: 'item_cheese_fries', cat: 'cat_fries', name: 'Cheese Fries', ta: 'சீஸ் ஃப்ரைஸ்', desc: 'Crispy fries drizzled with warm liquid cheddar cheese.', price: 89, cost: 32, veg: 'veg', prep: 7, img: IMG_SANDWICH_FRIES },
      { id: 'item_chicken_loaded_fries', cat: 'cat_fries', name: 'Chicken Loaded Fries', ta: 'சிக்கன் லோடட் ஃப்ரைஸ்', desc: 'Fries topped with crispy chicken chunks, cheese, and sauces.', price: 119, cost: 48, veg: 'non_veg', prep: 9, img: IMG_SANDWICH_FRIES },

      // 5. MOMOS
      { id: 'item_veg_steamed_momos', cat: 'cat_momos', name: 'Veg Steamed Momos - 5 pcs', ta: 'வெஜ் ஸ்டீம்டு மோமோஸ் - 5 துண்டுகள்', desc: 'Five steamed vegetable dumplings served with spicy red chutney.', price: 60, cost: 22, veg: 'veg', prep: 8, img: IMG_MOMOS_NOODLES },
      { id: 'item_veg_fried_momos', cat: 'cat_momos', name: 'Veg Fried Momos - 5 pcs', ta: 'வெஜ் ஃப்ரைடு மோமோஸ் - 5 துண்டுகள்', desc: 'Five crispy golden-fried vegetable momos with chutney.', price: 70, cost: 26, veg: 'veg', prep: 9, img: IMG_MOMOS_NOODLES },
      { id: 'item_chicken_steamed_momos', cat: 'cat_momos', name: 'Chicken Steamed Momos - 5 pcs', ta: 'சிக்கன் ஸ்டீம்டு மோமோஸ் - 5 துண்டுகள்', desc: 'Five juicy steamed chicken dumplings with spicy chili dip.', price: 80, cost: 34, veg: 'non_veg', prep: 9, img: IMG_MOMOS_NOODLES },
      { id: 'item_chicken_fried_momos', cat: 'cat_momos', name: 'Chicken Fried Momos - 5 pcs', ta: 'சிக்கன் ஃப்ரைடு மோமோஸ் - 5 துண்டுகள்', desc: 'Five crunchy fried chicken momos served piping hot.', price: 90, cost: 38, veg: 'non_veg', prep: 10, img: IMG_MOMOS_NOODLES },

      // 6. MAGGI & YIPPEE
      { id: 'item_plain_maggi', cat: 'cat_maggi_yippee', name: 'Plain Maggi', ta: 'பிளைன் மேகி', desc: 'Classic hot masala Maggi noodles.', price: 30, cost: 11, veg: 'veg', prep: 5, img: '' },
      { id: 'item_veg_maggi', cat: 'cat_maggi_yippee', name: 'Veg Maggi', ta: 'வெஜ் மேகி', desc: 'Masala Maggi cooked with sautéed veggies.', price: 40, cost: 15, veg: 'veg', prep: 6, img: '' },
      { id: 'item_egg_maggi', cat: 'cat_maggi_yippee', name: 'Egg Maggi', ta: 'முட்டை மேகி', desc: 'Masala Maggi scrambled with seasoned egg.', price: 45, cost: 18, veg: 'egg', prep: 6, img: '' },
      { id: 'item_cheese_maggi', cat: 'cat_maggi_yippee', name: 'Cheese Maggi', ta: 'சீஸ் மேகி', desc: 'Creamy Maggi topped with melted cheese.', price: 60, cost: 24, veg: 'veg', prep: 7, img: '' },
      { id: 'item_chicken_maggi', cat: 'cat_maggi_yippee', name: 'Chicken Maggi', ta: 'சிக்கன் மேகி', desc: 'Hot Maggi loaded with spiced chicken strips.', price: 70, cost: 30, veg: 'non_veg', prep: 8, img: '' },
      { id: 'item_plain_yippee', cat: 'cat_maggi_yippee', name: 'Plain Yippee', ta: 'பிளைன் இப்பீ', desc: 'Classic Sunfeast Yippee noodles cooked hot.', price: 30, cost: 11, veg: 'veg', prep: 5, img: '' },
      { id: 'item_veg_yippee', cat: 'cat_maggi_yippee', name: 'Veg Yippee', ta: 'வெஜ் இப்பீ', desc: 'Yippee noodles tossed with fresh garden vegetables.', price: 40, cost: 15, veg: 'veg', prep: 6, img: '' },
      { id: 'item_egg_yippee', cat: 'cat_maggi_yippee', name: 'Egg Yippee', ta: 'முட்டை இப்பீ', desc: 'Yippee noodles tossed with scrambled egg.', price: 45, cost: 18, veg: 'egg', prep: 6, img: '' },
      { id: 'item_cheese_yippee', cat: 'cat_maggi_yippee', name: 'Cheese Yippee', ta: 'சீஸ் இப்பீ', desc: 'Rich cheesy Yippee noodles.', price: 60, cost: 24, veg: 'veg', prep: 7, img: '' },
      { id: 'item_chicken_yippee', cat: 'cat_maggi_yippee', name: 'Chicken Yippee', ta: 'சிக்கன் இப்பீ', desc: 'Yippee noodles with flavorful chicken pieces.', price: 70, cost: 30, veg: 'non_veg', prep: 8, img: '' },

      // 7. FRIED RICE & NOODLES
      { id: 'item_veg_fried_rice', cat: 'cat_rice_noodles', name: 'Veg Fried Rice', ta: 'வெஜ் ஃப்ரைடு ரைஸ்', desc: 'Wok-tossed aromatic rice with crisp mixed vegetables.', price: 70, cost: 26, veg: 'veg', prep: 8, img: IMG_MOMOS_NOODLES },
      { id: 'item_egg_fried_rice', cat: 'cat_rice_noodles', name: 'Egg Fried Rice', ta: 'முட்டை ஃப்ரைடு ரைஸ்', desc: 'Wok-tossed fried rice with fluffy scrambled eggs.', price: 80, cost: 32, veg: 'egg', prep: 9, img: IMG_MOMOS_NOODLES },
      { id: 'item_chicken_fried_rice', cat: 'cat_rice_noodles', name: 'Chicken Fried Rice', ta: 'சிக்கன் ஃப்ரைடு ரைஸ்', desc: 'Classic street-style wok-tossed chicken fried rice.', price: 90, cost: 38, veg: 'non_veg', prep: 10, img: IMG_MOMOS_NOODLES },
      { id: 'item_schezwan_chicken_fried_rice', cat: 'cat_rice_noodles', name: 'Schezwan Chicken Fried Rice', ta: 'ஷெஸ்வான் சிக்கன் ஃப்ரைடு ரைஸ்', desc: 'Fiery Schezwan tossed chicken fried rice.', price: 100, cost: 42, veg: 'non_veg', prep: 10, img: IMG_MOMOS_NOODLES },
      { id: 'item_veg_noodles', cat: 'cat_rice_noodles', name: 'Veg Noodles', ta: 'வெஜ் நூடுல்ஸ்', desc: 'Stir-fried noodles with shredded cabbage, carrot, and capsicum.', price: 70, cost: 26, veg: 'veg', prep: 8, img: IMG_MOMOS_NOODLES },
      { id: 'item_egg_noodles', cat: 'cat_rice_noodles', name: 'Egg Noodles', ta: 'முட்டை நூடுல்ஸ்', desc: 'Wok-tossed hakka noodles with egg.', price: 80, cost: 32, veg: 'egg', prep: 9, img: IMG_MOMOS_NOODLES },
      { id: 'item_chicken_noodles', cat: 'cat_rice_noodles', name: 'Chicken Noodles', ta: 'சிக்கன் நூடுல்ஸ்', desc: 'Savory stir-fried chicken noodles.', price: 90, cost: 38, veg: 'non_veg', prep: 10, img: IMG_MOMOS_NOODLES },
      { id: 'item_schezwan_chicken_noodles', cat: 'cat_rice_noodles', name: 'Schezwan Chicken Noodles', ta: 'ஷெஸ்வான் சிக்கன் நூடுல்ஸ்', desc: 'Spicy Schezwan sauce chicken noodles.', price: 100, cost: 42, veg: 'non_veg', prep: 10, img: IMG_MOMOS_NOODLES },

      // 8. VIRGIN MOJITOS
      { id: 'item_classic_mint_mojito', cat: 'cat_mojitos', name: 'Classic Mint Mojito', ta: 'கிளாசிக் மின்ட் மொஜிடோ', desc: 'Chilled muddled fresh mint, lime, and sparkling soda.', price: 49, cost: 14, veg: 'veg', prep: 3, img: IMG_MOJITOS_SHAKES },
      { id: 'item_blue_lagoon', cat: 'cat_mojitos', name: 'Blue Lagoon', ta: 'ப்ளூ லகூன்', desc: 'Vibrant blue curacao citrus cooler over crushed ice.', price: 59, cost: 17, veg: 'veg', prep: 3, img: IMG_MOJITOS_SHAKES },
      { id: 'item_green_apple_mojito', cat: 'cat_mojitos', name: 'Green Apple Mojito', ta: 'கிரீன் ஆப்பிள் மொஜிடோ', desc: 'Crisp tangy green apple mint spritzer.', price: 59, cost: 17, veg: 'veg', prep: 3, img: IMG_MOJITOS_SHAKES },
      { id: 'item_strawberry_mojito', cat: 'cat_mojitos', name: 'Strawberry Mojito', ta: 'ஸ்ட்ராபெரி மொஜிடோ', desc: 'Sweet strawberry crush with fresh mint and lime fizz.', price: 59, cost: 17, veg: 'veg', prep: 3, img: IMG_MOJITOS_SHAKES },
      { id: 'item_watermelon_mojito', cat: 'cat_mojitos', name: 'Watermelon Mojito', ta: 'தர்பூசணி மொஜிடோ', desc: 'Refreshing chilled watermelon mint cooler.', price: 59, cost: 17, veg: 'veg', prep: 3, img: IMG_MOJITOS_SHAKES },
      { id: 'item_passion_fruit_mojito', cat: 'cat_mojitos', name: 'Passion Fruit Mojito', ta: 'பேஷன் ஃப்ரூட் மொஜிடோ', desc: 'Tropical passion fruit fizz with mint and crushed ice.', price: 69, cost: 20, veg: 'veg', prep: 3, img: IMG_MOJITOS_SHAKES },

      // 9. FRESH JUICES
      { id: 'item_fresh_lime', cat: 'cat_juices', name: 'Fresh Lime', ta: 'ஃபிரெஷ் லைம்', desc: 'Freshly squeezed sweet & tangy lime cooler.', price: 25, cost: 7, veg: 'veg', prep: 3, img: '' },
      { id: 'item_lemon_mint', cat: 'cat_juices', name: 'Lemon Mint', ta: 'லெமன் மின்ட்', desc: 'Fresh lime blended with garden mint leaves.', price: 35, cost: 10, veg: 'veg', prep: 3, img: '' },
      { id: 'item_watermelon_juice', cat: 'cat_juices', name: 'Watermelon Juice', ta: 'தர்பூசணி ஜூஸ்', desc: 'Chilled pure pressed watermelon juice.', price: 40, cost: 14, veg: 'veg', prep: 4, img: '' },
      { id: 'item_muskmelon_juice', cat: 'cat_juices', name: 'Muskmelon Juice', ta: 'முலாம்பழம் ஜூஸ்', desc: 'Smooth creamy muskmelon juice.', price: 40, cost: 15, veg: 'veg', prep: 4, img: '' },
      { id: 'item_pineapple_juice', cat: 'cat_juices', name: 'Pineapple Juice', ta: 'அன்னாசிப்பழம் ஜூஸ்', desc: 'Fresh sweet tropical pineapple juice.', price: 50, cost: 18, veg: 'veg', prep: 4, img: '' },
      { id: 'item_orange_juice', cat: 'cat_juices', name: 'Orange Juice', ta: 'ஆரஞ்சு ஜூஸ்', desc: 'Freshly extracted citrus orange juice.', price: 60, cost: 24, veg: 'veg', prep: 4, img: '' },

      // 10. MILKSHAKES
      { id: 'item_vanilla_milkshake', cat: 'cat_milkshakes', name: 'Vanilla Milkshake', ta: 'வெண்ணிலா மில்க்‌ஷேக்', desc: 'Thick chilled creamy vanilla milkshake.', price: 59, cost: 20, veg: 'veg', prep: 4, img: IMG_MOJITOS_SHAKES },
      { id: 'item_chocolate_milkshake', cat: 'cat_milkshakes', name: 'Chocolate Milkshake', ta: 'சாக்லேட் மில்க்‌ஷேக்', desc: 'Rich Belgian-style chocolate thick shake.', price: 69, cost: 24, veg: 'veg', prep: 4, img: IMG_MOJITOS_SHAKES },
      { id: 'item_strawberry_milkshake', cat: 'cat_milkshakes', name: 'Strawberry Milkshake', ta: 'ஸ்ட்ராபெரி மில்க்‌ஷேக்', desc: 'Chilled berry strawberry thick shake.', price: 69, cost: 24, veg: 'veg', prep: 4, img: IMG_MOJITOS_SHAKES },
      { id: 'item_oreo_milkshake', cat: 'cat_milkshakes', name: 'Oreo Milkshake', ta: 'ஓரியோ மில்க்‌ஷேக்', desc: 'Blended Oreo cookies & cream thick shake.', price: 79, cost: 28, veg: 'veg', prep: 4, img: IMG_MOJITOS_SHAKES },
      { id: 'item_kitkat_milkshake', cat: 'cat_milkshakes', name: 'KitKat Milkshake', ta: 'கிட்கேட் மில்க்‌ஷேக்', desc: 'Crunchy KitKat chocolate wafer milkshake.', price: 89, cost: 32, veg: 'veg', prep: 4, img: IMG_MOJITOS_SHAKES },
      { id: 'item_cold_coffee', cat: 'cat_milkshakes', name: 'Cold Coffee', ta: 'கோல்ட் காபி', desc: 'Chilled frothy café-style cold coffee.', price: 59, cost: 20, veg: 'veg', prep: 4, img: IMG_MOJITOS_SHAKES },

      // 11. HOT BEVERAGES
      { id: 'item_tea', cat: 'cat_hot_beverages', name: 'Tea', ta: 'டீ', desc: 'Hot brewed Indian milk tea.', price: 15, cost: 5, veg: 'veg', prep: 3, img: '' },
      { id: 'item_ginger_tea', cat: 'cat_hot_beverages', name: 'Ginger Tea', ta: 'இஞ்சி டீ', desc: 'Aromatic crushed ginger milk tea.', price: 15, cost: 5, veg: 'veg', prep: 3, img: '' },
      { id: 'item_lemon_tea', cat: 'cat_hot_beverages', name: 'Lemon Tea', ta: 'லெமன் டீ', desc: 'Refreshing spiced black lemon tea.', price: 15, cost: 4, veg: 'veg', prep: 3, img: '' },
      { id: 'item_black_tea', cat: 'cat_hot_beverages', name: 'Black Tea', ta: 'பிளாக் டீ', desc: 'Strong freshly brewed black tea.', price: 15, cost: 4, veg: 'veg', prep: 3, img: '' },
      { id: 'item_coffee', cat: 'cat_hot_beverages', name: 'Coffee', ta: 'காபி', desc: 'Hot South Indian filter-style coffee.', price: 20, cost: 7, veg: 'veg', prep: 3, img: '' },
      { id: 'item_black_coffee', cat: 'cat_hot_beverages', name: 'Black Coffee', ta: 'பிளாக் காபி', desc: 'Hot strong black coffee.', price: 15, cost: 5, veg: 'veg', prep: 3, img: '' },
      { id: 'item_boost', cat: 'cat_hot_beverages', name: 'Boost', ta: 'பூஸ்ட்', desc: 'Hot chocolate malt energy milk.', price: 20, cost: 8, veg: 'veg', prep: 3, img: '' },
      { id: 'item_horlicks', cat: 'cat_hot_beverages', name: 'Horlicks', ta: 'ஹார்லிக்ஸ்', desc: 'Hot classic malted milk drink.', price: 20, cost: 8, veg: 'veg', prep: 3, img: '' },

      // 12. COMBO OFFERS
      {
        id: 'item_budget_combo', cat: 'cat_combos', name: 'Budget Combo', ta: 'பட்ஜெட் காம்போ',
        desc: 'Veg Burger + Classic Fries + Mint Mojito',
        price: 129, cost: 54, veg: 'veg', prep: 10, img: IMG_HERO_COMBO, combo: true,
        components: ['Veg Burger', 'Classic Fries', 'Mint Mojito'],
      },
      {
        id: 'item_crispy_combo', cat: 'cat_combos', name: 'Crispy Combo', ta: 'கிரிஸ்பி காம்போ',
        desc: 'Crispy Chicken Burger + Classic Fries + Blue Lagoon',
        price: 199, cost: 85, veg: 'non_veg', prep: 12, img: IMG_HERO_COMBO, combo: true,
        components: ['Crispy Chicken Burger', 'Classic Fries', 'Blue Lagoon'],
      },
      {
        id: 'item_chicken_crunch_combo', cat: 'cat_combos', name: 'Chicken Crunch Combo', ta: 'சிக்கன் கிரஞ்ச் காம்போ',
        desc: 'Fried Chicken (2 pcs) + Classic Fries + Mint Mojito',
        price: 179, cost: 84, veg: 'non_veg', prep: 12, img: IMG_HERO_COMBO, combo: true,
        components: ['Fried Chicken (2 pcs)', 'Classic Fries', 'Mint Mojito'],
      },
      {
        id: 'item_cafe_combo', cat: 'cat_combos', name: 'Café Combo', ta: 'கபே காம்போ',
        desc: 'Veg Cheese Sandwich + Classic Fries + Oreo Shake',
        price: 169, cost: 72, veg: 'veg', prep: 10, img: IMG_HERO_COMBO, combo: true,
        components: ['Veg Cheese Sandwich', 'Classic Fries', 'Oreo Shake'],
      },
      {
        id: 'item_couple_combo', cat: 'cat_combos', name: 'Couple Combo', ta: 'கப்பிள் காம்போ',
        desc: '2 Crispy Chicken Burgers + 2 Classic Fries + 2 Mint Mojitos',
        price: 329, cost: 164, veg: 'non_veg', prep: 15, img: IMG_HERO_COMBO, combo: true,
        components: ['2 Crispy Chicken Burgers', '2 Classic Fries', '2 Mint Mojitos'],
      },
    ];

    const insertItem = db.prepare(`
      INSERT INTO menu_items (
        id, branch_id, category_id, name, name_ta, description, price, food_cost,
        veg_type, prep_time_minutes, is_combo, image_url, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertComboComp = db.prepare(`
      INSERT INTO combo_components (id, combo_item_id, component_name, quantity)
      VALUES (?, ?, ?, 1)
    `);

    items.forEach((it, idx) => {
      insertItem.run(
        it.id, branchId, it.cat, it.name, it.ta, it.desc, it.price, it.cost,
        it.veg, it.prep, it.combo ? 1 : 0, it.img, idx + 1
      );
      if (it.components) {
        it.components.forEach((comp, cIdx) => {
          insertComboComp.run(`comp_${it.id}_${cIdx}`, it.id, comp);
        });
      }
    });

    // Suppliers
    db.prepare(`
      INSERT INTO suppliers (id, branch_id, name, contact_person, phone, address)
      VALUES
        ('sup_fresh_poultry', ?, 'Sri Murugan Fresh Poultry', 'Murugan', '+91 98400 11223', 'Market Road'),
        ('sup_dairy_bakery', ?, 'Metro Bakery & Dairy', 'Karthik', '+91 98400 44556', 'Station Avenue'),
        ('sup_cafe_supplies', ?, 'Chennai Café & Packaging Depot', 'Ramesh', '+91 98400 77889', 'Industrial Estate')
    `).run(branchId, branchId, branchId);

    // Core Raw Material Inventory Items
    const invItems = [
      { id: 'inv_chicken', name: 'Chicken (Boneless & Bone-in)', cat: 'Proteins', unit: 'kg', stock: 18, reorder: 5, cost: 240, sup: 'sup_fresh_poultry' },
      { id: 'inv_buns', name: 'Burger Buns', cat: 'Bakery', unit: 'pcs', stock: 80, reorder: 20, cost: 8, sup: 'sup_dairy_bakery' },
      { id: 'inv_cheese', name: 'Cheese Slices & Mozzarella', cat: 'Dairy', unit: 'kg', stock: 6, reorder: 2, cost: 420, sup: 'sup_dairy_bakery' },
      { id: 'inv_potatoes', name: 'Potatoes / Frozen Fries', cat: 'Produce', unit: 'kg', stock: 20, reorder: 5, cost: 95, sup: 'sup_cafe_supplies' },
      { id: 'inv_rice', name: 'Basmati Rice', cat: 'Dry Goods', unit: 'kg', stock: 25, reorder: 5, cost: 85, sup: 'sup_cafe_supplies' },
      { id: 'inv_noodles', name: 'Hakka Noodles', cat: 'Dry Goods', unit: 'kg', stock: 12, reorder: 3, cost: 90, sup: 'sup_cafe_supplies' },
      { id: 'inv_maggi', name: 'Maggi & Yippee Packs', cat: 'Dry Goods', unit: 'pcs', stock: 60, reorder: 15, cost: 11, sup: 'sup_cafe_supplies' },
      { id: 'inv_vegetables', name: 'Fresh Vegetables & Mint', cat: 'Produce', unit: 'kg', stock: 12, reorder: 4, cost: 60, sup: 'sup_fresh_poultry' },
      { id: 'inv_oil', name: 'Cooking Oil', cat: 'Dry Goods', unit: 'L', stock: 22, reorder: 5, cost: 135, sup: 'sup_cafe_supplies' },
      { id: 'inv_milk', name: 'Milk', cat: 'Dairy', unit: 'L', stock: 16, reorder: 5, cost: 58, sup: 'sup_dairy_bakery' },
      { id: 'inv_sugar', name: 'Sugar', cat: 'Dry Goods', unit: 'kg', stock: 10, reorder: 3, cost: 45, sup: 'sup_cafe_supplies' },
      { id: 'inv_mojito_syrup', name: 'Mojito & Mocktail Syrups', cat: 'Beverages', unit: 'L', stock: 8, reorder: 2, cost: 280, sup: 'sup_cafe_supplies' },
      { id: 'inv_cups', name: 'Beverage Cups & Straws', cat: 'Packaging', unit: 'pcs', stock: 300, reorder: 80, cost: 3.5, sup: 'sup_cafe_supplies' },
      { id: 'inv_packaging', name: 'Burger Boxes & Takeaway Pouches', cat: 'Packaging', unit: 'pcs', stock: 250, reorder: 60, cost: 4.5, sup: 'sup_cafe_supplies' },
    ];

    const insertInv = db.prepare(`
      INSERT INTO inventory_items (id, branch_id, name, category, unit, current_stock, reorder_level, unit_cost, supplier_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const iv of invItems) {
      insertInv.run(iv.id, branchId, iv.name, iv.cat, iv.unit, iv.stock, iv.reorder, iv.cost, iv.sup);
    }

    // Seed sample recipes for key items to power automatic stock deduction
    const sampleRecipes: Array<{ itemId: string; ings: Array<[string, number]> }> = [
      { itemId: 'item_veg_burger', ings: [['inv_buns', 1], ['inv_vegetables', 0.05], ['inv_oil', 0.02]] },
      { itemId: 'item_crispy_chicken_burger', ings: [['inv_buns', 1], ['inv_chicken', 0.14], ['inv_oil', 0.03]] },
      { itemId: 'item_crispy_chicken_cheese_burger', ings: [['inv_buns', 1], ['inv_chicken', 0.14], ['inv_cheese', 0.03]] },
      { itemId: 'item_classic_fries', ings: [['inv_potatoes', 0.15], ['inv_oil', 0.03]] },
      { itemId: 'item_classic_mint_mojito', ings: [['inv_mojito_syrup', 0.03], ['inv_cups', 1], ['inv_sugar', 0.02]] },
      { itemId: 'item_plain_maggi', ings: [['inv_maggi', 1]] },
      { itemId: 'item_chicken_fried_rice', ings: [['inv_rice', 0.18], ['inv_chicken', 0.1], ['inv_oil', 0.02]] },
      { itemId: 'item_oreo_milkshake', ings: [['inv_milk', 0.25], ['inv_cups', 1], ['inv_sugar', 0.02]] },
    ];

    const insertRec = db.prepare('INSERT INTO recipes (id, menu_item_id, notes) VALUES (?, ?, ?)');
    const insertRecIng = db.prepare('INSERT INTO recipe_ingredients (id, recipe_id, inventory_item_id, quantity_per_unit) VALUES (?, ?, ?, ?)');
    sampleRecipes.forEach((sr, idx) => {
      const recId = `rec_${idx + 1}`;
      insertRec.run(recId, sr.itemId, 'Standard MOW portion recipe');
      sr.ings.forEach(([invId, qty], j) => {
        insertRecIng.run(`ri_${idx}_${j}`, recId, invId, qty);
      });
    });
  });

  tx();
}
