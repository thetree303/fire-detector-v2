import {
  CheckCircle2,
  Clock,
  Droplets,
  Loader2,
  OctagonX,
  PowerOff,
  ShieldAlert,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  extractApiError,
  fireApi,
  type CommandItem,
  type CommandType,
  type DeviceStatusItem,
} from "../api/fireApi";

const DURATION_PRESETS = [10, 15, 30, 60] as const;
const POLL_INTERVAL_MS = 600;
const MAX_POLL_ATTEMPTS = 25; // ~15s (vượt mốc timeout 10s + sweep 2s của Backend)

interface RemoteControlPanelProps {
  device: DeviceStatusItem;
  onCommandFinalized: () => Promise<void>;
}

function commandLabel(type: CommandType, durationSec: number | null): string {
  if (type === "PUMP_ON") {
    return durationSec ? `BẬT BƠM (${durationSec}s)` : "BẬT BƠM";
  }
  if (type === "PUMP_OFF") return "TẮT BƠM";
  return "TẮT CÒI BÁO ĐỘNG";
}

function rejectReasonMessage(reason: string | null): string {
  switch (reason) {
    case "GAS_HAZARD":
      return "GAS_HAZARD - Khóa cứng máy bơm khi đang có rò rỉ khí gas.";
    case "PUMP_LIMIT":
      return "PUMP_LIMIT - Máy bơm đã đạt giới hạn thời gian chạy liên tục tối đa.";
    case "NOT_IN_ALARM":
      return "NOT_IN_ALARM - Thiết bị hiện không ở trạng thái báo động.";
    case "INVALID":
      return "INVALID - Tham số lệnh không hợp lệ.";
    default:
      return reason || "Thiết bị từ chối thực thi lệnh.";
  }
}

function apiErrorToVietnamese(code: string | null, fallback: string): string {
  switch (code) {
    case "DEVICE_OFFLINE":
      return "Thiết bị đang OFFLINE, không thể gửi lệnh điều khiển.";
    case "COMMAND_IN_PROGRESS":
      return "Thiết bị đang chờ xử lý một lệnh khác, vui lòng đợi hoàn tất.";
    case "BROKER_UNAVAILABLE":
      return "MQTT Broker hiện không khả dụng, không thể gửi lệnh xuống thiết bị.";
    case "UNSUPPORTED_DEVICE":
      return "Loại thiết bị này không hỗ trợ điều khiển từ xa.";
    default:
      return fallback;
  }
}

