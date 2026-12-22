import {
  Check,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import {
  extractApiError,
  fireApi,
  type AdminDeviceItem,
  type DeviceConfig,
  type DeviceStatus,
  type DeviceType,
  type UpdateDeviceConfigRequest,
} from "../api/fireApi";
import PageContainer from "../components/PageContainer";
import PaginationBar from "../components/PaginationBar";
import { DeviceOnlineBadge } from "../components/StatusBadge";
import { useStatus } from "../context/StatusContext";

interface ConfigFieldSpec {
  key: keyof UpdateDeviceConfigRequest;
  label: string;
  unit: string;
  min: number;
  max: number;
  defaultValue: number;
  hint: string;
}

const CONFIG_FIELDS: readonly ConfigFieldSpec[] = [
  {
    key: "flame_trigger_level",
    label: "Ngưỡng lửa (IR Flame)",
    unit: "ADC",
    min: 500,
    max: 4000,
    defaultValue: 2500,
    hint: "Giá trị đã đảo (4095 - raw); cao hơn = nguy hiểm hơn",
  },
  {
    key: "gas_threshold",
    label: "Ngưỡng khí gas (MQ-6)",
    unit: "ADC",
    min: 300,
    max: 4000,
    defaultValue: 2200,
    hint: "Vượt ngưỡng 3s mở WARNING; đủ N giây sẽ kích hoạt ALARM_GAS (khóa bơm)",
  },
  {
    key: "confirm_cycles_n",
    label: "Số giây xác nhận báo động (N)",
    unit: "giây",
    min: 3,
    max: 20,
    defaultValue: 5,
    hint: "Số chu kỳ 1s liên tiếp vượt ngưỡng để tránh báo giả",
  },
  {
    key: "max_pump_duration_sec",
    label: "Thời gian bơm tự động tối đa",
    unit: "giây",
    min: 5,
    max: 300,
    defaultValue: 60,
    hint: "Tự ngắt bảo vệ mô-tơ bơm (pump_limit) nếu chạy quá ngưỡng",
  },
  {
    key: "pump_hold_sec",
    label: "Thời gian giữ bơm sau khi tắt lửa",
    unit: "giây",
    min: 0,
    max: 60,
    defaultValue: 5,
    hint: "Giữ bơm thêm sau khi hết lửa để dập tàn lửa hoàn toàn",
  },
] as const;

type ConfigFormValues = Record<keyof UpdateDeviceConfigRequest, string>;

const DEVICE_ID_REGEX = /^[a-zA-Z0-9_-]{2,50}$/;

function configToFormValues(cfg: DeviceConfig): ConfigFormValues {
  return {
    flame_trigger_level: String(cfg.flame_trigger_level),
    gas_threshold: String(cfg.gas_threshold),
    confirm_cycles_n: String(cfg.confirm_cycles_n),
    max_pump_duration_sec: String(cfg.max_pump_duration_sec),
    pump_hold_sec: String(cfg.pump_hold_sec),
  };
}

function defaultFormValues(): ConfigFormValues {
  return {
    flame_trigger_level: "2500",
    gas_threshold: "2200",
    confirm_cycles_n: "5",
    max_pump_duration_sec: "60",
    pump_hold_sec: "5",
  };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Chưa có";
  return new Date(iso).toLocaleString("vi-VN");
}

export default function DevicesPage() {
  const { refreshStatus } = useStatus();

  const [devices, setDevices] = useState<AdminDeviceItem[]>([]);
  const [totalDevices, setTotalDevices] = useState(0);
  const [controllers, setControllers] = useState<AdminDeviceItem[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<DeviceType | "">("");
  const [statusFilter, setStatusFilter] = useState<DeviceStatus | "">("");
  const [reloadTick, setReloadTick] = useState(0);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [devicesError, setDevicesError] = useState<string | null>(null);

  // Create Device State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newDeviceId, setNewDeviceId] = useState("");
  const [newDeviceType, setNewDeviceType] = useState<DeviceType>("CONTROLLER");
  const [newDeviceName, setNewDeviceName] = useState("");
  const [newZoneCode, setNewZoneCode] = useState("zone-01");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // One-time CAMERA API token banner
  const [issuedToken, setIssuedToken] = useState<{
    deviceId: string;
    token: string;
  } | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);

  // Delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Edit Device State (ADMIN only: device_name & zone_code)
  const [editingDevice, setEditingDevice] = useState<AdminDeviceItem | null>(null);
  const [editDeviceName, setEditDeviceName] = useState("");
  const [editZoneCode, setEditZoneCode] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Threshold Config State
  const [selectedConfigId, setSelectedConfigId] = useState<string | null>(null);
  const [loadedConfig, setLoadedConfig] = useState<DeviceConfig | null>(null);
  const [configForm, setConfigForm] =
    useState<ConfigFormValues>(defaultFormValues);
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configNotice, setConfigNotice] = useState<{
    kind: "success" | "warning";
    text: string;
  } | null>(null);

  const applyControllersList = (items: AdminDeviceItem[]) => {
    setControllers(items);
    setSelectedConfigId((prev) => {
      if (prev && items.some((d) => d.device_id === prev)) return prev;
      return items[0]?.device_id ?? null;
    });
  };

  const loadControllers = async () => {
    try {
      const res = await fireApi.listDevices({
        device_type: "CONTROLLER",
        page: 1,
        page_size: 100,
      });
      applyControllersList(res.items);
    } catch {
      // Lỗi tải danh sách chính sẽ hiển thị banner ở trên
    }
  };

  // Debounce từ khóa tìm kiếm 300ms trước khi gọi API
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setLoadingDevices(true);
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  useEffect(() => {
    let cancelled = false;
    fireApi
      .listDevices({
        device_type: "CONTROLLER",
        page: 1,
        page_size: 100,
      })
      .then((res) => {
        if (!cancelled) applyControllersList(res.items);
      })
      .catch(() => {
        // Bỏ qua lỗi phụ nếu bảng chính đã báo lỗi
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  useEffect(() => {
    let cancelled = false;
    fireApi
      .listDevices({
        search: debouncedSearch || undefined,
        device_type: typeFilter || undefined,
        status: statusFilter || undefined,
        page,
        page_size: pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        setDevices(res.items);
        setTotalDevices(res.total);
        setDevicesError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = extractApiError(
          err,
          "Không thể tải danh sách thiết bị.",
        );
        setDevicesError(parsed.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingDevices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, typeFilter, statusFilter, page, pageSize, reloadTick]);

  useEffect(() => {
    if (!selectedConfigId) return;

    let cancelled = false;
    fireApi
      .getDeviceConfig(selectedConfigId)
      .then((cfg) => {
        if (cancelled) return;
        setLoadedConfig(cfg);
        setConfigForm(configToFormValues(cfg));
        setConfigError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = extractApiError(err, "Không thể tải cấu hình thiết bị.");
        setConfigError(parsed.message);
      })
      .finally(() => {
        if (!cancelled) setConfigLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedConfigId]);

  const isConfigReady =
    Boolean(selectedConfigId) &&
    loadedConfig !== null &&
    loadedConfig.device_id === selectedConfigId;
  const isConfigBusyLoading =
    Boolean(selectedConfigId) &&
    (configLoading || (!isConfigReady && !configError));

  const selectControllerForConfig = (deviceId: string) => {
    if (deviceId === selectedConfigId) return;
    setConfigLoading(true);
    setConfigError(null);
    setConfigNotice(null);
    setSelectedConfigId(deviceId);
  };

  const handleCreateDevice = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const id = newDeviceId.trim();
    const name = newDeviceName.trim();
    const zone = newZoneCode.trim();

    if (!DEVICE_ID_REGEX.test(id)) {
      setCreateError(
        "Mã thiết bị phải dài 2–50 ký tự và chỉ gồm chữ cái, chữ số, dấu '-' hoặc '_'.",
      );
      return;
    }
    if (!name || name.length > 100) {
      setCreateError("Tên thiết bị bắt buộc nhập (tối đa 100 ký tự).");
      return;
    }
    if (!zone || zone.length > 50) {
      setCreateError("Mã khu vực bắt buộc nhập (tối đa 50 ký tự).");
      return;
    }

    setCreating(true);
    try {
      const created = await fireApi.createDevice({
        device_id: id,
        device_type: newDeviceType,
        device_name: name,
        zone_code: zone,
      });

      toast.success(`Đã đăng ký thiết bị "${created.device_id}".`);
      setNewDeviceId("");
      setNewDeviceName("");
      setShowCreateForm(false);

      if (created.api_token) {
        setIssuedToken({
          deviceId: created.device_id,
          token: created.api_token,
        });
        setTokenCopied(false);
      }

      setLoadingDevices(true);
      setReloadTick((t) => t + 1);
      if (created.device_type === "CONTROLLER") {
        setConfigLoading(true);
        setConfigNotice(null);
        setSelectedConfigId(created.device_id);
      }
      void refreshStatus();
    } catch (err) {
      const parsed = extractApiError(err, "Không thể tạo thiết bị mới.");
      const msg =
        parsed.code === "DEVICE_EXISTS"
          ? `Mã thiết bị "${id}" đã tồn tại trong hệ thống.`
          : parsed.message;
      setCreateError(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  const startEditingDevice = (dev: AdminDeviceItem) => {
    setEditingDevice(dev);
    setEditDeviceName(dev.device_name);
    setEditZoneCode(dev.zone_code);
    setEditError(null);
  };

  const handleSaveDeviceEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingDevice) return;
    setEditError(null);

    const name = editDeviceName.trim();
    const zone = editZoneCode.trim();
    if (!name || name.length > 100) {
      setEditError("Tên thiết bị bắt buộc nhập (tối đa 100 ký tự).");
      return;
    }
    if (!zone || zone.length > 50) {
      setEditError("Mã khu vực bắt buộc nhập (tối đa 50 ký tự).");
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await fireApi.updateDevice(editingDevice.device_id, {
        device_name: name,
        zone_code: zone,
      });
      toast.success(`Đã cập nhật thiết bị "${updated.device_id}".`);
      setEditingDevice(null);
      setLoadingDevices(true);
      setReloadTick((t) => t + 1);
      void refreshStatus();
    } catch (err) {
      const parsed = extractApiError(err, "Không thể cập nhật thông tin thiết bị.");
      setEditError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    setDeletingId(deviceId);
    try {
      await fireApi.deleteDevice(deviceId);
      toast.success(`Đã xóa thiết bị "${deviceId}".`);
      setConfirmDeleteId(null);
      if (editingDevice?.device_id === deviceId) {
        setEditingDevice(null);
      }
      if (selectedConfigId === deviceId) {
        setLoadedConfig(null);
        setConfigNotice(null);
      }
      setLoadingDevices(true);
      if (devices.length === 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
        void loadControllers();
      } else {
        setReloadTick((t) => t + 1);
      }
      void refreshStatus();
    } catch (err) {
      const parsed = extractApiError(
        err,
        `Không thể xóa thiết bị "${deviceId}".`,
      );
      toast.error(parsed.message);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyToken = async () => {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken.token);
      setTokenCopied(true);
      toast.success("Đã sao chép API token vào clipboard.");
    } catch {
      toast.error(
        "Trình duyệt chặn sao chép tự động, vui lòng bôi đen để copy.",
      );
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedConfigId) return;

    setConfigError(null);
    setConfigNotice(null);

    const payload: Partial<UpdateDeviceConfigRequest> = {};
    for (const field of CONFIG_FIELDS) {
      const raw = configForm[field.key].trim();
      const num = Number(raw);
      if (
        raw === "" ||
        !Number.isInteger(num) ||
        num < field.min ||
        num > field.max
      ) {
        setConfigError(
          `"${field.label}" phải là số nguyên trong khoảng ${field.min} – ${field.max} ${field.unit}.`,
        );
        return;
      }
      payload[field.key] = num;
    }

    setConfigSaving(true);
    try {
      const updated = await fireApi.updateDeviceConfig(
        selectedConfigId,
        payload as UpdateDeviceConfigRequest,
      );
      setLoadedConfig(updated);
      setConfigForm(configToFormValues(updated));

      if (updated.mqtt_published) {
        const msg = `Đã lưu cấu hình và đẩy retained MQTT tới fire/${selectedConfigId}/config.`;
        setConfigNotice({ kind: "success", text: msg });
        toast.success(msg);
      } else {
        const msg =
          "Đã lưu cấu hình vào cơ sở dữ liệu, nhưng MQTT Broker hiện chưa kết nối (chưa đẩy xuống ESP32).";
        setConfigNotice({ kind: "warning", text: msg });
        toast(msg, { icon: "⚠️" });
      }
    } catch (err) {
      const parsed = extractApiError(
        err,
        "Không thể cập nhật cấu hình thiết bị.",
      );
      setConfigError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setConfigSaving(false);
    }
  };

  return (
    <PageContainer
      title="THIẾT BỊ & NGƯỠNG"
      subtitle="Quản lý danh sách thiết bị IoT và đồng bộ ngưỡng cảm biến / thời gian bơm xuống ESP32"
      actions={
        <>
          <button
            type="button"
            onClick={() => {
              setLoadingDevices(true);
              setReloadTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-secondary-soft text-xs uppercase hover:border-black transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingDevices ? "animate-spin" : ""}`}
            />
            Làm mới
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-black text-white text-xs uppercase tracking-wide hover:bg-black/85 transition-colors cursor-pointer"
          >
            {showCreateForm ? (
              <X className="w-3.5 h-3.5" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            {showCreateForm ? "Đóng form" : "Thêm thiết bị"}
          </button>
        </>
      }
    >
      <div className="space-y-8">
        {/* One-time CAMERA API Token Banner */}
        {issuedToken && (
          <div className="border-2 border-black bg-warning/20 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-black">
                <KeyRound className="w-4 h-4" />
                API Token một lần cho CAMERA "{issuedToken.deviceId}"
              </div>
              <button
                type="button"
                onClick={() => setIssuedToken(null)}
                className="text-xs uppercase underline text-black hover:text-highlight cursor-pointer bg-transparent border-0 p-0"
              >
                Đã lưu, đóng lại
              </button>
            </div>
            <p className="text-xs text-black">
              Token này chỉ hiển thị <strong>MỘT LẦN DUY NHẤT</strong> (Backend
              chỉ lưu mã băm SHA-256). Hãy sao chép và nạp vào firmware
              ESP32-CAM ngay bây giờ.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <code className="flex-1 bg-white border border-black px-3 py-2 text-xs font-mono break-all select-all">
                {issuedToken.token}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-black text-white text-xs uppercase tracking-wide hover:bg-black/85 cursor-pointer shrink-0"
              >
                {tokenCopied ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {tokenCopied ? "Đã sao chép" : "Sao chép"}
              </button>
            </div>
          </div>
        )}

        {/* Create Device Form */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateDevice}
            className="border border-black p-5 bg-white space-y-4"
          >
            <div className="flex items-center justify-between border-b border-secondary-soft pb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide">
                Đăng ký thiết bị IoT mới
              </h2>
              <span className="text-[11px] text-secondary">
                CONTROLLER tự tạo cấu hình mặc định · CAMERA tự sinh api_token
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Mã thiết bị (device_id)
                </label>
                <input
                  type="text"
                  required
                  value={newDeviceId}
                  onChange={(e) => setNewDeviceId(e.target.value)}
                  placeholder="dk-02 hoặc cam-01"
                  className="w-full border border-secondary px-3 py-2 text-sm font-mono focus:outline-none focus:border-black"
                />
                <p className="text-[11px] text-secondary mt-1">
                  Trùng với username MQTT trong Mosquitto ACL.
                </p>
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Loại thiết bị
                </label>
                <select
                  value={newDeviceType}
                  onChange={(e) =>
                    setNewDeviceType(e.target.value as DeviceType)
                  }
                  className="w-full border border-secondary px-3 py-2 text-sm bg-white focus:outline-none focus:border-black"
                >
                  <option value="CONTROLLER">CONTROLLER (ESP32-DevKit)</option>
                  <option value="CAMERA">CAMERA (ESP32-CAM · P2)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  placeholder="Bộ điều khiển Khu A"
                  className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Mã khu vực (zone_code)
                </label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={newZoneCode}
                  onChange={(e) => setNewZoneCode(e.target.value)}
                  placeholder="zone-01"
                  className="w-full border border-secondary px-3 py-2 text-sm font-mono focus:outline-none focus:border-black"
                />
              </div>
            </div>

            {createError && (
              <div className="border border-highlight bg-highlight/10 px-3 py-2 text-xs text-highlight">
                {createError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 border border-secondary-soft text-xs uppercase hover:border-black cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 bg-black text-white text-xs uppercase tracking-wider font-medium hover:bg-black/85 disabled:opacity-50 cursor-pointer"
              >
                {creating ? "Đang đăng ký..." : "Đăng ký thiết bị"}
              </button>
            </div>
          </form>
        )}

        {/* Edit Device Panel */}
        {editingDevice && (
          <form
            onSubmit={handleSaveDeviceEdit}
            className="border-2 border-black p-5 bg-white space-y-4"
          >
            <div className="flex items-center justify-between border-b border-secondary-soft pb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide">
                Chỉnh sửa thiết bị{" "}
                <span className="font-mono">{editingDevice.device_id}</span> (
                {editingDevice.device_type})
              </h2>
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                className="p-1 border border-secondary-soft hover:border-black cursor-pointer"
                aria-label="Đóng chỉnh sửa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={editDeviceName}
                  onChange={(e) => setEditDeviceName(e.target.value)}
                  className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Mã khu vực (zone_code)
                </label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={editZoneCode}
                  onChange={(e) => setEditZoneCode(e.target.value)}
                  className="w-full border border-secondary px-3 py-2 text-sm font-mono focus:outline-none focus:border-black"
                />
              </div>
            </div>

            {editError && (
              <div className="border border-highlight bg-highlight/10 px-3 py-2 text-xs text-highlight">
                {editError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                className="px-4 py-2 border border-secondary-soft text-xs uppercase hover:border-black cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 bg-black text-white text-xs uppercase tracking-wider font-medium hover:bg-black/85 disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        )}

        {/* Section A: Device Registry Table */}
        <div>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
            <h2 className="text-sm font-medium uppercase tracking-wide">
              Danh sách thiết bị đã đăng ký ({totalDevices})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-secondary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm mã, tên, khu vực..."
                  className="border border-secondary pl-8 pr-3 py-1.5 text-xs bg-white text-black focus:outline-none focus:border-black w-52"
                />
              </div>

              <select
                value={typeFilter}
                onChange={(e) => {
                  setLoadingDevices(true);
                  setTypeFilter(e.target.value as DeviceType | "");
                  setPage(1);
                }}
                className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
              >
                <option value="">Tất cả loại</option>
                <option value="CONTROLLER">CONTROLLER</option>
                <option value="CAMERA">CAMERA</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setLoadingDevices(true);
                  setStatusFilter(e.target.value as DeviceStatus | "");
                  setPage(1);
                }}
                className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="ONLINE">ONLINE</option>
                <option value="OFFLINE">OFFLINE</option>
              </select>
            </div>
          </div>

          {devicesError && (
            <div className="mb-4 border border-highlight bg-highlight/10 p-3 text-xs text-highlight">
              {devicesError}
            </div>
          )}

          <div className="border border-secondary-soft overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-secondary-soft bg-secondary-soft/20 text-[11px] uppercase text-secondary">
                  <th className="py-2.5 px-4 font-medium">Mã thiết bị</th>
                  <th className="py-2.5 px-4 font-medium">Tên thiết bị</th>
                  <th className="py-2.5 px-4 font-medium">Loại</th>
                  <th className="py-2.5 px-4 font-medium">Khu vực</th>
                  <th className="py-2.5 px-4 font-medium">Trạng thái</th>
                  <th className="py-2.5 px-4 font-medium">Hoạt động cuối</th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {loadingDevices && devices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-xs uppercase text-secondary"
                    >
                      Đang tải danh sách thiết bị...
                    </td>
                  </tr>
                ) : devices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-xs uppercase text-secondary"
                    >
                      Chưa có thiết bị nào được đăng ký.
                    </td>
                  </tr>
                ) : (
                  devices.map((dev) => {
                    const isSelectedCfg = selectedConfigId === dev.device_id;
                    const isConfirming = confirmDeleteId === dev.device_id;
                    const isDeleting = deletingId === dev.device_id;

                    return (
                      <tr
                        key={dev.device_id}
                        className={`border-b border-secondary-soft text-xs ${
                          isSelectedCfg ? "bg-secondary-soft/20" : "bg-white"
                        }`}
                      >
                        <td className="py-3 px-4 font-mono font-medium">
                          {dev.device_id}
                        </td>
                        <td className="py-3 px-4">{dev.device_name}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2 py-0.5 text-[11px] uppercase border ${
                              dev.device_type === "CONTROLLER"
                                ? "border-black text-black"
                                : "border-secondary text-secondary"
                            }`}
                          >
                            {dev.device_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-secondary">
                          {dev.zone_code}
                        </td>
                        <td className="py-3 px-4">
                          <DeviceOnlineBadge status={dev.status} />
                        </td>
                        <td className="py-3 px-4 text-secondary">
                          {formatDateTime(dev.last_seen_at)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditingDevice(dev)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] uppercase border border-secondary-soft text-black hover:border-black transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Sửa
                            </button>

                            {dev.device_type === "CONTROLLER" && (
                              <button
                                type="button"
                                onClick={() =>
                                  selectControllerForConfig(dev.device_id)
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] uppercase border transition-colors cursor-pointer ${
                                  isSelectedCfg
                                    ? "border-black bg-black text-white"
                                    : "border-secondary-soft text-black hover:border-black"
                                }`}
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                Cấu hình
                              </button>
                            )}

                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() =>
                                    void handleDeleteDevice(dev.device_id)
                                  }
                                  className="px-2.5 py-1 text-[11px] uppercase border border-highlight bg-highlight text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                >
                                  {isDeleting ? "Đang xóa..." : "Xác nhận xóa"}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] uppercase border border-secondary-soft text-black hover:border-black cursor-pointer"
                                >
                                  Hủy
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteId(dev.device_id)
                                }
                                title={`Xóa thiết bị ${dev.device_id}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] uppercase border border-secondary-soft text-highlight hover:border-highlight hover:bg-highlight/10 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Xóa
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={totalDevices}
            loading={loadingDevices}
            onPageChange={(nextPage) => {
              setLoadingDevices(true);
              setPage(nextPage);
            }}
            onPageSizeChange={(nextSize) => {
              setLoadingDevices(true);
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </div>

        {/* Section B: Threshold & Pump Timer Configuration */}
        <div className="border border-secondary-soft bg-white">
          <div className="px-5 py-4 border-b border-secondary-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium uppercase tracking-wide text-black">
                Cấu hình ngưỡng cảm biến & thời gian bơm
              </h2>
              <p className="text-[11px] text-secondary mt-0.5">
                Lưu vào PostgreSQL và phát bản tin retained MQTT{" "}
                <code className="font-mono">
                  fire/{selectedConfigId ?? "{id}"}/config
                </code>{" "}
                để ESP32 lưu xuống NVS.
              </p>
            </div>

            {controllers.length > 0 && (
              <div className="flex items-center gap-2">
                <label className="text-[11px] uppercase text-secondary shrink-0">
                  Thiết bị:
                </label>
                <select
                  value={selectedConfigId ?? ""}
                  onChange={(e) => selectControllerForConfig(e.target.value)}
                  className="border border-black px-3 py-1.5 text-xs font-mono bg-white focus:outline-none"
                >
                  {controllers.map((c) => (
                    <option key={c.device_id} value={c.device_id}>
                      {c.device_id} - {c.device_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {controllers.length === 0 ? (
            <div className="p-8 text-center text-xs uppercase text-secondary">
              Chưa có thiết bị loại CONTROLLER để cấu hình ngưỡng.
            </div>
          ) : isConfigBusyLoading ? (
            <div className="p-8 text-center text-xs uppercase text-secondary">
              Đang tải cấu hình thiết bị {selectedConfigId}...
            </div>
          ) : (
            <form onSubmit={handleSaveConfig} className="p-5 space-y-5">
              {loadedConfig && loadedConfig.device_id === selectedConfigId && (
                <div className="text-[11px] text-secondary">
                  Cập nhật cấu hình gần nhất:{" "}
                  <span className="text-black">
                    {formatDateTime(loadedConfig.updated_at)}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {CONFIG_FIELDS.map((field) => {
                  const raw = configForm[field.key].trim();
                  const num = Number(raw);
                  const invalid =
                    raw === "" ||
                    !Number.isInteger(num) ||
                    num < field.min ||
                    num > field.max;

                  return (
                    <div
                      key={field.key}
                      className="border border-secondary-soft p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`cfg-${field.key}`}
                          className="text-xs font-medium uppercase tracking-tight text-black"
                        >
                          {field.label}
                        </label>
                        <span className="text-[11px] font-mono text-secondary">
                          {field.min}–{field.max} {field.unit}
                        </span>
                      </div>

                      <input
                        id={`cfg-${field.key}`}
                        type="number"
                        min={field.min}
                        max={field.max}
                        step={1}
                        required
                        value={configForm[field.key]}
                        onChange={(e) =>
                          setConfigForm((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        className={`w-full border px-3 py-2 text-sm font-mono focus:outline-none ${
                          invalid
                            ? "border-highlight text-highlight"
                            : "border-secondary focus:border-black"
                        }`}
                      />

                      <p className="text-[11px] text-secondary leading-snug">
                        {field.hint} (Mặc định: {field.defaultValue})
                      </p>
                    </div>
                  );
                })}
              </div>

              {configError && (
                <div className="border border-highlight bg-highlight/10 px-3.5 py-2.5 text-xs text-highlight">
                  {configError}
                </div>
              )}

              {configNotice && (
                <div
                  className={`border px-3.5 py-2.5 text-xs ${
                    configNotice.kind === "success"
                      ? "border-success bg-success/10 text-black"
                      : "border-warning bg-warning/20 text-black"
                  }`}
                >
                  {configNotice.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-secondary-soft">
                <button
                  type="button"
                  onClick={() => {
                    setConfigForm(defaultFormValues());
                    setConfigError(null);
                    setConfigNotice(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-secondary-soft text-xs uppercase hover:border-black transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Điền giá trị mặc định
                </button>

                <button
                  type="submit"
                  disabled={configSaving || !isConfigReady}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-black text-white text-xs uppercase tracking-wider font-medium hover:bg-black/85 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {configSaving
                    ? "Đang lưu & đẩy MQTT..."
                    : "Lưu & đồng bộ xuống ESP32"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
