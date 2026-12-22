import { getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim() || '';

export type FcmTokenFailureReason =
  | 'unconfigured'
  | 'ios_install_required'
  | 'unsupported'
  | 'denied'
  | 'prompt_required'
  | 'error';

export interface FcmTokenResult {
  token: string | null;
  reason?: FcmTokenFailureReason;
  errorMessage?: string;
}

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.messagingSenderId &&
      firebaseConfig.appId &&
      vapidKey,
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
  );
}

export function needsIosHomeScreenInstall(): boolean {
  return isIosDevice() && !isStandalonePwa();
}

async function getMessagingInstance() {
  if (!isFirebaseConfigured()) return null;
  if (!(await isSupported())) return null;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  return getMessaging(app);
}

function waitUntilActivated(reg: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
  if (reg.active) return Promise.resolve(reg);
  const worker = reg.installing ?? reg.waiting;
  if (!worker) return Promise.resolve(reg);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      resolve(reg);
    };
    const onStateChange = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        finish();
      }
    };
    const timer = window.setTimeout(finish, 10_000);
    worker.addEventListener('statechange', onStateChange);
    if (worker.state === 'activated' || worker.state === 'redundant') {
      finish();
    }
  });
}

async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;

  // Ưu tiên SW duy nhất (/sw.js) do VitePWA đăng ký (đã nhúng /firebase-messaging-sw.js qua importScripts)
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    return waitUntilActivated(existing);
  }

  // Fallback chỉ dùng ở môi trường vite dev khi chưa có /sw.js
  const registered = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
    scope: '/',
  });
  return waitUntilActivated(registered);
}

export async function requestFcmToken(options?: {
  promptUser?: boolean;
}): Promise<FcmTokenResult> {
  if (!isFirebaseConfigured()) {
    return { token: null, reason: 'unconfigured' };
  }
  if (needsIosHomeScreenInstall()) {
    return { token: null, reason: 'ios_install_required' };
  }
  if (typeof Notification === 'undefined') {
    return { token: null, reason: 'unsupported' };
  }
  if (Notification.permission === 'denied') {
    return { token: null, reason: 'denied' };
  }

  try {
    // QUAN TRỌNG CHO iOS: Notification.requestPermission() phải là await đầu tiên trong user gesture
    if (Notification.permission === 'default') {
      if (options?.promptUser === false) {
        return { token: null, reason: 'prompt_required' };
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        return {
          token: null,
          reason: permission === 'denied' ? 'denied' : 'prompt_required',
        };
      }
    }

    const messaging = await getMessagingInstance();
    if (!messaging) {
      return { token: null, reason: 'unsupported' };
    }

    const registration = await getActiveServiceWorkerRegistration();
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) {
      return {
        token: null,
        reason: 'error',
        errorMessage: 'Không nhận được FCM token từ trình duyệt.',
      };
    }
    return { token };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.warn('[FCM] Unable to obtain registration token:', err);
    return { token: null, reason: 'error', errorMessage };
  }
}

export async function subscribeForegroundMessages(
  handler: (payload: MessagePayload) => void,
): Promise<() => void> {
  const messaging = await getMessagingInstance();
  if (!messaging) return () => {};
  return onMessage(messaging, handler);
}

export function getBrowserLabel(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android Browser';
  if (isIosDevice()) return isStandalonePwa() ? 'iOS PWA' : 'iOS Browser';
  if (/Edg/i.test(ua)) return 'Edge Desktop';
  if (/Chrome/i.test(ua)) return 'Chrome Desktop';
  if (/Firefox/i.test(ua)) return 'Firefox Desktop';
  return 'Web Browser';
}
