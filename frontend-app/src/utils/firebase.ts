import { getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim() || '';

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.messagingSenderId &&
      firebaseConfig.appId &&
      vapidKey,
  );
}

async function getMessagingInstance() {
  if (!isFirebaseConfigured()) return null;
  if (!(await isSupported())) return null;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  return getMessaging(app);
}

export async function requestFcmToken(): Promise<string | null> {
  if (!isFirebaseConfigured() || typeof Notification === 'undefined') return null;

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;

    const messaging = await getMessagingInstance();
    if (!messaging) return null;

    const registration =
      'serviceWorker' in navigator
        ? await navigator.serviceWorker.register('/firebase-messaging-sw.js')
        : undefined;

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    return token || null;
  } catch (err) {
    console.warn('[FCM] Unable to obtain registration token:', err);
    return null;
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
  if (/iPhone|iPad/i.test(ua)) return 'iOS PWA';
  if (/Edg/i.test(ua)) return 'Edge Desktop';
  if (/Chrome/i.test(ua)) return 'Chrome Desktop';
  if (/Firefox/i.test(ua)) return 'Firefox Desktop';
  return 'Web Browser';
}
