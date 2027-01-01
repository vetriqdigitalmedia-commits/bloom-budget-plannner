/**
 * Bloom — send-reminders Edge Function (Deno / Supabase Edge Runtime)
 *
 * WHAT IT DOES
 *   1. Finds every user who has Web Push switched on and at least one saved
 *      push subscription.
 *   2. Works out due reminders (bills, insurance premiums, renewals) using the
 *      same rules as the app (see ./candidates.ts ↔ src/lib/reminders.ts).
 *   3. Stores each new reminder in `notifications` (so it appears in the bell
 *      history and in Settings → Notifications) and records its dedupe key in
 *      `notification_settings.fired_keys`.
 *   4. Delivers a Web Push message via VAPID to each subscription and prunes
 *      subscriptions the push service reports as gone (404/410).
 *
 * REQUIRED SECRETS (supabase secrets set ...)
 *   CRON_SECRET             — shared secret the scheduler sends in `x-cron-secret`
 *   VAPID_PUBLIC_KEY        — same value as the frontend's public VAPID key
 *   VAPID_PRIVATE_KEY       — private half of the VAPID key pair (never in the frontend)
 *   VAPID_SUBJECT           — contact URI, e.g. mailto:admin@yourdomain.com
 *   SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically by
 *   Supabase; the service-role key never leaves the server.
 *
 * DEPLOY
 *   supabase functions deploy send-reminders --no-verify-jwt
 *   (verify_jwt is disabled because the scheduler authenticates with CRON_SECRET,
 *    not a user session. Without the matching secret every request gets 401.)
 *
 * SCHEDULE
 *   Run it hourly or daily — see README.md ("Web Push reminders") and
 *   supabase/cron.example.sql.
 *
 * MANUAL TEST
 *   curl -X POST "https://<project-ref>.supabase.co/functions/v1/send-reminders" \
 *     -H "x-cron-secret: $CRON_SECRET"
 */

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import {
  buildServerReminderCandidates,
  parseFiredKeys,
  todayISO,
  type ReminderBillRow,
  type ReminderPolicyRow,
  type ReminderSettingsRow,
  type ServerReminderCandidate,
} from './candidates.ts';

// Minimal runtime typing so this file can live outside the app's tsconfig.
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

interface NotificationSettingsRow extends ReminderSettingsRow {
  user_id: string;
  push_enabled: boolean;
}

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const MAX_FIRED_KEYS = 600;
const PUSH_TTL_SECONDS = 3600;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Constant-time-ish string comparison for the shared scheduler secret. */
function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

function isRealISODate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  return String(error);
}

