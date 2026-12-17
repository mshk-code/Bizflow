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

function renderUsers(list) {
  const body = $('adminUsersBody');
  if (!list.length) {
    body.innerHTML = '<tr><td colspan="7" class="empty">No matching users found.</td></tr>';
    return;
  }

  body.innerHTML = list
    .map((u) => {
      const isSelf = adminUser && u.id === adminUser.id;
      const nextRole = u.role === 'admin' ? 'user' : 'admin';
      const btnLabel = u.role === 'admin' ? 'Revoke Admin' : 'Make Admin';
      return `
        <tr>
          <td>
            <div class="user-cell">
              <b>${esc(u.username)}</b>
              <small>${esc(u.email)}</small>
            </div>
          </td>
          <td>${esc(u.businessType || '–')}</td>
          <td><span class="role-badge ${u.role === 'admin' ? 'admin' : 'user'}">${esc(u.role)}</span></td>
          <td>${fmt(u.salesCount)}</td>
          <td>${rs(u.revenue)}</td>
          <td>${formatDate(u.createdAt)}</td>
          <td>
            <button
              type="button"
              class="role-btn"
              data-uid="${esc(u.id)}"
              data-role="${nextRole}"
              ${isSelf ? 'disabled title="You cannot change your own role"' : ''}
            >${btnLabel}</button>
          </td>
        </tr>`;
    })
    .join('');
}

function filterUsers() {
  const q = $('userSearch').value.trim().toLowerCase();
  if (!q) {
    renderUsers(allUsers);
    return;
  }
  const filtered = allUsers.filter(
    (u) =>
      (u.username || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.businessType || '').toLowerCase().includes(q)
  );
  renderUsers(filtered);
}

async function loadOverview() {
  $('adminUsersBody').innerHTML = '<tr><td colspan="7" class="empty">Loading users...</td></tr>';
  const data = await api('/api/admin/overview');
  const s = data.stats || {};
  $('kTotalUsers').textContent = fmt(s.totalUsers);
  $('kTotalAdmins').textContent = `${fmt(s.totalAdmins)} admin${s.totalAdmins === 1 ? '' : 's'}`;
  $('kTotalSales').textContent = fmt(s.totalSales);
  $('kTotalRevenue').textContent = rs(s.totalRevenue);
  $('kTotalProfit').textContent = rs(s.totalProfit);
  allUsers = data.users || [];
  filterUsers();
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

$('adminUsersBody').addEventListener('click', async (e) => {
  const btn = e.target.closest('.role-btn');
  if (!btn || btn.disabled) return;

  const uid = btn.dataset.uid;
  const role = btn.dataset.role;
  btn.disabled = true;

  try {
    await api(`/api/admin/users/${encodeURIComponent(uid)}/role`, {
      method: 'PATCH',
      body: { role },
    });
    await loadOverview();
    toast(`Updated role to ${role}`);
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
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
