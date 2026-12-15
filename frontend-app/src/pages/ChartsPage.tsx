import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fireApi, type ReadingPoint } from '../api/fireApi';
import PageContainer from '../components/PageContainer';
import SensorChart from '../components/SensorChart';
import { useStatus } from '../context/StatusContext';

const LIMIT_OPTIONS = [60, 120, 300, 500] as const;

export default function ChartsPage() {
  const { selectedDevice } = useStatus();
  const selectedDeviceId = selectedDevice?.device_id ?? null;

  const [limit, setLimit] = useState<number>(120);
  const [reloadTick, setReloadTick] = useState(0);
  const [points, setPoints] = useState<ReadingPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedDeviceId) return;
    let cancelled = false;

    fireApi
      .getDeviceReadings(selectedDeviceId, { limit })
      .then((res) => {
        if (cancelled) return;
        setPoints(res.points);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('Không thể tải dữ liệu biểu đồ cảm biến.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDeviceId, limit, reloadTick]);

  const displayedPoints = selectedDeviceId ? points : [];
  const maxFlame = displayedPoints.reduce((m, p) => Math.max(m, p.flame), 0);
  const maxSmoke = displayedPoints.reduce((m, p) => Math.max(m, p.smoke), 0);
  const maxGas = displayedPoints.reduce((m, p) => Math.max(m, p.gas), 0);

  return (
    <PageContainer
      title="BIỂU ĐỒ CẢM BIẾN"
      subtitle={
        selectedDevice
          ? `Lịch sử thông số Lửa / Khói / Gas của thiết bị ${selectedDevice.device_id}`
          : 'Chọn thiết bị bên thanh trái để xem lịch sử'
      }
      actions={
        <>
          <div className="inline-flex border border-secondary-soft">
            {LIMIT_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  setLoading(true);
                  setLimit(opt);
                }}
                className={`px-3 py-1.5 text-xs uppercase cursor-pointer transition-colors ${
                  limit === opt
                    ? 'bg-black text-white font-medium'
                    : 'bg-white text-black hover:bg-secondary-soft/40'
                }`}
              >
                {opt} mẫu
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadTick((t) => t + 1);
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-black text-xs uppercase hover:bg-black hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Tải lại
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-4 border border-highlight bg-highlight/10 p-3 text-xs text-highlight">
          {error}
        </div>
      )}

      <div className="mb-6 border-t border-l border-secondary-soft grid grid-cols-1 sm:grid-cols-3">
        <div className="p-4 grid-border">
          <div className="text-[11px] uppercase text-secondary">Đỉnh Lửa trong khung</div>
          <div className="text-2xl font-medium mt-1 text-highlight">{maxFlame}</div>
        </div>
        <div className="p-4 grid-border">
          <div className="text-[11px] uppercase text-secondary">Đỉnh Khói trong khung</div>
          <div className="text-2xl font-medium mt-1 text-black">{maxSmoke}</div>
        </div>
        <div className="p-4 grid-border">
          <div className="text-[11px] uppercase text-secondary">Đỉnh Gas trong khung</div>
          <div className="text-2xl font-medium mt-1 text-black">{maxGas}</div>
        </div>
      </div>

      <SensorChart points={displayedPoints} height={420} />
    </PageContainer>
  );
}
