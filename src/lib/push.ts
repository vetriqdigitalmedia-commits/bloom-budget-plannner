import { getSupabase, VAPID_PUBLIC_KEY, friendlyCloudError } from './supabase';

export type PermissionState = NotificationPermission | 'unsupported';

export function browserNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): PermissionState {
  if (!browserNotificationsSupported()) return 'unsupported';
  try {
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

/** Must be called from a click/tap handler so the browser accepts the prompt. */
export async function requestNotificationPermission(): Promise<PermissionState> {
  if (!browserNotificationsSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return notificationPermission();
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!import.meta.env.PROD) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    await navigator.serviceWorker.register('/sw.js');
    const ready = await Promise.race([navigator.serviceWorker.ready, wait(5000).then(() => null)]);
    return ready;
  } catch {
    return null;
  }
}

export interface BrowserNotificationPayload {
  title: string;
  body: string;
  tag: string;
  url?: string;
}

/**
 * Shows a system notification for a reminder while Bloom is open. Uses the
 * service worker when available (required on Android Chrome) and falls back to
 * the Notification constructor on desktop browsers during local development.
 */
export async function showBrowserNotification(payload: BrowserNotificationPayload): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  const options: NotificationOptions = {
    body: payload.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: payload.tag,
    data: { url: payload.url ?? '/' },
  };
  try {
    const registration = await getServiceWorkerRegistration();
    if (registration) {
      await registration.showNotification(payload.title, options);
      return true;
    }
    if (typeof Notification === 'function') {
      const notification = new Notification(payload.title, options);
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Web Push (closed-app notifications)                                 */
/* ------------------------------------------------------------------ */

export interface PushSupport {
  supported: boolean;
  reason: string;
}

export function webPushSupport(): PushSupport {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: 'Web Push is not available in this environment.' };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      supported: false,
      reason:
        'This browser does not support Web Push. On iPhone or iPad, add Bloom to your Home Screen (iOS 16.4+) and open it from there.',
    };
  }
  if (!browserNotificationsSupported()) {
    return { supported: false, reason: 'This browser does not support system notifications.' };
  }
  if (!import.meta.env.PROD) {
    return {
      supported: false,
      reason: 'Web Push is active in the deployed HTTPS build (the service worker only registers in production).',
    };
  }
  if (!window.isSecureContext) {
    return { supported: false, reason: 'Web Push needs HTTPS. Open Bloom over https:// to enable background reminders.' };
  }
  if (!VAPID_PUBLIC_KEY) {
    return {
      supported: false,
      reason:
        'Web Push is not configured for this deployment yet (missing VAPID public key). In-app and open-tab browser alerts still work.',
    };
  }
  return { supported: true, reason: 'Ready to enable.' };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

export interface PushEnableResult {
  ok: boolean;
  error?: string;
}

/**
 * Subscribes this browser to Web Push and stores the subscription in Supabase
 * (`push_subscriptions`, protected by RLS). Requires permission to be granted
 * and a VAPID public key configured at build time. Never claims success when
 * the browser does not support it.
 */
export async function enableWebPush(userId: string): Promise<PushEnableResult> {
  const support = webPushSupport();
  if (!support.supported) return { ok: false, error: support.reason };
  const client = getSupabase();
  if (!client) return { ok: false, error: 'Cloud sync is not configured for this build.' };

  let permission = notificationPermission();
  if (permission === 'default') permission = await requestNotificationPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      error:
        permission === 'denied'
          ? 'Notifications are blocked in your browser settings. Allow notifications for this site, then try again.'
          : 'Notification permission was not granted.',
    };
  }

  try {
    const registration = await getServiceWorkerRegistration();
    if (!registration) return { ok: false, error: 'The service worker is not active yet. Reload the page and try again.' };
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) {
      return { ok: false, error: 'This browser returned an incomplete push subscription. Try again after reloading.' };
    }
    const { error } = await client.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: json.endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent.slice(0, 300),
      },
      { onConflict: 'endpoint' },
    );
    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes('row-level security') || message.includes('permission') || message.includes('duplicate')) {
        return {
          ok: false,
          error:
            'This browser already has a push subscription linked to another Bloom account. Sign in to that account and turn Web Push off, then try again.',
        };
      }
      return { ok: false, error: friendlyCloudError(error) };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: `Could not enable Web Push: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Unsubscribes this browser and removes its row for the signed-in user. */
export async function disableWebPush(userId?: string): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.pushManager) return;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    try {
      await subscription.unsubscribe();
    } catch {
      // Continue removing the server row even if the browser unsubscribe fails.
    }
    const client = getSupabase();
    if (client) {
      let query = client.from('push_subscriptions').delete().eq('endpoint', endpoint);
      if (userId) query = query.eq('user_id', userId);
      await query;
    }
  } catch {
    // Best effort: signing out should never be blocked by push cleanup.
  }
}

export async function hasActivePushSubscription(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.pushManager) return false;
    return (await registration.pushManager.getSubscription()) !== null;
  } catch {
    return false;
  }
}
