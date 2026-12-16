import { eq } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { createSupabaseClient, getSupabaseConfigError } from '../lib/supabase.js';

export const ACCESS_COOKIE = 'bf_access_token';
export const REFRESH_COOKIE = 'bf_refresh_token';

function cookieBaseOptions() {
  const isCrossSite = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  return {
    httpOnly: true,
    sameSite: isCrossSite ? 'none' : 'lax',
    secure: isCrossSite,
    path: '/',
  };
}

export function extractTokens(req) {
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerRefresh = String(req.headers?.['x-refresh-token'] || '').trim();

  return {
    accessToken: bearer || req.cookies?.[ACCESS_COOKIE] || '',
    refreshToken: headerRefresh || req.cookies?.[REFRESH_COOKIE] || '',
  };
}

export function setAuthCookies(res, session) {
  if (!session) return;
  const base = cookieBaseOptions();

  res.cookie(ACCESS_COOKIE, session.access_token, {
    ...base,
    maxAge: (session.expires_in || 3600) * 1000,
  });

  if (session.refresh_token) {
    res.cookie(REFRESH_COOKIE, session.refresh_token, {
      ...base,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}

export function clearAuthCookies(res) {
  const base = cookieBaseOptions();
  res.clearCookie(ACCESS_COOKIE, base);
  res.clearCookie(REFRESH_COOKIE, base);
}

export function checkConfig(res) {
  const supaErr = getSupabaseConfigError();
  if (supaErr) {
    res.status(503).json({ error: supaErr });
    return false;
  }
  if (!db) {
    res.status(503).json({ error: 'Missing DATABASE_URL in .env' });
    return false;
  }
  return true;
}

export async function ensureProfile(authUser) {
  const username =
    authUser.user_metadata?.username?.trim() ||
    authUser.email?.split('@')[0] ||
    'User';

  const existing = await db
    .select()
    .from(schema.profiles)
    .where(eq(schema.profiles.id, authUser.id))
    .limit(1);

  if (existing.length) {
    return existing[0];
  }

  const inserted = await db
    .insert(schema.profiles)
    .values({
      id: authUser.id,
      email: (authUser.email || '').toLowerCase(),
      username,
      businessType: '',
      lastView: 'dashboard',
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length) return inserted[0];

  const retry = await db
    .select()
    .from(schema.profiles)
    .where(eq(schema.profiles.id, authUser.id))
    .limit(1);
  return retry[0];
}

export function formatProfile(p) {
  return {
    id: p.id,
    email: p.email,
    username: p.username,
    role: p.role || 'user',
    type: p.businessType || '',
    lastView: p.lastView || 'dashboard',
  };
}

export async function resolveAuthUser(req, res) {
  const { accessToken, refreshToken } = extractTokens(req);

  if (!accessToken && !refreshToken) {
    return null;
  }

  const supabase = createSupabaseClient();

  if (accessToken) {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (!error && data?.user) {
      return { user: data.user, accessToken };
    }
  }

  if (refreshToken) {
    const { data, error } = await supabase.auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (!error && data?.session && data?.user) {
      setAuthCookies(res, data.session);
      res.setHeader('X-New-Access-Token', data.session.access_token);
      if (data.session.refresh_token) {
        res.setHeader('X-New-Refresh-Token', data.session.refresh_token);
      }
      return { user: data.user, accessToken: data.session.access_token };
    }
  }

  clearAuthCookies(res);
  return null;
}

export async function requireAuth(req, res, next) {
  try {
    if (!checkConfig(res)) return;
    const resolved = await resolveAuthUser(req, res);
    if (!resolved) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const profile = await ensureProfile(resolved.user);
    req.authUser = resolved.user;
    req.accessToken = resolved.accessToken;
    req.profile = profile;
    next();
  } catch (err) {
    console.error('[BizFlow] Auth error:', err);
    res.status(500).json({ error: 'Authentication check failed' });
  }
}

export async function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.profile?.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    next();
  });
}
