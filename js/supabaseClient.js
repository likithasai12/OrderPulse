// Supabase Client Bootstrap for OrderPulse
// Reads public URL & anon key from /env.js (served by server.js) or optional js/config.js.
// NEVER place a Supabase service_role key in frontend files.

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

let cachedClient = null;

export function getSupabaseConfig() {
  const envCfg = window.__ORDERPULSE_ENV__ || {};
  const staticCfg = window.__ORDERPULSE_CONFIG__ || {};

  const supabaseUrl = (envCfg.supabaseUrl || staticCfg.supabaseUrl || '').trim();
  const supabaseAnonKey = (envCfg.supabaseAnonKey || staticCfg.supabaseAnonKey || '').trim();

  const isPlaceholder =
    !supabaseUrl ||
    !supabaseAnonKey ||
    supabaseUrl.includes('your-orderpulse-project-id') ||
    supabaseAnonKey.includes('your-orderpulse-supabase-anon-public-key');

  return {
    supabaseUrl,
    supabaseAnonKey,
    isConfigured: !isPlaceholder,
  };
}

export function getSupabaseClient() {
  const config = getSupabaseConfig();
  if (!config.isConfigured) {
    return {
      client: null,
      error:
        'Supabase is not configured for OrderPulse yet. Add your OrderPulse SUPABASE_URL and SUPABASE_ANON_KEY to .env (or js/config.js) and reload.',
    };
  }

  if (!cachedClient) {
    cachedClient = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  return { client: cachedClient, error: null };
}
