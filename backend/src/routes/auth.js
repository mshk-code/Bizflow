import { Router } from 'express';
import { createSupabaseClient } from '../lib/supabase.js';
import {
  checkConfig,
  clearAuthCookies,
  ensureProfile,
  extractTokens,
  formatProfile,
  resolveAuthUser,
  setAuthCookies,
} from '../middleware/auth.js';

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

router.post('/register', async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (username.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const supabase = createSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { username },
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
        user_metadata: { ...data.user.user_metadata, username },
      });
    }

    if (data.session) {
      setAuthCookies(res, data.session);
      return res.status(201).json({
        user: formatProfile(profile),
        session: formatSession(data.session),
        needsEmailConfirmation: false,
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

  if (!email || !password) {
    res.status(400).json({ error: 'Enter both email and password.' });
    return null;
  }

  const supabase = createSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data?.session || !data?.user) {
    res.status(401).json({ error: error?.message || 'Wrong email or password.' });
    return null;
  }

  const profile = await ensureProfile(data.user);
  return { session: data.session, profile };
}

router.post('/login', async (req, res) => {
  try {
    const result = await signInWithCredentials(req, res);
    if (!result) return;

    setAuthCookies(res, result.session);
    res.json({
      user: formatProfile(result.profile),
      session: formatSession(result.session),
    });
  } catch (err) {
    console.error('[BizFlow] /auth/login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

router.post('/admin/login', async (req, res) => {
  try {
    const result = await signInWithCredentials(req, res);
    if (!result) return;

    if (result.profile?.role !== 'admin') {
      clearAuthCookies(res);
      return res.status(403).json({ error: 'This account does not have admin privileges.' });
    }

    setAuthCookies(res, result.session);
    res.json({
      user: formatProfile(result.profile),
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
    if (accessToken && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
      const supabase = createSupabaseClient(accessToken);
      await supabase.auth.signOut().catch(() => {});
    }
  } finally {
    clearAuthCookies(res);
  }
  res.json({ ok: true });
});

router.post('/forgot-password', async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const appUrl = process.env.APP_URL || req.headers.origin || `${req.protocol}://${req.get('host')}`;
    const supabase = createSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: appUrl,
    });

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

router.post('/reset-password', async (req, res) => {
  try {
    if (!checkConfig(res)) return;
    const accessToken = String(req.body?.accessToken || '');
    const refreshToken = String(req.body?.refreshToken || '');
    const password = String(req.body?.password || '');

    if (!accessToken || !refreshToken) {
      return res.status(400).json({ error: 'Invalid or expired reset link.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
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