export default function RemoteControlPanel({
  device,
  onCommandFinalized,
}: RemoteControlPanelProps) {
  const [durationInput, setDurationInput] = useState("15");
  const [submitting, setSubmitting] = useState(false);
  const [activeCommand, setActiveCommand] = useState<CommandItem | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pollWarning, setPollWarning] = useState<string | null>(null);

  const onFinalizedRef = useRef(onCommandFinalized);
  useEffect(() => {
    onFinalizedRef.current = onCommandFinalized;
  }, [onCommandFinalized]);

  const activeCommandId = activeCommand?.command_id ?? null;
  const isCommandPending = activeCommand?.status === "PENDING";

  useEffect(() => {
    if (!activeCommandId || !isCommandPending) return;

    let cancelled = false;
    let timerId: number | null = null;
    let attempts = 0;

    const pollCommand = async () => {
      attempts += 1;
      try {
        const latest = await fireApi.getCommand(activeCommandId);
        if (cancelled) return;

        if (latest.status !== "PENDING") {
          setActiveCommand(latest);
          setPollWarning(null);
          const label = commandLabel(latest.command_type, latest.duration_sec);
          if (latest.status === "EXECUTED") {
            toast.success(`ESP32 đã xác nhận thực thi: ${label}`);
          } else if (latest.status === "REJECTED") {
            toast.error(
              `ESP32 từ chối (${latest.reject_reason ?? "REJECTED"})`,
            );
          } else {
            toast.error(`Hết thời gian chờ phản hồi từ ESP32 (TIMEOUT)`);
          }
          void onFinalizedRef.current();
          return;
        }
      } catch {
        // Giữ nguyên vòng poll nếu gặp lỗi mạng tạm thời trong cửa sổ 10s
      }

      if (cancelled) return;
      if (attempts >= MAX_POLL_ATTEMPTS) {
        setPollWarning(
          "Không nhận được trạng thái cuối cùng từ máy chủ. Vui lòng làm mới trạng thái thiết bị.",
        );
        setActiveCommand((prev) =>
          prev &&
          prev.command_id === activeCommandId &&
          prev.status === "PENDING"
            ? { ...prev, status: "TIMEOUT" }
            : prev,
        );
        void onFinalizedRef.current();
        return;
      }

      timerId = window.setTimeout(() => void pollCommand(), POLL_INTERVAL_MS);
    };

    timerId = window.setTimeout(() => void pollCommand(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [activeCommandId, isCommandPending]);

  const isOnline = device.status === "ONLINE";
  const reading = device.latest_reading;
  const systemState = reading?.system_state ?? null;
  const isGasAlarm = systemState === "ALARM_GAS";
  const isPumpLimit = reading?.pump_limit === true;
  const isInAlarm = systemState === "ALARM_FIRE" || systemState === "ALARM_GAS";
  const isBusy = submitting || isCommandPending;

  const pumpOnDisabled = !isOnline || isGasAlarm || isPumpLimit || isBusy;
  const pumpOffDisabled = !isOnline || isBusy;
  const silenceDisabled = !isOnline || !isInAlarm || isBusy;

  const parsedDuration = Number(durationInput);
  const isDurationValid =
    durationInput.trim() !== "" &&
    Number.isInteger(parsedDuration) &&
    parsedDuration >= 1 &&
    parsedDuration <= 60;

  const sendCommand = async (commandType: CommandType) => {
    setSubmitError(null);
    setPollWarning(null);

    let durationSec: number | undefined;
    if (commandType === "PUMP_ON") {
      if (!isDurationValid) {
        setSubmitError("Thời lượng bơm phải là số nguyên từ 1 đến 60 giây.");
        return;
      }
      durationSec = parsedDuration;
    }

    setSubmitting(true);
    try {
      const res = await fireApi.issueCommand(device.device_id, {
        command_type: commandType,
        ...(durationSec !== undefined ? { duration_sec: durationSec } : {}),
      });

      // Tuyệt đối KHÔNG thay đổi badge phần cứng pump_on/alarm_on tại đây (No Optimistic UI)
      setActiveCommand({
        command_id: res.command_id,
        device_id: res.device_id,
        issued_by_user_id: null,
        command_type: res.command_type,
        duration_sec: res.duration_sec,
        status: res.status,
        reject_reason: null,
        issued_at: res.issued_at,
        acked_at: null,
      });
    } catch (err) {
      const parsed = extractApiError(err, "Không thể gửi lệnh điều khiển.");
      const msg = apiErrorToVietnamese(parsed.code, parsed.message);
      setSubmitError(msg);
      toast.error(msg);
      if (parsed.code === "DEVICE_OFFLINE") {
        void onFinalizedRef.current();
      }
    } finally {
      setSubmitting(false);
    }
  };

  let pumpOnGuardHint: string | null = null;
  if (!isOnline) {
    pumpOnGuardHint = "Thiết bị đang OFFLINE";
  } else if (isGasAlarm) {
    pumpOnGuardHint =
      "Đang ở trạng thái RÒ RỈ GAS - khóa bắt buộc nút bật máy bơm.";
  } else if (isPumpLimit) {
    pumpOnGuardHint =
      "Máy bơm đã chạm ngưỡng chạy liên tục tối đa - không thể bật thêm.";
  }

  return (
    <div className="border border-secondary-soft bg-white">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-secondary-soft flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-black">
            Điều khiển từ xa (Xác nhận 2 chiều qua ESP32)
          </h2>
          <p className="text-[11px] text-secondary mt-0.5">
            Trạng thái phần cứng phía trên chỉ cập nhật khi ESP32 gửi telemetry
            xác nhận.
          </p>
        </div>
        {!isOnline && (
          <span className="px-2 py-0.5 text-[11px] uppercase border border-secondary text-secondary">
            THIẾT BỊ OFFLINE
          </span>
        )}
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-secondary-soft">
        {/* PUMP_ON */}
        <div className="p-5 lg:col-span-6 lg:border-r border-b lg:border-b-0 border-secondary-soft space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs uppercase tracking-wide text-secondary">
              Bật máy bơm hẹn giờ (1–60 giây)
            </span>
            <div className="flex items-center gap-1">
              {DURATION_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={pumpOnDisabled}
                  onClick={() => setDurationInput(String(sec))}
                  className={`px-2 py-0.5 text-[11px] border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    durationInput === String(sec)
                      ? "border-black bg-black text-white"
                      : "border-secondary-soft text-black hover:border-black"
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-stretch gap-2">
            <div className="relative w-28 shrink-0">
              <input
                type="number"
                min={1}
                max={60}
                step={1}
                value={durationInput}
                disabled={pumpOnDisabled}
                onChange={(e) => setDurationInput(e.target.value)}
                aria-label="Thời lượng bật bơm (giây)"
                className="w-full h-full border border-secondary px-3 py-2 pr-8 text-sm font-mono bg-white text-black focus:outline-none focus:border-black disabled:bg-secondary-soft/30 disabled:text-secondary"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] uppercase text-secondary pointer-events-none">
                giây
              </span>
            </div>

            <button
              type="button"
              disabled={pumpOnDisabled || !isDurationValid}
              onClick={() => void sendCommand("PUMP_ON")}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-black text-white text-xs uppercase tracking-wider font-medium hover:bg-black/85 disabled:bg-secondary-soft disabled:text-secondary disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Droplets className="w-4 h-4" />
              Bật bơm ({isDurationValid ? `${parsedDuration}s` : "-"})
            </button>
          </div>

          {!isDurationValid && (
            <p className="text-[11px] text-highlight">
              Nhập số nguyên trong khoảng 1 đến 60 giây.
            </p>
          )}
          {pumpOnGuardHint && (
            <p className="text-[11px] text-highlight flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              {pumpOnGuardHint}
            </p>
          )}
        </div>

        {/* PUMP_OFF & SILENCE_ALARM */}
        <div className="p-5 lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3 content-center">
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={pumpOffDisabled}
              onClick={() => void sendCommand("PUMP_OFF")}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 border border-black bg-white text-black text-xs uppercase tracking-wider font-medium hover:bg-black hover:text-white disabled:border-secondary-soft disabled:text-secondary disabled:hover:bg-white disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <PowerOff className="w-4 h-4" />
              Tắt máy bơm
            </button>
            <p className="text-[11px] text-secondary">
              Ngắt relay bơm nước ngay lập tức (khi thiết bị ONLINE).
            </p>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              disabled={silenceDisabled}
              onClick={() => void sendCommand("SILENCE_ALARM")}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 border border-warning bg-warning/20 text-black text-xs uppercase tracking-wider font-medium hover:bg-warning disabled:border-secondary-soft disabled:bg-white disabled:text-secondary disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <VolumeX className="w-4 h-4" />
              Tắt còi báo động
            </button>
            <p className="text-[11px] text-secondary">
              {isInAlarm
                ? "Chỉ tắt còi Buzzer, giữ nguyên máy bơm và đèn LED."
                : "Chỉ kích hoạt khi thiết bị đang ở trạng thái ALARM_FIRE hoặc ALARM_GAS."}
            </p>
          </div>
        </div>
      </div>

      {/* Separate Command Status Feedback Panel */}
      <div className="px-5 py-3.5 bg-secondary-soft/15">
        <div className="text-[11px] uppercase tracking-wider text-secondary mb-1.5">
          Phản hồi lệnh điều khiển gần nhất
        </div>

        {submitError && (
          <div className="mb-2 border border-highlight bg-highlight/10 px-3 py-2 text-xs text-highlight">
            {submitError}
          </div>
        )}

        {!activeCommand ? (
          <div className="text-xs text-secondary">
            Chưa có lệnh điều khiển nào được gửi trong phiên này.
          </div>
        ) : activeCommand.status === "PENDING" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border border-black bg-white px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-black">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              Đang chờ ESP32 xác nhận... (Lệnh #{
                activeCommand.command_id
              } ·{" "}
              {commandLabel(
                activeCommand.command_type,
                activeCommand.duration_sec,
              )}
              )
            </span>
            <span className="text-[11px] uppercase text-secondary">
              PENDING (Tối đa 10s)
            </span>
          </div>
        ) : activeCommand.status === "EXECUTED" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border border-success bg-success/10 px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-black">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
              Lệnh #{activeCommand.command_id} (
              {commandLabel(
                activeCommand.command_type,
                activeCommand.duration_sec,
              )}
              ) - ĐÃ THỰC THI (EXECUTED)
            </span>
            {activeCommand.acked_at && (
              <span className="text-[11px] text-secondary">
                Xác nhận lúc{" "}
                {new Date(activeCommand.acked_at).toLocaleTimeString("vi-VN")}
              </span>
            )}
          </div>
        ) : activeCommand.status === "REJECTED" ? (
          <div className="border border-highlight bg-highlight/10 px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-highlight">
              <span className="inline-flex items-center gap-2">
                <OctagonX className="w-4 h-4 shrink-0" />
                Lệnh #{activeCommand.command_id} (
                {commandLabel(
                  activeCommand.command_type,
                  activeCommand.duration_sec,
                )}
                ) - BỊ TỪ CHỐI (REJECTED)
              </span>
              {activeCommand.acked_at && (
                <span className="text-[11px]">
                  {new Date(activeCommand.acked_at).toLocaleTimeString("vi-VN")}
                </span>
              )}
            </div>
            <div className="text-black">
              Lý do: {rejectReasonMessage(activeCommand.reject_reason)}
            </div>
          </div>
        ) : (
          <div className="border border-highlight bg-highlight/10 px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex items-center gap-2 font-medium text-highlight">
              <Clock className="w-4 h-4 shrink-0" />
              Lệnh #{activeCommand.command_id} (
              {commandLabel(
                activeCommand.command_type,
                activeCommand.duration_sec,
              )}
              ) - HẾT THỜI GIAN CHỜ (TIMEOUT)
            </div>
            <div className="text-black">
              {pollWarning ??
                "ESP32 không gửi phản hồi cmd/ack trong 10 giây. Trạng thái phần cứng không bị thay đổi giả định."}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
