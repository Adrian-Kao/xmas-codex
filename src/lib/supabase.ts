import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database.types';
const url = import.meta.env.VITE_SUPABASE_URL as string|undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string|undefined;
export const backendConfigured = Boolean(url && /^https?:\/\//.test(url) && key && !key.startsWith('REPLACE_'));
export const supabase = backendConfigured ? createClient<Database>(url!, key!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: `gift-exchange:${url}` },
}) : null;
export function requireBackend() {
  if (!supabase) throw new Error('BACKEND_NOT_CONFIGURED');
  return supabase;
}
export function scopedClient(accessToken: string) {
  return createClient<Database>(url!, key!, { accessToken: async()=>accessToken });
}
