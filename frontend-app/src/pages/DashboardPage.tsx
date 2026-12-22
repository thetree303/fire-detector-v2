import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Droplet,
  Droplets,
  Flame,
  Gauge,
  RefreshCw,
  Thermometer,
  Volume2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fireApi, type DeviceConfig, type ReadingPoint } from "../api/fireApi";
import PageContainer from "../components/PageContainer";
import RemoteControlPanel from "../components/RemoteControlPanel";
import SensorChart from "../components/SensorChart";
import { DeviceOnlineBadge, SystemStateBadge } from "../components/StatusBadge";
import { useStatus } from "../context/StatusContext";

function formatDateTime(iso: string | null): string {
  if (!iso) return "Chưa có dữ liệu";
  return new Date(iso).toLocaleString("vi-VN");
}

function SensorMetricCell({
  label,
  unit,
  value,
  warnThreshold,
  dangerThreshold,
  icon,
}: {
  label: string;
  unit: string;
  value: number | null;
  warnThreshold: number;
  dangerThreshold: number;
  icon: React.ReactNode;
}) {
  const pct =
    value !== null ? Math.min(100, Math.round((value / 4095) * 100)) : 0;
  const barColor =
    value === null
      ? "bg-secondary"
      : value >= dangerThreshold
        ? "bg-highlight"
        : value >= warnThreshold
          ? "bg-warning"
          : "bg-black";

  return (
    <div className="p-5 grid-border bg-white flex flex-col justify-between min-h-[140px]">
      <div className="flex items-center justify-between text-xs uppercase tracking-wide text-secondary">
        <span>{label}</span>
        {icon}
      </div>
      <div className="my-3 flex items-baseline gap-2">
        <span
          className={`text-4xl font-medium tracking-tighter ${
            value !== null && value >= dangerThreshold
              ? "text-highlight"
              : "text-black"
          }`}
        >
          {value !== null ? value.toLocaleString("vi-VN") : "-"}
        </span>
        <span className="text-xs uppercase text-secondary">/ 4095 {unit}</span>
      </div>
      <div className="w-full h-1.5 bg-secondary-soft overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { status, selectedDevice, isLoading, error, refreshStatus } =
    useStatus();
  const [recentPoints, setRecentPoints] = useState<ReadingPoint[]>([]);
  const [deviceConfig, setDeviceConfig] = useState<DeviceConfig | null>(null);
  const selectedDeviceId = selectedDevice?.device_id ?? null;

  useEffect(() => {
    if (!selectedDeviceId) return;

    let cancelled = false;
    fireApi
      .getDeviceConfig(selectedDeviceId)
      .then((cfg) => {
        if (!cancelled) setDeviceConfig(cfg);
      })
      .catch(() => {
        // Fallback sang ngưỡng mặc định nếu chưa tải được config
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDeviceId]);

  useEffect(() => {
    if (!selectedDeviceId) return;

    let cancelled = false;
    const loadReadings = async () => {
      try {
        const res = await fireApi.getDeviceReadings(selectedDeviceId, {
          limit: 60,
        });
        if (!cancelled) setRecentPoints(res.points);
      } catch {
        // Keep previous chart data on transient poll error
      }
    };

    void loadReadings();
    const timer = window.setInterval(() => void loadReadings(), 6000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedDeviceId]);

  const displayedPoints = selectedDeviceId ? recentPoints : [];
  const activeConfig =
    deviceConfig && deviceConfig.device_id === selectedDeviceId
      ? deviceConfig
      : null;
  const flameThreshold = activeConfig?.flame_trigger_level ?? 2500;
  const gasThreshold = activeConfig?.gas_threshold ?? 2200;
  const maxPumpDurationSec = activeConfig?.max_pump_duration_sec ?? 60;

  const openIncidents = status?.open_incidents ?? [];
  const reading = selectedDevice?.latest_reading ?? null;
  const isStaleOrOffline =
    !selectedDevice ||
    selectedDevice.status === "OFFLINE" ||
    !reading ||
    reading.stale;

  return (
    <PageContainer
      title="GIÁM SÁT TRỰC TIẾP"
      subtitle={
        selectedDevice
          ? `${selectedDevice.device_name} (${selectedDevice.device_id} · ${selectedDevice.zone_code}) - Tự động cập nhật mỗi 3 giây`
          : "Tự động cập nhật trạng thái thiết bị mỗi 3 giây"
      }
      actions={
        <button
          type="button"
          onClick={() => void refreshStatus()}
          className="inline-flex items-center gap-2 px-3 py-2 border border-black text-xs uppercase tracking-wide hover:bg-black hover:text-white transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Làm mới
        </button>
      }
    >
      {/* Urgent Open Incidents Banner */}
      {openIncidents.length > 0 && (
        <div className="mb-6 space-y-2">
          {openIncidents.map((inc) => {
            const isFire = inc.incident_type === "FIRE";
            return (
              <Link
                key={inc.incident_id}
                to={`/incidents/${inc.incident_id}`}
                className={`block p-4 border-2 transition-opacity hover:opacity-95 ${
                  isFire
                    ? "border-highlight bg-highlight text-white"
                    : "border-black bg-warning text-black"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold uppercase tracking-wide">
                        {isFire
                          ? inc.trigger_source === "MANUAL_BUTTON"
                            ? "BÁO CHÁY THỦ CÔNG"
                            : "CẢNH BÁO CHÁY ĐANG DIỄN RA"
                          : "CẢNH BÁO RÒ RỈ GAS"}{" "}
                        - SỰ CỐ #{inc.incident_id} ({inc.device_id})
                      </div>
                      <div className="text-xs opacity-90 mt-0.5">
                        Đỉnh Lửa: {inc.peak_flame} · Gas: {inc.peak_gas} · Kích
                        hoạt bơm: {inc.pump_activated ? "CÓ" : "KHÔNG"}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs uppercase font-semibold shrink-0">
                    Xem chi tiết <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {error && (
        <div className="mb-6 border border-highlight bg-highlight/10 p-4 text-xs text-highlight">
          Lỗi kết nối máy chủ: {error}
        </div>
      )}

      {isLoading && !selectedDevice ? (
        <div className="border border-secondary-soft p-12 text-center text-sm uppercase text-secondary">
          Đang tải dữ liệu thiết bị...
        </div>
      ) : !selectedDevice ? (
        <div className="border border-secondary-soft p-12 text-center text-sm uppercase text-secondary">
          Chưa có thiết bị nào được đăng ký trong hệ thống.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Device Status Strip */}
          <div className="border border-secondary-soft p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <DeviceOnlineBadge status={selectedDevice.status} />
              {reading && <SystemStateBadge state={reading.system_state} />}
              {reading?.stale && (
                <span className="px-2 py-0.5 text-xs uppercase border border-warning bg-warning/25 text-black">
                  DỮ LIỆU CŨ (&gt; 15S)
                </span>
              )}
              {!isStaleOrOffline && reading?.mq_warmup && (
                <span className="px-2 py-0.5 text-xs uppercase border border-warning bg-warning/20 text-black">
                  ĐANG LÀM NÓNG CẢM BIẾN KHÍ (60S)
                </span>
              )}
              {!isStaleOrOffline && reading?.manual_alarm && (
                <span className="px-2 py-0.5 text-xs uppercase border border-black bg-black text-white font-medium">
                  KÍCH HOẠT THỦ CÔNG
                </span>
              )}
              {!isStaleOrOffline && reading?.pump_limit && (
                <span className="px-2 py-0.5 text-xs uppercase border border-highlight bg-highlight/10 text-highlight font-medium">
                  ĐÃ NGẮT BẢO VỆ BƠM ({maxPumpDurationSec}S)
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-secondary">
              <Clock className="w-3.5 h-3.5" />
              Cập nhật cuối:{" "}
              {formatDateTime(
                reading?.recorded_at ?? selectedDevice.last_seen_at,
              )}
            </div>
          </div>

          {/* 4-Column Sensor Grid: 2 Hazard Sensors (Flame, Gas) + 2 Ambient DHT11 (Temp, Humidity) */}
          <div className="border-t border-l border-secondary-soft grid grid-cols-2 lg:grid-cols-4">
            <SensorMetricCell
              label="Cảm biến lửa"
              unit="ADC"
              value={reading ? reading.flame : null}
              warnThreshold={Math.round(flameThreshold * 0.75)}
              dangerThreshold={flameThreshold}
              icon={<Flame className="w-4 h-4 text-highlight" />}
            />
            <SensorMetricCell
              label="Cảm biến gas"
              unit="ADC"
              value={reading ? reading.gas : null}
              warnThreshold={Math.round(gasThreshold * 0.75)}
              dangerThreshold={gasThreshold}
              icon={<Gauge className="w-4 h-4 text-warning" />}
            />

            <div className="p-5 grid-border bg-white flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs uppercase tracking-wide text-secondary">
                <span>Nhiệt độ</span>
                <Thermometer className="w-4 h-4 text-black" />
              </div>
              <div className="my-3 flex items-baseline gap-1.5">
                <span className="text-4xl font-medium tracking-tighter text-black">
                  {reading && reading.temperature !== null
                    ? reading.temperature.toFixed(1)
                    : "—"}
                </span>
                <span className="text-xs uppercase text-secondary">°C</span>
              </div>
            </div>

            <div className="p-5 grid-border bg-white flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs uppercase tracking-wide text-secondary">
                <span>Độ ẩm</span>
                <Droplet className="w-4 h-4 text-success" />
              </div>
              <div className="my-3 flex items-baseline gap-1.5">
                <span className="text-4xl font-medium tracking-tighter text-black">
                  {reading && reading.humidity !== null
                    ? reading.humidity.toFixed(1)
                    : "—"}
                </span>
                <span className="text-xs uppercase text-secondary">%</span>
              </div>
            </div>
          </div>

          {/* 2-Column Hardware Actuators (Strict No-Optimistic-UI) */}
          <div className="border-t border-l border-secondary-soft grid grid-cols-2">
            <div className="p-5 grid-border bg-white flex items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wide text-secondary">
                  Trạng thái bơm
                </div>
                <div className="mt-2 flex items-center gap-2.5">
                  {isStaleOrOffline ? (
                    <span className="text-xl font-medium uppercase text-secondary">
                      OFFLINE
                    </span>
                  ) : reading.pump_on ? (
                    <span className="text-2xl font-semibold uppercase text-highlight">
                      ON
                    </span>
                  ) : (
                    <span className="text-2xl font-medium uppercase text-black">
                      OFF
                    </span>
                  )}
                </div>
              </div>
              <Droplets
                className={`w-8 h-8 shrink-0 ${
                  !isStaleOrOffline && reading.pump_on
                    ? "text-highlight"
                    : "text-secondary-soft"
                }`}
              />
            </div>

            <div className="p-5 grid-border bg-white flex items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wide text-secondary">
                  Trạng thái còi
                </div>
                <div className="mt-2">
                  {isStaleOrOffline ? (
                    <span className="text-xl font-medium uppercase text-secondary">
                      OFFLINE
                    </span>
                  ) : reading.alarm_on ? (
                    <span className="text-2xl font-semibold uppercase text-highlight">
                      ON
                    </span>
                  ) : (
                    <span className="text-2xl font-medium uppercase text-black">
                      OFF
                    </span>
                  )}
                </div>
              </div>
              <Volume2
                className={`w-8 h-8 shrink-0 ${
                  !isStaleOrOffline && reading.alarm_on
                    ? "text-highlight"
                    : "text-secondary-soft"
                }`}
              />
            </div>
          </div>

          {/* Remote Control Panel (Strict No-Optimistic-UI, separated from hardware state) */}
          {selectedDevice.device_type === "CONTROLLER" && (
            <RemoteControlPanel
              key={selectedDevice.device_id}
              device={selectedDevice}
              onCommandFinalized={refreshStatus}
            />
          )}

          {/* Live Sensor Chart Preview */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium uppercase tracking-wide text-black">
                Biểu đồ cảm biến gần nhất (60 mẫu)
              </h2>
              <Link
                to="/charts"
                className="text-xs uppercase tracking-wide text-secondary hover:text-black inline-flex items-center gap-1"
              >
                Xem toàn màn hình <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <SensorChart points={displayedPoints} height={260} />
          </div>
        </div>
      )}
    </PageContainer>
  );
}
