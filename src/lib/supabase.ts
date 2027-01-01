import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = import.meta.env;

export const SUPABASE_URL = String(env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = String(env.VITE_SUPABASE_ANON_KEY ?? '').trim();
/** Optional. Only needed to enable Web Push (closed-app notifications). */
export const VAPID_PUBLIC_KEY = String(env.VITE_VAPID_PUBLIC_KEY ?? '').trim();

export const SUPABASE_DASHBOARD_URL = 'https://supabase.com/dashboard';

/**
 * Decodes the payload of a Supabase JWT key (without verifying it) so we can
 * refuse to boot if someone accidentally pastes a service-role key into the
 * frontend environment. New publishable keys (`sb_publishable_...`) aren't JWTs.
 */
export function detectServiceRoleKey(key: string): boolean {
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export type SupabaseConfigState =
  | { status: 'configured'; url: string }
  | { status: 'missing' }
  | { status: 'invalid'; reason: string };

export function getSupabaseConfigState(): SupabaseConfigState {
  const hasUrl = SUPABASE_URL.length > 0;
  const hasKey = SUPABASE_ANON_KEY.length > 0;
  if (!hasUrl || !hasKey) return { status: 'missing' };
  if (!isValidHttpUrl(SUPABASE_URL)) {
    return { status: 'invalid', reason: 'VITE_SUPABASE_URL is not a valid http(s) URL.' };
  }
  if (detectServiceRoleKey(SUPABASE_ANON_KEY)) {
    return {
      status: 'invalid',
      reason:
        'The key in VITE_SUPABASE_ANON_KEY is a service-role key. Remove it immediately and use your project’s anon (publishable) key instead.',
    };
  }
  if (SUPABASE_ANON_KEY.length < 20) {
    return { status: 'invalid', reason: 'VITE_SUPABASE_ANON_KEY looks too short to be a valid anon (publishable) key.' };
  }
  return { status: 'configured', url: SUPABASE_URL };
}

export const supabaseConfig = getSupabaseConfigState();
export const supabaseConfigured = supabaseConfig.status === 'configured';

let client: SupabaseClient | null = null;

/** Returns the shared Supabase client, or null when env vars are missing/invalid. */
export function getSupabase(): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'bloom-auth',
      },
      global: {
        headers: { 'x-application-name': 'bloom-smart-budget-planner' },
      },
    });
  }
  return client;
}

/** Maps Supabase auth errors to friendly, non-technical copy. */
export function friendlyAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Something went wrong.';
  const message = raw.toLowerCase();
  if (message.includes('invalid login credentials')) return 'That email and password combination is incorrect.';
  if (message.includes('email not confirmed')) return 'Please confirm your email address first — check your inbox for the confirmation link.';
  if (message.includes('user already registered') || message.includes('already been registered')) {
    return 'An account with this email already exists. Sign in instead, or reset your password.';
  }
  if (message.includes('password should be at least') || message.includes('weak password')) {
    return 'Please choose a stronger password (at least 8 characters).';
  }
  if (message.includes('unable to validate email') || message.includes('invalid email')) return 'Please enter a valid email address.';
  if (message.includes('rate limit') || message.includes('too many requests')) {
    return 'Too many attempts in a short time. Please wait a minute and try again.';
  }
  if (message.includes('failed to fetch') || message.includes('networkerror') || message.includes('network error')) {
    return 'We couldn’t reach the server. Check your internet connection and try again.';
  }
  if (message.includes('expired') || message.includes('invalid token') || message.includes('otp_expired')) {
    return 'That link has expired or was already used. Request a new one and try again.';
  }
  if (message.includes('signups not allowed')) return 'New sign-ups are currently disabled for this project.';
  if (message.includes('same password') || message.includes('should be different')) {
    return 'Your new password must be different from your current password.';
  }
  return raw;
}

export function friendlyCloudError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unexpected error';
  const message = raw.toLowerCase();
  if (message.includes('failed to fetch') || message.includes('networkerror')) {
    return 'Network unavailable — changes are saved on this device and will sync when you’re back online.';
  }
  if (message.includes('row-level security') || message.includes('permission denied') || message.includes('42501')) {
    return 'The database refused the request. Check that supabase/schema.sql has been applied to your project.';
  }
  if (message.includes('could not find the table') || message.includes('does not exist') || message.includes('pgrst205')) {
    return 'Bloom’s database tables are missing. Run supabase/schema.sql in your Supabase SQL editor.';
  }
  if (message.includes('jwt') || message.includes('not authenticated')) return 'Your session has expired. Please sign in again.';
  return raw;
}
