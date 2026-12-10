import { createClient } from '@supabase/supabase-js';

export function getSupabaseConfigError() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    return 'Missing SUPABASE_URL or SUPABASE_ANON_KEY in .env';
  }
  return null;
}

/**
 * Create a stateless per-request Supabase client so auth state never leaks across users.
 */
export function createSupabaseClient(accessToken) {
  const url = process.env.SUPABASE_URL || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';
  const options = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  };

  if (accessToken) {
    options.global = {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    };
  }

  return createClient(url, anonKey, options);
}
