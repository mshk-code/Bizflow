import { Router } from 'express';
import { sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { createSupabaseClient } from '../lib/supabase.js';
import { getUserBootstrapData } from './biz.js';
import {
  checkConfig,
  clearAuthCookies,
  ensureProfile,
  extractTokens,
  formatProfile,
  invalidateAuthCache,
  primeAuthCache,
  resolveAuthUser,
  setAuthCookies,
} from '../middleware/auth.js';
import {
  adminAuthLimiter,
  authLimiter,
  getClientIp,
  securityAudit,
} from '../middleware/security.js';
import { isOriginAllowed } from '../app.js';

const router = Router();

function formatSession(session) {
  if (!session) return null;
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  };
}

router.get('/me', async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const resolved = await resolveAuthUser(req, res);
    if (!resolved) {
      return res.json({ user: null });
    }
    const profile = await ensureProfile(resolved.user);
    res.json({ user: formatProfile(profile) });
  } catch (err) {
    console.error('[BizFlow] /auth/me error:', err);
    res.status(500).json({ error: 'Failed to load current user' });
  }
});

function canonicalEmail(email) {
  const [local, domain] = email.toLowerCase().split('@');
  if (!local || !domain) return email.toLowerCase();
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const cleanLocal = local.split('+')[0].replace(/\./g, '');
    return `${cleanLocal}@gmail.com`;
  }
  return `${local}@${domain}`;
}

router.post('/register', authLimiter, async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const username = String(req.body?.username || '').trim();
    const businessName = String(req.body?.businessName || '')
      .replace(/[\x00-\x1F\x7F]/g, ' ')
      .trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (username.length < 3 || username.length > 50) {
      return res.status(400).json({ error: 'Username must be between 3 and 50 characters.' });
    }
    if (businessName.length < 2 || businessName.length > 80) {
      return res.status(400).json({ error: 'Business name must be between 2 and 80 characters.' });
    }
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    }

    const existingUsername = await db
      .select({ id: schema.profiles.id })
      .from(schema.profiles)
      .where(sql`lower(${schema.profiles.username}) = ${username.toLowerCase()}`)
      .limit(1);

    if (existingUsername.length) {
      return res.status(409).json({ error: 'This username is already taken. Please choose another.' });
    }

    const existingEmail = await db
      .select({ id: schema.profiles.id })
      .from(schema.profiles)
      .where(sql`lower(${schema.profiles.email}) = ${email}`)
      .limit(1);

    if (existingEmail.length) {
      return res.status(409).json({ error: 'This email is already registered. Please sign in.' });
    }

    if (email.endsWith('@gmail.com') || email.endsWith('@googlemail.com')) {
      const targetCanon = canonicalEmail(email);
      const gmailRows = await db
        .select({ email: schema.profiles.email })
        .from(schema.profiles)
        .where(sql`lower(${schema.profiles.email}) like '%@gmail.com' OR lower(${schema.profiles.email}) like '%@googlemail.com'`);

      if (gmailRows.some((r) => canonicalEmail(r.email) === targetCanon)) {
        return res.status(409).json({ error: 'This Gmail account is already registered. Please sign in.' });
      }
    }

    const supabase = createSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { username, businessName },
      },
    });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    // Supabase returns empty identities when email confirmation is on and email already exists
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return res.status(409).json({ error: 'This email is already registered. Please sign in.' });
    }

    let profile = null;
    if (data.user) {
      profile = await ensureProfile({
        ...data.user,
        user_metadata: { ...data.user.user_metadata, username, businessName },
      });
    }

    if (data.session) {
      setAuthCookies(res, data.session);
      const boot = profile ? await getUserBootstrapData(profile.id) : { sales: [], monthly: Array(12).fill(0), calculator: null };
      return res.status(201).json({
        user: formatProfile(profile),
        session: formatSession(data.session),
        needsEmailConfirmation: false,
        ...boot,
      });
    }

    return res.status(201).json({
      user: null,
      session: null,
      needsEmailConfirmation: true,
      message: 'Account created! Please check your email to confirm, then log in.',
    });
  } catch (err) {
    console.error('[BizFlow] /auth/register error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

async function signInWithCredentials(req, res) {
  if (!checkConfig(res)) return null;
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password || email.length > 254 || password.length > 128) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return null;
  }

  const supabase = createSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data?.session || !data?.user) {
    res.status(401).json({ error: error?.message || 'Wrong email or password.' });
    return null;
  }

  return { session: data.session, authUser: data.user };
}

