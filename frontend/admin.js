const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n || 0).toLocaleString('en-IN');
const rs = (n) => '₹ ' + fmt(n);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

const TOKEN_KEY = 'bf_session_tokens';
const REMEMBER_EMAIL_KEY = 'bf_admin_remember_email';
let adminUser = null;
let allUsers = [];
let recoveryTokens = null;

const API_BASE = (() => {
  const configured = (window.BIZFLOW_API_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return 'http://localhost:3000';
  }
  return '';
})();

function getTokens() {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY)) || null;
  } catch {
    return null;
  }
}

function saveTokens(session) {
  try {
    if (session && session.accessToken) {
      localStorage.setItem(TOKEN_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {}
}

async function api(path, opts = {}) {
  const tokens = getTokens();
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (tokens?.accessToken) headers.Authorization = 'Bearer ' + tokens.accessToken;
  if (tokens?.refreshToken) headers['X-Refresh-Token'] = tokens.refreshToken;

  const res = await fetch(API_BASE + path, {
    credentials: 'include',
    ...opts,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const newAccess = res.headers.get('X-New-Access-Token');
  const newRefresh = res.headers.get('X-New-Refresh-Token');
  if (newAccess) {
    saveTokens({ accessToken: newAccess, refreshToken: newRefresh || tokens?.refreshToken || '' });
  }
  if (res.status === 401) saveTokens(null);

  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    if ((res.status === 401 || res.status === 403) && path.startsWith('/api/admin')) {
      saveTokens(null);
      adminUser = null;
      allUsers = [];
      showLogin(data.error || 'Admin session expired or unauthorized.');
    }
    if (!isJson && !API_BASE) {
      throw new Error('Backend API URL is not set. Add window.BIZFLOW_API_URL in frontend/config.js.');
    }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2600);
}

function showAuthForm(mode = 'login') {
  $('adminLoginForm').hidden = mode !== 'login';
  $('adminForgotForm').hidden = mode !== 'forgot';
  $('adminResetForm').hidden = mode !== 'reset';
  $('aErr').textContent = '';
  $('afErr').textContent = '';
  $('arErr').textContent = '';
}

function loadRememberedEmail() {
  try {
    const saved = localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    if (saved) {
      $('aEmail').value = saved;
      $('aRemember').checked = true;
    }
  } catch {}
}

function persistRememberedEmail(email) {
  try {
    if ($('aRemember').checked && email) {
      localStorage.setItem(REMEMBER_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(REMEMBER_EMAIL_KEY);
    }
  } catch {}
}

function showLogin(errMsg = '', mode = 'login') {
  $('adminDashView').hidden = true;
  $('adminLoginView').hidden = false;
  showAuthForm(mode);
  if (mode === 'login') {
    loadRememberedEmail();
    $('aErr').textContent = errMsg;
  }
}

function showDashboard() {
  $('adminLoginView').hidden = true;
  $('adminDashView').hidden = false;
  $('adminWho').textContent = `${adminUser.username} (${adminUser.email})`;
}

function formatDate(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatAccessBadge(u) {
  const st = u.effectiveStatus || 'trial';
  if (st === 'active') {
    return '<span class="access-badge active">Active</span>';
  }
  if (st === 'revoked') {
    return '<span class="access-badge revoked">Revoked</span>';
  }
  if (st === 'expired') {
    return '<span class="access-badge expired">Trial Expired</span>';
  }
  if (u.trialEndsAt) {
    const msLeft = new Date(u.trialEndsAt).getTime() - Date.now();
    if (msLeft <= 0) {
      return '<span class="access-badge expired">Trial Expired</span>';
    }
    const hoursLeft = msLeft / (60 * 60 * 1000);
    if (hoursLeft < 1) {
      const minsLeft = Math.max(1, Math.ceil(msLeft / (60 * 1000)));
      return `<span class="access-badge trial">Trial · ${minsLeft}m left</span>`;
    }
    if (hoursLeft < 24) {
      return `<span class="access-badge trial">Trial · ${Math.ceil(hoursLeft)}h left</span>`;
    }
    const daysLeft = Math.ceil(hoursLeft / 24);
    return `<span class="access-badge trial">Trial · ${daysLeft}d left</span>`;
  }
  return '<span class="access-badge trial">Trial</span>';
}

function toDateTimeLocalValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderUsers(list) {
  const body = $('adminUsersBody');
  if (!list.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty">No matching users found.</td></tr>';
    return;
  }

  body.innerHTML = list
    .map((u) => {
      const isSelf = adminUser && u.id === adminUser.id;
      const isAdmin = u.role === 'admin';
      const locked = isSelf || isAdmin;
      const st = u.effectiveStatus || 'trial';
      const dateVal = toDateTimeLocalValue(u.trialEndsAt);
      const grantLabel = st === 'revoked' ? 'Unrevoke' : 'Grant';
      return `
        <tr>
          <td>
            <div class="user-cell">
              <b>${esc(u.businessName ? `${u.businessName}` : u.username)}</b>
              <small>${esc(u.username)} · ${esc(u.email)}</small>
            </div>
          </td>
          <td>${esc(u.businessType || '–')}</td>
          <td><span class="role-badge ${isAdmin ? 'admin' : 'user'}">${esc(u.role)}</span></td>
          <td>${formatAccessBadge(u)}</td>
          <td>
            ${
              isAdmin
                ? '<span class="admin-muted">Never</span>'
                : `<input type="datetime-local" class="trial-date-input" data-uid="${esc(u.id)}" value="${esc(dateVal)}" aria-label="Trial expiry date and time for ${esc(u.username)}">`
            }
          </td>
          <td>${fmt(u.salesCount)}</td>
          <td>${rs(u.revenue)}</td>
          <td>
            ${
              locked
                ? '<span class="admin-muted">Protected</span>'
                : `<div class="action-group">
                    ${
                      st !== 'active'
                        ? `<button type="button" class="act-btn grant" data-uid="${esc(u.id)}" data-access="active">${grantLabel}</button>`
                        : ''
                    }
                    <button type="button" class="act-btn" data-uid="${esc(u.id)}" data-access="trial" data-days="7">+7d Trial</button>
                    ${
                      st !== 'revoked'
                        ? `<button type="button" class="act-btn revoke" data-uid="${esc(u.id)}" data-access="revoked">Revoke</button>`
                        : ''
                    }
                    <button type="button" class="act-btn revoke" data-delete-uid="${esc(u.id)}" data-delete-email="${esc(u.email)}">Delete</button>
                  </div>`
            }
          </td>
        </tr>`;
    })
    .join('');
}

function filterUsers() {
  const q = $('userSearch').value.trim().toLowerCase();
  const statusFilter = $('accessFilter').value;

  const filtered = allUsers.filter((u) => {
    const matchesText =
      !q ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.businessName || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.businessType || '').toLowerCase().includes(q);

    if (!matchesText) return false;
    const st = u.effectiveStatus || 'trial';
    if (statusFilter === 'active') return st === 'active';
    if (statusFilter === 'trial') return st === 'trial';
    if (statusFilter === 'blocked') return st === 'expired' || st === 'revoked';
    return true;
  });

  renderUsers(filtered);
}

function renderOverviewData(data) {
  const s = data.stats || {};
  $('kTotalUsers').textContent = fmt(s.totalUsers);
  $('kTotalAdmins').textContent = `${fmt(s.activeUsers)} active · ${fmt(s.trialUsers)} trial · ${fmt(s.blockedUsers)} blocked`;
  $('kTotalSales').textContent = fmt(s.totalSales);
  $('kTotalRevenue').textContent = rs(s.totalRevenue);
  $('kTotalProfit').textContent = rs(s.totalProfit);
  allUsers = data.users || [];
  filterUsers();
}

async function loadOverview() {
  try {
    const cached = JSON.parse(sessionStorage.getItem('bf_admin_overview') || 'null');
    if (cached) renderOverviewData(cached);
    else $('adminUsersBody').innerHTML = '<tr><td colspan="8" class="empty">Loading users...</td></tr>';
  } catch {
    $('adminUsersBody').innerHTML = '<tr><td colspan="8" class="empty">Loading users...</td></tr>';
  }

  const data = await api('/api/admin/overview');
  try { sessionStorage.setItem('bf_admin_overview', JSON.stringify(data)); } catch {}
  renderOverviewData(data);
}

$('aPassToggle').addEventListener('click', () => {
  const input = $('aPass');
  const btn = $('aPassToggle');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.setAttribute('aria-pressed', String(show));
  btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  btn.querySelector('.ico-eye').hidden = show;
  btn.querySelector('.ico-eye-off').hidden = !show;
});

$('aForgotLink').addEventListener('click', () => {
  showAuthForm('forgot');
  $('afEmail').value = $('aEmail').value.trim();
});

$('aBackLogin').addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('login');
});

$('adminLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('aEmail').value.trim().toLowerCase();
  const password = $('aPass').value;
  const errEl = $('aErr');

  if (!email || !password) {
    errEl.textContent = 'Enter both email and password.';
    return;
  }

  const btn = $('aSubmit');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Signing in...';
  errEl.textContent = '';

  try {
    const data = await api('/api/auth/admin/login', {
      method: 'POST',
      body: { email, password },
    });
    persistRememberedEmail(email);
    if (data.session) saveTokens(data.session);
    adminUser = data.user;
    e.target.reset();
    $('aPass').type = 'password';
    $('aPassToggle').setAttribute('aria-pressed', 'false');
    $('aPassToggle').querySelector('.ico-eye').hidden = false;
    $('aPassToggle').querySelector('.ico-eye-off').hidden = true;
    showDashboard();
    await loadOverview();
    toast(`Welcome, ${adminUser.username}`);
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
});

$('adminForgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('afEmail').value.trim().toLowerCase();
  const errEl = $('afErr');
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    errEl.textContent = 'Enter a valid email address.';
    return;
  }

  const btn = $('afSubmit');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Sending...';
  errEl.textContent = '';

  try {
    const data = await api('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
    e.target.reset();
    showAuthForm('login');
    $('aEmail').value = email;
    toast(data.message || 'Password reset link sent.');
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
});

$('adminResetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p1 = $('arPass').value;
  const p2 = $('arPass2').value;
  const errEl = $('arErr');
  if (p1.length < 6) {
    errEl.textContent = 'New password must be at least 6 characters.';
    return;
  }
  if (p1 !== p2) {
    errEl.textContent = 'Passwords do not match.';
    return;
  }
  if (!recoveryTokens) {
    errEl.textContent = 'Invalid or expired reset link.';
    return;
  }

  const btn = $('arSubmit');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Updating...';
  errEl.textContent = '';

  try {
    const data = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { ...recoveryTokens, password: p1 },
    });
    recoveryTokens = null;
    history.replaceState(null, '', location.pathname + location.search);
    e.target.reset();

    if (data.user?.role !== 'admin') {
      saveTokens(null);
      showLogin('Password updated, but this account does not have admin privileges.');
      return;
    }

    if (data.session) saveTokens(data.session);
    adminUser = data.user;
    showDashboard();
    await loadOverview();
    toast('Password updated!');
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
});

$('adminRefresh').addEventListener('click', async () => {
  try {
    await loadOverview();
    toast('Admin data refreshed');
  } catch (err) {
    toast(err.message);
  }
});

$('userSearch').addEventListener('input', filterUsers);
$('accessFilter').addEventListener('change', filterUsers);

$('adminUsersBody').addEventListener('click', async (e) => {
  const delBtn = e.target.closest('[data-delete-uid]');
  if (delBtn && !delBtn.disabled) {
    const uid = delBtn.dataset.deleteUid;
    const email = delBtn.dataset.deleteEmail || 'this user';
    if (!window.confirm(`Permanently delete ${email} and all their sales/calculator data? This cannot be undone.`)) {
      return;
    }
    delBtn.disabled = true;
    try {
      const res = await api(`/api/admin/users/${encodeURIComponent(uid)}`, { method: 'DELETE' });
      await loadOverview();
      toast(
        res.authDeleted
          ? `Deleted ${email} from database & auth`
          : `Deleted ${email} from database`
      );
    } catch (err) {
      toast(err.message);
      delBtn.disabled = false;
    }
    return;
  }

  const accessBtn = e.target.closest('.act-btn');
  if (!accessBtn || accessBtn.disabled) return;

  const uid = accessBtn.dataset.uid;
  const accessStatus = accessBtn.dataset.access;
  const trialDays = accessBtn.dataset.days ? Number(accessBtn.dataset.days) : undefined;
  const wasUnrevoke = accessBtn.textContent.trim() === 'Unrevoke';
  accessBtn.disabled = true;

  try {
    await api(`/api/admin/users/${encodeURIComponent(uid)}/access`, {
      method: 'PATCH',
      body: trialDays ? { accessStatus, trialDays } : { accessStatus },
    });
    await loadOverview();
    toast(
      wasUnrevoke
        ? 'Access restored (unrevoked)'
        : accessStatus === 'active'
        ? 'Full access granted'
        : accessStatus === 'trial'
        ? `Trial extended by ${trialDays || 14} days`
        : 'User access revoked'
    );
  } catch (err) {
    toast(err.message);
    accessBtn.disabled = false;
  }
});

$('adminUsersBody').addEventListener('change', async (e) => {
  const dateInput = e.target.closest('.trial-date-input');
  if (!dateInput || !dateInput.value) return;

  const uid = dateInput.dataset.uid;
  const parsed = new Date(dateInput.value);
  if (Number.isNaN(parsed.getTime())) {
    toast('Invalid date and time');
    return;
  }
  const trialEndsAt = parsed.toISOString();
  dateInput.disabled = true;

  try {
    await api(`/api/admin/users/${encodeURIComponent(uid)}/access`, {
      method: 'PATCH',
      body: { accessStatus: 'trial', trialEndsAt },
    });
    await loadOverview();
    toast(`Trial expiry set to ${parsed.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`);
  } catch (err) {
    toast(err.message);
    dateInput.disabled = false;
  }
});

$('adminLogout').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  saveTokens(null);
  adminUser = null;
  allUsers = [];
  showLogin();
  toast('Logged out');
});

(async function initAdmin() {
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (
    hashParams.get('type') === 'recovery' &&
    hashParams.get('access_token') &&
    hashParams.get('refresh_token')
  ) {
    recoveryTokens = {
      accessToken: hashParams.get('access_token'),
      refreshToken: hashParams.get('refresh_token'),
    };
    showLogin('', 'reset');
    return;
  }

  try {
    const data = await api('/api/auth/me');
    if (data.user?.role === 'admin') {
      adminUser = data.user;
      showDashboard();
      await loadOverview();
      return;
    }
    if (data.user) {
      showLogin('Signed-in account does not have admin privileges. Please sign in with an admin account.');
      return;
    }
    showLogin();
  } catch {
    showLogin();
  }
})();
