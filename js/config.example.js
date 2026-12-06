// Optional static configuration fallback if serving without server.js (e.g. Live Server / static hosting).
// Copy this file to js/config.js and fill in your OrderPulse Supabase project URL and public anon key.
// NEVER place the Supabase service_role key here.

window.__ORDERPULSE_CONFIG__ = {
  supabaseUrl: "https://your-orderpulse-project-id.supabase.co",
  supabaseAnonKey: "your-orderpulse-supabase-anon-public-key"
};
