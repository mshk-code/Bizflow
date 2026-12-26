// ---------- HELPERS ----------
const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('en-IN');
const rs = n => '₹ ' + fmt(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let authUser = null;
let calcSaved = null;
const currentUser = () => authUser;
const TOKEN_KEY = 'bf_session_tokens';
const BOOTSTRAP_CACHE_KEY = 'bf_bootstrap_cache';

function getBootstrapCache(){
  try { return JSON.parse(localStorage.getItem(BOOTSTRAP_CACHE_KEY)) || null; } catch { return null; }
}
function saveBootstrapCache(data){
  try {
    if (data && data.user) localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
    else localStorage.removeItem(BOOTSTRAP_CACHE_KEY);
  } catch {}
}

const API_BASE = (() => {
  const configured = (window.BIZFLOW_API_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return 'http://localhost:3000';
  }
  return '';
})();

function getTokens(){
  try { return JSON.parse(localStorage.getItem(TOKEN_KEY)) || null; } catch { return null; }
}
function saveTokens(session){
  try {
    if (session && session.accessToken) localStorage.setItem(TOKEN_KEY, JSON.stringify(session));
    else localStorage.removeItem(TOKEN_KEY);
  } catch {}
}

async function api(path, opts = {}){
  const tokens = getTokens();
  const headers = {'Content-Type': 'application/json', ...(opts.headers || {})};
  if (tokens?.accessToken) headers.Authorization = 'Bearer ' + tokens.accessToken;
  if (tokens?.refreshToken) headers['X-Refresh-Token'] = tokens.refreshToken;

  const res = await fetch(API_BASE + path, {
    credentials: 'include',
    ...opts,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });

  const newAccess = res.headers.get('X-New-Access-Token');
  const newRefresh = res.headers.get('X-New-Refresh-Token');
  if (newAccess) saveTokens({accessToken: newAccess, refreshToken: newRefresh || tokens?.refreshToken || ''});
  if (res.status === 401) saveTokens(null);

  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok){
    if (res.status === 403 && data.code === 'ACCESS_REVOKED' && typeof showAccessBlocked === 'function') {
      if (authUser) {
        authUser.hasAccess = false;
        authUser.effectiveStatus = data.effectiveStatus || 'revoked';
      }
      showAccessBlocked(authUser || { effectiveStatus: data.effectiveStatus || 'revoked' });
    }
    if (!isJson && !API_BASE) {
      throw new Error('Backend API URL is not set. Add window.BIZFLOW_API_URL in frontend/config.js.');
    }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function toast(msg){
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2400);
}

// ---------- DATA (stored in Supabase Postgres via Drizzle API) ----------
const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
let sales = [], monthly = Array(12).fill(0), range = 12;
let activeLine = '#0b7fd1';
let colors = ['#0b5cad','#1ec3f5','#0a2a5e','#5ab2ff','#7dd3fc','#1e40af'];
const GRID = '#dbe6f3', LABEL = '#5b6b82';

const DEFAULT_PROFILE = {
  badge: 'Small Business',
  accent: '#0b5cad',
  soft: '#e8f2ff',
  border: '#c5dffb',
  chart: ['#0b5cad','#1ec3f5','#0a2a5e','#5ab2ff','#7dd3fc','#1e40af'],
  tip: 'Tip: use the Cost Calculator to find your real cost, then add your sales here.',
  kpis: {
    sales: 'Total sales', salesSub: 'Revenue from all sales',
    profit: 'Total profit', orders: 'Total orders', ordersSub: 'Items sold',
    top: 'Top product', topSub: 'By revenue',
  },
  chartTitle: 'Sales overview',
  ringTitle: 'Top products',
  addSaleTitle: 'Add a sale',
  productPlaceholder: 'Product name',
  thProduct: 'Product',
  thQty: 'Qty',
  calcTitle: 'Cost calculator',
  calcBadge: 'Cost Estimator',
  calcPlaceholder: 'e.g. Handmade item',
  calcTip: 'Add every material, your time and extra costs to find your real cost and selling price.',
  quickItems: [],
  presetMats: [
    { n: 'Main material', p: 300, b: 10, u: 1 },
    { n: 'Packaging', p: 100, b: 20, u: 1 },
  ],
  botChips: ['What is my profit?', 'Top product', 'Slow movers', 'Lowest margin', 'Price for cost 200 at 40%'],
};

const BUSINESS_PROFILES = {
  'Clothing': {
    badge: 'Apparel & Fashion',
    accent: '#4f46e5',
    soft: '#eef2ff',
    border: '#c7d2fe',
    chart: ['#4f46e5','#818cf8','#312e81','#6366f1','#a5b4fc','#4338ca'],
    tip: 'Tip: include fabric, stitching, buttons, labels, tags and garment bags in your cost.',
    kpis: {
      sales: 'Garment revenue', salesSub: 'Total boutique sales',
      profit: 'Apparel profit', orders: 'Pieces sold', ordersSub: 'Garments moved',
      top: 'Bestselling style', topSub: 'Top revenue piece',
    },
    chartTitle: 'Boutique sales trend',
    ringTitle: 'Top styles',
    addSaleTitle: 'Log a garment sale',
    productPlaceholder: 'e.g. Cotton Kurti (M)',
    thProduct: 'Style / Garment',
    thQty: 'Pcs',
    calcTitle: 'Garment cost calculator',
    calcBadge: 'Apparel Costing',
    calcPlaceholder: 'e.g. Linen Shirt',
    calcTip: 'Calculate fabric, tailoring, trims and packaging cost per garment.',
    quickItems: [
      { n: 'Cotton Kurti', p: 799, c: 380 },
      { n: 'Linen Shirt', p: 1199, c: 560 },
      { n: 'Tote Bag', p: 399, c: 165 },
    ],
    presetMats: [
      { n: 'Cotton fabric (m)', p: 900, b: 5, u: 2 },
      { n: 'Stitching & tailoring', p: 600, b: 4, u: 1 },
      { n: 'Buttons, labels & tags', p: 120, b: 20, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 380 at 45%', 'Slow movers'],
  },
  'Jewellery': {
    badge: 'Jewellery Studio',
    accent: '#b45309',
    soft: '#fffbeb',
    border: '#fde68a',
    chart: ['#b45309','#f59e0b','#78350f','#d97706','#fcd34d','#92400e'],
    tip: 'Tip: count metal, beads/stones, clasps, polishing and gift boxes in your cost.',
    kpis: {
      sales: 'Jewellery sales', salesSub: 'All pieces sold',
      profit: 'Making profit', orders: 'Pieces sold', ordersSub: 'Orders fulfilled',
      top: 'Top design', topSub: 'Best earning piece',
    },
    chartTitle: 'Collection sales trend',
    ringTitle: 'Top designs',
    addSaleTitle: 'Log a jewellery sale',
    productPlaceholder: 'e.g. Beaded Bracelet',
    thProduct: 'Design / Piece',
    thQty: 'Pcs',
    calcTitle: 'Jewellery cost calculator',
    calcBadge: 'Making Cost',
    calcPlaceholder: 'e.g. Pendant Necklace',
    calcTip: 'Track metal, stones, findings, polishing and velvet box cost per piece.',
    quickItems: [
      { n: 'Beaded Bracelet', p: 450, c: 170 },
      { n: 'Silver Studs', p: 890, c: 410 },
      { n: 'Pendant Set', p: 1499, c: 690 },
    ],
    presetMats: [
      { n: 'Metal / chain', p: 750, b: 10, u: 1 },
      { n: 'Stones / beads pack', p: 400, b: 20, u: 2 },
      { n: 'Gift box & polishing', p: 250, b: 10, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 170 at 55%', 'Slow movers'],
  },
  'Stationery': {
    badge: 'Paper & Print Studio',
    accent: '#0f766e',
    soft: '#f0fdfa',
    border: '#99f6e4',
    chart: ['#0f766e','#14b8a6','#134e4a','#0d9488','#5eead4','#115e59'],
    tip: 'Tip: include paper GSM cost, printer ink, binding, lamination and sleeves.',
    kpis: {
      sales: 'Store & print sales', salesSub: 'All stationery orders',
      profit: 'Batch profit', orders: 'Units sold', ordersSub: 'Items shipped',
      top: 'Top item', topSub: 'Most popular print',
    },
    chartTitle: 'Stationery sales trend',
    ringTitle: 'Top items',
    addSaleTitle: 'Log a stationery sale',
    productPlaceholder: 'e.g. A5 Spiral Planner',
    thProduct: 'Item',
    thQty: 'Units',
    calcTitle: 'Print & stationery calculator',
    calcBadge: 'Batch Costing',
    calcPlaceholder: 'e.g. Sticker Sheet Pack',
    calcTip: 'Find real cost per notebook, planner or print pack including binding.',
    quickItems: [
      { n: 'A5 Journal', p: 299, c: 115 },
      { n: 'Sticker Pack', p: 120, c: 35 },
      { n: 'Planner Book', p: 549, c: 220 },
    ],
    presetMats: [
      { n: 'Paper sheets (pack)', p: 320, b: 100, u: 20 },
      { n: 'Ink & printing', p: 450, b: 50, u: 1 },
      { n: 'Binding & cover sleeve', p: 180, b: 10, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 115 at 50%', 'Slow movers'],
  },
  'Food': {
    badge: 'Kitchen & Bakery',
    accent: '#be123c',
    soft: '#fff1f2',
    border: '#fecdd3',
    chart: ['#be123c','#f43f5e','#881337','#e11d48','#fda4af','#9f1239'],
    tip: 'Tip: count ingredients, wastage, gas/electricity, containers and delivery bags.',
    kpis: {
      sales: 'Kitchen revenue', salesSub: 'All food & bake orders',
      profit: 'Food profit', orders: 'Orders served', ordersSub: 'Boxes / portions sold',
      top: 'Bestseller dish', topSub: 'Most ordered item',
    },
    chartTitle: 'Kitchen sales trend',
    ringTitle: 'Top dishes & boxes',
    addSaleTitle: 'Log a food order',
    productPlaceholder: 'e.g. Chocolate Brownie Box',
    thProduct: 'Dish / Item',
    thQty: 'Orders',
    calcTitle: 'Recipe cost calculator',
    calcBadge: 'Recipe Costing',
    calcPlaceholder: 'e.g. Cupcake Box of 6',
    calcTip: 'Calculate ingredient, gas/power and box cost per batch before pricing.',
    quickItems: [
      { n: 'Brownie Box', p: 350, c: 140 },
      { n: 'Cupcake Set', p: 480, c: 210 },
      { n: 'Cold Brew', p: 180, c: 55 },
    ],
    presetMats: [
      { n: 'Main ingredients', p: 600, b: 10, u: 1 },
      { n: 'Gas / electricity', p: 150, b: 10, u: 1 },
      { n: 'Food box & stickers', p: 200, b: 10, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 140 at 55%', 'Slow movers'],
  },
  'DIY / Handmade': {
    badge: 'Maker Workshop',
    accent: '#6d28d9',
    soft: '#f5f3ff',
    border: '#ddd6fe',
    chart: ['#6d28d9','#a78bfa','#4c1d95','#7c3aed','#c4b5fd','#5b21b6'],
    tip: 'Tip: count your own crafting hours as a cost! Never underprice handmade work.',
    kpis: {
      sales: 'Shop revenue', salesSub: 'All handmade sales',
      profit: 'Craft profit', orders: 'Items crafted & sold', ordersSub: 'Total pieces',
      top: 'Top creation', topSub: 'Best earning craft',
    },
    chartTitle: 'Workshop sales trend',
    ringTitle: 'Top creations',
    addSaleTitle: 'Log a handmade sale',
    productPlaceholder: 'e.g. Soy Scented Candle',
    thProduct: 'Creation',
    thQty: 'Qty',
    calcTitle: 'DIY cost calculator',
    calcBadge: 'Maker Costing',
    calcPlaceholder: 'e.g. Resin Keychain',
    calcTip: 'Add raw materials, your hourly rate, moulds/yarn and gift wrap.',
    quickItems: [
      { n: 'Soy Candle', p: 420, c: 160 },
      { n: 'Resin Keychain', p: 199, c: 65 },
      { n: 'Crochet Coaster', p: 250, c: 90 },
    ],
    presetMats: [
      { n: 'Wax / resin / yarn', p: 500, b: 10, u: 1 },
      { n: 'Wicks / moulds / hooks', p: 240, b: 12, u: 1 },
      { n: 'Ribbon & gift wrap', p: 150, b: 15, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 160 at 50%', 'Slow movers'],
  },
  'Retail Store': {
    badge: 'Retail Shop',
    accent: '#0284c7',
    soft: '#f0f9ff',
    border: '#bae6fd',
    chart: ['#0284c7','#38bdf8','#0c4a6e','#0ea5e9','#7dd3fc','#0369a1'],
    tip: 'Tip: track wholesale purchase cost, store bags and daily fast-moving items.',
    kpis: {
      sales: 'Counter revenue', salesSub: 'All in-store sales',
      profit: 'Retail profit', orders: 'Items billed', ordersSub: 'Total units sold',
      top: 'Top SKU', topSub: 'Highest selling item',
    },
    chartTitle: 'Store sales trend',
    ringTitle: 'Top selling items',
    addSaleTitle: 'Log a counter sale',
    productPlaceholder: 'e.g. Steel Water Bottle',
    thProduct: 'Item / SKU',
    thQty: 'Units',
    calcTitle: 'Retail margin calculator',
    calcBadge: 'Retail Costing',
    calcPlaceholder: 'e.g. Gift Hamper',
    calcTip: 'Include wholesale price, transport, carry bags and shelf margin.',
    quickItems: [
      { n: 'Water Bottle', p: 299, c: 160 },
      { n: 'Phone Stand', p: 199, c: 85 },
      { n: 'Lunch Box', p: 449, c: 250 },
    ],
    presetMats: [
      { n: 'Wholesale stock', p: 1500, b: 10, u: 1 },
      { n: 'Transport / freight', p: 200, b: 10, u: 1 },
      { n: 'Carry bags & labels', p: 100, b: 20, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 160 at 40%', 'Slow movers'],
  },
  'Grocery': {
    badge: 'Grocery & Kirana',
    accent: '#15803d',
    soft: '#f0fdf4',
    border: '#bbf7d0',
    chart: ['#15803d','#22c55e','#14532d','#16a34a','#86efac','#166534'],
    tip: 'Tip: keep thin-margin staples balanced with higher-margin snacks & dry fruits.',
    kpis: {
      sales: 'Store sales', salesSub: 'All grocery bills',
      profit: 'Daily margin', orders: 'Items sold', ordersSub: 'Packs & kg moved',
      top: 'Fastest mover', topSub: 'Top revenue grocery',
    },
    chartTitle: 'Grocery sales trend',
    ringTitle: 'Top staples & items',
    addSaleTitle: 'Log a grocery sale',
    productPlaceholder: 'e.g. Basmati Rice 5kg',
    thProduct: 'Item / Pack',
    thQty: 'Qty',
    calcTitle: 'Grocery pack calculator',
    calcBadge: 'Pack Margin',
    calcPlaceholder: 'e.g. Dry Fruit Combo',
    calcTip: 'Factor in bulk sack cost, weighing loss, pouches and delivery.',
    quickItems: [
      { n: 'Rice 5kg', p: 420, c: 345 },
      { n: 'Cooking Oil 1L', p: 165, c: 138 },
      { n: 'Mixed Nuts 250g', p: 320, c: 215 },
    ],
    presetMats: [
      { n: 'Wholesale bulk stock', p: 2000, b: 20, u: 1 },
      { n: 'Pouches / carry bags', p: 150, b: 50, u: 1 },
      { n: 'Local delivery', p: 200, b: 20, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 215 at 30%', 'Slow movers'],
  },
  'Restaurant / Cafe': {
    badge: 'Restaurant & Cafe',
    accent: '#c2410c',
    soft: '#fff7ed',
    border: '#fed7aa',
    chart: ['#c2410c','#f97316','#7c2d12','#ea580c','#fdba74','#9a3412'],
    tip: 'Tip: count raw ingredients, prep wastage, gas, takeaway boxes and staff time.',
    kpis: {
      sales: 'Cafe revenue', salesSub: 'Dine-in & takeaway',
      profit: 'Menu profit', orders: 'Orders served', ordersSub: 'Plates & cups sold',
      top: 'Signature item', topSub: 'Top earning dish',
    },
    chartTitle: 'Menu sales trend',
    ringTitle: 'Top menu items',
    addSaleTitle: 'Log a cafe order',
    productPlaceholder: 'e.g. Iced Latte',
    thProduct: 'Dish / Drink',
    thQty: 'Qty',
    calcTitle: 'Menu item cost calculator',
    calcBadge: 'Food Costing',
    calcPlaceholder: 'e.g. Paneer Wrap',
    calcTip: 'Aim to keep raw food cost around 28–35% of your selling price.',
    quickItems: [
      { n: 'Iced Latte', p: 180, c: 55 },
      { n: 'Cold Sandwich', p: 160, c: 62 },
      { n: 'Pasta Bowl', p: 260, c: 95 },
    ],
    presetMats: [
      { n: 'Ingredients per batch', p: 800, b: 10, u: 1 },
      { n: 'Takeaway cup / box', p: 250, b: 25, u: 1 },
      { n: 'Gas & electricity', p: 180, b: 10, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 62 at 60%', 'Slow movers'],
  },
  'Bakery': {
    badge: 'Bakery & Patisserie',
    accent: '#d97706',
    soft: '#fffbeb',
    border: '#fde68a',
    chart: ['#d97706','#fbbf24','#78350f','#f59e0b','#fcd34d','#b45309'],
    tip: 'Tip: include flour, butter, cream, oven power, cake boards and boxes in every order.',
    kpis: {
      sales: 'Bakery revenue', salesSub: 'Custom & counter bakes',
      profit: 'Bake profit', orders: 'Bakes sold', ordersSub: 'Cakes, loaves & boxes',
      top: 'Bestselling bake', topSub: 'Top revenue item',
    },
    chartTitle: 'Bakery sales trend',
    ringTitle: 'Top bakes',
    addSaleTitle: 'Log a bakery sale',
    productPlaceholder: 'e.g. Truffle Cake 500g',
    thProduct: 'Bake / Cake',
    thQty: 'Qty',
    calcTitle: 'Cake & bake cost calculator',
    calcBadge: 'Recipe Costing',
    calcPlaceholder: 'e.g. Red Velvet Cake 1kg',
    calcTip: 'Include butter, cream, oven time, cake board, ribbon and topper.',
    quickItems: [
      { n: 'Truffle Cake 500g', p: 650, c: 280 },
      { n: 'Croissant Pack', p: 280, c: 110 },
      { n: 'Cupcake Box (6)', p: 420, c: 165 },
    ],
    presetMats: [
      { n: 'Flour, sugar & butter', p: 700, b: 5, u: 1 },
      { n: 'Chocolate / cream', p: 500, b: 5, u: 1 },
      { n: 'Cake board & box', p: 250, b: 5, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 280 at 55%', 'Slow movers'],
  },
  'Salon & Spa': {
    badge: 'Salon & Beauty Studio',
    accent: '#db2777',
    soft: '#fdf2f8',
    border: '#fbcfe8',
    chart: ['#db2777','#f472b6','#831843','#ec4899','#f9a8d4','#be185d'],
    tip: 'Tip: count product usage per service, staff time, disposables and chair overhead.',
    kpis: {
      sales: 'Service revenue', salesSub: 'All bookings & retail',
      profit: 'Studio profit', orders: 'Appointments', ordersSub: 'Services completed',
      top: 'Top service', topSub: 'Highest earning booking',
    },
    chartTitle: 'Bookings revenue trend',
    ringTitle: 'Top services',
    addSaleTitle: 'Log a service / booking',
    productPlaceholder: 'e.g. Haircut & Styling',
    thProduct: 'Service / Package',
    thQty: 'Clients',
    calcTitle: 'Service pricing calculator',
    calcBadge: 'Service Costing',
    calcPlaceholder: 'e.g. Hydra Facial',
    calcTip: 'Include cream/serum cost per client, disposables and your service time.',
    quickItems: [
      { n: 'Haircut & Style', p: 500, c: 90 },
      { n: 'Classic Facial', p: 1200, c: 320 },
      { n: 'Manicure Set', p: 650, c: 140 },
    ],
    presetMats: [
      { n: 'Product / serum used', p: 1200, b: 10, u: 1 },
      { n: 'Towels & disposables', p: 300, b: 15, u: 1 },
      { n: 'Electricity / AC', p: 400, b: 20, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 320 at 65%', 'Slow movers'],
  },
  'Clinic / Dispensary': {
    badge: 'Clinic & Healthcare',
    accent: '#0d9488',
    soft: '#f0fdfa',
    border: '#99f6e4',
    chart: ['#0d9488','#2dd4bf','#134e4a','#14b8a6','#5eead4','#0f766e'],
    tip: 'Tip: separate consultation fees from medicine/supply costs for accurate margins.',
    kpis: {
      sales: 'Clinic revenue', salesSub: 'Consults & pharmacy',
      profit: 'Net earnings', orders: 'Patients / tokens', ordersSub: 'Visits completed',
      top: 'Top service / med', topSub: 'Highest revenue item',
    },
    chartTitle: 'Clinic collections trend',
    ringTitle: 'Top services & meds',
    addSaleTitle: 'Log a visit / bill',
    productPlaceholder: 'e.g. Consultation Fee',
    thProduct: 'Service / Medicine',
    thQty: 'Tokens',
    calcTitle: 'Clinic & supply cost calculator',
    calcBadge: 'Clinic Costing',
    calcPlaceholder: 'e.g. Wellness Checkup',
    calcTip: 'Calculate lab kit, consumables, staff time and prescription cost.',
    quickItems: [
      { n: 'Consultation Fee', p: 400, c: 30 },
      { n: 'General Checkup', p: 750, c: 180 },
      { n: 'Basic Med Pack', p: 250, c: 145 },
    ],
    presetMats: [
      { n: 'Medicines / kits', p: 1000, b: 10, u: 1 },
      { n: 'Gloves & consumables', p: 250, b: 25, u: 1 },
      { n: 'Lab / sterilization', p: 300, b: 10, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 180 at 50%', 'Slow movers'],
  },
  'Hotel / Homestay': {
    badge: 'Hospitality & Stays',
    accent: '#1d4ed8',
    soft: '#eff6ff',
    border: '#bfdbfe',
    chart: ['#1d4ed8','#60a5fa','#1e3a8a','#3b82f6','#93c5fd','#1e40af'],
    tip: 'Tip: count housekeeping, laundry, toiletries, breakfast and OTA commissions.',
    kpis: {
      sales: 'Booking revenue', salesSub: 'Rooms & add-on stays',
      profit: 'Stay profit', orders: 'Room nights', ordersSub: 'Bookings completed',
      top: 'Top room / package', topSub: 'Most booked stay',
    },
    chartTitle: 'Occupancy revenue trend',
    ringTitle: 'Top room types',
    addSaleTitle: 'Log a room booking',
    productPlaceholder: 'e.g. Deluxe Room (1 night)',
    thProduct: 'Room / Package',
    thQty: 'Nights',
    calcTitle: 'Room cost calculator',
    calcBadge: 'Stay Costing',
    calcPlaceholder: 'e.g. Weekend Suite',
    calcTip: 'Factor in cleaning, laundry, utilities, breakfast and platform fees.',
    quickItems: [
      { n: 'Standard Room', p: 1800, c: 520 },
      { n: 'Deluxe Room', p: 2800, c: 760 },
      { n: 'Breakfast Add-on', p: 350, c: 130 },
    ],
    presetMats: [
      { n: 'Housekeeping & laundry', p: 1000, b: 5, u: 1 },
      { n: 'Toiletries & linen', p: 450, b: 10, u: 1 },
      { n: 'Power & breakfast', p: 800, b: 5, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 760 at 60%', 'Slow movers'],
  },
  'Fish & Meat': {
    badge: 'Fresh Market',
    accent: '#dc2626',
    soft: '#fef2f2',
    border: '#fecaca',
    chart: ['#dc2626','#f87171','#7f1d1d','#ef4444','#fca5a5','#b91c1c'],
    tip: 'Tip: factor in cleaning/trimming weight loss, ice storage and cutting bags.',
    kpis: {
      sales: 'Market sales', salesSub: 'Daily counter revenue',
      profit: 'Net margin', orders: 'Kg / packs sold', ordersSub: 'Total orders',
      top: 'Top cut / catch', topSub: 'Highest revenue item',
    },
    chartTitle: 'Market sales trend',
    ringTitle: 'Top cuts & catches',
    addSaleTitle: 'Log a fresh sale',
    productPlaceholder: 'e.g. Chicken Breast 1kg',
    thProduct: 'Cut / Catch',
    thQty: 'Kg/Qty',
    calcTitle: 'Weight & cut cost calculator',
    calcBadge: 'Yield Costing',
    calcPlaceholder: 'e.g. Boneless Fillet 1kg',
    calcTip: 'Include wholesale rate, ice/chilling, trim wastage and packaging.',
    quickItems: [
      { n: 'Chicken Curry Cut', p: 260, c: 185 },
      { n: 'Fresh Prawns 500g', p: 380, c: 265 },
      { n: 'Mutton Cut 500g', p: 460, c: 340 },
    ],
    presetMats: [
      { n: 'Wholesale stock (kg)', p: 1800, b: 10, u: 1 },
      { n: 'Ice & cold storage', p: 200, b: 10, u: 1 },
      { n: 'Clean packs & bags', p: 120, b: 20, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 185 at 30%', 'Slow movers'],
  },
  'Tuition / Coaching': {
    badge: 'Education & Coaching',
    accent: '#7e22ce',
    soft: '#faf5ff',
    border: '#e9d5ff',
    chart: ['#7e22ce','#a855f7','#581c87','#9333ea','#d8b4fe','#6b21a8'],
    tip: 'Tip: track monthly fee collections, printed notes/tests and classroom overhead.',
    kpis: {
      sales: 'Fee revenue', salesSub: 'All student fees collected',
      profit: 'Center profit', orders: 'Enrollments', ordersSub: 'Students / batches',
      top: 'Top course', topSub: 'Highest earning batch',
    },
    chartTitle: 'Fee collection trend',
    ringTitle: 'Top courses & batches',
    addSaleTitle: 'Log a fee payment',
    productPlaceholder: 'e.g. Maths Batch (Monthly)',
    thProduct: 'Course / Batch',
    thQty: 'Students',
    calcTitle: 'Batch fee calculator',
    calcBadge: 'Course Costing',
    calcPlaceholder: 'e.g. Crash Course Batch',
    calcTip: 'Include study material printing, rent share and teaching hours per batch.',
    quickItems: [
      { n: 'Maths Monthly', p: 1500, c: 220 },
      { n: 'Science Batch', p: 1800, c: 280 },
      { n: 'Printed Notes', p: 350, c: 120 },
    ],
    presetMats: [
      { n: 'Study notes printing', p: 1200, b: 10, u: 1 },
      { n: 'Room rent / Wi-Fi share', p: 1500, b: 10, u: 1 },
      { n: 'Test papers & stationery', p: 300, b: 15, u: 1 },
    ],
    botChips: ['What is my profit?', 'Top product', 'Lowest margin', 'Price for cost 280 at 75%', 'Slow movers'],
  },
};

function getBizProfile(type){
  return BUSINESS_PROFILES[type] || DEFAULT_PROFILE;
}

// ---------- OPENING SCREEN ----------
(function initSplash(){
  const s = $('splash');
  if (!s) return;
  let seen = false;
  try { seen = sessionStorage.getItem('bf_splashed') === '1' || Boolean(getTokens()); } catch {}
  if (seen) {
    s.remove();
    return;
  }
  try { sessionStorage.setItem('bf_splashed', '1'); } catch {}
  setTimeout(() => { if (s.parentNode) s.remove(); }, 850);
})();

// ---------- CALCULATIONS ----------
function totals(){
  const rev    = sales.reduce((a,s) => a + s.price * s.qty, 0);
  const profit = sales.reduce((a,s) => a + (s.price - s.cost) * s.qty, 0);
  const orders = sales.reduce((a,s) => a + s.qty, 0);
  return {rev, profit, orders};
}
function topList(){
  const map = {};
  sales.forEach(s => map[s.name] = (map[s.name] || 0) + s.price * s.qty);
  return Object.entries(map).sort((a,b) => b[1] - a[1]);
}
function lastMonths(n){
  const m = new Date().getMonth(), out = [];
  for (let i = n - 1; i >= 0; i--) out.push(monthNames[(m - i + 12) % 12]);
  return out;
}

// ---------- DASHBOARD RENDER ----------
function animate(el, to){
  const from = parseInt(el.textContent.replace(/,/g,'')) || 0, t0 = performance.now();
  (function step(t){
    const p = Math.min((t - t0) / 220, 1);
    el.textContent = fmt(from + (to - from) * p);
    if (p < 1) requestAnimationFrame(step);
  })(t0);
}
function renderKPIs(){
  const t = totals(), top = topList();
  animate($('kSales'), t.rev);
  animate($('kProfit'), t.profit);
  animate($('kOrders'), t.orders);
  $('kMargin').textContent = t.rev ? `${Math.round(t.profit / t.rev * 100)}% margin` : 'Add a sale to begin';
  $('kTop').textContent = top[0] ? top[0][0] : '–';
}
function renderChart(){
  const data = monthly.slice(-range), labels = lastMonths(range);
  const W = 600, H = 220, pad = 28, max = Math.max(...data, 1) * 1.1;
  const x = i => pad + i * (W - pad * 2) / (data.length - 1 || 1);
  const y = v => H - pad - (v / max) * (H - pad * 2);
  const pts = data.map((v,i) => `${x(i)},${y(v)}`).join(' ');
  let grid = '';
  for (let i = 0; i < 4; i++){
    const yy = pad + i * (H - pad * 2) / 3;
    grid += `<line x1="${pad}" x2="${W-pad}" y1="${yy}" y2="${yy}" stroke="${GRID}"/>`;
  }
  const dots = data.map((v,i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4.5" fill="#fff" stroke="${activeLine}" stroke-width="2.5"><title>${labels[i]}: ${rs(v)}</title></circle>`).join('');
  const lbl = labels.map((l,i) => `<text x="${x(i)}" y="${H-6}" fill="${LABEL}" font-size="11" text-anchor="middle">${l}</text>`).join('');
  $('chart').innerHTML = `
    <defs><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${activeLine}" stop-opacity=".28"/><stop offset="1" stop-color="${activeLine}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}
    <polygon points="${x(0)},${H-pad} ${pts} ${x(data.length-1)},${H-pad}" fill="url(#gr)"/>
    <polyline points="${pts}" fill="none" stroke="${activeLine}" stroke-width="3" stroke-linejoin="round"/>
    ${dots}${lbl}`;
}
function renderRing(){
  const top = topList(), total = top.reduce((a,t) => a + t[1], 0) || 1;
  let acc = 0, stops = [];
  top.forEach((t,i) => {
    const p = t[1] / total * 100;
    stops.push(`${colors[i % 6]} ${acc}% ${acc + p}%`);
    acc += p;
  });
  $('ring').style.background = `conic-gradient(${stops.join(',') || GRID + ' 0 100%'})`;
  $('legend').innerHTML = top.map((t,i) =>
    `<div><i style="background:${colors[i % 6]}"></i>${esc(t[0])} <span class="pct">${Math.round(t[1] / total * 100)}%</span></div>`).join('');
}
function renderTable(){
  $('rows').innerHTML = sales.map(s => `
    <tr>
      <td>${esc(s.name)}</td><td>${s.qty}</td><td>${rs(s.price * s.qty)}</td>
      <td class="${s.price >= s.cost ? 'pos' : 'neg'}">${rs((s.price - s.cost) * s.qty)}</td>
      <td>
        <div class="row-actions">
          <button type="button" class="wa-row-btn" data-wa-id="${s.id}" aria-label="Share receipt on WhatsApp" title="Send receipt on WhatsApp">
            <svg viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"/></svg>
          </button>
          <button type="button" class="del" data-id="${s.id}" aria-label="Delete">×</button>
        </div>
      </td>
    </tr>`).join('')
    || '<tr><td colspan="5" class="empty">No sales yet. Add your first sale above.</td></tr>';
}
function renderInsights(){
  const scoreEl = $('healthScore'), ringEl = $('healthRing'), lblEl = $('healthLabel');
  const aovEl = $('ueAov'), profEl = $('ueProfit'), healthyEl = $('ueHealthy'), listEl = $('insightsList');
  if (!scoreEl || !listEl) return;

  if (!sales.length){
    scoreEl.textContent = '–';
    lblEl.textContent = 'Add sales';
    ringEl.style.background = `conic-gradient(${GRID} 0 100%)`;
    aovEl.textContent = '₹ 0';
    profEl.textContent = '₹ 0';
    healthyEl.textContent = '0 / 0';
    listEl.innerHTML = `<li class="insight-item"><i class="insight-dot"></i><span>Log your first sale above (or tap a quick-fill preset) to unlock your live Profit Health Score, margin alerts, and pricing suggestions.</span></li>`;
    return;
  }

  const map = {};
  let totalRev = 0, totalProfit = 0, totalQty = 0;
  sales.forEach(s => {
    const rev = s.price * s.qty;
    const cost = s.cost * s.qty;
    const pft = rev - cost;
    totalRev += rev;
    totalProfit += pft;
    totalQty += s.qty;
    if (!map[s.name]) map[s.name] = { name: s.name, qty: 0, rev: 0, cost: 0, profit: 0 };
    map[s.name].qty += s.qty;
    map[s.name].rev += rev;
    map[s.name].cost += cost;
    map[s.name].profit += pft;
  });

  const items = Object.values(map).map(p => ({
    ...p,
    avgPrice: p.qty ? p.rev / p.qty : 0,
    avgCost: p.qty ? p.cost / p.qty : 0,
    margin: p.rev ? (p.profit / p.rev) * 100 : 0,
  }));

  const overallMargin = totalRev ? (totalProfit / totalRev) * 100 : 0;
  const losers = items.filter(p => p.profit < 0).sort((a, b) => a.profit - b.profit);
  const lowMargin = items.filter(p => p.profit >= 0 && p.margin < 25).sort((a, b) => a.margin - b.margin);
  const healthyItems = items.filter(p => p.margin >= 25);
  const topDriver = items.slice().sort((a, b) => b.profit - a.profit)[0];
  const topShare = totalProfit > 0 && topDriver ? (topDriver.profit / totalProfit) * 100 : 0;

  // Profit Health Score (0-100)
  let score = Math.round(Math.min(60, Math.max(0, overallMargin * 1.6)));
  score += Math.round((healthyItems.length / items.length) * 25);
  if (items.length >= 2 && topShare < 70) score += 15;
  else if (items.length >= 2) score += 7;
  score -= losers.length * 12;
  score = Math.max(5, Math.min(100, score));

  const ringColor = score >= 80 ? '#16a34a' : score >= 55 ? activeLine : score >= 30 ? '#d97706' : '#e11d48';
  const label = score >= 80 ? 'Strong profit' : score >= 55 ? 'Healthy' : score >= 30 ? 'Needs work' : 'At risk';
  scoreEl.textContent = String(score);
  lblEl.textContent = label;
  ringEl.style.background = `conic-gradient(${ringColor} ${score}%, #e6edf7 0)`;

  aovEl.textContent = rs(totalQty ? totalRev / totalQty : 0);
  profEl.textContent = rs(totalQty ? totalProfit / totalQty : 0);
  healthyEl.textContent = `${healthyItems.length} / ${items.length}`;

  const notes = [];
  if (losers.length){
    const worst = losers[0];
    const breakEven = Math.ceil(worst.avgCost);
    notes.push({
      cls: 'bad',
      html: `<b>Loss alert:</b> <b>${esc(worst.name)}</b> lost <b>${rs(Math.abs(worst.profit))}</b>. Raise its price above <b>${rs(breakEven)}</b> just to break even.`,
    });
  }
  if (lowMargin.length){
    const lm = lowMargin[0];
    const targetPrice = Math.ceil(lm.avgCost / 0.65);
    notes.push({
      cls: 'warn',
      html: `<b>Thin margin:</b> <b>${esc(lm.name)}</b> earns only <b>${Math.round(lm.margin)}%</b>. Pricing around <b>${rs(targetPrice)}</b> targets a healthy 35% margin.`,
    });
  }
  if (topDriver && topDriver.profit > 0){
    notes.push({
      cls: 'good',
      html: `<b>Top profit driver:</b> <b>${esc(topDriver.name)}</b> generates <b>${Math.round(topShare)}%</b> of your total profit (${rs(topDriver.profit)}).`,
    });
  }
  if (items.length >= 2 && topShare >= 70){
    notes.push({
      cls: 'warn',
      html: `<b>Concentration risk:</b> Over 70% of your profit depends on <b>${esc(topDriver.name)}</b>. Promote another high-margin item to diversify.`,
    });
  } else if (overallMargin >= 35 && !losers.length){
    notes.push({
      cls: 'good',
      html: `<b>Strong margins:</b> Your overall profit margin is <b>${Math.round(overallMargin)}%</b> with zero loss-making items. Keep it up!`,
    });
  }

  listEl.innerHTML = notes.slice(0, 4).map(n =>
    `<li class="insight-item ${n.cls}"><i class="insight-dot"></i><span>${n.html}</span></li>`
  ).join('');
}

function renderAll(){ renderKPIs(); renderChart(); renderRing(); renderTable(); renderInsights(); if (typeof renderCatQuickBanner === 'function') renderCatQuickBanner(); }

// ---------- OPTIMISTIC SALES ADD / DELETE ----------
$('saleForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('fName').value.trim(), price = +$('fPrice').value,
        cost = +$('fCost').value, qty = Math.max(1, Math.round(+$('fQty').value));
  if (!name || price <= 0 || qty <= 0) return;

  const prevSales = sales.slice();
  const prevMonthly = monthly.slice();
  const tempId = 'tmp-' + Date.now();

  sales.push({ id: tempId, name, price, cost, qty, soldAt: new Date().toISOString() });
  monthly[11] = (monthly[11] || 0) + price * qty;
  e.target.reset(); $('fQty').value = 1;
  renderAll();
  toast(`Added ${qty} × ${name}`);

  try {
    const data = await api('/api/sales', {method: 'POST', body: {name, price, cost, qty}});
    sales = data.sales;
    monthly = data.monthly;
    syncCache();
    renderTable();
  } catch (err) {
    sales = prevSales;
    monthly = prevMonthly;
    renderAll();
    toast(err.message);
  }
});
$('rows').addEventListener('click', async e => {
  const waBtn = e.target.closest('[data-wa-id]');
  if (waBtn){
    const s = sales.find(x => String(x.id) === String(waBtn.dataset.waId));
    if (s) openWhatsApp(buildSaleReceipt(s));
    return;
  }

  const b = e.target.closest('.del');
  if (!b) return;
  const id = b.dataset.id;
  if (String(id).startsWith('tmp-')) return;

  const prevSales = sales.slice();
  const prevMonthly = monthly.slice();
  const target = sales.find(s => String(s.id) === String(id));

  sales = sales.filter(s => String(s.id) !== String(id));
  if (target) monthly[11] = Math.max(0, (monthly[11] || 0) - target.price * target.qty);
  renderAll();
  toast('Sale removed');

  try {
    const data = await api('/api/sales/' + encodeURIComponent(id), {method: 'DELETE'});
    sales = data.sales;
    monthly = data.monthly;
    syncCache();
  } catch (err) {
    sales = prevSales;
    monthly = prevMonthly;
    renderAll();
    toast(err.message);
  }
});
$('tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab');
  if (!b) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('on'));
  b.classList.add('on');
  range = +b.dataset.range;
  renderChart();
});

// ---------- REGISTER / LOGIN POPUP ----------
function renderAuth(){
  $('navAuth').innerHTML = `<button class="nav-btn ghost" data-auth="login">Login</button><button class="nav-btn" data-auth="register">Register</button>`;
}
function showForm(m){
  $('registerForm').hidden = m !== 'register';
  $('loginForm').hidden = m !== 'login';
  $('rErr').textContent = $('lErr').textContent = '';
}
let backendWarmed = false;
function warmBackend(){
  if (backendWarmed || !API_BASE) return;
  backendWarmed = true;
  fetch(API_BASE + '/api/health', { method: 'GET', mode: 'cors' }).catch(() => {});
}

function openAuth(m){
  showForm(m);
  $('authModal').classList.add('open');
  $('menu').classList.remove('open');
  document.body.style.overflow = 'hidden';
  warmBackend();
}
function closeAuth(){
  $('authModal').classList.remove('open');
  document.body.style.overflow = '';
}
document.addEventListener('click', e => {
  const toggle = e.target.closest('[data-toggle-pass]');
  if (toggle){
    const input = $(toggle.dataset.togglePass);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(show));
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    const eye = toggle.querySelector('.ico-eye');
    const eyeOff = toggle.querySelector('.ico-eye-off');
    if (eye) eye.hidden = show;
    if (eyeOff) eyeOff.hidden = !show;
    return;
  }
  const a = e.target.closest('[data-auth]');
  if (a){ e.preventDefault(); openAuth(a.dataset.auth); }
  if (e.target.id === 'authModal') closeAuth();
});
$('authClose').onclick = closeAuth;

$('registerForm').addEventListener('submit', async e => {
  e.preventDefault();
  const username = $('rUser').value.trim(),
        rawBiz = ($('rBiz')?.value || '').trim(),
        businessName = (rawBiz || username).slice(0, 80),
        email = $('rEmail').value.trim().toLowerCase(),
        pass = $('rPass').value, pass2 = $('rPass2').value, err = m => $('rErr').textContent = m;
  if (username.length < 3) return err('Username must be at least 3 characters.');
  if (rawBiz && rawBiz.length < 2) return err('Business name must be at least 2 characters.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return err('Enter a valid email address.');
  if (pass.length < 6) return err('Password must be at least 6 characters.');
  if (pass !== pass2) return err('Passwords do not match.');

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true; err('');
  try {
    const data = await api('/api/auth/register', {method: 'POST', body: {username, businessName, email, password: pass}});
    e.target.reset();
    if (data.needsEmailConfirmation){
      showForm('login');
      $('lEmail').value = email;
      toast('Account created with a 14-day free trial! Check your email to confirm, then log in.');
      return;
    }
    if (data.session) saveTokens(data.session);
    authUser = data.user;
    closeAuth();
    await enterApp(data);
    showTrialWelcome(authUser);
  } catch (ex) {
    err(ex.message);
  } finally {
    btn.disabled = false;
  }
});
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('lEmail').value.trim().toLowerCase(), password = $('lPass').value;
  if (!email || !password) return $('lErr').textContent = 'Enter both email and password.';

  const btn = e.target.querySelector('button[type="submit"]');
  const origTxt = btn.textContent;
  btn.disabled = true; btn.textContent = 'Signing in...'; $('lErr').textContent = '';
  try {
    const data = await api('/api/auth/login', {method: 'POST', body: {email, password}});
    if (data.session) saveTokens(data.session);
    authUser = data.user;
    e.target.reset(); closeAuth();
    await enterApp(data);
    toast(`Welcome back, ${authUser.username}!`);
  } catch (ex) {
    $('lErr').textContent = ex.message;
  } finally {
    btn.disabled = false; btn.textContent = origTxt;
  }
});

// ---------- CATEGORY ROUTES & PER-CATEGORY WORKSPACE ----------
const CATEGORY_DASHBOARDS = {
  'Hotel / Homestay': { slug: 'front-desk', tabs: { ops: 'Front Desk', billing: 'Folio & Billing', analytics: 'Occupancy & Profit' } },
  'Clinic / Dispensary': { slug: 'clinic-desk', tabs: { ops: 'Token Queue', billing: 'Fee Billing', analytics: 'Clinic Analytics' } },
  'Restaurant / Cafe': { slug: 'kitchen-pos', tabs: { ops: 'Live Kitchen / KOT', billing: 'Counter POS', analytics: 'Kitchen Analytics' } },
  'Food': { slug: 'food-orders', tabs: { ops: 'Order Board', billing: 'Quick Billing', analytics: 'Food Analytics' } },
  'Bakery': { slug: 'bakery-desk', tabs: { ops: 'Cake Pre-Orders', billing: 'Counter Sales', analytics: 'Bakery Analytics' } },
  'Salon & Spa': { slug: 'salon-desk', tabs: { ops: 'Appointments', billing: 'Service Billing', analytics: 'Salon Analytics' } },
  'Clothing': { slug: 'apparel-desk', tabs: { ops: 'Size Stock POS', billing: 'Style Sales', analytics: 'Boutique Analytics' } },
  'Jewellery': { slug: 'jewellery-vault', tabs: { ops: 'Vault & Making', billing: 'Piece Billing', analytics: 'Vault Analytics' } },
  'Fish & Meat': { slug: 'fresh-counter', tabs: { ops: 'Weight Counter', billing: 'Counter Sales', analytics: 'Margin Analytics' } },
  'Grocery': { slug: 'grocery-khata', tabs: { ops: 'Khata & Udhar', billing: 'Quick POS', analytics: 'Store Analytics' } },
  'Retail Store': { slug: 'retail-pos', tabs: { ops: 'Stock & POS', billing: 'Sales Ledger', analytics: 'Retail Analytics' } },
  'DIY / Handmade': { slug: 'maker-studio', tabs: { ops: 'Commissions', billing: 'Order Sales', analytics: 'Maker Analytics' } },
  'Stationery': { slug: 'print-desk', tabs: { ops: 'Print Jobs', billing: 'Stationery POS', analytics: 'Print Analytics' } },
  'Tuition / Coaching': { slug: 'coaching-desk', tabs: { ops: 'Fee Tracker', billing: 'Collection Log', analytics: 'Center Analytics' } }
};
const DEFAULT_CATEGORY_DASHBOARD = { slug: 'business', tabs: { ops: 'Operations & Stock', billing: 'Sales Billing', analytics: 'Business Analytics' } };
const VIEW_ROUTES = { calculator: '/calculator', bill: '/scan-bill', whatsapp: '/whatsapp-hub', type: '/categories' };

let activeDashTab = 'ops';
let pendingRouteTarget = null;

function getDashboardMeta(type){
  return CATEGORY_DASHBOARDS[type] || DEFAULT_CATEGORY_DASHBOARD;
}
function getTypeBySlug(slug){
  const entry = Object.entries(CATEGORY_DASHBOARDS).find(([, v]) => v.slug === slug);
  return entry ? entry[0] : null;
}
function getRouteTargetFromUrl(){
  const p = location.pathname.replace(/\/+$/, '') || '/';
  const tabQ = new URLSearchParams(location.search).get('tab');
  const validTab = ['ops','billing','analytics'].includes(tabQ) ? tabQ : null;
  if (p === '/dashboard') return { view: 'dashboard', type: null, dashTab: validTab || 'ops' };
  const m = p.match(/^\/dashboard\/([^/]+)$/);
  if (m) return { view: 'dashboard', type: getTypeBySlug(decodeURIComponent(m[1])), slug: decodeURIComponent(m[1]), dashTab: validTab || 'ops' };
  const vEntry = Object.entries(VIEW_ROUTES).find(([, path]) => path === p);
  if (vEntry) return { view: vEntry[0], type: null, dashTab: null };
  return null;
}
function syncRouteUrl(view, opts = {}){
  if (!currentUser() || !document.body.classList.contains('in-app')) return;
  let target = '/';
  if (view === 'dashboard'){
    const meta = getDashboardMeta(currentUser()?.type);
    const tab = opts.dashTab || activeDashTab || 'ops';
    target = `/dashboard/${meta.slug}` + (tab !== 'ops' ? `?tab=${tab}` : '');
  } else if (VIEW_ROUTES[view]){
    target = VIEW_ROUTES[view];
  }
  const current = location.pathname + location.search;
  if (current === target) return;
  if (opts.replaceUrl) history.replaceState({ view, dashTab: activeDashTab }, '', target);
  else if (opts.pushUrl !== false) history.pushState({ view, dashTab: activeDashTab }, '', target);
}

function renderCatQuickBanner(){
  const el = $('catQuickBanner');
  if (!el) return;
  const u = currentUser();
  const meta = getDashboardMeta(u?.type);
  const t = totals();
  el.innerHTML = `
    <div class="cat-qb-stats">
      <div><small>Total Revenue</small><b>${rs(t.rev)}</b></div>
      <div><small>Real Profit</small><b>${rs(t.profit)}</b></div>
      <div><small>Margin</small><b>${t.rev ? Math.round(t.profit / t.rev * 100) : 0}%</b></div>
    </div>
    <div class="cat-qb-btns">
      <button type="button" class="btn-sm ghost-accent" data-switch-dtab="billing">${esc(meta.tabs.billing)} →</button>
      <button type="button" class="btn-sm" data-switch-dtab="analytics">${esc(meta.tabs.analytics)}</button>
      <button type="button" class="btn-sm" data-jump-view="bill">Scan Bill</button>
      <button type="button" class="btn-sm" data-jump-view="calculator">Cost Calculator</button>
    </div>`;
}

function setDashTab(tab, opts = {}){
  const next = ['ops','billing','analytics'].includes(tab) ? tab : 'ops';
  activeDashTab = next;
  document.querySelectorAll('#dashWorkspaceTabs [data-dtab]').forEach(b => b.classList.toggle('on', b.dataset.dtab === next));
  document.querySelectorAll('#drawerDashLinks [data-dtab]').forEach(b => b.classList.toggle('on', b.dataset.dtab === next));
  document.querySelectorAll('.dash-panel[data-dpanel]').forEach(p => { p.hidden = p.dataset.dpanel !== next; });
  const u = currentUser();
  if (u){
    const slug = getDashboardMeta(u.type).slug;
    try { localStorage.setItem(`bf_dtab_${u.id}_${slug}`, next); } catch {}
  }
  if (next === 'ops'){
    if (typeof renderBizModule === 'function') renderBizModule();
    renderCatQuickBanner();
  } else if (next === 'billing'){
    renderTable();
    if (typeof updateWaCard === 'function') updateWaCard();
  } else if (next === 'analytics'){
    renderKPIs(); renderChart(); renderRing(); renderInsights();
  }
  if (opts.syncUrl !== false && $('v-dashboard')?.classList.contains('on')){
    syncRouteUrl('dashboard', { dashTab: next, replaceUrl: opts.replaceUrl, pushUrl: opts.pushUrl });
  }
}

async function switchCategory(newType, opts = {}){
  if (!newType) return;
  const u = currentUser();
  if (!u) return;
  const prevType = u.type;
  u.type = newType;
  updateType();
  showView('dashboard', { dashTab: opts.dashTab || 'ops', pushUrl: opts.pushUrl !== false, replaceUrl: opts.replaceUrl });
  if (prevType !== newType){
    try {
      const data = await api('/api/profile', { method: 'PATCH', body: { businessType: newType } });
      authUser = data.user;
      syncCache();
      updateType();
      if (!opts.silent) toast(`Switched to ${newType} (/dashboard/${getDashboardMeta(newType).slug})`);
    } catch (err) {
      toast(err.message);
    }
  }
}

// ---------- MEMBER AREA: side menu + views ----------
const drawer = $('drawer'), dBg = $('drawerBg');
const openDrawer = () => { drawer.classList.add('open'); dBg.classList.add('open'); };
const closeDrawer = () => { drawer.classList.remove('open'); dBg.classList.remove('open'); };
$('appMenuBtn').onclick = () => drawer.classList.contains('open') ? closeDrawer() : openDrawer();
dBg.onclick = closeDrawer;
document.addEventListener('keydown', e => { if (e.key === 'Escape'){ closeAuth(); closeDrawer(); } });

drawer.addEventListener('click', e => {
  const dt = e.target.closest('[data-dtab]');
  if (dt){ showView('dashboard', { dashTab: dt.dataset.dtab, pushUrl: true }); return; }
  const b = e.target.closest('[data-view]');
  if (b) showView(b.dataset.view, { pushUrl: true });
});
document.addEventListener('click', e => {
  const jv = e.target.closest('[data-jump-view]');
  if (jv && document.body.classList.contains('in-app')){ showView(jv.dataset.jumpView, { pushUrl: true }); return; }
  const sd = e.target.closest('[data-switch-dtab]');
  if (sd && document.body.classList.contains('in-app')){ setDashTab(sd.dataset.switchDtab, { pushUrl: true }); }
});
if ($('dashWorkspaceTabs')){
  $('dashWorkspaceTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-dtab]');
    if (b) setDashTab(b.dataset.dtab, { pushUrl: true });
  });
}
if ($('catSwitcher')){
  $('catSwitcher').addEventListener('change', e => {
    if (e.target.value) switchCategory(e.target.value, { dashTab: 'ops', pushUrl: true });
  });
}
$('drawerLogout').onclick = async () => {
  await api('/api/auth/logout', {method: 'POST'}).catch(() => {});
  saveTokens(null);
  saveBootstrapCache(null);
  authUser = null; sales = []; monthly = Array(12).fill(0); calcSaved = null;
  leaveApp();
  toast('Logged out');
};

const RESTORABLE = ['dashboard','calculator','bill'];
function showView(v, opts = {}){
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
  document.querySelectorAll('#drawer [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  if (v !== 'dashboard') document.querySelectorAll('#drawerDashLinks [data-dtab]').forEach(b => b.classList.remove('on'));
  closeDrawer();
  window.scrollTo(0, 0);
  if (v === 'dashboard'){
    const u = currentUser();
    const slug = getDashboardMeta(u?.type).slug;
    let storedTab = 'ops';
    if (u){
      try { storedTab = localStorage.getItem(`bf_dtab_${u.id}_${slug}`) || 'ops'; } catch {}
    }
    const targetTab = opts.dashTab || storedTab;
    setDashTab(targetTab, { syncUrl: false });
    renderAll();
  }
  if (v === 'type') prepType();
  if (v === 'whatsapp' && typeof prepWhatsAppStudio === 'function') prepWhatsAppStudio();
  syncRouteUrl(v, { dashTab: opts.dashTab || activeDashTab, pushUrl: opts.pushUrl, replaceUrl: opts.replaceUrl });
  const u = currentUser();
  if (u && RESTORABLE.includes(v) && u.lastView !== v){
    u.lastView = v;
    api('/api/profile', {method: 'PATCH', body: {lastView: v}}).catch(() => {});
  }
}

window.addEventListener('popstate', () => {
  if (!currentUser() || !document.body.classList.contains('in-app')) return;
  const rt = getRouteTargetFromUrl();
  if (!rt) return;
  if (rt.view === 'dashboard'){
    if (rt.type && rt.type !== currentUser().type){
      switchCategory(rt.type, { dashTab: rt.dashTab || 'ops', pushUrl: false, replaceUrl: true, silent: true });
    } else {
      showView('dashboard', { dashTab: rt.dashTab || 'ops', pushUrl: false, replaceUrl: true });
    }
  } else {
    showView(rt.view, { pushUrl: false, replaceUrl: true });
  }
});

function updateType(){
  const u = currentUser();
  if (!u) return;
  const p = getBizProfile(u.type);

  // Apply per-business theme accent & chart palette
  const appEl = $('app');
  if (appEl){
    appEl.style.setProperty('--biz-accent', p.accent);
    appEl.style.setProperty('--biz-soft', p.soft);
    appEl.style.setProperty('--biz-border', p.border);
  }
  activeLine = p.accent;
  colors = p.chart;

  // Header, badge, & tip
  $('dType').textContent = u.type ? u.type + ' business' : 'Choose your business type';
  $('dashBadge').textContent = p.badge;
  $('dashTitle').textContent = u.type ? `${u.type} dashboard` : 'Your dashboard';
  $('dashTip').textContent = p.tip;

  // Tailored KPI labels
  $('kSalesLbl').textContent = p.kpis.sales;
  $('kSalesSub').textContent = p.kpis.salesSub;
  $('kProfitLbl').textContent = p.kpis.profit;
  $('kOrdersLbl').textContent = p.kpis.orders;
  $('kOrdersSub').textContent = p.kpis.ordersSub;
  $('kTopLbl').textContent = p.kpis.top;
  $('kTopSub').textContent = p.kpis.topSub;

  // Chart, ring & table headers
  $('chartTitle').textContent = p.chartTitle;
  $('ringTitle').textContent = p.ringTitle;
  $('addSaleTitle').textContent = p.addSaleTitle;
  $('fName').placeholder = p.productPlaceholder;
  $('thProduct').textContent = p.thProduct;
  $('thQty').textContent = p.thQty;

  // Quick-fill chips for common items in this vertical
  const qWrap = $('quickChips');
  qWrap.innerHTML = p.quickItems.map(item =>
    `<button type="button" class="qchip" data-qn="${esc(item.n)}" data-qp="${item.p}" data-qc="${item.c}">+ ${esc(item.n)} (${rs(item.p)})</button>`
  ).join('');

  // Tailored Cost Calculator header & placeholder
  $('calcBadge').textContent = p.calcBadge;
  $('calcTitle').textContent = p.calcTitle;
  $('calcTip').textContent = p.calcTip;
  $('cName').placeholder = p.calcPlaceholder;
  $('loadPresetMats').textContent = u.type ? `Load ${u.type} presets` : 'Load sample materials';

  // Tailored assistant quick prompts
  const botChips = $('botChips');
  if (botChips && p.botChips?.length){
    botChips.innerHTML = p.botChips.map(q => `<button>${esc(q)}</button>`).join('');
  }

  // Tailored WhatsApp booking / order hub
  if (typeof updateWaCard === 'function') updateWaCard();

  // Business-specific interactive dashboard module
  if (typeof renderBizModule === 'function') renderBizModule();

  // Populate category switcher, workspace tabs, and dynamic drawer links
  const meta = getDashboardMeta(u.type);
  const switcher = $('catSwitcher');
  if (switcher){
    const optsList = [...PRESETS];
    if (u.type && !optsList.includes(u.type)) optsList.push(u.type);
    switcher.innerHTML = optsList.map(t => `<option value="${esc(t)}">${esc(t)} (/dashboard/${esc(getDashboardMeta(t).slug)})</option>`).join('');
    if (u.type) switcher.value = u.type;
  }
  const wsTabs = $('dashWorkspaceTabs');
  if (wsTabs){
    wsTabs.innerHTML = ['ops','billing','analytics'].map(k =>
      `<button type="button" class="dash-ws-tab ${activeDashTab === k ? 'on' : ''}" data-dtab="${k}" role="tab">${esc(meta.tabs[k])}</button>`
    ).join('');
  }
  const dLinks = $('drawerDashLinks');
  if (dLinks){
    dLinks.innerHTML = ['ops','billing','analytics'].map(k =>
      `<button type="button" class="${activeDashTab === k ? 'on' : ''}" data-dtab="${k}">${esc(meta.tabs[k])}</button>`
    ).join('');
  }
  if (typeof renderCatQuickBanner === 'function') renderCatQuickBanner();
}

$('quickChips').addEventListener('click', e => {
  const b = e.target.closest('.qchip');
  if (!b) return;
  $('fName').value = b.dataset.qn;
  $('fPrice').value = b.dataset.qp;
  $('fCost').value = b.dataset.qc;
  $('fQty').value = 1;
  $('fQty').focus();
});

$('loadPresetMats').addEventListener('click', () => {
  const u = currentUser();
  const p = getBizProfile(u?.type);
  if (!p.presetMats?.length) return;
  $('matRows').innerHTML = '';
  p.presetMats.forEach(m => addMatRow(m));
  calcDIY();
  saveCalc(true);
  toast(`Loaded ${u?.type || 'sample'} material presets`);
});

function showTrialWelcome(u){
  const dt = u?.trialEndsAt ? new Date(u.trialEndsAt) : new Date(Date.now() + 14 * 86400000);
  const formatted = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  $('trialWelcomeMsg').textContent = `Welcome, ${u?.username || 'there'}! You have been given a 14-day free trial with full access to BizFlow.`;
  $('trialWelcomeDate').textContent = formatted ? `Free trial active until ${formatted}` : '';
  $('trialWelcomeModal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

$('trialWelcomeOk').onclick = () => {
  $('trialWelcomeModal').classList.remove('open');
  document.body.style.overflow = '';
};

function showAccessBlocked(u){
  leaveApp();
  const isExpired = u?.effectiveStatus === 'expired';
  $('blockedTitle').textContent = isExpired ? 'Free Trial Ended' : 'Access Revoked';
  $('blockedMsg').textContent = isExpired
    ? 'Your 14-day free trial has ended. Please contact the administrator to restore your access.'
    : 'Your account access has been paused by the administrator.';
  $('blockedUser').textContent = u?.email ? `Signed in as ${u.email}` : '';
  $('accessBlockedModal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

$('blockedLogout').onclick = async () => {
  await api('/api/auth/logout', {method: 'POST'}).catch(() => {});
  saveTokens(null);
  saveBootstrapCache(null);
  authUser = null; sales = []; monthly = Array(12).fill(0); calcSaved = null;
  $('accessBlockedModal').classList.remove('open');
  document.body.style.overflow = '';
  leaveApp();
  toast('Logged out');
};

function syncCache(){
  if (authUser) saveBootstrapCache({user: authUser, sales, monthly, calculator: calcSaved});
}

function applyBootstrap(data){
  authUser = data.user;
  sales = data.sales || [];
  monthly = data.monthly || Array(12).fill(0);
  calcSaved = data.calculator || null;
  const u = currentUser();
  if (!u || u.hasAccess === false) return showAccessBlocked(u);
  restoreCalc();
  document.body.classList.add('in-app');
  $('dName').textContent = u.businessName || u.username;
  $('appHi').textContent = 'Hi, ' + u.username;
  $('dAvatar').textContent = (u.businessName || u.username)[0].toUpperCase();

  const rt = getRouteTargetFromUrl() || pendingRouteTarget;
  pendingRouteTarget = null;
  if (rt && rt.view === 'dashboard' && rt.type && rt.type !== u.type){
    updateType();
    switchCategory(rt.type, { dashTab: rt.dashTab || 'ops', pushUrl: false, replaceUrl: true, silent: true });
    return;
  }

  updateType();
  if (rt){
    if (rt.view === 'dashboard'){
      showView(u.type ? 'dashboard' : 'type', { dashTab: rt.dashTab || 'ops', pushUrl: false, replaceUrl: true });
    } else {
      showView(rt.view, { pushUrl: false, replaceUrl: true });
    }
    return;
  }
  const saved = u.lastView;
  showView(u.type ? (RESTORABLE.includes(saved) ? saved : 'dashboard') : 'type', { pushUrl: false, replaceUrl: true });
}

async function enterApp(prefetched){
  if (!currentUser() && !prefetched) return leaveApp();
  if (currentUser()?.hasAccess === false) return showAccessBlocked(currentUser());
  try {
    const data = prefetched || await api('/api/bootstrap');
    saveBootstrapCache(data);
    applyBootstrap(data);
  } catch (err) {
    if (/trial|revoked|access/i.test(err.message)) {
      return showAccessBlocked(currentUser());
    }
    toast(err.message);
    return leaveApp();
  }
}
function leaveApp(){
  document.body.classList.remove('in-app');
  closeDrawer();
  botReset();
  renderAuth();
  if (location.pathname !== '/' && location.pathname !== '/index.html'){
    history.replaceState(null, '', '/');
  }
  window.scrollTo(0, 0);
}

// ---------- BUSINESS TYPE PICKER ----------
const PRESETS = [
  'Clothing','Jewellery','Stationery','Food','DIY / Handmade',
  'Retail Store','Grocery','Restaurant / Cafe','Bakery',
  'Salon & Spa','Clinic / Dispensary','Hotel / Homestay',
  'Fish & Meat','Tuition / Coaching'
];
let pickedType = '';
function prepType(){
  const u = currentUser(), t = u && u.type;
  pickedType = !t ? '' : PRESETS.includes(t) ? t : 'Other';
  document.querySelectorAll('#typeGrid button').forEach(b => b.classList.toggle('on', b.dataset.t === pickedType));
  $('typeOther').hidden = pickedType !== 'Other';
  $('typeOther').value = pickedType === 'Other' ? t : '';
  $('typeErr').textContent = '';
}
$('typeGrid').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]');
  if (!b) return;
  pickedType = b.dataset.t;
  document.querySelectorAll('#typeGrid button').forEach(x => x.classList.toggle('on', x === b));
  $('typeOther').hidden = pickedType !== 'Other';
  if (pickedType === 'Other') $('typeOther').focus();
});
$('typeSave').onclick = async () => {
  let t = pickedType;
  if (!t) return $('typeErr').textContent = 'Please choose your business type.';
  if (t === 'Other'){
    t = $('typeOther').value.trim();
    if (!t) return $('typeErr').textContent = 'Please write your business type.';
  }
  $('typeSave').disabled = true; $('typeErr').textContent = '';
  try {
    const data = await api('/api/profile', {method: 'PATCH', body: {businessType: t}});
    authUser = data.user;
    syncCache();
    updateType();
    showView('dashboard', { dashTab: 'ops', pushUrl: true });
    toast(`Opened ${t} dashboard`);
  } catch (err) {
    $('typeErr').textContent = err.message;
  } finally {
    $('typeSave').disabled = false;
  }
};

// ---------- DIY CALCULATOR ----------
const num = el => Math.max(0, parseFloat(el.value) || 0);
const money = n => '₹ ' + n.toLocaleString('en-IN', {maximumFractionDigits: 2});
let calcResult = {name: '', cost: 0, price: 0};

function addMatRow(v = {}){
  const r = document.createElement('div');
  r.className = 'mat-row';
  r.innerHTML = `<input placeholder="Material (e.g. beads)" value="${esc(v.n || '')}">
    <input type="number" min="0" placeholder="Price paid ₹" value="${v.p ?? ''}">
    <input type="number" min="0" placeholder="Qty bought" value="${v.b ?? ''}">
    <input type="number" min="0" placeholder="Qty used" value="${v.u ?? ''}">
    <button type="button" class="del" aria-label="Remove material">×</button>`;
  $('matRows').appendChild(r);
}
function calcDIY(){
  let mat = 0;
  document.querySelectorAll('.mat-row').forEach(r => {
    const i = r.querySelectorAll('input'), bought = num(i[2]);
    if (bought > 0) mat += num(i[1]) / bought * num(i[3]);
  });
  const labour = num($('cHours')) * num($('cRate')), pack = num($('cPack')), other = num($('cOther'));
  const batch = Math.max(1, num($('cBatch'))), margin = Math.min(90, num($('cMargin')));
  const total = mat + labour + pack + other, per = total / batch;
  const price = per / (1 - margin / 100), profit = price - per;
  calcResult = {name: $('cName').value.trim(), cost: per, price: Math.ceil(price)};
  const row = (a, b, c = '') => `<div class="res-row ${c}"><span>${a}</span><span>${b}</span></div>`;
  $('calcOut').innerHTML =
    row('Materials', money(mat)) + row('Your time', money(labour)) + row('Packaging', money(pack)) +
    row('Other expenses', money(other)) + row('Total cost of batch', money(total)) +
    row('Real cost per item', money(per)) + row(`Profit per item (${margin}%)`, money(profit)) +
    row('Profit for whole batch', money(profit * batch)) + row('Suggested selling price', money(Math.ceil(price)), 'big');
}
$('addMat').onclick = () => addMatRow();
$('matRows').addEventListener('click', e => {
  if (e.target.classList.contains('del')){ e.target.closest('.mat-row').remove(); calcDIY(); }
});
$('calculator').addEventListener('input', calcDIY);
$('sendDash').onclick = () => {
  showView('dashboard', { dashTab: 'billing', pushUrl: true });
  $('fName').value = calcResult.name || 'My product';
  $('fPrice').value = calcResult.price;
  $('fCost').value = calcResult.cost.toFixed(2);
  $('fQty').focus();
  toast('Values added. Enter quantity and press Add sale.');
};
addMatRow({n: 'Beads', p: 200, b: 100, u: 30});
addMatRow({n: 'Thread', p: 60, b: 10, u: 2});
calcDIY();

// remember calculator values for each account
const CALC_IDS = ['cName','cHours','cRate','cPack','cOther','cBatch','cMargin'];
const CALC_DEFAULTS = {cName: '', cHours: 2, cRate: 100, cPack: 20, cOther: 30, cBatch: 10, cMargin: 40};
let calcSaveTimer = null;

function readCalcPayload(){
  const mats = [...document.querySelectorAll('.mat-row')].map(r => {
    const i = r.querySelectorAll('input');
    return {n: i[0].value, p: i[1].value, b: i[2].value, u: i[3].value};
  });
  const f = {};
  CALC_IDS.forEach(id => f[id] = $(id).value);
  return {mats, f};
}
function saveCalc(immediate = false){
  if (!currentUser()) return;
  const payload = readCalcPayload();
  calcSaved = payload;
  clearTimeout(calcSaveTimer);
  const push = () => api('/api/calculator', {method: 'PUT', body: payload}).catch(() => {});
  if (immediate) push();
  else calcSaveTimer = setTimeout(push, 400);
}
function restoreCalc(){
  if (!currentUser()) return;
  const d = calcSaved;
  $('matRows').innerHTML = '';
  if (d && Array.isArray(d.mats)){
    d.mats.forEach(m => addMatRow(m));
    CALC_IDS.forEach(id => { $(id).value = d.f?.[id] !== undefined ? d.f[id] : CALC_DEFAULTS[id]; });
  } else {
    addMatRow({n: 'Beads', p: 200, b: 100, u: 30});
    addMatRow({n: 'Thread', p: 60, b: 10, u: 2});
    CALC_IDS.forEach(id => $(id).value = CALC_DEFAULTS[id]);
  }
  calcDIY();
}
$('calculator').addEventListener('input', () => saveCalc(false));
$('addMat').addEventListener('click', () => saveCalc(false));
$('matRows').addEventListener('click', e => { if (e.target.classList.contains('del')) saveCalc(false); });

// ---------- CHATBOT (free, runs in the browser) ----------
const bot = $('bot'), botMsgs = $('botMsgs'), botInput = $('botInput');

function productStats(){
  const m = {};
  sales.forEach(s => {
    const p = m[s.name] || (m[s.name] = {name: s.name, rev: 0, profit: 0, qty: 0});
    p.rev += s.price * s.qty; p.profit += (s.price - s.cost) * s.qty; p.qty += s.qty;
  });
  return Object.values(m).map(p => ({...p, margin: p.rev ? p.profit / p.rev * 100 : 0}));
}
function addMsg(html, who){
  const d = document.createElement('div');
  d.className = 'msg ' + who;
  d.innerHTML = html;
  botMsgs.appendChild(d);
  botMsgs.scrollTop = botMsgs.scrollHeight;
  return d;
}
function answer(q){
  const t = q.toLowerCase(), has = (...w) => w.some(x => t.includes(x));
  const tot = totals(), ps = productStats();

  if (has('hello','hey','good morning','good evening') || t.trim() === 'hi')
    return 'Hello! 👋 Ask me about your <b>profit</b>, <b>top products</b>, <b>margins</b> or <b>pricing</b>.';
  if (has('thank')) return 'You are welcome! Ask me anything else about your business.';
  if (has('help','what can you','how to use'))
    return 'I can help with:<br>• Your total <b>sales, profit and orders</b><br>• <b>Top</b> and <b>slow-moving</b> products<br>• <b>Highest and lowest margins</b><br>• <b>Price suggestions</b>, e.g. "price for cost 200 at 40%"<br>• What to <b>restock</b>';

  const nums = (t.match(/\d+(\.\d+)?/g) || []).map(Number);
  if (has('price','suggest','charge') && nums.length){
    const cost = nums[0], margin = nums[1] !== undefined ? nums[1] : 30;
    if (margin >= 95 || margin < 0) return 'Please use a margin between 0% and 95%.';
    const price = cost / (1 - margin / 100);
    return `For a cost of <b>${rs(cost)}</b> and a <b>${margin}%</b> margin, sell at about <b>${rs(Math.ceil(price))}</b>. That earns you <b>${rs(price - cost)}</b> profit per item.` +
      (nums[1] === undefined ? '<br><small>I assumed a 30% margin. Add one, like "price for cost 200 at 40%".</small>' : '');
  }
  if (has('price','suggest','charge'))
    return 'Tell me your cost and the margin you want, for example: <b>"price for cost 200 at 40%"</b>.';

  if (!sales.length && has('profit','sales','revenue','product','margin','order','sell','stock','top','best','slow'))
    return 'You have no sales yet. Add your first sale on the <b>Dashboard</b> and I can start analysing it.';

  if (has('lowest margin','worst margin','least profitable','low margin')){
    const p = [...ps].sort((a,b) => a.margin - b.margin)[0];
    return `<b>${esc(p.name)}</b> has the lowest margin at <b>${p.margin.toFixed(0)}%</b>. Consider raising its price or lowering its cost.`;
  }
  if (has('highest margin','best margin','most profitable')){
    const p = [...ps].sort((a,b) => b.margin - a.margin)[0];
    return `<b>${esc(p.name)}</b> has the best margin at <b>${p.margin.toFixed(0)}%</b>, earning ${rs(p.profit)} in total.`;
  }
  if (has('slow','least','not selling','lowest sell')){
    const p = [...ps].sort((a,b) => a.qty - b.qty).slice(0,2);
    return 'Slowest sellers: ' + p.map(x => `<b>${esc(x.name)}</b> (${x.qty} sold)`).join(' and ') + '. A small discount or a better display could help.';
  }
  if (has('restock','reorder','stock')){
    const p = [...ps].sort((a,b) => b.qty - a.qty)[0];
    return `<b>${esc(p.name)}</b> sells the most (${p.qty} units), so it is the best one to restock first.`;
  }
  if (has('top','best','popular')){
    return 'Your top products by revenue:<br>' + topList().slice(0,3).map((x,i) => `${i+1}. <b>${esc(x[0])}</b> – ${rs(x[1])}`).join('<br>');
  }
  if (has('margin'))
    return `Your overall profit margin is <b>${tot.rev ? Math.round(tot.profit / tot.rev * 100) : 0}%</b>.`;
  if (has('profit','earn','made','income'))
    return `Your total profit is <b>${rs(tot.profit)}</b> on <b>${rs(tot.rev)}</b> in sales, a margin of <b>${tot.rev ? Math.round(tot.profit / tot.rev * 100) : 0}%</b>.`;
  if (has('sales','revenue','sold'))
    return `Your total sales are <b>${rs(tot.rev)}</b> from <b>${tot.orders}</b> items.`;
  if (has('order'))
    return `You have <b>${tot.orders}</b> items sold across <b>${ps.length}</b> products.`;
  if (has('product','list','items'))
    return 'Your products:<br>' + ps.map(p => `• <b>${esc(p.name)}</b> – ${p.qty} sold, ${rs(p.profit)} profit`).join('<br>');
  return 'I did not catch that. Try asking about <b>profit</b>, <b>top product</b>, <b>slow movers</b>, <b>margins</b> or <b>pricing</b>.';
}
function ask(q){
  q = q.trim();
  if (!q) return;
  addMsg(esc(q), 'me');
  const typing = addMsg('<span class="typing"><i></i><i></i><i></i></span>', 'bot-m');
  setTimeout(() => { typing.remove(); addMsg(answer(q), 'bot-m'); }, 550);
}
function openBot(open){
  bot.classList.toggle('open', open);
  if (open){
    if (!botMsgs.children.length) addMsg('Hi! 👋 I am your BizFlow assistant. Pick a question below or type your own.', 'bot-m');
    setTimeout(() => botInput.focus(), 250);
  }
}
function botReset(){ botMsgs.innerHTML = ''; bot.classList.remove('open'); }

$('botLaunch').addEventListener('click', () => openBot(!bot.classList.contains('open')));
$('botClose').addEventListener('click', () => openBot(false));
$('botForm').addEventListener('submit', e => { e.preventDefault(); ask(botInput.value); botInput.value = ''; });
$('botChips').addEventListener('click', e => { if (e.target.tagName === 'BUTTON') ask(e.target.textContent); });

// ---------- BILL SCANNER (ADAPTIVE OCR + RECEIPT ZONE PARSER) ----------
let billKind = 'sales', billRows = [], billFile = null, billUrl = '';
const TABLE_HEADER_WORD = /\b(items?|particulars?|desc(?:ription)?|product|goods|menu|qty|q\s*ty|rate|price|mrp|amt|amount)\b/gi;
const FOOTER_STOP = /\b(sub\s*tota?l?|grand\s*tota?l?|net\s*(?:amt|amount|tota?l?)|bill\s*tota?l?|final\s*tota?l?|tota?l?\s*(?:amt|amount|qty|items?|payable)|tot\.?\s*\/?\s*items?|cgst\w*|sgst\w*|igst\w*|utgst\w*|gstin?|vat|cess|round\s*off|discount|received|cash\s*received|amount\s*paid|tendered|balance\s*due|change\s*due|thank\s*you|visit\s*again)\b|^(?:[a-z]\s+)?(?:sub\s*tota?l?|tota?l?)\b/i;
const META_SKIP = /\b(ph|tel|mob|mobile|phone|fax|inv|invoice|cash\s*bill|tax\s*invoice|bill\s*no|receipt|table\s*\d*|kot|token|gstin|fssai|pan|cin|pin|road|rd|street|st|lane|nagar|colony|sector|phase|block|floor|plot|near|opp|highway|district|dist|taluka|india|hotel|restaurant|cashier|counter|upi\s*ref)\b|^(?:[a-z]{1,2}\s+)?no\.?\s*[:\-]?\s*\d+|^\d+\/\d+\s+[A-Za-z]|-\s*\d{5,6}\b/i;
const DATE_PAT = /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b|\b\d{1,2}\s*[\/\-. ]\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s*[\/\-. ]\s*\d{2,4}\b|\b\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}\b/i;
const TIME_PAT = /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b|\b(?:am|pm)\b$/i;
const PCT_OR_RATIO = /\d+(?:\.\d+)?\s*%|\b\d+\s*\/\s*\d+\b|\b\d{3,4}[-\s]\d{6,}\b|\b\d{6,}\b/;

function knownCost(name){
  const n = name.trim().toLowerCase();
  for (let i = sales.length - 1; i >= 0; i--) if (sales[i].name.toLowerCase() === n) return sales[i].cost;
  return '';
}

function extractQtyAndPrice(workLine, nums){
  let qty = 1, price = nums[nums.length - 1];
  if (nums.length >= 3){
    const total = nums[nums.length - 1];
    let found = false;
    for (let a = 0; a < nums.length - 1 && !found; a++){
      for (let b = a + 1; b < nums.length - 1 && !found; b++){
        if (Math.abs(nums[a] * nums[b] - total) < 0.6){
          qty = Math.min(nums[a], nums[b]); price = Math.max(nums[a], nums[b]); found = true;
        }
      }
    }
    if (!found){ qty = nums[0]; price = nums[1]; }
  } else if (nums.length === 2){
    const [a, b] = nums;
    if (/\d\s*[xX×*@]\s*\d/.test(workLine) || (Number.isInteger(a) && a <= 100 && a < b)){ qty = a; price = b; }
    else if (a > 0 && Number.isInteger(b / a) && b / a <= 100){ qty = b / a; price = a; }
    else { qty = 1; price = b; }
  }
  return { qty, price };
}

function parseBill(text, opts = {}){
  const fromOcr = Boolean(opts.fromOcr);
  const cleanText = String(text || '')
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .replace(/(\d),(\d{2})(?!\d)/g, '$1.$2')
    .replace(/\/-/g, ' ')
    .replace(/[₹]/g, ' ')
    .replace(/\b(?:rs\.?|inr)\s*(?=\d)/gi, ' ');

  const rawLines = cleanText.split(/\r?\n+/).map(l => l.trim()).filter(Boolean);

  // 1) Detect explicit table header (e.g. "S no Item Qty Rate Amount")
  let startIdx = 0;
  let foundTableHeader = false;
  for (let i = 0; i < Math.min(rawLines.length, Math.ceil(rawLines.length * 0.75)); i++){
    const l = rawLines[i];
    if (DATE_PAT.test(l) || /\b\d{6,}\b/.test(l)) continue;
    const matches = new Set((l.toLowerCase().match(TABLE_HEADER_WORD) || []).map(w => w.replace(/\s+/g, '')));
    const hasItemCol = ['item','items','particular','particulars','desc','description','product','goods','menu'].some(k => matches.has(k));
    const hasValCol = ['qty','rate','price','mrp','amt','amount'].some(k => matches.has(k));
    if ((hasItemCol && hasValCol) || matches.size >= 3){
      startIdx = i + 1;
      foundTableHeader = true;
    }
  }

  // 2) If OCR missed table header, skip past upper receipt metadata (Cash Bill, Inv No, Date, Time, Ph, Road, Table)
  if (!foundTableHeader && rawLines.length >= 4){
    const maxHeaderScan = Math.floor(rawLines.length * 0.6);
    let lastMetaIdx = -1;
    for (let i = 0; i < maxHeaderScan; i++){
      const l = rawLines[i];
      if (DATE_PAT.test(l) || TIME_PAT.test(l) || META_SKIP.test(l)) lastMetaIdx = i;
    }
    if (lastMetaIdx >= 0 && lastMetaIdx + 1 < rawLines.length) startIdx = lastMetaIdx + 1;
  }

  const rows = [];
  let pendingName = '';
  let lastRowCont = false;
  for (let i = startIdx; i < rawLines.length; i++){
    const raw = rawLines[i];
    if (FOOTER_STOP.test(raw)){
      if (rows.length && /\b(sub\s*tota?l?|grand\s*tota?l?|tota?l?|thank\s*you|received)\b/i.test(raw)) break;
      pendingName = '';
      continue;
    }
    if (DATE_PAT.test(raw) || TIME_PAT.test(raw) || META_SKIP.test(raw) || PCT_OR_RATIO.test(raw)){
      pendingName = '';
      continue;
    }

    // Pure-number line (OCR split columns): pair with pendingName if valid
    if (!/[A-Za-z\u0900-\u097F]/.test(raw)){
      const pNums = (raw.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => n > 0 && n < 50000);
      if (pendingName && pNums.length >= 1 && pNums.length <= 3 && (pNums.some(n => n > 1) || /\d\.\d{2}/.test(raw))){
        const { qty, price } = extractQtyAndPrice(raw, pNums);
        rows.push({ name: pendingName, qty, price, cost: billKind === 'sales' ? knownCost(pendingName) : '' });
        pendingName = '';
        lastRowCont = false;
      }
      continue;
    }

    // Line with letters and no digits: either wrapped item name continuation ("COFFEE") or pending item name
    if (!/\d/.test(raw)){
      const cont = raw.replace(/[^A-Za-z\u0900-\u097F\s&()'/-]/g, ' ').replace(/\s+/g, ' ').trim();
      if (cont.length >= 2 && cont.length <= 32 && /^[A-Za-z\u0900-\u097F]/.test(cont) && !/\b(cash|bill|hotel|veg|road|table|thank|visit)\b/i.test(cont)){
        if (rows.length && !pendingName && !lastRowCont && cont.split(' ').length <= 3){
          rows[rows.length - 1].name = (rows[rows.length - 1].name + ' ' + cont).replace(/\s+/g, ' ').trim();
          lastRowCont = true;
        } else {
          pendingName = (pendingName ? pendingName + ' ' + cont : cont).trim();
        }
      }
      continue;
    }

    let line = raw.replace(/^\d{1,2}\s*[.)\-:]\s+/, '');
    const normLine = line.replace(/(\d)\s*[xX×*@]\s*(\d)/g, '$1 $2');

    // Strip leading S.No ("1 AAH HAA FILTER 1 30.00 30.00") when >= 2 numbers follow item name
    const snoMatch = normLine.match(/^(\d{1,2})\s+([A-Za-z\u0900-\u097F].*)$/);
    let workLine = normLine;
    if (snoMatch){
      const afterNums = snoMatch[2].replace(/\b\d+(?:\.\d+)?\s*(?:kg|gm|g|mg|ml|ltr|l|oz|pcs|pc|pack|pkt)\b/gi, ' ').match(/\d+(?:\.\d+)?/g) || [];
      if (afterNums.length >= 2) workLine = snoMatch[2];
    }

    const lineForNums = workLine.replace(/\b\d+(?:\.\d+)?\s*(?:kg|gm|g|mg|ml|ltr|l|oz|pcs|pc|pack|pkt)\b/gi, ' ');
    const nums = (lineForNums.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => n > 0 && n < 50000);

    const name = workLine
      .replace(/[$=@:|*×'‘’“”]/g, ' ')
      .replace(/\b(?:rs|inr|mrp|qty|nos|pcs|pc|each|rate|amt)\b\.?/gi, ' ')
      .replace(/(?:^|\s)\d+(?:\.\d+)?(?=\s|$)/g, ' ')
      .replace(/\s[xX]\s/g, ' ')
      .replace(/[-–]+$/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (name.length < 2 || !/[A-Za-z\u0900-\u097F]{2,}/.test(name)){
      pendingName = '';
      continue;
    }

    // On OCR output, if a line only has stray <=1 numbers without decimal (e.g. S.No 1 / Qty 1 without price), keep as pendingName
    if (fromOcr && nums.length && nums.every(n => n <= 1) && !/\d\.\d{2}/.test(workLine)){
      pendingName = name;
      continue;
    }
    if (!nums.length){
      pendingName = name;
      continue;
    }

    pendingName = '';
    lastRowCont = false;
    const { qty, price } = extractQtyAndPrice(workLine, nums);
    rows.push({name, qty, price, cost: billKind === 'sales' ? knownCost(name) : ''});
  }
  return rows;
}

function billTotal(){
  const t = billRows.reduce((a, r) => a + (+r.qty || 0) * (+r.price || 0), 0);
  $('billTotal').textContent = 'Bill total: ' + money(t);
}
function renderBill(){
  const isSales = billKind === 'sales';
  $('billHead').innerHTML = `<th>Item</th><th>Qty</th><th>Price each ₹</th>${isSales ? '<th>Your cost each ₹</th>' : ''}<th></th>`;
  $('billRows').innerHTML = billRows.map((r, i) => `<tr data-i="${i}">
    <td><input data-f="name" value="${esc(r.name)}"></td>
    <td><input data-f="qty" type="number" min="0" step="any" value="${r.qty}"></td>
    <td><input data-f="price" type="number" min="0" step="any" value="${r.price}"></td>
    ${isSales ? `<td><input data-f="cost" type="number" min="0" step="any" placeholder="cost" value="${r.cost === '' || r.cost == null ? '' : r.cost}"></td>` : ''}
    <td><button type="button" class="del" data-del="${i}" aria-label="Remove row">×</button></td></tr>`).join('');
  $('billHint').textContent = isSales
    ? 'These items will be added to your dashboard as sales. Fill in your cost so profit is correct.'
    : 'These items will be added to your cost calculator as materials. Fill in "Qty used" there.';
  $('billSend').textContent = isSales ? 'Add to dashboard →' : 'Add to calculator →';
  $('billReview').hidden = !billRows.length;
  billTotal();
}
function clearBill(){
  billRows = []; billFile = null;
  if (billUrl) URL.revokeObjectURL(billUrl);
  billUrl = '';
  $('billText').value = ''; $('billFile').value = '';
  if ($('billCamera')) $('billCamera').value = '';
  $('billPreview').hidden = true; $('billProg').hidden = true; $('billProgTxt').textContent = '';
  $('billReview').hidden = true;
}
function handleBillFileSelected(file){
  billFile = file || null;
  if (billUrl) URL.revokeObjectURL(billUrl);
  billUrl = '';
  if (billFile){
    billUrl = URL.createObjectURL(billFile);
    $('billPreview').src = billUrl;
    $('billPreview').hidden = false;
  } else {
    $('billPreview').removeAttribute('src');
    $('billPreview').hidden = true;
  }
}

$('billKind').addEventListener('click', e => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  billKind = b.dataset.k;
  document.querySelectorAll('#billKind button').forEach(x => x.classList.toggle('on', x === b));
  billRows.forEach(r => { if (billKind === 'sales' && r.cost === '') r.cost = knownCost(r.name); });
  if (billRows.length) renderBill();
});
$('billTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  document.querySelectorAll('#billTabs button').forEach(x => x.classList.toggle('on', x === b));
  $('billUp').hidden = b.dataset.tab !== 'up';
  $('billWr').hidden = b.dataset.tab !== 'write';
});
$('billFile').addEventListener('change', e => handleBillFileSelected(e.target.files[0]));
if ($('billCamera')) $('billCamera').addEventListener('change', e => handleBillFileSelected(e.target.files[0]));
if ($('billCameraBtn') && $('billCamera')) $('billCameraBtn').onclick = () => $('billCamera').click();
if ($('billManualBtn')){
  $('billManualBtn').onclick = () => {
    if (!billRows.length) billRows = [{ name: '', qty: 1, price: '', cost: '' }];
    renderBill();
    $('billReview').scrollIntoView({ behavior: 'smooth' });
  };
}

let tesseractPromise = null;
let tesseractWorkerPromise = null;
let ocrProgressHandler = null;

function loadTesseract(){
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise){
    tesseractPromise = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      sc.onload = () => resolve(window.Tesseract);
      sc.onerror = () => { tesseractPromise = null; reject(new Error('Could not load OCR scanner library.')); };
      document.head.appendChild(sc);
    });
  }
  return tesseractPromise;
}

async function getOcrWorker(){
  const Tesseract = await loadTesseract();
  if (!tesseractWorkerPromise){
    tesseractWorkerPromise = (async () => {
      const worker = await Tesseract.createWorker('eng', 1, {
        logger: m => { if (ocrProgressHandler) ocrProgressHandler(m); }
      });
      await worker.setParameters({
        tessedit_pageseg_mode: '6',
        preserve_interword_spaces: '1'
      }).catch(() => {});
      return worker;
    })().catch(err => {
      tesseractWorkerPromise = null;
      throw err;
    });
  }
  return tesseractWorkerPromise;
}

async function preprocessBillImage(file){
  const tmpUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Could not read selected image'));
      im.src = tmpUrl;
    });
    const maxDim = 1800;
    const minDim = 1100;
    const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height) || 1;
    let scale = 1;
    if (longest > maxDim) scale = maxDim / longest;
    else if (longest < minDim) scale = Math.min(3, minDim / longest);

    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    // Local adaptive background normalization via 2D integral image (removes shadows/glare on blue thermal bills)
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const n = w * h;
    const gray = new Uint8Array(n);
    const sw = w + 1;
    const sat = new Float64Array(sw * (h + 1));
    for (let y = 0; y < h; y++){
      let rowSum = 0;
      const yOff = y * w;
      const satPrev = y * sw;
      const satCur = (y + 1) * sw;
      for (let x = 0; x < w; x++){
        const idx = (yOff + x) * 4;
        const lum = Math.round(0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2]);
        gray[yOff + x] = lum;
        rowSum += lum;
        sat[satCur + x + 1] = sat[satPrev + x + 1] + rowSum;
      }
    }
    const r = Math.max(16, Math.round(Math.min(w, h) / 22));
    for (let y = 0; y < h; y++){
      const y1 = Math.max(0, y - r), y2 = Math.min(h - 1, y + r);
      const r1 = y1 * sw, r2 = (y2 + 1) * sw;
      const yOff = y * w;
      for (let x = 0; x < w; x++){
        const x1 = Math.max(0, x - r), x2 = Math.min(w - 1, x + r);
        const sum = sat[r2 + x2 + 1] - sat[r1 + x2 + 1] - sat[r2 + x1] + sat[r1 + x1];
        const localMean = sum / ((x2 - x1 + 1) * (y2 - y1 + 1));
        const diff = localMean - gray[yOff + x];
        const v = diff > 7 ? Math.max(0, Math.round(255 - diff * 7.5)) : 255;
        const idx = (yOff + x) * 4;
        d[idx] = d[idx + 1] = d[idx + 2] = v;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(tmpUrl);
  }
}

$('billScan').onclick = async () => {
  if (!billFile) return toast('Please choose or capture a bill photo first');
  const bar = $('billBar'), txt = $('billProgTxt');
  $('billProg').hidden = false; bar.style.width = '6%'; txt.textContent = 'Preparing photo...';
  $('billScan').disabled = true;
  let scanOk = false;
  try {
    const processed = await preprocessBillImage(billFile).catch(() => billFile);
    bar.style.width = '14%'; txt.textContent = 'Starting OCR engine...';
    ocrProgressHandler = m => {
      if (m.status === 'recognizing text'){
        bar.style.width = Math.round(20 + m.progress * 78) + '%';
        txt.textContent = 'Reading your bill... ' + Math.round(m.progress * 100) + '%';
      } else if (m.status){
        txt.textContent = 'Loading OCR scanner...';
      }
    };
    const worker = await getOcrWorker();
    const res = await worker.recognize(processed);
    const text = res?.data?.text || '';
    const rows = parseBill(text, { fromOcr: true });
    scanOk = true;
    bar.style.width = '100%';
    if (!rows.length){
      $('billText').value = text.trim();
      document.querySelector('#billTabs [data-tab="write"]').click();
      txt.textContent = text.trim() ? 'Text read — review/edit lines and click Read bill.' : 'No readable text found in photo.';
      toast('Could not auto-detect items. Edit the text or use Enter items manually.');
    } else {
      billRows = rows; renderBill();
      txt.textContent = `Found ${rows.length} item${rows.length > 1 ? 's' : ''}. Review and adjust below.`;
      $('billReview').scrollIntoView({behavior: 'smooth'});
    }
  } catch (err) {
    bar.style.width = '0%';
    txt.textContent = err?.message ? `Scan error: ${err.message}` : 'Scan failed.';
    toast('Scan failed. Check internet connection or enter items manually.');
  } finally {
    ocrProgressHandler = null;
    $('billScan').disabled = false;
    if (!scanOk) $('billProg').hidden = false;
  }
};
$('billRead').onclick = () => {
  const rows = parseBill($('billText').value);
  if (!rows.length) return toast('No items found. Write one item per line, like: Tote bag 2 x 350');
  billRows = rows; renderBill();
  $('billReview').scrollIntoView({behavior: 'smooth'});
};
$('billRows').addEventListener('input', e => {
  const tr = e.target.closest('tr'), f = e.target.dataset.f;
  if (!tr || !f) return;
  billRows[+tr.dataset.i][f] = f === 'name' ? e.target.value : (e.target.value === '' ? '' : parseFloat(e.target.value) || 0);
  billTotal();
});
$('billRows').addEventListener('click', e => {
  const d = e.target.closest('[data-del]');
  if (!d) return;
  billRows.splice(+d.dataset.del, 1);
  renderBill();
});
$('billAddRow').onclick = () => { billRows.push({name: '', qty: 1, price: 0, cost: ''}); renderBill(); };

$('billSend').onclick = async () => {
  const rows = billRows.filter(r => r.name.trim() && +r.qty > 0);
  if (!rows.length) return toast('Add at least one item with a name and quantity');
  if (billKind === 'sales'){
    $('billSend').disabled = true;
    try {
      let noCost = 0;
      const items = rows.map(r => {
        const cost = +r.cost || 0, price = +r.price || 0, qty = Math.max(1, Math.round(+r.qty));
        if (!cost) noCost++;
        return {name: r.name.trim(), price, cost, qty};
      });
      const data = await api('/api/sales', {method: 'POST', body: {items}});
      sales = data.sales;
      monthly = data.monthly;
      syncCache();
      clearBill(); showView('dashboard', { dashTab: 'billing', pushUrl: true });
      toast(noCost ? `Added ${rows.length} items. ${noCost} had no cost, so profit may look high.` : `Added ${rows.length} items to your dashboard`);
    } catch (err) {
      toast(err.message);
    } finally {
      $('billSend').disabled = false;
    }
  } else {
    rows.forEach(r => addMatRow({n: r.name.trim(), p: +((+r.price || 0) * +r.qty).toFixed(2), b: +r.qty, u: ''}));
    calcDIY(); saveCalc(true); clearBill(); showView('calculator', { pushUrl: true });
    toast('Materials added. Fill in "Qty used" for each one.');
  }
};

// ---------- NAVIGATION (public site) ----------
$('burger').onclick = () => $('menu').classList.toggle('open');
$('menu').addEventListener('click', e => { if (e.target.tagName === 'A') $('menu').classList.remove('open'); });

const links = [...document.querySelectorAll('nav a')];
const navObs = new IntersectionObserver(entries => {
  entries.forEach(en => {
    if (en.isIntersecting)
      links.forEach(l => l.classList.toggle('active', l.getAttribute('href') === '#' + en.target.id));
  });
}, {threshold: .5});
document.querySelectorAll('#publicSite section[id]').forEach(s => navObs.observe(s));

// ---------- 3D EFFECTS (rAF-throttled for 60fps) ----------
const hero = document.querySelector('.hero'), stage = $('stage');
if (hero && stage){
  let heroRaf = 0;
  hero.addEventListener('mousemove', e => {
    if (heroRaf) return;
    heroRaf = requestAnimationFrame(() => {
      const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
      stage.style.transform = `rotateY(${x * 22}deg) rotateX(${-y * 16}deg)`;
      heroRaf = 0;
    });
  }, { passive: true });
  hero.addEventListener('mouseleave', () => { stage.style.transform = ''; });
}

document.querySelectorAll('.card, .kpi').forEach(el => {
  el.classList.add('tilt');
  let raf = 0;
  el.addEventListener('mousemove', e => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      el.style.transform = `perspective(800px) rotateX(${-y * 10}deg) rotateY(${x * 10}deg) translateZ(8px)`;
      raf = 0;
    });
  }, { passive: true });
  el.addEventListener('mouseleave', () => { el.style.transform = ''; });
});

const revealObs = new IntersectionObserver(entries => {
  entries.forEach(en => { if (en.isIntersecting){ en.target.classList.add('in'); revealObs.unobserve(en.target); } });
}, {threshold: .15});
document.querySelectorAll('.reveal').forEach(el => revealObs.observe(el));

// ---------- FORGOT / RESET PASSWORD (Supabase Auth) ----------
let recoveryTokens = null;
(function(){
  const lPassWrap = $('lPass').closest('.pass-wrap') || $('lPass');
  lPassWrap.insertAdjacentHTML('afterend',
    '<button type="button" class="forgot-link" id="forgotLink">Forgot password?</button>');

  $('loginForm').insertAdjacentHTML('afterend', `
    <form class="auth-form" id="forgotForm" novalidate hidden>
      <h3>Reset password</h3>
      <p class="auth-note">Enter your registered email and we will send you a password reset link.</p>
      <label for="fpEmail">Email</label><input id="fpEmail" type="email" autocomplete="email">
      <div class="form-err" id="fpErr"></div>
      <button class="btn" type="submit">Send reset link</button>
      <p class="auth-alt"><a href="#" id="backLogin">Back to login</a></p>
    </form>
    <form class="auth-form" id="resetForm" novalidate hidden>
      <h3>Choose new password</h3>
      <p class="auth-note">Enter a new password for your BizFlow account.</p>
      <label for="rpPass">New password</label><input id="rpPass" type="password" autocomplete="new-password">
      <label for="rpPass2">Confirm new password</label><input id="rpPass2" type="password" autocomplete="new-password">
      <div class="form-err" id="rpErr"></div>
      <button class="btn" type="submit">Update password</button>
    </form>`);

  const forgotF = $('forgotForm'), resetF = $('resetForm');

  const baseShowForm = showForm;
  showForm = function(m){
    baseShowForm(m);
    forgotF.hidden = m !== 'forgot';
    resetF.hidden = m !== 'reset';
  };

  $('forgotLink').onclick = () => {
    showForm('forgot');
    $('fpErr').textContent = '';
    $('fpEmail').value = $('lEmail').value.trim();
  };
  $('backLogin').addEventListener('click', e => { e.preventDefault(); showForm('login'); });

  forgotF.addEventListener('submit', async e => {
    e.preventDefault();
    const err = m => $('fpErr').textContent = m;
    const email = $('fpEmail').value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return err('Enter a valid email address.');

    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true; err('');
    try {
      const data = await api('/api/auth/forgot-password', {method: 'POST', body: {email}});
      e.target.reset();
      showForm('login');
      $('lEmail').value = email;
      toast(data.message || 'Password reset link sent.');
    } catch (ex) {
      err(ex.message);
    } finally {
      btn.disabled = false;
    }
  });

  resetF.addEventListener('submit', async e => {
    e.preventDefault();
    const err = m => $('rpErr').textContent = m;
    const p1 = $('rpPass').value, p2 = $('rpPass2').value;
    if (p1.length < 6) return err('New password must be at least 6 characters.');
    if (p1 !== p2) return err('Passwords do not match.');
    if (!recoveryTokens) return err('Invalid or expired reset link.');

    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true; err('');
    try {
      const data = await api('/api/auth/reset-password', {
        method: 'POST',
        body: {...recoveryTokens, password: p1}
      });
      if (data.session) saveTokens(data.session);
      recoveryTokens = null;
      history.replaceState(null, '', location.pathname + location.search);
      authUser = data.user;
      e.target.reset();
      closeAuth();
      await enterApp();
      toast('Password updated!');
    } catch (ex) {
      err(ex.message);
    } finally {
      btn.disabled = false;
    }
  });
})();

// ---------- BUSINESS-SPECIFIC INTERACTIVE DASHBOARD MODULES ----------
function getModuleKind(type){
  if (type === 'Hotel / Homestay') return 'rooms';
  if (type === 'Clinic / Dispensary') return 'queue';
  if (type === 'Tuition / Coaching') return 'fees';
  if (type === 'Restaurant / Cafe' || type === 'Food') return 'orders';
  if (type === 'Bakery') return 'bakes';
  if (type === 'Salon & Spa') return 'appointments';
  if (type === 'Clothing') return 'sizes';
  if (type === 'Jewellery') return 'pieces';
  if (type === 'Fish & Meat') return 'fresh';
  if (type === 'Grocery') return 'credit';
  if (type === 'DIY / Handmade') return 'commissions';
  if (type === 'Stationery') return 'printjobs';
  return 'inventory';
}

function modKey(kind){
  const uid = currentUser()?.id || 'guest';
  return `bf_mod_${uid}_${kind}`;
}
function loadMod(kind, fallback = []){
  try {
    const raw = localStorage.getItem(modKey(kind));
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function saveMod(kind, data){
  try { localStorage.setItem(modKey(kind), JSON.stringify(data)); } catch {}
}

async function logModSale(name, price, cost = 0, qty = 1){
  const p = Number(price) || 0;
  const c = Number(cost) || 0;
  const q = Math.max(1, Math.round(Number(qty) || 1));
  if (!name || p <= 0) return toast('Enter a valid amount to log sale');
  const prevSales = sales.slice(), prevMonthly = monthly.slice();
  sales.push({ id: 'tmp-' + Date.now(), name, price: p, cost: c, qty: q, soldAt: new Date().toISOString() });
  monthly[11] = (monthly[11] || 0) + p * q;
  renderAll();
  toast(`Logged ${q} × ${name} (${rs(p * q)})`);
  try {
    const data = await api('/api/sales', { method: 'POST', body: { name, price: p, cost: c, qty: q } });
    sales = data.sales; monthly = data.monthly; syncCache(); renderTable();
  } catch (err) {
    sales = prevSales; monthly = prevMonthly; renderAll(); toast(err.message);
  }
}

function renderBizModule(){
  const wrap = $('bizModule');
  if (!wrap) return;
  const u = currentUser();
  if (!u || !u.type){ wrap.innerHTML = ''; return; }
  const kind = getModuleKind(u.type);

  if (kind === 'rooms'){
    const rooms = loadMod('rooms', [
      { id: 1, num: '101', type: 'Standard', rate: 1800, status: 'available', guest: '', checkout: '' },
      { id: 2, num: '102', type: 'Deluxe', rate: 2800, status: 'occupied', guest: 'Sample Guest', checkout: '' },
    ]);
    const occ = rooms.filter(r => r.status === 'occupied').length;
    const avail = rooms.filter(r => r.status === 'available').length;
    const pct = rooms.length ? Math.round((occ / rooms.length) * 100) : 0;
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Hotel Operations</span><h3>Room Board &amp; Check-Ins</h3><p class="bm-sub">Manage live room availability, guests, and log completed stays directly to sales.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Occupancy</small><b>${pct}%</b></div>
            <div class="bm-stat"><small>Occupied</small><b>${occ}</b></div>
            <div class="bm-stat"><small>Available</small><b>${avail}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="rooms">
          <input name="num" placeholder="Room # (e.g. 201)" required>
          <input name="type" placeholder="Type (e.g. Deluxe)" required>
          <input name="rate" type="number" min="1" placeholder="Rate / night ₹" required>
          <button type="submit">+ Add Room</button>
        </form>
        <div class="bm-rooms">
          ${rooms.map(r => `
            <div class="bm-room ${esc(r.status)}">
              <div class="bm-room-top">
                <b>Room ${esc(r.num)} · ${esc(r.type)}</b>
                <span class="bm-pill ${r.status === 'available' ? 'ok' : r.status === 'occupied' ? 'warn' : 'info'}">${esc(r.status)}</span>
              </div>
              <small>${rs(r.rate)} / night${r.guest ? ' · Guest: ' + esc(r.guest) : ''}</small>
              <div class="bm-acts">
                <button type="button" class="bm-btn pri" data-bm-act="room-cycle" data-id="${r.id}">${r.status === 'available' ? 'Check In' : r.status === 'occupied' ? 'Check Out' : 'Mark Ready'}</button>
                <button type="button" class="bm-btn" data-bm-act="room-bill" data-id="${r.id}">Log Stay</button>
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="rooms" data-id="${r.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">No rooms added yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'queue'){
    const q = loadMod('queue', []);
    const waiting = q.filter(x => x.status === 'waiting');
    const serving = q.find(x => x.status === 'serving');
    const doneCount = q.filter(x => x.status === 'done').length;
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Clinic Desk</span><h3>Live Patient Token Queue</h3><p class="bm-sub">Issue tokens, call the next patient, and log consultation fees in one click.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Now Serving</small><b>${serving ? '#' + serving.token : '–'}</b></div>
            <div class="bm-stat"><small>Waiting</small><b>${waiting.length}</b></div>
            <div class="bm-stat"><small>Seen Today</small><b>${doneCount}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="queue">
          <input name="name" placeholder="Patient name" required>
          <input name="note" placeholder="Reason / doctor">
          <input name="fee" type="number" min="0" value="400" placeholder="Fee ₹">
          <button type="submit">+ Issue Token</button>
        </form>
        <div class="bm-list">
          ${q.map(x => `
            <div class="bm-row">
              <div class="bm-row-info">
                <div class="bm-token">#${x.token}</div>
                <div><b>${esc(x.name)}</b><small>${esc(x.note || 'Consultation')} · Fee ${rs(x.fee || 0)}</small></div>
              </div>
              <div class="bm-acts">
                <span class="bm-pill ${x.status === 'done' ? 'ok' : x.status === 'serving' ? 'warn' : 'info'}">${esc(x.status)}</span>
                ${x.status !== 'done' ? `<button type="button" class="bm-btn pri" data-bm-act="queue-next" data-id="${x.id}">${x.status === 'waiting' ? 'Call In' : 'Mark Done'}</button>` : ''}
                <button type="button" class="bm-btn" data-bm-act="queue-bill" data-id="${x.id}">Log Fee</button>
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="queue" data-id="${x.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">No patients in queue yet. Issue your first token above.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'fees'){
    const list = loadMod('fees', []);
    const pendingAmt = list.filter(s => !s.paid).reduce((a, s) => a + Number(s.fee || 0), 0);
    const paidCount = list.filter(s => s.paid).length;
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Coaching Center</span><h3>Student Fee Tracker</h3><p class="bm-sub">Track monthly student fees, spot pending dues, and record paid fees straight into sales.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Students</small><b>${list.length}</b></div>
            <div class="bm-stat"><small>Paid</small><b>${paidCount}</b></div>
            <div class="bm-stat"><small>Pending ₹</small><b>${fmt(pendingAmt)}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="fees">
          <input name="name" placeholder="Student name" required>
          <input name="batch" placeholder="Batch (e.g. Class 10 Maths)" required>
          <input name="fee" type="number" min="1" placeholder="Monthly Fee ₹" required>
          <button type="submit">+ Add Student</button>
        </form>
        <div class="bm-list">
          ${list.map(s => `
            <div class="bm-row ${s.paid ? '' : 'low'}">
              <div class="bm-row-info">
                <div class="bm-token">${esc((s.name || 'S')[0].toUpperCase())}</div>
                <div><b>${esc(s.name)}</b><small>${esc(s.batch)} · ${rs(s.fee)}</small></div>
              </div>
              <div class="bm-acts">
                <span class="bm-pill ${s.paid ? 'ok' : 'bad'}">${s.paid ? 'Paid' : 'Pending'}</span>
                <button type="button" class="bm-btn pri" data-bm-act="fee-toggle" data-id="${s.id}">${s.paid ? 'Mark Pending' : 'Mark Paid & Log'}</button>
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="fees" data-id="${s.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">No students added yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'orders'){
    const list = loadMod('orders', []);
    const active = list.filter(o => o.status !== 'served').length;
    const ready = list.filter(o => o.status === 'ready').length;
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Kitchen &amp; Orders</span><h3>Live Order Board</h3><p class="bm-sub">Track orders from new → preparing → ready → served and log completed bills instantly.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Active</small><b>${active}</b></div>
            <div class="bm-stat"><small>Ready</small><b>${ready}</b></div>
            <div class="bm-stat"><small>Total</small><b>${list.length}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="orders">
          <input name="customer" placeholder="Customer / Table #" required>
          <input name="item" placeholder="Order item (e.g. Truffle Cake)" required>
          <input name="price" type="number" min="1" placeholder="Amount ₹" required>
          <input name="due" placeholder="Due / Pickup time">
          <button type="submit">+ Add Order</button>
        </form>
        <div class="bm-list">
          ${list.map(o => `
            <div class="bm-row">
              <div class="bm-row-info">
                <div class="bm-token">${esc((o.status === 'ready' ? 'RDY' : o.status === 'served' ? 'OK' : o.status === 'preparing' ? 'PRE' : 'NEW'))}</div>
                <div><b>${esc(o.customer)} — ${esc(o.item)}</b><small>${rs(o.price)}${o.due ? ' · Due: ' + esc(o.due) : ''}</small></div>
              </div>
              <div class="bm-acts">
                <span class="bm-pill ${o.status === 'served' ? 'ok' : o.status === 'ready' ? 'info' : 'warn'}">${esc(o.status)}</span>
                ${o.status !== 'served' ? `<button type="button" class="bm-btn pri" data-bm-act="order-next" data-id="${o.id}">${o.status === 'new' ? 'Prepare' : o.status === 'preparing' ? 'Mark Ready' : 'Serve & Log'}</button>` : ''}
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="orders" data-id="${o.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">No live orders yet. Add an order above.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'appointments'){
    const list = loadMod('appointments', []);
    const booked = list.filter(a => a.status !== 'done').length;
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Salon Schedule</span><h3>Daily Appointment Board</h3><p class="bm-sub">Manage client bookings, chair status, and record service bills in one tap.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Upcoming</small><b>${booked}</b></div>
            <div class="bm-stat"><small>Completed</small><b>${list.length - booked}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="appointments">
          <input name="time" type="time" required>
          <input name="client" placeholder="Client name" required>
          <input name="service" placeholder="Service (e.g. Facial)" required>
          <input name="price" type="number" min="1" placeholder="Price ₹" required>
          <button type="submit">+ Book Slot</button>
        </form>
        <div class="bm-list">
          ${list.map(a => `
            <div class="bm-row">
              <div class="bm-row-info">
                <div class="bm-token">${esc(a.time || '--')}</div>
                <div><b>${esc(a.client)} — ${esc(a.service)}</b><small>${rs(a.price)}</small></div>
              </div>
              <div class="bm-acts">
                <span class="bm-pill ${a.status === 'done' ? 'ok' : a.status === 'in-service' ? 'warn' : 'info'}">${esc(a.status)}</span>
                ${a.status !== 'done' ? `<button type="button" class="bm-btn pri" data-bm-act="appt-next" data-id="${a.id}">${a.status === 'booked' ? 'Start Service' : 'Complete & Log'}</button>` : ''}
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="appointments" data-id="${a.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">No appointments booked yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'sizes'){
    const list = loadMod('sizes', []);
    const totalPcs = list.reduce((a, g) => a + (Number(g.s)||0) + (Number(g.m)||0) + (Number(g.l)||0) + (Number(g.xl)||0), 0);
    const outSizes = list.reduce((a, g) => a + ['s','m','l','xl'].filter(k => (Number(g[k])||0) === 0).length, 0);
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Apparel Matrix</span><h3>Size-Wise Stock &amp; Quick Sell</h3><p class="bm-sub">Track S / M / L / XL per style. Tap any size chip to deduct 1 piece and log the sale immediately.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Styles</small><b>${list.length}</b></div>
            <div class="bm-stat"><small>Total Pcs</small><b>${totalPcs}</b></div>
            <div class="bm-stat"><small>Sold-Out Sizes</small><b>${outSizes}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="sizes">
          <input name="name" placeholder="Style (e.g. Cotton Kurti)" required>
          <input name="price" type="number" min="1" placeholder="Sell ₹" required>
          <input name="cost" type="number" min="0" value="0" placeholder="Cost ₹">
          <input name="s" type="number" min="0" value="3" placeholder="S qty">
          <input name="m" type="number" min="0" value="5" placeholder="M qty">
          <input name="l" type="number" min="0" value="4" placeholder="L qty">
          <input name="xl" type="number" min="0" value="2" placeholder="XL qty">
          <button type="submit">+ Add Style</button>
        </form>
        <div class="bm-list">
          ${list.map(g => {
            const pcs = (Number(g.s)||0) + (Number(g.m)||0) + (Number(g.l)||0) + (Number(g.xl)||0);
            return `
              <div class="bm-row ${pcs <= 2 ? 'low' : ''}">
                <div class="bm-row-info">
                  <div class="bm-token">${pcs}</div>
                  <div><b>${esc(g.name)}</b><small>Sell ${rs(g.price)} · Cost ${rs(g.cost || 0)}</small></div>
                </div>
                <div class="bm-sizes">
                  ${['s','m','l','xl'].map(sz => {
                    const q = Number(g[sz]) || 0;
                    return `<button type="button" class="bm-sz ${q === 0 ? 'out' : ''}" data-bm-act="size-sell" data-sz="${sz}" data-id="${g.id}" ${q === 0 ? 'disabled' : ''}>${sz.toUpperCase()}: ${q}</button>`;
                  }).join('')}
                  <button type="button" class="bm-btn del" data-bm-act="del" data-kind="sizes" data-id="${g.id}">×</button>
                </div>
              </div>`;
          }).join('') || '<div class="bm-empty">No garment styles yet. Add one above to manage S / M / L / XL stock.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'pieces'){
    const list = loadMod('pieces', []);
    const totalGrams = list.reduce((a, p) => a + Number(p.grams || 0), 0);
    const totalVal = list.reduce((a, p) => a + (Number(p.grams||0) * Number(p.rate||0) + Number(p.making||0)), 0);
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Jewellery Vault</span><h3>Weight &amp; Making Charge Calculator</h3><p class="bm-sub">Auto-computes live piece value from weight (g) × rate/g + making charge.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Pieces</small><b>${list.length}</b></div>
            <div class="bm-stat"><small>Total Weight</small><b>${totalGrams.toFixed(1)}g</b></div>
            <div class="bm-stat"><small>Vault Value</small><b>₹ ${fmt(totalVal)}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="pieces">
          <input name="name" placeholder="Piece (e.g. Gold Ring)" required>
          <input name="metal" placeholder="Metal (Gold/Silver)" value="Gold">
          <input name="grams" type="number" min="0.1" step="0.1" placeholder="Weight (g)" required>
          <input name="rate" type="number" min="1" placeholder="Rate/g ₹" required>
          <input name="making" type="number" min="0" value="0" placeholder="Making ₹">
          <button type="submit">+ Add Piece</button>
        </form>
        <div class="bm-list">
          ${list.map(p => {
            const val = Number(p.grams||0) * Number(p.rate||0) + Number(p.making||0);
            return `
              <div class="bm-row">
                <div class="bm-row-info">
                  <div class="bm-token">${Number(p.grams||0).toFixed(1)}g</div>
                  <div><b>${esc(p.name)} <span class="bm-pill info">${esc(p.metal || 'Metal')}</span></b><small>Rate ${rs(p.rate)}/g + Making ${rs(p.making||0)} = <b>${rs(val)}</b></small></div>
                </div>
                <div class="bm-acts">
                  <button type="button" class="bm-btn pri" data-bm-act="piece-sell" data-id="${p.id}">Sell Piece</button>
                  <button type="button" class="bm-btn del" data-bm-act="del" data-kind="pieces" data-id="${p.id}">×</button>
                </div>
              </div>`;
          }).join('') || '<div class="bm-empty">No jewellery pieces tracked yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'fresh'){
    const list = loadMod('fresh', []);
    const remKg = list.reduce((a, f) => a + Number(f.rem || 0), 0);
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Fresh Counter</span><h3>Daily Weight &amp; Catch Tracker</h3><p class="bm-sub">Track remaining kg for each cut/catch and log <b>0.5 kg</b> or <b>1 kg</b> counter sales in one tap.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Items</small><b>${list.length}</b></div>
            <div class="bm-stat"><small>Remaining</small><b>${remKg.toFixed(1)} kg</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="fresh">
          <input name="name" placeholder="Cut / Catch (e.g. Prawns)" required>
          <input name="rem" type="number" min="0" step="0.5" placeholder="Stock (kg)" required>
          <input name="rate" type="number" min="1" placeholder="Sell / kg ₹" required>
          <input name="cost" type="number" min="0" value="0" placeholder="Cost / kg ₹">
          <button type="submit">+ Add Batch</button>
        </form>
        <div class="bm-list">
          ${list.map(f => `
            <div class="bm-row ${Number(f.rem) <= 2 ? 'low' : ''}">
              <div class="bm-row-info">
                <div class="bm-token">${Number(f.rem||0).toFixed(1)}</div>
                <div><b>${esc(f.name)} ${Number(f.rem) <= 2 ? '<span class="bm-pill bad">Low Kg</span>' : ''}</b><small>${rs(f.rate)}/kg · Cost ${rs(f.cost||0)}/kg</small></div>
              </div>
              <div class="bm-acts">
                <button type="button" class="bm-btn pri" data-bm-act="fresh-sell" data-kg="0.5" data-id="${f.id}">Sell 0.5kg</button>
                <button type="button" class="bm-btn pri" data-bm-act="fresh-sell" data-kg="1" data-id="${f.id}">Sell 1kg</button>
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="fresh" data-id="${f.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">No daily fresh batches added yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'bakes'){
    const list = loadMod('bakes', []);
    const pendingBal = list.filter(b => !b.done).reduce((a, b) => a + Math.max(0, Number(b.total||0) - Number(b.advance||0)), 0);
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Bakery Pre-Orders</span><h3>Custom Cake &amp; Advance Tracker</h3><p class="bm-sub">Track flavours, delivery dates, advance paid, and remaining balance due on pickup.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Active</small><b>${list.filter(b => !b.done).length}</b></div>
            <div class="bm-stat"><small>Balance Due</small><b>₹ ${fmt(pendingBal)}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="bakes">
          <input name="customer" placeholder="Customer name" required>
          <input name="cake" placeholder="Flavour & weight (e.g. Truffle 1kg)" required>
          <input name="due" type="date" required>
          <input name="total" type="number" min="1" placeholder="Total ₹" required>
          <input name="advance" type="number" min="0" value="0" placeholder="Advance ₹">
          <button type="submit">+ Add Cake</button>
        </form>
        <div class="bm-list">
          ${list.map(b => {
            const bal = Math.max(0, Number(b.total||0) - Number(b.advance||0));
            return `
              <div class="bm-row ${b.done ? '' : 'low'}">
                <div class="bm-row-info">
                  <div class="bm-token">${b.done ? 'OK' : 'CAK'}</div>
                  <div><b>${esc(b.customer)} — ${esc(b.cake)}</b><small>Due: ${esc(b.due || '–')} · Total ${rs(b.total)} · Adv ${rs(b.advance||0)} · <b>Bal ${rs(bal)}</b></small></div>
                </div>
                <div class="bm-acts">
                  <span class="bm-pill ${b.done ? 'ok' : 'warn'}">${b.done ? 'Delivered' : 'Pending'}</span>
                  ${!b.done ? `<button type="button" class="bm-btn pri" data-bm-act="bake-done" data-id="${b.id}">Deliver &amp; Log</button>` : ''}
                  <button type="button" class="bm-btn del" data-bm-act="del" data-kind="bakes" data-id="${b.id}">×</button>
                </div>
              </div>`;
          }).join('') || '<div class="bm-empty">No custom cake orders scheduled yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'credit'){
    const list = loadMod('credit', []);
    const pendingTotal = list.filter(c => !c.paid).reduce((a, c) => a + Number(c.amount||0), 0);
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Grocery Khata</span><h3>Customer Credit (Udhar) Ledger</h3><p class="bm-sub">Keep track of pending customer tabs and send polite WhatsApp payment reminders in one tap.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Pending Tabs</small><b>${list.filter(c => !c.paid).length}</b></div>
            <div class="bm-stat"><small>Total Due</small><b>₹ ${fmt(pendingTotal)}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="credit">
          <input name="customer" placeholder="Customer name" required>
          <input name="items" placeholder="Items / note" required>
          <input name="amount" type="number" min="1" placeholder="Amount ₹" required>
          <input name="phone" type="tel" placeholder="Phone (optional)">
          <button type="submit">+ Add Credit</button>
        </form>
        <div class="bm-list">
          ${list.map(c => `
            <div class="bm-row ${c.paid ? '' : 'low'}">
              <div class="bm-row-info">
                <div class="bm-token">₹</div>
                <div><b>${esc(c.customer)}</b><small>${esc(c.items)} · Due: <b>${rs(c.amount)}</b></small></div>
              </div>
              <div class="bm-acts">
                <span class="bm-pill ${c.paid ? 'ok' : 'bad'}">${c.paid ? 'Settled' : 'Unpaid'}</span>
                ${!c.paid ? `<button type="button" class="bm-btn" data-bm-act="credit-remind" data-id="${c.id}">Remind WA</button>` : ''}
                ${!c.paid ? `<button type="button" class="bm-btn pri" data-bm-act="credit-pay" data-id="${c.id}">Mark Paid &amp; Log</button>` : ''}
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="credit" data-id="${c.id}">×</button>
              </div>
            </div>`).join('') || '<div class="bm-empty">Zero pending credit tabs. Nice!</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'commissions'){
    const list = loadMod('commissions', []);
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Maker Workshop</span><h3>Custom Commissions &amp; Hourly Rate</h3><p class="bm-sub">Track custom handmade projects and instantly see your true <b>₹/hour</b> earning rate.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Active</small><b>${list.filter(c => c.status !== 'delivered').length}</b></div>
            <div class="bm-stat"><small>Delivered</small><b>${list.filter(c => c.status === 'delivered').length}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="commissions">
          <input name="client" placeholder="Client name" required>
          <input name="item" placeholder="Handmade item" required>
          <input name="hours" type="number" min="0.5" step="0.5" placeholder="Hours" required>
          <input name="cost" type="number" min="0" value="0" placeholder="Material ₹">
          <input name="price" type="number" min="1" placeholder="Price ₹" required>
          <button type="submit">+ Add Project</button>
        </form>
        <div class="bm-list">
          ${list.map(c => {
            const pft = Number(c.price||0) - Number(c.cost||0);
            const perHr = Number(c.hours||1) > 0 ? Math.round(pft / Number(c.hours||1)) : 0;
            return `
              <div class="bm-row">
                <div class="bm-row-info">
                  <div class="bm-token">${perHr}/h</div>
                  <div><b>${esc(c.item)} — ${esc(c.client)}</b><small>${rs(c.price)} · Cost ${rs(c.cost||0)} · ${c.hours}h · Earns <b>${rs(perHr)}/hr</b></small></div>
                </div>
                <div class="bm-acts">
                  <span class="bm-pill ${c.status === 'delivered' ? 'ok' : c.status === 'ready' ? 'info' : 'warn'}">${esc(c.status)}</span>
                  ${c.status !== 'delivered' ? `<button type="button" class="bm-btn pri" data-bm-act="comm-next" data-id="${c.id}">${c.status === 'design' ? 'Start Craft' : c.status === 'crafting' ? 'Mark Ready' : 'Deliver & Log'}</button>` : ''}
                  <button type="button" class="bm-btn del" data-bm-act="del" data-kind="commissions" data-id="${c.id}">×</button>
                </div>
              </div>`;
          }).join('') || '<div class="bm-empty">No custom commissions yet.</div>'}
        </div>
      </div>`;
    return;
  }

  if (kind === 'printjobs'){
    const list = loadMod('printjobs', []);
    const active = list.filter(j => j.status !== 'picked').length;
    wrap.innerHTML = `
      <div class="bm-card">
        <div class="bm-head">
          <div><span class="biz-badge">Print Studio</span><h3>Bulk Print Job Queue</h3><p class="bm-sub">Track copies × rate/copy from queued → printing → ready → picked up.</p></div>
          <div class="bm-stats">
            <div class="bm-stat"><small>Active Jobs</small><b>${active}</b></div>
            <div class="bm-stat"><small>Total Jobs</small><b>${list.length}</b></div>
          </div>
        </div>
        <form class="bm-form" data-bm-form="printjobs">
          <input name="client" placeholder="Client name" required>
          <input name="job" placeholder="Job (e.g. A5 Flyers)" required>
          <input name="copies" type="number" min="1" value="100" placeholder="Copies" required>
          <input name="rate" type="number" min="0.1" step="0.1" placeholder="Rate/copy ₹" required>
          <button type="submit">+ Add Job</button>
        </form>
        <div class="bm-list">
          ${list.map(j => {
            const total = Number(j.copies||0) * Number(j.rate||0);
            return `
              <div class="bm-row">
                <div class="bm-row-info">
                  <div class="bm-token">${fmt(j.copies)}</div>
                  <div><b>${esc(j.job)} — ${esc(j.client)}</b><small>${fmt(j.copies)} × ${rs(j.rate)} = <b>${rs(total)}</b></small></div>
                </div>
                <div class="bm-acts">
                  <span class="bm-pill ${j.status === 'picked' ? 'ok' : j.status === 'ready' ? 'info' : 'warn'}">${esc(j.status)}</span>
                  ${j.status !== 'picked' ? `<button type="button" class="bm-btn pri" data-bm-act="print-next" data-id="${j.id}">${j.status === 'queued' ? 'Print' : j.status === 'printing' ? 'Mark Ready' : 'Picked & Log'}</button>` : ''}
                  <button type="button" class="bm-btn del" data-bm-act="del" data-kind="printjobs" data-id="${j.id}">×</button>
                </div>
              </div>`;
          }).join('') || '<div class="bm-empty">No print jobs in queue yet.</div>'}
        </div>
      </div>`;
    return;
  }

  // Default: Retail Store / General Inventory Manager
  const items = loadMod('inventory', []);
  const lowCount = items.filter(i => Number(i.qty) <= Number(i.min || 3)).length;
  const stockVal = items.reduce((a, i) => a + Number(i.qty || 0) * Number(i.cost || 0), 0);
  wrap.innerHTML = `
    <div class="bm-card">
      <div class="bm-head">
        <div><span class="biz-badge">Stock Control</span><h3>Inventory &amp; Low-Stock Alerts</h3><p class="bm-sub">Track units on hand, get low-stock warnings, and tap <b>Sell 1</b> to deduct stock and log a sale.</p></div>
        <div class="bm-stats">
          <div class="bm-stat"><small>Items</small><b>${items.length}</b></div>
          <div class="bm-stat"><small>Low Stock</small><b>${lowCount}</b></div>
          <div class="bm-stat"><small>Stock Value</small><b>₹ ${fmt(stockVal)}</b></div>
        </div>
      </div>
      <form class="bm-form" data-bm-form="inventory">
        <input name="name" placeholder="Item / SKU name" required>
        <input name="qty" type="number" min="0" value="10" placeholder="Stock qty" required>
        <input name="min" type="number" min="0" value="3" placeholder="Alert at">
        <input name="price" type="number" min="1" placeholder="Sell ₹" required>
        <input name="cost" type="number" min="0" value="0" placeholder="Cost ₹">
        <button type="submit">+ Add Stock</button>
      </form>
      <div class="bm-list">
        ${items.map(i => {
          const isLow = Number(i.qty) <= Number(i.min || 3);
          return `
            <div class="bm-row ${isLow ? 'low' : ''}">
              <div class="bm-row-info">
                <div class="bm-token">${fmt(i.qty)}</div>
                <div><b>${esc(i.name)} ${isLow ? '<span class="bm-pill bad">Low Stock</span>' : ''}</b><small>Sell ${rs(i.price)} · Cost ${rs(i.cost || 0)} · Alert ≤ ${i.min || 3}</small></div>
              </div>
              <div class="bm-acts">
                <button type="button" class="bm-btn" data-bm-act="inv-adj" data-delta="-1" data-id="${i.id}">−1</button>
                <button type="button" class="bm-btn" data-bm-act="inv-adj" data-delta="1" data-id="${i.id}">+1</button>
                <button type="button" class="bm-btn pri" data-bm-act="inv-sell" data-id="${i.id}">Sell 1</button>
                <button type="button" class="bm-btn del" data-bm-act="del" data-kind="inventory" data-id="${i.id}">×</button>
              </div>
            </div>`;
        }).join('') || '<div class="bm-empty">No stock items yet. Add products above to track inventory and low-stock alerts.</div>'}
      </div>
    </div>`;
}

if ($('bizModule')){
  $('bizModule').addEventListener('submit', e => {
    const form = e.target.closest('[data-bm-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.bmForm;
    const fd = new FormData(form);
    const id = Date.now();

    if (kind === 'rooms'){
      const list = loadMod('rooms', []);
      list.push({ id, num: String(fd.get('num') || '').trim(), type: String(fd.get('type') || '').trim(), rate: Number(fd.get('rate')) || 0, status: 'available', guest: '' });
      saveMod('rooms', list);
    } else if (kind === 'queue'){
      const list = loadMod('queue', []);
      const nextToken = list.reduce((m, x) => Math.max(m, Number(x.token) || 0), 0) + 1;
      list.push({ id, token: nextToken, name: String(fd.get('name') || '').trim(), note: String(fd.get('note') || '').trim(), fee: Number(fd.get('fee')) || 0, status: 'waiting' });
      saveMod('queue', list);
    } else if (kind === 'fees'){
      const list = loadMod('fees', []);
      list.push({ id, name: String(fd.get('name') || '').trim(), batch: String(fd.get('batch') || '').trim(), fee: Number(fd.get('fee')) || 0, paid: false });
      saveMod('fees', list);
    } else if (kind === 'orders'){
      const list = loadMod('orders', []);
      list.unshift({ id, customer: String(fd.get('customer') || '').trim(), item: String(fd.get('item') || '').trim(), price: Number(fd.get('price')) || 0, due: String(fd.get('due') || '').trim(), status: 'new' });
      saveMod('orders', list);
    } else if (kind === 'appointments'){
      const list = loadMod('appointments', []);
      list.push({ id, time: String(fd.get('time') || ''), client: String(fd.get('client') || '').trim(), service: String(fd.get('service') || '').trim(), price: Number(fd.get('price')) || 0, status: 'booked' });
      saveMod('appointments', list);
    } else if (kind === 'inventory'){
      const list = loadMod('inventory', []);
      list.push({ id, name: String(fd.get('name') || '').trim(), qty: Math.max(0, Number(fd.get('qty')) || 0), min: Math.max(0, Number(fd.get('min')) || 3), price: Number(fd.get('price')) || 0, cost: Number(fd.get('cost')) || 0 });
      saveMod('inventory', list);
    } else if (kind === 'sizes'){
      const list = loadMod('sizes', []);
      list.push({ id, name: String(fd.get('name')||'').trim(), price: Number(fd.get('price'))||0, cost: Number(fd.get('cost'))||0, s: Number(fd.get('s'))||0, m: Number(fd.get('m'))||0, l: Number(fd.get('l'))||0, xl: Number(fd.get('xl'))||0 });
      saveMod('sizes', list);
    } else if (kind === 'pieces'){
      const list = loadMod('pieces', []);
      list.push({ id, name: String(fd.get('name')||'').trim(), metal: String(fd.get('metal')||'Gold').trim(), grams: Number(fd.get('grams'))||0, rate: Number(fd.get('rate'))||0, making: Number(fd.get('making'))||0 });
      saveMod('pieces', list);
    } else if (kind === 'fresh'){
      const list = loadMod('fresh', []);
      list.push({ id, name: String(fd.get('name')||'').trim(), rem: Number(fd.get('rem'))||0, rate: Number(fd.get('rate'))||0, cost: Number(fd.get('cost'))||0 });
      saveMod('fresh', list);
    } else if (kind === 'bakes'){
      const list = loadMod('bakes', []);
      list.push({ id, customer: String(fd.get('customer')||'').trim(), cake: String(fd.get('cake')||'').trim(), due: String(fd.get('due')||''), total: Number(fd.get('total'))||0, advance: Number(fd.get('advance'))||0, done: false });
      saveMod('bakes', list);
    } else if (kind === 'credit'){
      const list = loadMod('credit', []);
      list.push({ id, customer: String(fd.get('customer')||'').trim(), items: String(fd.get('items')||'').trim(), amount: Number(fd.get('amount'))||0, phone: String(fd.get('phone')||'').replace(/\D/g,''), paid: false });
      saveMod('credit', list);
    } else if (kind === 'commissions'){
      const list = loadMod('commissions', []);
      list.push({ id, client: String(fd.get('client')||'').trim(), item: String(fd.get('item')||'').trim(), hours: Number(fd.get('hours'))||1, cost: Number(fd.get('cost'))||0, price: Number(fd.get('price'))||0, status: 'design' });
      saveMod('commissions', list);
    } else if (kind === 'printjobs'){
      const list = loadMod('printjobs', []);
      list.push({ id, client: String(fd.get('client')||'').trim(), job: String(fd.get('job')||'').trim(), copies: Number(fd.get('copies'))||1, rate: Number(fd.get('rate'))||0, status: 'queued' });
      saveMod('printjobs', list);
    }
    renderBizModule();
    toast('Saved!');
  });

  $('bizModule').addEventListener('click', e => {
    const btn = e.target.closest('[data-bm-act]');
    if (!btn) return;
    const act = btn.dataset.bmAct;
    const id = Number(btn.dataset.id);

    if (act === 'del'){
      const kind = btn.dataset.kind;
      saveMod(kind, loadMod(kind, []).filter(x => Number(x.id) !== id));
      renderBizModule();
      return;
    }
    if (act === 'room-cycle'){
      const list = loadMod('rooms', []);
      const r = list.find(x => Number(x.id) === id);
      if (r){
        if (r.status === 'available'){
          const g = window.prompt(`Guest name for Room ${r.num}:`) || 'Walk-in Guest';
          r.guest = g.trim(); r.status = 'occupied';
        } else if (r.status === 'occupied'){
          r.status = 'cleaning'; r.guest = '';
        } else {
          r.status = 'available';
        }
        saveMod('rooms', list); renderBizModule();
      }
    } else if (act === 'room-bill'){
      const r = loadMod('rooms', []).find(x => Number(x.id) === id);
      if (r) logModSale(`Room ${r.num} (${r.type})`, r.rate, 0, 1);
    } else if (act === 'queue-next'){
      const list = loadMod('queue', []);
      const x = list.find(i => Number(i.id) === id);
      if (x){ x.status = x.status === 'waiting' ? 'serving' : 'done'; saveMod('queue', list); renderBizModule(); }
    } else if (act === 'queue-bill'){
      const x = loadMod('queue', []).find(i => Number(i.id) === id);
      if (x) logModSale(`Token #${x.token} — ${x.name}`, x.fee || 0, 0, 1);
    } else if (act === 'fee-toggle'){
      const list = loadMod('fees', []);
      const s = list.find(i => Number(i.id) === id);
      if (s){
        s.paid = !s.paid;
        saveMod('fees', list);
        renderBizModule();
        if (s.paid) logModSale(`Fee: ${s.name} (${s.batch})`, s.fee, 0, 1);
      }
    } else if (act === 'order-next'){
      const list = loadMod('orders', []);
      const o = list.find(i => Number(i.id) === id);
      if (o){
        if (o.status === 'new') o.status = 'preparing';
        else if (o.status === 'preparing') o.status = 'ready';
        else { o.status = 'served'; logModSale(`${o.item} (${o.customer})`, o.price, 0, 1); }
        saveMod('orders', list); renderBizModule();
      }
    } else if (act === 'appt-next'){
      const list = loadMod('appointments', []);
      const a = list.find(i => Number(i.id) === id);
      if (a){
        if (a.status === 'booked') a.status = 'in-service';
        else { a.status = 'done'; logModSale(`${a.service} — ${a.client}`, a.price, 0, 1); }
        saveMod('appointments', list); renderBizModule();
      }
    } else if (act === 'inv-adj'){
      const list = loadMod('inventory', []);
      const i = list.find(x => Number(x.id) === id);
      if (i){ i.qty = Math.max(0, Number(i.qty || 0) + Number(btn.dataset.delta || 0)); saveMod('inventory', list); renderBizModule(); }
    } else if (act === 'inv-sell'){
      const list = loadMod('inventory', []);
      const i = list.find(x => Number(x.id) === id);
      if (i){
        if (Number(i.qty) <= 0) return toast('Out of stock! Add stock first.');
        i.qty = Number(i.qty) - 1;
        saveMod('inventory', list); renderBizModule();
        logModSale(i.name, i.price, i.cost || 0, 1);
      }
    } else if (act === 'size-sell'){
      const sz = btn.dataset.sz;
      const list = loadMod('sizes', []);
      const g = list.find(x => Number(x.id) === id);
      if (g && Number(g[sz]) > 0){
        g[sz] = Number(g[sz]) - 1;
        saveMod('sizes', list); renderBizModule();
        logModSale(`${g.name} (${sz.toUpperCase()})`, g.price, g.cost || 0, 1);
      }
    } else if (act === 'piece-sell'){
      const list = loadMod('pieces', []);
      const p = list.find(x => Number(x.id) === id);
      if (p){
        const val = Number(p.grams||0) * Number(p.rate||0) + Number(p.making||0);
        saveMod('pieces', list.filter(x => Number(x.id) !== id));
        renderBizModule();
        logModSale(`${p.name} (${p.grams}g)`, val, 0, 1);
      }
    } else if (act === 'fresh-sell'){
      const kg = Number(btn.dataset.kg) || 1;
      const list = loadMod('fresh', []);
      const f = list.find(x => Number(x.id) === id);
      if (f){
        if (Number(f.rem) < kg) return toast(`Only ${Number(f.rem).toFixed(1)}kg left!`);
        f.rem = Math.max(0, Number(f.rem) - kg);
        saveMod('fresh', list); renderBizModule();
        logModSale(`${f.name} (${kg}kg)`, Number(f.rate) * kg, Number(f.cost||0) * kg, 1);
      }
    } else if (act === 'bake-done'){
      const list = loadMod('bakes', []);
      const b = list.find(x => Number(x.id) === id);
      if (b){
        b.done = true; saveMod('bakes', list); renderBizModule();
        logModSale(`${b.cake} — ${b.customer}`, b.total, 0, 1);
      }
    } else if (act === 'credit-remind'){
      const c = loadMod('credit', []).find(x => Number(x.id) === id);
      if (c){
        const biz = currentUser()?.username || 'our store';
        const msg = `Hi ${c.customer}, friendly reminder from ${biz}: your pending balance is ${rs(c.amount)} (${c.items}). Thank you!`;
        const url = c.phone ? `https://wa.me/${c.phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } else if (act === 'credit-pay'){
      const list = loadMod('credit', []);
      const c = list.find(x => Number(x.id) === id);
      if (c){
        c.paid = true; saveMod('credit', list); renderBizModule();
        logModSale(`Khata Paid: ${c.customer}`, c.amount, 0, 1);
      }
    } else if (act === 'comm-next'){
      const list = loadMod('commissions', []);
      const c = list.find(x => Number(x.id) === id);
      if (c){
        if (c.status === 'design') c.status = 'crafting';
        else if (c.status === 'crafting') c.status = 'ready';
        else { c.status = 'delivered'; logModSale(`${c.item} — ${c.client}`, c.price, c.cost||0, 1); }
        saveMod('commissions', list); renderBizModule();
      }
    } else if (act === 'print-next'){
      const list = loadMod('printjobs', []);
      const j = list.find(x => Number(x.id) === id);
      if (j){
        if (j.status === 'queued') j.status = 'printing';
        else if (j.status === 'printing') j.status = 'ready';
        else { j.status = 'picked'; logModSale(`${j.job} (${j.copies}x) — ${j.client}`, Number(j.copies)*Number(j.rate), 0, 1); }
        saveMod('printjobs', list); renderBizModule();
      }
    }
  });
}

// ---------- WHATSAPP INTEGRATION (wa.me deep links, zero API cost) ----------
const WA_PHONE_KEY = 'bf_wa_number';

const WA_VERTICAL_TEMPLATES = {
  'Hotel / Homestay': {
    badge: 'WhatsApp Bookings',
    title: 'Take Room Bookings on WhatsApp',
    sub: 'Share your booking link on Google Maps, Instagram or flyers so guests can request rooms directly.',
    linkTitle: 'Guest Room Booking Link',
    msg: (biz) => `Hi! I would like to book a room at ${biz}.\nCheck-in date: ___\nNights: ___\nGuests: ___\nRoom type: ___`,
  },
  'Salon & Spa': {
    badge: 'WhatsApp Appointments',
    title: 'Take Appointments on WhatsApp',
    sub: 'Let clients book haircuts, facials or spa slots directly via your pre-filled WhatsApp link.',
    linkTitle: 'Client Appointment Link',
    msg: (biz) => `Hi! I would like to book an appointment at ${biz}.\nService: ___\nPreferred date & time: ___`,
  },
  'Clinic / Dispensary': {
    badge: 'WhatsApp Tokens',
    title: 'Book Patient Tokens on WhatsApp',
    sub: 'Let patients request consultation slots or medicine refills quickly over WhatsApp.',
    linkTitle: 'Patient Token Booking Link',
    msg: (biz) => `Hi! I would like to request a token/appointment at ${biz}.\nPatient name: ___\nPreferred slot: ___`,
  },
  'Restaurant / Cafe': {
    badge: 'WhatsApp Orders',
    title: 'Take Food Orders on WhatsApp',
    sub: 'Share your WhatsApp link on menus or QR stickers for commission-free takeaway & pickup orders.',
    linkTitle: 'Menu Order Link',
    msg: (biz) => `Hi! I would like to place an order with ${biz}.\nItems: ___\nPickup / Delivery: ___\nAddress / Time: ___`,
  },
  'Bakery': {
    badge: 'WhatsApp Cake Orders',
    title: 'Take Custom Cake Orders on WhatsApp',
    sub: 'Capture flavour, weight and delivery date in one clean WhatsApp message from customers.',
    linkTitle: 'Custom Order Link',
    msg: (biz) => `Hi! I would like to order a cake/bake from ${biz}.\nItem & flavour: ___\nWeight/Qty: ___\nDate needed: ___\nMessage on cake: ___`,
  },
  'Tuition / Coaching': {
    badge: 'WhatsApp Admissions',
    title: 'Take Batch Inquiries on WhatsApp',
    sub: 'Share this link with parents and students to receive enrollment inquiries straight on WhatsApp.',
    linkTitle: 'Student Inquiry Link',
    msg: (biz) => `Hi! I would like to inquire about joining ${biz}.\nStudent name: ___\nClass / Batch: ___\nSubject: ___`,
  },
  'Fish & Meat': {
    badge: 'WhatsApp Fresh Orders',
    title: 'Take Daily Fresh Orders on WhatsApp',
    sub: 'Let regular customers pre-order exact cuts and delivery times every morning.',
    linkTitle: 'Daily Order Link',
    msg: (biz) => `Hi! I would like to order fresh stock from ${biz}.\nItem & weight: ___\nCut preference: ___\nDelivery time: ___`,
  },
  'Grocery': {
    badge: 'WhatsApp Grocery Lists',
    title: 'Take Home Delivery Lists on WhatsApp',
    sub: 'Let neighbourhood customers send you their monthly or daily grocery list in one tap.',
    linkTitle: 'Grocery List Order Link',
    msg: (biz) => `Hi! Here is my grocery list for ${biz}:\n1. ___\n2. ___\n3. ___\nDelivery address: ___`,
  },
  'Clothing': {
    badge: 'WhatsApp Orders',
    title: 'Take Apparel Orders on WhatsApp',
    sub: 'Add this link to your Instagram bio so buyers can message you with style, size and color.',
    linkTitle: 'Customer Order Link',
    msg: (biz) => `Hi! I'd like to order from ${biz}.\nStyle / Item: ___\nSize & color: ___\nQty: ___`,
  },
  'Jewellery': {
    badge: 'WhatsApp Inquiries',
    title: 'Take Jewellery Orders on WhatsApp',
    sub: 'Let customers inquire about custom designs, sets and gift boxes straight on WhatsApp.',
    linkTitle: 'Design Inquiry Link',
    msg: (biz) => `Hi! I'm interested in a piece from ${biz}.\nDesign / Item: ___\nQuantity / Gift box: ___`,
  },
  'Stationery': {
    badge: 'WhatsApp Orders',
    title: 'Take Print & Stationery Orders',
    sub: 'Collect bulk print requests, planner orders and custom notebook specs via WhatsApp.',
    linkTitle: 'Print / Order Link',
    msg: (biz) => `Hi! I'd like to order from ${biz}.\nItem / Print type: ___\nQty: ___\nNeeded by: ___`,
  },
  'Food': {
    badge: 'WhatsApp Orders',
    title: 'Take Food Orders on WhatsApp',
    sub: 'Receive direct customer orders without paying app commissions.',
    linkTitle: 'Customer Order Link',
    msg: (biz) => `Hi! I'd like to order from ${biz}.\nDish / Box: ___\nQty: ___\nDelivery time: ___`,
  },
  'DIY / Handmade': {
    badge: 'WhatsApp Custom Orders',
    title: 'Take Custom Handmade Orders',
    sub: 'Put this link in your social bio so buyers can request custom colors, wraps and bulk gifts.',
    linkTitle: 'Custom Order Link',
    msg: (biz) => `Hi! I'd like to order a handmade item from ${biz}.\nProduct: ___\nCustom color / note: ___\nQty: ___`,
  },
  'Retail Store': {
    badge: 'WhatsApp Orders',
    title: 'Take Store Orders on WhatsApp',
    sub: 'Let customers check stock availability or reserve items before visiting your shop.',
    linkTitle: 'Stock & Order Link',
    msg: (biz) => `Hi! I'd like to check availability / order from ${biz}.\nItem: ___\nQty: ___`,
  },
};

const DEFAULT_WA_TEMPLATE = {
  badge: 'WhatsApp',
  title: 'Take Orders & Share Receipts',
  sub: 'Share your pre-filled WhatsApp order link with customers or send business reports — 100% free, no API setup needed.',
  linkTitle: 'Customer WhatsApp Order Link',
  msg: (biz) => `Hi! I would like to place an order / inquire with ${biz}.\nItem / Service: ___\nQty / Details: ___`,
};

function getWaTemplate(){
  const t = currentUser()?.type || '';
  return WA_VERTICAL_TEMPLATES[t] || DEFAULT_WA_TEMPLATE;
}

function getCustomerWaUrl(){
  const biz = currentUser()?.username || 'BizFlow';
  const msg = getWaTemplate().msg(biz);
  const phone = getWaPhone();
  const base = phone ? `https://wa.me/${phone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(msg)}`;
}

function updateWaCard(){
  if (!$('waTitle')) return;
  const tpl = getWaTemplate();
  const biz = currentUser()?.username || 'your business';
  $('waBadge').textContent = tpl.badge;
  $('waTitle').textContent = tpl.title;
  $('waSub').textContent = tpl.sub;
  $('waLinkTitle').textContent = tpl.linkTitle;
  const preview = tpl.msg(biz).replace(/\n/g, ' · ');
  $('waLinkPreview').textContent = getWaPhone()
    ? `Pre-filled message: "${preview}"`
    : `Add your WhatsApp number above to bind this link · "${preview}"`;
}

if ($('waPhone')){
  try { $('waPhone').value = localStorage.getItem(WA_PHONE_KEY) || ''; } catch {}
  $('waPhone').addEventListener('input', () => {
    try {
      const cleaned = $('waPhone').value.replace(/\D/g, '').slice(0, 15);
      localStorage.setItem(WA_PHONE_KEY, cleaned);
    } catch {}
    updateWaCard();
  });
}

if ($('waCopyLink')){
  $('waCopyLink').addEventListener('click', async () => {
    if (!getWaPhone()) return toast('Enter your WhatsApp number first (e.g. 919876543210)');
    try {
      await navigator.clipboard.writeText(getCustomerWaUrl());
      toast('Customer WhatsApp link copied!');
    } catch {
      toast('Could not copy link automatically');
    }
  });
}

if ($('waTestLink')){
  $('waTestLink').addEventListener('click', () => {
    window.open(getCustomerWaUrl(), '_blank', 'noopener,noreferrer');
  });
}

function getWaPhone(){
  const input = $('waPhone');
  const raw = (input ? input.value : '').replace(/\D/g, '');
  return raw.length >= 10 && raw.length <= 15 ? raw : '';
}

function openWhatsApp(text){
  const phone = getWaPhone();
  const base = phone ? `https://wa.me/${phone}` : 'https://wa.me/';
  const url = `${base}?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function buildSaleReceipt(s){
  const biz = currentUser()?.username || 'BizFlow';
  const total = s.price * s.qty;
  const dt = s.soldAt ? new Date(s.soldAt) : new Date();
  const dateStr = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return [
    `*${biz} — Order Receipt*`,
    dateStr ? `Date: ${dateStr}` : '',
    `------------------`,
    `Item: ${s.name}`,
    `Qty: ${s.qty} × ${rs(s.price)}`,
    `*Total: ${rs(total)}*`,
    `------------------`,
    `Thank you for your business!`,
  ].filter(Boolean).join('\n');
}

function buildBusinessSummary(){
  const t = totals();
  const top = topList()[0];
  const biz = currentUser()?.username || 'BizFlow';
  const type = currentUser()?.type ? ` (${currentUser().type})` : '';
  const margin = t.rev ? Math.round((t.profit / t.rev) * 100) : 0;
  return [
    `*${biz}${type} — BizFlow Summary*`,
    `Date: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`,
    `------------------`,
    `Total Sales: ${rs(t.rev)}`,
    `Total Profit: ${rs(t.profit)} (${margin}% margin)`,
    `Total Orders: ${t.orders}`,
    top ? `Top Product: ${top[0]} (${rs(top[1])})` : '',
    `------------------`,
    `Tracked with BizFlow`,
  ].filter(Boolean).join('\n');
}

if ($('waShareSummary')){
  $('waShareSummary').addEventListener('click', () => {
    if (!sales.length) return toast('Add at least one sale before sharing a summary');
    openWhatsApp(buildBusinessSummary());
  });
}

if ($('waCopySummary')){
  $('waCopySummary').addEventListener('click', async () => {
    if (!sales.length) return toast('Add at least one sale first');
    try {
      await navigator.clipboard.writeText(buildBusinessSummary());
      toast('Summary copied for WhatsApp!');
    } catch {
      toast('Could not copy automatically');
    }
  });
}

// ---------- WHATSAPP STUDIO (TABBED HUB + UPI + LIVE PHONE PREVIEW) ----------
const WA_STUDIO_KEY = 'bf_wa_studio';
let activeStudioTpl = 'order';

function getWaStudio(){
  try { return JSON.parse(localStorage.getItem(WA_STUDIO_KEY)) || {}; } catch { return {}; }
}
function saveWaStudio(patch){
  const next = { ...getWaStudio(), ...patch };
  try { localStorage.setItem(WA_STUDIO_KEY, JSON.stringify(next)); } catch {}
  return next;
}

function getUpiLink(amount){
  const st = getWaStudio();
  const pa = (st.upi || '').trim();
  if (!pa) return '';
  const pn = (st.upiName || currentUser()?.username || 'BizFlow').trim();
  const params = new URLSearchParams({ pa, pn, cu: 'INR' });
  if (amount && Number(amount) > 0) params.set('am', String(amount));
  return `upi://pay?${params.toString()}`;
}

function defaultStudioTemplates(){
  const biz = currentUser()?.username || 'our store';
  const st = getWaStudio();
  const upiLine = st.upi ? `\nUPI ID: ${st.upi} (${st.upiName || biz})` : '\nUPI ID: [Add in Tab 1]';
  const greeting = st.greeting ? `${st.greeting}\n\n` : '';
  return {
    order: greeting + getWaTemplate().msg(biz),
    payment: `Hi! Thank you for your order with ${biz}.\nPlease complete your payment via UPI (0% fee):${upiLine}\nAmount: ₹___\n\nSend a screenshot once paid. Thank you!`,
    confirm: `Hi! Your order / booking with ${biz} is *confirmed*.\nDetails: ___\nDate / Time: ___\n${st.area ? `Location / Delivery: ${st.area}\n` : ''}Reply here anytime if you need help!`,
    offer: `Hi! Special update from ${biz}:\n___\n\nReply to this message to book or order directly on WhatsApp!`,
  };
}

function updatePhonePreview(){
  const prev = $('wsPhonePreview');
  if (!prev) return;
  const biz = currentUser()?.username || 'BizFlow Store';
  $('wsPhoneName').textContent = biz;
  $('wsPhoneAv').textContent = (biz[0] || 'B').toUpperCase();
  prev.textContent = $('wsTplText').value || 'Type a message to preview how it appears on WhatsApp.';
  $('wsPhoneTime').textContent = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ' ✓✓';
}

function loadStudioTemplate(tplKey){
  activeStudioTpl = tplKey;
  document.querySelectorAll('#waTplPills .wa-tpl-pill').forEach(b => b.classList.toggle('on', b.dataset.tpl === tplKey));
  const st = getWaStudio();
  const savedMap = st.templates || {};
  const defaults = defaultStudioTemplates();
  $('wsTplText').value = savedMap[tplKey] || defaults[tplKey] || '';
  updatePhonePreview();
}

function buildInfoCard(){
  const biz = currentUser()?.username || 'BizFlow Store';
  const type = currentUser()?.type ? ` (${currentUser().type})` : '';
  const st = getWaStudio();
  return [
    `*${biz}${type}*`,
    st.hours ? `Hours: ${st.hours}` : '',
    st.area ? `Area / Location: ${st.area}` : '',
    st.upi ? `UPI Payment: ${st.upi}` : '',
    st.rules ? `\n${st.rules}` : '',
  ].filter(Boolean).join('\n');
}

let waPollTimer = null;
let activeWaTab = 'inbox';
let activeWaPhone = '';

function stopWaPolling(){
  if (waPollTimer){
    clearInterval(waPollTimer);
    waPollTimer = null;
  }
}

function startWaPolling(){
  stopWaPolling();
  waPollTimer = setInterval(() => {
    const viewOn = $('v-whatsapp')?.classList.contains('on');
    if (!viewOn || activeWaTab !== 'inbox' || document.hidden){
      if (!viewOn) stopWaPolling();
      return;
    }
    loadWaInbox(activeWaPhone, true);
  }, 5000);
}

function setWaStatusBadges(cfg){
  const isConn = Boolean(cfg?.isConnected);
  const txt = isConn
    ? `Connected${cfg.displayPhone ? ' · ' + cfg.displayPhone : ''}`
    : cfg?.hasToken
    ? 'Saved (Not Verified)'
    : 'Not Connected';
  [$('waConnStatus'), $('waSetupBadge')].forEach(el => {
    if (!el) return;
    el.textContent = txt;
    el.classList.toggle('on', isConn);
  });
  if ($('wsWebhookUrl') && cfg?.webhookUrl){
    $('wsWebhookUrl').value = cfg.webhookUrl;
  }
}

async function loadWaServerConfig(){
  try {
    const { config } = await api('/api/whatsapp/config');
    setWaStatusBadges(config);
    if ($('wsPhoneId')) $('wsPhoneId').value = config.phoneNumberId || '';
    if ($('wsWabaId')) $('wsWabaId').value = config.wabaId || '';
    if ($('wsAccessToken')) $('wsAccessToken').value = '';
    if (config.upiId && $('wsUpi')) $('wsUpi').value = config.upiId;
    if (config.upiName && $('wsUpiName')) $('wsUpiName').value = config.upiName;
    if (config.greeting && $('wsGreeting')) $('wsGreeting').value = config.greeting;
    saveWaStudio({
      upi: config.upiId || getWaStudio().upi || '',
      upiName: config.upiName || getWaStudio().upiName || '',
      greeting: config.greeting || getWaStudio().greeting || '',
    });
  } catch (err) {
    if ($('wsConnHint')) $('wsConnHint').textContent = err.message || '';
  }
}

async function loadWaInbox(selectedPhone = '', silent = false){
  const convList = $('waConvList');
  const thread = $('waThread');
  const head = $('waThreadHead');
  if (!convList || !thread) return;

  try {
    const qs = selectedPhone ? `?phone=${encodeURIComponent(selectedPhone)}` : '';
    const data = await api('/api/whatsapp/messages' + qs);
    const convs = data.conversations || [];
    activeWaPhone = data.activePhone || '';

    if (!convs.length){
      convList.innerHTML = '<div class="wa-empty">No incoming WhatsApp messages yet.</div>';
      head.textContent = 'Live Inbox';
      thread.innerHTML = '<div class="wa-empty">Send a WhatsApp message to your connected number and it will appear here within 5 seconds.</div>';
      return;
    }

    convList.innerHTML = convs.map(c => {
      const dt = c.lastAt ? new Date(c.lastAt) : null;
      const time = dt && !Number.isNaN(dt.getTime())
        ? dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
        : '';
      return `
        <button type="button" class="wa-conv-item ${c.customerPhone === activeWaPhone ? 'on' : ''}" data-conv-phone="${esc(c.customerPhone)}">
          <div class="wa-conv-top">
            <b>${esc(c.customerName || c.customerPhone)}</b>
            <small>${esc(time)}</small>
          </div>
          <span class="wa-conv-preview">${esc(c.lastMessage)}</span>
        </button>`;
    }).join('');

    const activeConv = convs.find(c => c.customerPhone === activeWaPhone);
    head.textContent = activeConv
      ? `${activeConv.customerName || activeConv.customerPhone} (+${activeConv.customerPhone})`
      : 'Select a conversation';

    const msgs = data.messages || [];
    thread.innerHTML = msgs.length
      ? msgs.map(m => {
          const dt = m.receivedAt ? new Date(m.receivedAt) : null;
          const time = dt && !Number.isNaN(dt.getTime())
            ? dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
            : '';
          return `<div class="wa-msg ${m.direction === 'out' ? 'out' : 'in'}">${esc(m.body)}<small>${esc(time)}</small></div>`;
        }).join('')
      : '<div class="wa-empty">No messages in this chat yet.</div>';

    if (!silent) thread.scrollTop = thread.scrollHeight;
  } catch (err) {
    if (!silent) toast(err.message);
  }
}

function prepWhatsAppStudio(){
  if (!$('v-whatsapp')) return;
  const st = getWaStudio();
  $('wsPhone').value = st.phone || localStorage.getItem(WA_PHONE_KEY) || '';
  $('wsUpi').value = st.upi || '';
  $('wsUpiName').value = st.upiName || currentUser()?.username || '';
  $('wsGreeting').value = st.greeting || '';
  $('wsHours').value = st.hours || '';
  $('wsArea').value = st.area || '';
  $('wsRules').value = st.rules || '';
  loadStudioTemplate(activeStudioTpl);
  loadWaServerConfig();
  if (activeWaTab === 'inbox'){
    loadWaInbox(activeWaPhone);
    startWaPolling();
  }
}

if ($('waTabs')){
  $('waTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-watab]');
    if (!b) return;
    const t = b.dataset.watab;
    activeWaTab = t;
    document.querySelectorAll('#waTabs .wa-tab').forEach(x => x.classList.toggle('on', x === b));
    $('waPaneInbox').hidden = t !== 'inbox';
    $('waPaneSetup').hidden = t !== 'setup';
    $('waPaneStudio').hidden = t !== 'studio';
    $('waPaneRules').hidden = t !== 'rules';
    if (t === 'inbox'){
      loadWaInbox(activeWaPhone);
      startWaPolling();
    } else {
      stopWaPolling();
    }
    if (t === 'studio') updatePhonePreview();
  });
}

if ($('waInboxRefresh')){
  $('waInboxRefresh').addEventListener('click', () => loadWaInbox(activeWaPhone));
}

if ($('waConvList')){
  $('waConvList').addEventListener('click', e => {
    const btn = e.target.closest('[data-conv-phone]');
    if (!btn) return;
    loadWaInbox(btn.dataset.convPhone);
  });
}

if ($('wsCopyWebhook')){
  $('wsCopyWebhook').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('wsWebhookUrl').value);
      toast('Webhook URL copied!');
    } catch {
      toast('Could not copy automatically');
    }
  });
}

if ($('wsSaveConfig')){
  $('wsSaveConfig').addEventListener('click', async () => {
    const phone = $('wsPhone').value.replace(/\D/g, '').slice(0, 15);
    const upiId = $('wsUpi').value.trim();
    const upiName = $('wsUpiName').value.trim();
    const greeting = $('wsGreeting').value.trim();
    const phoneNumberId = $('wsPhoneId').value.trim();
    const wabaId = $('wsWabaId').value.trim();
    const accessToken = $('wsAccessToken').value.trim();

    saveWaStudio({ phone, upi: upiId, upiName, greeting });
    try { localStorage.setItem(WA_PHONE_KEY, phone); } catch {}
    if ($('waPhone')) $('waPhone').value = phone;
    updateWaCard();

    if (!phoneNumberId){
      toast('Saved local UPI & wa.me settings. Add Phone Number ID to link Meta Cloud API.');
      return;
    }

    const btn = $('wsSaveConfig');
    btn.disabled = true;
    if ($('wsConnHint')) $('wsConnHint').textContent = '';
    try {
      const { config } = await api('/api/whatsapp/config', {
        method: 'PUT',
        body: { phoneNumberId, wabaId, accessToken, upiId, upiName, greeting },
      });
      $('wsAccessToken').value = '';
      setWaStatusBadges(config);
      if ($('wsConnHint')) $('wsConnHint').textContent = 'Credentials encrypted and saved. Click "Verify Connection" to test.';
      toast('Meta WhatsApp credentials saved!');
    } catch (err) {
      if ($('wsConnHint')) $('wsConnHint').textContent = err.message;
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  });
}

if ($('wsTestConn')){
  $('wsTestConn').addEventListener('click', async () => {
    const btn = $('wsTestConn');
    btn.disabled = true;
    try {
      const data = await api('/api/whatsapp/test', { method: 'POST' });
      setWaStatusBadges(data.config);
      if ($('wsConnHint')) {
        $('wsConnHint').textContent = `Verified! ${data.verifiedName || ''} (${data.config.displayPhone || ''})`;
      }
      toast('WhatsApp Cloud API connected!');
    } catch (err) {
      if ($('wsConnHint')) $('wsConnHint').textContent = err.message;
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  });
}

if ($('wsDisconnect')){
  $('wsDisconnect').addEventListener('click', async () => {
    if (!window.confirm('Disconnect your Meta WhatsApp Cloud API credentials?')) return;
    try {
      const data = await api('/api/whatsapp/config', { method: 'DELETE' });
      setWaStatusBadges(data.config);
      $('wsPhoneId').value = '';
      $('wsWabaId').value = '';
      $('wsAccessToken').value = '';
      if ($('wsConnHint')) $('wsConnHint').textContent = 'WhatsApp disconnected.';
      toast('WhatsApp disconnected');
    } catch (err) {
      toast(err.message);
    }
  });
}

if ($('wsCopyOrderLink')){
  $('wsCopyOrderLink').addEventListener('click', async () => {
    const phone = $('wsPhone').value.replace(/\D/g, '').slice(0, 15);
    if (phone) {
      saveWaStudio({ phone });
      try { localStorage.setItem(WA_PHONE_KEY, phone); } catch {}
      if ($('waPhone')) $('waPhone').value = phone;
    }
    if (!getWaPhone()) return toast('Enter your WhatsApp number first');
    try {
      await navigator.clipboard.writeText(getCustomerWaUrl());
      toast('Customer order link copied!');
    } catch {
      toast('Could not copy automatically');
    }
  });
}

if ($('wsTestUpi')){
  $('wsTestUpi').addEventListener('click', async () => {
    saveWaStudio({ upi: $('wsUpi').value.trim(), upiName: $('wsUpiName').value.trim() });
    const link = getUpiLink();
    if (!link) return toast('Enter your UPI ID first (e.g. yourstore@okhdfcbank)');
    try {
      await navigator.clipboard.writeText(link);
      toast('Direct UPI payment link copied!');
    } catch {
      toast('Could not copy automatically');
    }
  });
}

if ($('waTplPills')){
  $('waTplPills').addEventListener('click', e => {
    const b = e.target.closest('[data-tpl]');
    if (!b) return;
    loadStudioTemplate(b.dataset.tpl);
  });
}

if ($('wsTplText')){
  $('wsTplText').addEventListener('input', () => {
    const st = getWaStudio();
    const templates = { ...(st.templates || {}), [activeStudioTpl]: $('wsTplText').value };
    saveWaStudio({ templates });
    updatePhonePreview();
  });
}

if ($('wsSendTpl')){
  $('wsSendTpl').addEventListener('click', () => {
    const text = $('wsTplText').value.trim();
    if (!text) return toast('Write a message first');
    openWhatsApp(text);
  });
}

if ($('wsCopyTpl')){
  $('wsCopyTpl').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('wsTplText').value);
      toast('Template copied!');
    } catch {
      toast('Could not copy automatically');
    }
  });
}

if ($('wsResetTpl')){
  $('wsResetTpl').addEventListener('click', () => {
    const st = getWaStudio();
    const templates = { ...(st.templates || {}) };
    delete templates[activeStudioTpl];
    saveWaStudio({ templates });
    loadStudioTemplate(activeStudioTpl);
    toast('Reset to default template');
  });
}

if ($('wsSaveRules')){
  $('wsSaveRules').addEventListener('click', () => {
    saveWaStudio({
      hours: $('wsHours').value.trim(),
      area: $('wsArea').value.trim(),
      rules: $('wsRules').value.trim(),
    });
    toast('Store rules saved!');
  });
}

if ($('wsCopyRules')){
  $('wsCopyRules').addEventListener('click', async () => {
    saveWaStudio({ hours: $('wsHours').value.trim(), area: $('wsArea').value.trim(), rules: $('wsRules').value.trim() });
    try {
      await navigator.clipboard.writeText(buildInfoCard());
      toast('Business info card copied!');
    } catch {
      toast('Could not copy automatically');
    }
  });
}

if ($('wsSendRules')){
  $('wsSendRules').addEventListener('click', () => {
    saveWaStudio({ hours: $('wsHours').value.trim(), area: $('wsArea').value.trim(), rules: $('wsRules').value.trim() });
    openWhatsApp(buildInfoCard());
  });
}

// ---------- PWA INSTALL ----------
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = $('drawerInstall');
  if (btn) btn.hidden = false;
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const btn = $('drawerInstall');
  if (btn) btn.hidden = true;
  toast('BizFlow installed!');
});

if ($('drawerInstall')) {
  $('drawerInstall').onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => {});
    deferredInstallPrompt = null;
    $('drawerInstall').hidden = true;
  };
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// ---------- INIT ----------
$('yr').textContent = new Date().getFullYear();
renderAuth();

(async function initApp(){
  pendingRouteTarget = getRouteTargetFromUrl();
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hashParams.get('type') === 'recovery' && hashParams.get('access_token') && hashParams.get('refresh_token')){
    recoveryTokens = {
      accessToken: hashParams.get('access_token'),
      refreshToken: hashParams.get('refresh_token')
    };
    openAuth('reset');
    return;
  }

  const cached = getTokens() ? getBootstrapCache() : null;
  if (cached?.user) {
    applyBootstrap(cached);
  }

  try {
    if (getTokens()) {
      const data = await api('/api/bootstrap');
      saveBootstrapCache(data);
      applyBootstrap(data);
    } else {
      const data = await api('/api/auth/me');
      if (data.user){
        authUser = data.user;
        await enterApp();
      } else if (pendingRouteTarget && pendingRouteTarget.view === 'dashboard'){
        openAuth('login');
        toast('Please login to open this category dashboard');
      }
    }
  } catch {
    if (cached?.user && !getTokens()) {
      saveBootstrapCache(null);
      leaveApp();
    } else if (!getTokens() && pendingRouteTarget && pendingRouteTarget.view === 'dashboard'){
      openAuth('login');
      toast('Please login to open this category dashboard');
    }
  }
})();