router.post('/login', authLimiter, async (req, res) => {
  try {
    const result = await signInWithCredentials(req, res);
    if (!result) return;

    // Fetch profile and bootstrap data in parallel to save a DB round-trip
    const [profile, boot] = await Promise.all([
      ensureProfile(result.authUser),
      getUserBootstrapData(result.authUser.id).catch(() => ({
        sales: [],
        monthly: Array(12).fill(0),
        calculator: null,
      })),
    ]);

    setAuthCookies(res, result.session);
    primeAuthCache(result.session.access_token, result.authUser, profile);
    const formattedUser = formatProfile(profile);

    res.json({
      user: formattedUser,
      session: formatSession(result.session),
      ...(formattedUser.hasAccess
        ? boot
        : { sales: [], monthly: Array(12).fill(0), calculator: null }),
    });
  } catch (err) {
    console.error('[BizFlow] /auth/login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

router.post('/admin/login', adminAuthLimiter, async (req, res) => {
  try {
    const result = await signInWithCredentials(req, res);
    if (!result) {
      securityAudit('ADMIN_LOGIN_FAILED', {
        email: String(req.body?.email || '').trim().toLowerCase().slice(0, 120),
        ip: getClientIp(req),
      });
      return;
    }

    const profile = await ensureProfile(result.authUser);
    if (profile?.role !== 'admin') {
      clearAuthCookies(res);
      securityAudit('ADMIN_LOGIN_NON_ADMIN', {
        email: profile?.email,
        ip: getClientIp(req),
      });
      return res.status(403).json({ error: 'This account does not have admin privileges.' });
    }

    setAuthCookies(res, result.session);
    primeAuthCache(result.session.access_token, result.authUser, profile);
    res.json({
      user: formatProfile(profile),
      session: formatSession(result.session),
    });
  } catch (err) {
    console.error('[BizFlow] /auth/admin/login error:', err);
    res.status(500).json({ error: 'Admin login failed. Please try again.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const { accessToken } = extractTokens(req);
    invalidateAuthCache(accessToken);
    if (accessToken && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
      const supabase = createSupabaseClient(accessToken);
      await supabase.auth.signOut().catch(() => {});
    }
  } finally {
    clearAuthCookies(res);
  }
  res.json({ ok: true });
});

router.post('/forgot-password', authLimiter, async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const origin = isOriginAllowed(req.headers.origin) ? req.headers.origin : '';
    const appUrl = process.env.APP_URL?.trim() || origin || undefined;
    const supabase = createSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(
      email,
      appUrl ? { redirectTo: appUrl } : undefined
    );

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json({
      ok: true,
      message: 'If an account exists for that email, a password reset link has been sent.',
    });
  } catch (err) {
    console.error('[BizFlow] /auth/forgot-password error:', err);
    res.status(500).json({ error: 'Could not send reset email.' });
  }
});

router.post('/reset-password', authLimiter, async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const accessToken = String(req.body?.accessToken || '');
    const refreshToken = String(req.body?.refreshToken || '');
    const password = String(req.body?.password || '');

    if (!accessToken || !refreshToken || accessToken.length > 4096 || refreshToken.length > 4096) {
      return res.status(400).json({ error: 'Invalid or expired reset link.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    }

    const supabase = createSupabaseClient();
    const { data: sessionData, error: sessionErr } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (sessionErr || !sessionData?.session) {
      return res.status(400).json({ error: sessionErr?.message || 'Reset link is invalid or expired.' });
    }

    const { data: userData, error: updateErr } = await supabase.auth.updateUser({ password });
    if (updateErr || !userData?.user) {
      return res.status(400).json({ error: updateErr?.message || 'Could not update password.' });
    }

    setAuthCookies(res, sessionData.session);
    const profile = await ensureProfile(userData.user);
    res.json({
      ok: true,
      user: formatProfile(profile),
      session: formatSession(sessionData.session),
    });
  } catch (err) {
    console.error('[BizFlow] /auth/reset-password error:', err);
    res.status(500).json({ error: 'Password reset failed.' });
  }
});

export default router;
