import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AUTH_TOKEN_KEY, FCM_TOKEN_KEY } from '../api/axiosClient';
import { fireApi, type UserProfile } from '../api/fireApi';
import { getBrowserLabel, isFirebaseConfigured, requestFcmToken } from '../utils/firebase';

export type PushState = 'unconfigured' | 'idle' | 'active' | 'denied';

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  pushState: PushState;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  enablePush: () => Promise<boolean>;
  updateUserProfile: (profile: UserProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)));
  const [pushState, setPushState] = useState<PushState>(() =>
    isFirebaseConfigured() ? 'idle' : 'unconfigured',
  );

  const syncFcmToken = useCallback(async (): Promise<boolean> => {
    if (!isFirebaseConfigured()) {
      setPushState('unconfigured');
      return false;
    }
    const token = await requestFcmToken();
    if (!token) {
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
        setPushState('denied');
      }
      return false;
    }
    try {
      await fireApi.registerFcmToken(token, getBrowserLabel());
      localStorage.setItem(FCM_TOKEN_KEY, token);
      setPushState('active');
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return;

    let cancelled = false;
    fireApi
      .getMe()
      .then((profile) => {
        if (cancelled) return;
        setUser(profile);
        if (
          isFirebaseConfigured() &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          void syncFcmToken();
        }
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem(AUTH_TOKEN_KEY);
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [syncFcmToken]);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await fireApi.login(username, password);
      localStorage.setItem(AUTH_TOKEN_KEY, res.token);
      setUser(res.user);
      void syncFcmToken();
    },
    [syncFcmToken],
  );

  const logout = useCallback(async () => {
    const fcmToken = localStorage.getItem(FCM_TOKEN_KEY);
    if (fcmToken) {
      try {
        await fireApi.revokeFcmToken(fcmToken);
      } catch {
        // Ignore network errors during logout cleanup
      } finally {
        localStorage.removeItem(FCM_TOKEN_KEY);
      }
    }
    localStorage.removeItem(AUTH_TOKEN_KEY);
    setUser(null);
    setPushState(isFirebaseConfigured() ? 'idle' : 'unconfigured');
  }, []);

  const updateUserProfile = useCallback((profile: UserProfile) => {
    setUser(profile);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        pushState,
        login,
        logout,
        enablePush: syncFcmToken,
        updateUserProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
