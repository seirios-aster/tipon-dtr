import { createClient } from "@supabase/supabase-js";
// Public application identifier only. All authorization is enforced by Postgres.
export const db = createClient(
  "https://ejgenadtwatuklwwcyev.supabase.co",
  "sb_publishable_NmTMgHDLzrWDoVJD02G6Iw_ruX-cNMf",
  {
    auth: {
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: true,
    },
  },
);
