import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { createSupabaseClient, getSupabaseConfigError } from '../lib/supabase.js';

const AUTH_CACHE_TTL_MS = 30 * 1000;
const AUTH_CACHE_MAX = 500;
const authCache = new Map();

function tokenKey(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function invalidateAuthCache(accessToken, userId) {
  if (accessToken) authCache.delete(tokenKey(accessToken));
  if (userId) {
    for (const [k, v] of authCache.entries()) {
      if (v.user?.id === userId) authCache.delete(k);
    }
  }
}

export function primeAuthCache(accessToken, user, profile) {
  if (!accessToken || !user || !profile) return;
  if (authCache.size >= AUTH_CACHE_MAX) authCache.clear();
  authCache.set(tokenKey(accessToken), {
    user,
    profile,
    expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
  });
}

export const ACCESS_COOKIE = 'bf_access_token';
const TRIAL_DAYS = 14;

export function defaultTrialEnd() {
  return new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

export function computeAccess(p) {
  if (!p) return { hasAccess: false, effectiveStatus: 'revoked' };
  if ((p.role || 'user') === 'admin') {
    return { hasAccess: true, effectiveStatus: 'active' };
  }
  const status = p.accessStatus || 'trial';
  if (status === 'revoked') {
    return { hasAccess: false, effectiveStatus: 'revoked' };
  }
  if (status === 'active') {
    return { hasAccess: true, effectiveStatus: 'active' };
  }
  if (p.trialEndsAt && new Date(p.trialEndsAt).getTime() <= Date.now()) {
    return { hasAccess: false, effectiveStatus: 'expired' };
  }
  return { hasAccess: true, effectiveStatus: 'trial' };
}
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
  const businessName = String(authUser.user_metadata?.businessName || '').trim().slice(0, 80);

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
      businessName,
      accessStatus: 'trial',
      trialEndsAt: defaultTrialEnd(),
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
  const { hasAccess, effectiveStatus } = computeAccess(p);
  return {
    id: p.id,
    email: p.email,
    username: p.username,
    businessName: p.businessName || '',
    role: p.role || 'user',
    accessStatus: p.accessStatus || 'trial',
    effectiveStatus,
    trialEndsAt: p.trialEndsAt || null,
    hasAccess,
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
    const key = tokenKey(accessToken);
    const cached = authCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return { user: cached.user, profile: cached.profile, accessToken };
    }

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
    const profile = resolved.profile || (await ensureProfile(resolved.user));
    if (resolved.accessToken && !resolved.profile) {
      if (authCache.size >= AUTH_CACHE_MAX) authCache.clear();
      authCache.set(tokenKey(resolved.accessToken), {
        user: resolved.user,
        profile,
        expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
      });
    }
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

export function requireActiveAccess(req, res, next) {
  const { hasAccess, effectiveStatus } = computeAccess(req.profile);
  if (!hasAccess) {
    return res.status(403).json({
      error:
        effectiveStatus === 'expired'
          ? 'Your 14-day free trial has ended. Please contact the administrator to restore access.'
          : 'Your access has been revoked by the administrator.',
      code: 'ACCESS_REVOKED',
      effectiveStatus,
    });
  }
  next();
}