function statusCodeOf(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'statusCode' in error) {
    const value = Number((error as { statusCode: unknown }).statusCode);
    return Number.isFinite(value) ? value : undefined;
  }
  return undefined;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'POST' && request.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'Method not allowed. Use POST.' }, 405);
  }

  /* ------------------------------ configuration ----------------------------- */

  const cronSecret = (Deno.env.get('CRON_SECRET') ?? '').trim();
  if (!cronSecret) {
    return jsonResponse({ ok: false, error: 'CRON_SECRET is not configured for this function.' }, 500);
  }
  const url = new URL(request.url);
  const headerSecret = (request.headers.get('x-cron-secret') ?? '').trim();
  const authHeader = (request.headers.get('authorization') ?? '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!safeEqual(headerSecret, cronSecret) && !safeEqual(bearer, cronSecret)) {
    return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const serviceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY') ?? '').trim();
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ ok: false, error: 'Supabase server credentials are not available to this function.' }, 500);
  }

  const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
  const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') ?? '').trim();
  const missingVapid = [
    !vapidPublicKey && 'VAPID_PUBLIC_KEY',
    !vapidPrivateKey && 'VAPID_PRIVATE_KEY',
    !vapidSubject && 'VAPID_SUBJECT',
  ].filter(Boolean);
  if (missingVapid.length > 0) {
    return jsonResponse(
      {
        ok: false,
        error: `Web Push is not configured. Missing secrets: ${missingVapid.join(', ')}.`,
      },
      500,
    );
  }
  try {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  } catch (error) {
    return jsonResponse({ ok: false, error: `Invalid VAPID configuration: ${errorMessage(error)}` }, 500);
  }

  // Optional date override for manual testing (?today=YYYY-MM-DD). Reminders are
  // otherwise evaluated for the current UTC calendar date.
  const todayParam = (url.searchParams.get('today') ?? '').trim();
  if (todayParam && !isRealISODate(todayParam)) {
    return jsonResponse({ ok: false, error: 'Invalid "today" query parameter. Use YYYY-MM-DD.' }, 400);
  }
  const today = todayParam || todayISO();
  const nowIso = new Date().toISOString();

  const supabase: SupabaseClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  /* ------------------------------ load audience ----------------------------- */

  const { data: settingsRows, error: settingsError } = await supabase
    .from('notification_settings')
    .select('user_id, lead_days, bill_reminders, premium_reminders, renewal_reminders, push_enabled, fired_keys')
    .eq('push_enabled', true);
  if (settingsError) {
    return jsonResponse({ ok: false, error: `Could not read notification settings: ${settingsError.message}` }, 500);
  }
  const enabledUsers = (settingsRows ?? []) as NotificationSettingsRow[];
  if (enabledUsers.length === 0) {
    return jsonResponse({
      ok: true,
      today,
      usersProcessed: 0,
      notificationsCreated: 0,
      pushesSent: 0,
      pushesFailed: 0,
      subscriptionsRemoved: 0,
      errors: [],
    });
  }

  const userIds = enabledUsers.map((row) => row.user_id);
  const { data: subscriptionRows, error: subscriptionError } = await supabase
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', userIds);
  if (subscriptionError) {
    return jsonResponse({ ok: false, error: `Could not read push subscriptions: ${subscriptionError.message}` }, 500);
  }
  const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const row of (subscriptionRows ?? []) as PushSubscriptionRow[]) {
    const list = subscriptionsByUser.get(row.user_id) ?? [];
    list.push(row);
    subscriptionsByUser.set(row.user_id, list);
  }

  /* ------------------------------ per-user work ----------------------------- */

  const summary = {
    ok: true,
    today,
    usersProcessed: 0,
    notificationsCreated: 0,
    pushesSent: 0,
    pushesFailed: 0,
    subscriptionsRemoved: 0,
    errors: [] as string[],
  };

  for (const settings of enabledUsers) {
    const subscriptions = subscriptionsByUser.get(settings.user_id) ?? [];
    if (subscriptions.length === 0) continue;
    summary.usersProcessed += 1;

    try {
      const [formatResult, billsResult, policiesResult] = await Promise.all([
        supabase.from('user_settings').select('currency, locale').eq('user_id', settings.user_id).maybeSingle(),
        supabase
          .from('bills')
          .select('id, name, amount, due_date, status, reminder_days, is_demo')
          .eq('user_id', settings.user_id)
          .neq('status', 'paid'),
        supabase
          .from('insurance_policies')
          .select('id, policy_name, provider, policy_number, payment_frequency, premium_amount, start_date, renewal_date, status, is_demo')
          .eq('user_id', settings.user_id)
          .eq('status', 'active'),
      ]);
      if (formatResult.error) throw new Error(`user_settings: ${formatResult.error.message}`);
      if (billsResult.error) throw new Error(`bills: ${billsResult.error.message}`);
      if (policiesResult.error) throw new Error(`insurance_policies: ${policiesResult.error.message}`);

      const format = {
        currency: String(formatResult.data?.currency ?? 'INR'),
        locale: String(formatResult.data?.locale ?? 'en-IN'),
      };
      const candidates = buildServerReminderCandidates({
        today,
        format,
        settings,
        bills: (billsResult.data ?? []) as ReminderBillRow[],
        policies: (policiesResult.data ?? []) as ReminderPolicyRow[],
      });
      if (candidates.length === 0) continue;

      const firedKeys = parseFiredKeys(settings.fired_keys);
      const firedSet = new Set(firedKeys);

      // Skip anything already turned into a notification (covers rows written by
      // the app while it was open, even if fired_keys lagged behind).
      const candidateKeys = [...new Set(candidates.map((item) => item.dedupeKey))];
      const { data: existingRows, error: existingError } = await supabase
        .from('notifications')
        .select('dedupe_key')
        .eq('user_id', settings.user_id)
        .in('dedupe_key', candidateKeys);
      if (existingError) throw new Error(`notifications: ${existingError.message}`);
      const existingSet = new Set((existingRows ?? []).map((row) => String((row as { dedupe_key: unknown }).dedupe_key)));

      const fresh: ServerReminderCandidate[] = [];
      const seen = new Set<string>();
      for (const candidate of candidates) {
        if (firedSet.has(candidate.dedupeKey) || existingSet.has(candidate.dedupeKey) || seen.has(candidate.dedupeKey)) {
          continue;
        }
        seen.add(candidate.dedupeKey);
        fresh.push(candidate);
      }
      if (fresh.length === 0) continue;

      const notificationRows = fresh.map((candidate) => ({
        id: `ntf-${crypto.randomUUID()}`,
        user_id: settings.user_id,
        kind: candidate.kind,
        title: candidate.title,
        body: candidate.body,
        created_at: nowIso,
        read: false,
        page: candidate.page,
        source_id: candidate.sourceId,
        dedupe_key: candidate.dedupeKey,
        is_demo: candidate.isDemo,
      }));

      // Record in-app history first so a push failure never loses the reminder.
      const { error: insertError } = await supabase.from('notifications').insert(notificationRows);
      if (insertError) throw new Error(`notifications insert: ${insertError.message}`);
      summary.notificationsCreated += notificationRows.length;

      const nextFired = [...new Set([...firedKeys, ...fresh.map((item) => item.dedupeKey)])].slice(-MAX_FIRED_KEYS);
      const { error: firedError } = await supabase
        .from('notification_settings')
        .update({ fired_keys: nextFired })
        .eq('user_id', settings.user_id);
      if (firedError) summary.errors.push(`notification_settings update: ${firedError.message}`);

      /* ------------------------------ deliver push ---------------------------- */

      const goneSubscriptionIds: string[] = [];
      for (const candidate of fresh) {
        const payload = JSON.stringify({
          title: candidate.title,
          body: candidate.body,
          tag: candidate.dedupeKey,
          url: `/#/${candidate.page}`,
          icon: '/icons/icon-192.png',
        });
        for (const subscription of subscriptions) {
          try {
            await webpush.sendNotification(
              {
                endpoint: subscription.endpoint,
                keys: { p256dh: subscription.p256dh, auth: subscription.auth },
              },
              payload,
              { TTL: PUSH_TTL_SECONDS, urgency: 'normal' },
            );
            summary.pushesSent += 1;
          } catch (error) {
            const status = statusCodeOf(error);
            if (status === 404 || status === 410) {
              goneSubscriptionIds.push(subscription.id);
            } else {
              summary.pushesFailed += 1;
              summary.errors.push(`push delivery failed (${status ?? 'network'}): ${errorMessage(error)}`);
            }
          }
        }
      }

      if (goneSubscriptionIds.length > 0) {
        const uniqueIds = [...new Set(goneSubscriptionIds)];
        const { error: pruneError } = await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', settings.user_id)
          .in('id', uniqueIds);
        if (pruneError) {
          summary.errors.push(`push_subscriptions prune: ${pruneError.message}`);
        } else {
          summary.subscriptionsRemoved += uniqueIds.length;
        }
      }
    } catch (error) {
      summary.errors.push(`user ${settings.user_id.slice(0, 8)}…: ${errorMessage(error)}`);
    }
  }

  return jsonResponse(summary, 200);
});
