import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { FCM_TOKEN_KEY, setAccessToken } from '../api/axiosClient';
import { fireApi, type LoginResponse, type UserProfile } from '../api/fireApi';
import {
  getBrowserLabel,
  isFirebaseConfigured,
  needsIosHomeScreenInstall,
  requestFcmToken,
} from '../utils/firebase';

export type PushState =
  | 'unconfigured'
  | 'ios_install_required'
  | 'unsupported'
  | 'idle'
  | 'active'
  | 'denied';

function getInitialPushState(): PushState {
  if (!isFirebaseConfigured()) return 'unconfigured';
  if (needsIosHomeScreenInstall()) return 'ios_install_required';
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'idle';
}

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

// Single-flight module-level promise: tránh React StrictMode gọi /api/auth/refresh 2 lần liên tiếp khi F5 trên dev
let bootstrapRefreshPromise: Promise<LoginResponse> | null = null;
function getBootstrapRefresh(): Promise<LoginResponse> {
  if (!bootstrapRefreshPromise) {
    bootstrapRefreshPromise = fireApi.refresh().finally(() => {
      bootstrapRefreshPromise = null;
    });
  }
  return bootstrapRefreshPromise;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pushState, setPushState] = useState<PushState>(() => getInitialPushState());

  const syncFcmToken = useCallback(async (promptUser: boolean): Promise<boolean> => {
    const result = await requestFcmToken({ promptUser });
    if (!result.token) {
      if (result.reason === 'unconfigured') {
        setPushState('unconfigured');
      } else if (result.reason === 'ios_install_required') {
        setPushState('ios_install_required');
        if (promptUser) {
          toast('Trên iOS, hãy mở bằng Safari → nhấn Chia sẻ → "Thêm vào MH chính", rồi mở app từ biểu tượng ngoài màn hình chính để bật Web Push.', {
            icon: 'ℹ️',
            duration: 7000,
          });
        }
      } else if (result.reason === 'unsupported') {
        setPushState('unsupported');
        if (promptUser) {
          toast.error('Trình duyệt hiện tại không hỗ trợ Web Push (iOS yêu cầu >= 16.4 và chạy HTTPS).');
        }
      } else if (result.reason === 'denied') {
        setPushState('denied');
        if (promptUser) {
          toast.error('Quyền thông báo đang bị chặn. Hãy bật lại trong Cài đặt trình duyệt / iOS.');
        }
      } else if (result.reason === 'error') {
        setPushState('idle');
        if (promptUser) {
          toast.error(`Không thể bật Web Push: ${result.errorMessage ?? 'Lỗi không xác định.'}`);
        }
      } else {
        setPushState('idle');
      }
      return false;
    }

    try {
      await fireApi.registerFcmToken(result.token, getBrowserLabel());
      localStorage.setItem(FCM_TOKEN_KEY, result.token);
      setPushState('active');
      if (promptUser) {
        toast.success('Đã bật thông báo đẩy (Web Push) thành công.');
      }
      return true;
    } catch {
      if (promptUser) {
        toast.error('Không thể lưu FCM token lên máy chủ.');
      }
      return false;
    }
  }, []);

  // Khôi phục phiên đăng nhập bằng HttpOnly Refresh Token cookie khi tải lại trang
  useEffect(() => {
    let cancelled = false;
    getBootstrapRefresh()
      .then((res) => {
        if (cancelled) return;
        setAccessToken(res.token);
        setUser(res.user);
        if (
          isFirebaseConfigured() &&
          !needsIosHomeScreenInstall() &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          void syncFcmToken(false);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAccessToken(null);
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
    const onUnauthorized = () => {
      setAccessToken(null);
      setUser(null);
    };
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await fireApi.login(username, password);
      setAccessToken(res.token);
      setUser(res.user);
      // Không xin quyền tự động sau await login() để giữ nguyên user gesture cho iOS
      void syncFcmToken(false);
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
    try {
      await fireApi.logout();
    } catch {
      // Ignore network errors while clearing local session
    } finally {
      setAccessToken(null);
      setUser(null);
      setPushState(getInitialPushState());
    }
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
        enablePush: () => syncFcmToken(true),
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
