import axios, { type InternalAxiosRequestConfig } from 'axios';

export const FCM_TOKEN_KEY = 'fd_fcm_token';

const baseURL = import.meta.env.VITE_API_BASE_URL?.trim() || '';

// Access Token CHỈ lưu trong RAM (không lưu localStorage để chống XSS đánh cắp)
let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export const axiosClient = axios.create({
  baseURL,
  timeout: 15_000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

axiosClient.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

function isAuthBypassUrl(url: string): boolean {
  return (
    url.includes('/api/auth/login') ||
    url.includes('/api/auth/refresh') ||
    url.includes('/api/auth/logout')
  );
}

async function requestRefreshedAccessToken(): Promise<string | null> {
  try {
    const { data } = await axios.post<{ token: string }>(
      `${baseURL}/api/auth/refresh`,
      {},
      { withCredentials: true, timeout: 15_000 },
    );
    const nextToken = data?.token ?? null;
    setAccessToken(nextToken);
    return nextToken;
  } catch {
    setAccessToken(null);
    return null;
  }
}

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const original = error?.config as RetriableConfig | undefined;
    const url: string = original?.url ?? '';
    const errorCode = error?.response?.data?.error?.code as string | undefined;
    const isInvalidCurrentPassword =
      url.includes('/api/auth/change-password') && errorCode === 'INVALID_CREDENTIALS';

    if (
      status === 401 &&
      original &&
      !original._retry &&
      !isAuthBypassUrl(url) &&
      !isInvalidCurrentPassword
    ) {
      original._retry = true;

      // Single-flight mutex: tránh bắn nhiều request /api/auth/refresh cùng lúc khi token hết hạn
      if (!refreshPromise) {
        refreshPromise = requestRefreshedAccessToken().finally(() => {
          refreshPromise = null;
        });
      }

      const newToken = await refreshPromise;
      if (newToken) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return axiosClient(original);
      }

      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }

    return Promise.reject(error);
  },
);
