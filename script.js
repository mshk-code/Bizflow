// ---------- HELPERS ----------
const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('en-IN');
const rs = n => '₹ ' + fmt(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d){ try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
async function hashPw(s){
  if (window.crypto && crypto.subtle){
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join('');
  }
  return btoa(s);
}
const getUsers = () => store.get('bf_users', {});
const currentUser = () => getUsers()[store.get('bf_session', '')] || null;

function toast(msg){
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2400);
}

// ---------- DATA (saved per account in this browser) ----------
const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
let sales = [], monthly = Array(12).fill(0), range = 12;
const colors = ['#0b5cad','#1ec3f5','#0a2a5e','#5ab2ff','#7dd3fc','#1e40af'];
const LINE = '#0b7fd1', GRID = '#dbe6f3', LABEL = '#5b6b82';
const TIPS = {
  'Clothing': 'Tip: include fabric, stitching, buttons, tags and packaging in your cost.',
  'Jewellery': 'Tip: count metal, stones, findings, polishing and gift boxes in your cost.',
  'Stationery': 'Tip: include paper, ink, binding and printing costs for every item.',
  'Food': 'Tip: count ingredients, wastage, gas or electricity and packaging.',
  'DIY / Handmade': 'Tip: count your own time as a cost. Use the Cost Calculator to find your real price.'
};
const DEFAULT_TIP = 'Tip: use the Cost Calculator to find your real cost, then add your sales here.';

function loadData(){
  const u = currentUser(), d = u ? store.get('bf_data_' + u.email, null) : null;
  sales = d ? d.sales : [];
  monthly = d ? d.monthly : Array(12).fill(0);
}
function saveData(){
  const u = currentUser();
  if (u) store.set('bf_data_' + u.email, {sales, monthly});
}

