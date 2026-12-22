import { createClient } from "@supabase/supabase-js";
// Isolate staff auth to this tab. Never cache application records.
const authKey = "tipon.staff.session";
const deadlineKey = "tipon.staff.until";
export const deadline = () => Number(sessionStorage.getItem(deadlineKey)) || 0;
export function expireSession() {
  sessionStorage.removeItem(deadlineKey);
}
export function clearSession() {
  history.replaceState(null, "");
  sessionStorage.removeItem(authKey);
  expireSession();
}
export function extendSession() {
  sessionStorage.setItem(deadlineKey, String(Date.now() + 1800000));
}
if (Date.now() >= deadline()) clearSession();

// Public application identifier only. All authorization is enforced by Postgres.
export const db = createClient(
  "https://ejgenadtwatuklwwcyev.supabase.co",
  "sb_publishable_NmTMgHDLzrWDoVJD02G6Iw_ruX-cNMf",
  {
    auth: {
      persistSession: true,
      storage: sessionStorage,
      storageKey: authKey,
      detectSessionInUrl: false,
      autoRefreshToken: true,
    },
  },
);
