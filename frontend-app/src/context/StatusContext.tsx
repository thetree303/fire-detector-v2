import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  fireApi,
  type DeviceStatusItem,
  type SystemStatusResponse,
} from '../api/fireApi';
import { useAuth } from './AuthContext';

interface StatusContextValue {
  status: SystemStatusResponse | null;
  selectedDeviceId: string | null;
  selectedDevice: DeviceStatusItem | null;
  setSelectedDeviceId: (id: string) => void;
  isLoading: boolean;
  error: string | null;
  refreshStatus: () => Promise<void>;
}

const StatusContext = createContext<StatusContextValue | null>(null);

export function StatusProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [rawStatus, setRawStatus] = useState<SystemStatusResponse | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectControllerId = useCallback(
    (devices: DeviceStatusItem[], prev: string | null): string | null => {
      const controllers = devices.filter((d) => d.device_type === 'CONTROLLER');
      if (prev && controllers.some((d) => d.device_id === prev)) return prev;
      return controllers[0]?.device_id ?? null;
    },
    [],
  );

  const refreshStatus = useCallback(async () => {
    if (!user) return;
    try {
      const data = await fireApi.getStatus();
      setRawStatus(data);
      setError(null);
      setSelectedDeviceId((prev) => selectControllerId(data.devices, prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải trạng thái hệ thống');
    } finally {
      setLoadedOnce(true);
    }
  }, [user, selectControllerId]);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const data = await fireApi.getStatus();
        if (cancelled) return;
        setRawStatus(data);
        setError(null);
        setSelectedDeviceId((prev) => selectControllerId(data.devices, prev));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Không thể tải trạng thái hệ thống');
      } finally {
        if (!cancelled) setLoadedOnce(true);
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user, selectControllerId]);

  const status = user ? rawStatus : null;
  const controllerDevices = status?.devices.filter((d) => d.device_type === 'CONTROLLER') ?? [];
  const effectiveSelectedId = user ? selectedDeviceId : null;
  const selectedDevice =
    controllerDevices.find((d) => d.device_id === effectiveSelectedId) ??
    controllerDevices[0] ??
    null;

  return (
    <StatusContext.Provider
      value={{
        status,
        selectedDeviceId: effectiveSelectedId,
        selectedDevice,
        setSelectedDeviceId,
        isLoading: Boolean(user) && !loadedOnce,
        error: user ? error : null,
        refreshStatus,
      }}
    >
      {children}
    </StatusContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStatus(): StatusContextValue {
  const ctx = useContext(StatusContext);
  if (!ctx) throw new Error('useStatus must be used inside StatusProvider');
  return ctx;
}