// ---------- OPENING SCREEN ----------
setTimeout(() => { const s = $('splash'); if (s) s.remove(); }, 4000);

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
    const p = Math.min((t - t0) / 600, 1);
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
  const dots = data.map((v,i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4.5" fill="#fff" stroke="${LINE}" stroke-width="2.5"><title>${labels[i]}: ${rs(v)}</title></circle>`).join('');
  const lbl = labels.map((l,i) => `<text x="${x(i)}" y="${H-6}" fill="${LABEL}" font-size="11" text-anchor="middle">${l}</text>`).join('');
  $('chart').innerHTML = `
    <defs><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1e90ff" stop-opacity=".30"/><stop offset="1" stop-color="#1e90ff" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}
    <polygon points="${x(0)},${H-pad} ${pts} ${x(data.length-1)},${H-pad}" fill="url(#gr)"/>
    <polyline points="${pts}" fill="none" stroke="${LINE}" stroke-width="3" stroke-linejoin="round"/>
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
  $('rows').innerHTML = sales.map((s,i) => `
    <tr>
      <td>${esc(s.name)}</td><td>${s.qty}</td><td>${rs(s.price * s.qty)}</td>
      <td class="${s.price >= s.cost ? 'pos' : 'neg'}">${rs((s.price - s.cost) * s.qty)}</td>
      <td><button class="del" data-i="${i}" aria-label="Delete">×</button></td>
    </tr>`).join('')
    || '<tr><td colspan="5" class="empty">No sales yet. Add your first sale above.</td></tr>';
}
function renderAll(){ renderKPIs(); renderChart(); renderRing(); renderTable(); }

$('saleForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('fName').value.trim(), price = +$('fPrice').value,
        cost = +$('fCost').value, qty = +$('fQty').value;
  if (!name || price <= 0 || qty <= 0) return;
  sales.push({name, price, cost, qty});
  monthly[11] += price * qty;
  saveData();
  e.target.reset(); $('fQty').value = 1;
  renderAll();
  toast(`Added ${qty} × ${name}`);
});
$('rows').addEventListener('click', e => {
  const b = e.target.closest('.del');
  if (!b) return;
  const s = sales.splice(+b.dataset.i, 1)[0];
  monthly[11] = Math.max(0, monthly[11] - s.price * s.qty);
  saveData(); renderAll(); toast('Sale removed');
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
function openAuth(m){
  showForm(m);
  $('authModal').classList.add('open');
  $('menu').classList.remove('open');
  document.body.style.overflow = 'hidden';
}
function closeAuth(){
  $('authModal').classList.remove('open');
  document.body.style.overflow = '';
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-auth]');
  if (a){ e.preventDefault(); openAuth(a.dataset.auth); }
  if (e.target.id === 'authModal') closeAuth();
});
$('authClose').onclick = closeAuth;

$('registerForm').addEventListener('submit', async e => {
  e.preventDefault();
  const username = $('rUser').value.trim(), email = $('rEmail').value.trim().toLowerCase(),
        pass = $('rPass').value, pass2 = $('rPass2').value, err = m => $('rErr').textContent = m;
  if (username.length < 3) return err('Username must be at least 3 characters.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return err('Enter a valid email address.');
  if (pass.length < 6) return err('Password must be at least 6 characters.');
  if (pass !== pass2) return err('Passwords do not match.');
  const users = getUsers();
  if (users[email]) return err('This email is already registered. Please sign in.');
  users[email] = {username, email, type: '', pw: await hashPw(email + ':' + pass)};
  store.set('bf_users', users);
  store.set('bf_session', email);
  e.target.reset();
  closeAuth(); enterApp(); toast(`Welcome, ${username}!`);
});
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('lEmail').value.trim().toLowerCase(), u = getUsers()[email];
  if (!u || u.pw !== await hashPw(email + ':' + $('lPass').value))
    return $('lErr').textContent = 'Wrong email or password.';
  store.set('bf_session', email);
  e.target.reset(); closeAuth(); enterApp(); toast(`Welcome back, ${u.username}!`);
});

// ---------- MEMBER AREA: side menu + views ----------
const drawer = $('drawer'), dBg = $('drawerBg');
const openDrawer = () => { drawer.classList.add('open'); dBg.classList.add('open'); };
const closeDrawer = () => { drawer.classList.remove('open'); dBg.classList.remove('open'); };
$('appMenuBtn').onclick = () => drawer.classList.contains('open') ? closeDrawer() : openDrawer();
dBg.onclick = closeDrawer;
document.addEventListener('keydown', e => { if (e.key === 'Escape'){ closeAuth(); closeDrawer(); } });

drawer.addEventListener('click', e => {
  const b = e.target.closest('[data-view]');
  if (b) showView(b.dataset.view);
});
$('drawerLogout').onclick = () => { store.set('bf_session', ''); leaveApp(); toast('Logged out'); };

const RESTORABLE = ['dashboard','calculator','bill'];
function showView(v){
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
  document.querySelectorAll('#drawer [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  closeDrawer();
  window.scrollTo(0, 0);
  if (v === 'dashboard') renderAll();
  if (v === 'type') prepType();
  const u = currentUser();
  if (u && RESTORABLE.includes(v)) store.set('bf_view_' + u.email, v);
}

function updateType(){
  const u = currentUser();
  if (!u) return;
  $('dType').textContent = u.type ? u.type + ' business' : 'Choose your business type';
  $('dashTitle').textContent = u.type ? `${u.type} dashboard` : 'Your dashboard';
  $('dashTip').textContent = TIPS[u.type] || DEFAULT_TIP;
}

function enterApp(){
  const u = currentUser();
  if (!u) return leaveApp();
   loadData();
  restoreCalc();
  document.body.classList.add('in-app');
  $('dName').textContent = u.username;
  $('appHi').textContent = 'Hi, ' + u.username;
  $('dAvatar').textContent = u.username[0].toUpperCase();
  updateType();
   const saved = store.get('bf_view_' + u.email, '');
  showView(u.type ? (RESTORABLE.includes(saved) ? saved : 'dashboard') : 'type');
}
function leaveApp(){
  document.body.classList.remove('in-app');
  closeDrawer();
  botReset();
  renderAuth();
  window.scrollTo(0, 0);
}

// ---------- BUSINESS TYPE PICKER ----------
const PRESETS = ['Clothing','Jewellery','Stationery','Food','DIY / Handmade'];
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
$('typeSave').onclick = () => {
  let t = pickedType;
  if (!t) return $('typeErr').textContent = 'Please choose your business type.';
  if (t === 'Other'){
    t = $('typeOther').value.trim();
    if (!t) return $('typeErr').textContent = 'Please write your business type.';
  }
  const all = getUsers(), u = currentUser();
  all[u.email].type = t;
  store.set('bf_users', all);
  updateType();
  showView('dashboard');
  toast('Business type saved');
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
  showView('dashboard');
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

function saveCalc(){
  const u = currentUser();
  if (!u) return;
  const mats = [...document.querySelectorAll('.mat-row')].map(r => {
    const i = r.querySelectorAll('input');
    return {n: i[0].value, p: i[1].value, b: i[2].value, u: i[3].value};
  });
  const f = {};
  CALC_IDS.forEach(id => f[id] = $(id).value);
  store.set('bf_calc_' + u.email, {mats, f});
}
function restoreCalc(){
  const u = currentUser();
  if (!u) return;
  const d = store.get('bf_calc_' + u.email, null);
  $('matRows').innerHTML = '';
  if (d){
    d.mats.forEach(m => addMatRow(m));
    CALC_IDS.forEach(id => { if (d.f[id] !== undefined) $(id).value = d.f[id]; });
  } else {
    addMatRow({n: 'Beads', p: 200, b: 100, u: 30});
    addMatRow({n: 'Thread', p: 60, b: 10, u: 2});
    CALC_IDS.forEach(id => $(id).value = CALC_DEFAULTS[id]);
  }
  calcDIY();
}
$('calculator').addEventListener('input', saveCalc);
$('addMat').addEventListener('click', saveCalc);
$('matRows').addEventListener('click', e => { if (e.target.classList.contains('del')) saveCalc(); });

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

// ---------- BILL SCANNER ----------
let billKind = 'sales', billRows = [], billFile = null, billUrl = '';
const SKIP_WORDS = /total|gst|cgst|sgst|igst|tax|invoice|bill\s*no|date|time|thank|cash|change|amount|balance|discount|phone|mobile|round|visit/i;

function knownCost(name){
  const n = name.trim().toLowerCase();
  for (let i = sales.length - 1; i >= 0; i--) if (sales[i].name.toLowerCase() === n) return sales[i].cost;
  return '';
}

function parseBill(text){
  const rows = [];
  text.replace(/(\d),(\d{3})/g, '$1$2').split(/\n+/).forEach(raw => {
    let line = raw.trim().replace(/^\d+\s*[.)\-:]\s*/, '');
    if (!line || SKIP_WORDS.test(line)) return;
    const nums = (line.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    if (!nums.length) return;

    const name = line.replace(/[₹$=@:|*×]/g, ' ').replace(/\d+(?:\.\d+)?/g, ' ')
      .replace(/\b(pcs?|qty|nos|rs|inr|each)\b\.?/gi, ' ').replace(/\s[xX]\s/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (name.length < 2 || !/[A-Za-z\u0900-\u097F]/.test(name)) return;

    let qty = 1, price = nums[0];
    if (nums.length >= 3){
      const total = nums[nums.length - 1];
      let found = false;
      for (let i = 0; i < nums.length - 1 && !found; i++)
        for (let j = i + 1; j < nums.length - 1 && !found; j++)
          if (Math.abs(nums[i] * nums[j] - total) < 0.6){
            qty = Math.min(nums[i], nums[j]); price = Math.max(nums[i], nums[j]); found = true;
          }
      if (!found){ qty = nums[0]; price = nums[1]; }
    } else if (nums.length === 2){
      const [a, b] = nums;
      if (/\d\s*[xX×*]\s*\d/.test(line) || (Number.isInteger(a) && a <= 100 && a < b)){ qty = a; price = b; }
      else if (a > 0 && Number.isInteger(b / a) && b / a <= 100){ qty = b / a; price = a; }
      else { qty = 1; price = a; }
    }
    rows.push({name, qty, price, cost: billKind === 'sales' ? knownCost(name) : ''});
  });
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
  $('billPreview').hidden = true; $('billProg').hidden = true; $('billProgTxt').textContent = '';
  $('billReview').hidden = true;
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
$('billFile').addEventListener('change', e => {
  billFile = e.target.files[0] || null;
  if (billUrl) URL.revokeObjectURL(billUrl);
  if (billFile){
    billUrl = URL.createObjectURL(billFile);
    $('billPreview').src = billUrl;
    $('billPreview').hidden = false;
  }
});
$('billScan').onclick = async () => {
  if (!billFile) return toast('Please choose a bill photo first');
  if (!window.Tesseract) return toast('Scanning needs internet. You can type or paste your bill instead.');
  const bar = $('billBar'), txt = $('billProgTxt');
  $('billProg').hidden = false; bar.style.width = '4%'; txt.textContent = 'Starting scanner...';
  $('billScan').disabled = true;
  try {
    const res = await Tesseract.recognize(billFile, 'eng', {
      logger: m => {
        if (m.status === 'recognizing text'){ bar.style.width = Math.round(10 + m.progress * 90) + '%'; txt.textContent = 'Reading your bill... ' + Math.round(m.progress * 100) + '%'; }
        else txt.textContent = 'Preparing scanner...';
      }
    });
    const text = res.data.text || '';
    const rows = parseBill(text);
    if (!rows.length){
      $('billText').value = text;
      document.querySelector('#billTabs [data-tab="write"]').click();
      toast('Could not find items. Fix the text below and press Read bill.');
    } else {
      billRows = rows; renderBill();
      txt.textContent = `Found ${rows.length} item${rows.length > 1 ? 's' : ''}. Please check them below.`;
      $('billReview').scrollIntoView({behavior: 'smooth'});
    }
  } catch {
    txt.textContent = '';
    toast('Scan failed. Try a clearer photo, or type the bill instead.');
  }
  $('billScan').disabled = false;
  bar.style.width = '100%';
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

$('billSend').onclick = () => {
  const rows = billRows.filter(r => r.name.trim() && +r.qty > 0);
  if (!rows.length) return toast('Add at least one item with a name and quantity');
  if (billKind === 'sales'){
    let noCost = 0;
    rows.forEach(r => {
      const cost = +r.cost || 0, price = +r.price || 0, qty = +r.qty;
      if (!cost) noCost++;
      sales.push({name: r.name.trim(), price, cost, qty});
      monthly[11] += price * qty;
    });
    saveData(); clearBill(); showView('dashboard');
    toast(noCost ? `Added ${rows.length} items. ${noCost} had no cost, so profit may look high.` : `Added ${rows.length} items to your dashboard`);
  } else {
    rows.forEach(r => addMatRow({n: r.name.trim(), p: +((+r.price || 0) * +r.qty).toFixed(2), b: +r.qty, u: ''}));
     calcDIY(); saveCalc(); clearBill(); showView('calculator');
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

// ---------- 3D EFFECTS ----------
const hero = document.querySelector('.hero'), stage = $('stage');
hero.addEventListener('mousemove', e => {
  const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
  stage.style.transform = `rotateY(${x * 22}deg) rotateX(${-y * 16}deg)`;
});
hero.addEventListener('mouseleave', () => stage.style.transform = '');

document.querySelectorAll('.card, .kpi').forEach(el => {
  el.classList.add('tilt');
  el.addEventListener('mousemove', e => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    el.style.transform = `perspective(800px) rotateX(${-y * 10}deg) rotateY(${x * 10}deg) translateZ(8px)`;
  });
  el.addEventListener('mouseleave', () => el.style.transform = '');
});

const revealObs = new IntersectionObserver(entries => {
  entries.forEach(en => { if (en.isIntersecting){ en.target.classList.add('in'); revealObs.unobserve(en.target); } });
}, {threshold: .15});
document.querySelectorAll('.reveal').forEach(el => revealObs.observe(el));

// ---------- INIT ----------
$('yr').textContent = new Date().getFullYear();
renderAuth();
if (currentUser()) enterApp();

// ---------- FORGOT PASSWORD ----------
(function(){
  $('lPass').insertAdjacentHTML('afterend',
    '<button type="button" class="forgot-link" id="forgotLink">Forgot password?</button>');

  $('loginForm').insertAdjacentHTML('afterend', `
    <form class="auth-form" id="forgotForm" novalidate hidden>
      <h3>Reset password</h3>
      <p class="auth-note">Enter the email and username you registered with, then choose a new password.</p>
      <label for="fpEmail">Email</label><input id="fpEmail" type="email" autocomplete="email">
      <label for="fpUser">Username</label><input id="fpUser" autocomplete="username">
      <label for="fpPass">New password</label><input id="fpPass" type="password" autocomplete="new-password">
      <label for="fpPass2">Confirm new password</label><input id="fpPass2" type="password" autocomplete="new-password">
      <div class="form-err" id="fpErr"></div>
      <button class="btn" type="submit">Reset password</button>
      <p class="auth-alt"><a href="#" id="backLogin">Back to login</a></p>
    </form>`);

  const forgotF = $('forgotForm');

  const baseShowForm = showForm;
  showForm = function(m){ baseShowForm(m); forgotF.hidden = true; };

  $('forgotLink').onclick = () => {
    $('registerForm').hidden = true;
    $('loginForm').hidden = true;
    forgotF.hidden = false;
    $('fpErr').textContent = '';
    $('fpEmail').value = $('lEmail').value.trim();
  };
  $('backLogin').addEventListener('click', e => { e.preventDefault(); showForm('login'); });

  forgotF.addEventListener('submit', async e => {
    e.preventDefault();
    const err = m => $('fpErr').textContent = m;
    const email = $('fpEmail').value.trim().toLowerCase(),
          uname = $('fpUser').value.trim().toLowerCase(),
          p1 = $('fpPass').value, p2 = $('fpPass2').value;

    if (!/^\S+@\S+\.\S+$/.test(email)) return err('Enter a valid email address.');
    if (!uname) return err('Enter your username.');
    if (p1.length < 6) return err('New password must be at least 6 characters.');
    if (p1 !== p2) return err('Passwords do not match.');

    const users = getUsers(), u = users[email];
    if (!u || String(u.username).trim().toLowerCase() !== uname)
      return err('No account matches that email and username.');

    u.pw = await hashPw(email + ':' + p1);
    store.set('bf_users', users);
    e.target.reset();
    showForm('login');
    $('lEmail').value = email;
    toast('Password updated. Please log in.');
  });
})();