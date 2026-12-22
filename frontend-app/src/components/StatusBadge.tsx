import type {
  CommandStatus,
  CommandType,
  DeviceStatus,
  IncidentSeverity,
  IncidentStatus,
  IncidentTriggerSource,
  IncidentType,
  SystemState,
} from "../api/fireApi";

export function SystemStateBadge({ state }: { state: SystemState }) {
  const styles: Record<SystemState, string> = {
    NORMAL: "border-success text-success bg-success/10",
    WARNING: "border-warning text-black bg-warning/20",
    ALARM_GAS: "border-warning text-black bg-warning font-semibold",
    ALARM_FIRE:
      "border-highlight text-white bg-highlight font-semibold animate-pulse",
  };

  const labels: Record<SystemState, string> = {
    NORMAL: "AN TOÀN",
    WARNING: "CẢNH BÁO SỚM",
    ALARM_GAS: "RÒ RỈ GAS",
    ALARM_FIRE: "BÁO CHÁY",
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 text-xs uppercase tracking-wide border ${styles[state]}`}
    >
      {labels[state]}
    </span>
  );
}

export function DeviceOnlineBadge({ status }: { status: DeviceStatus }) {
  const isOnline = status === "ONLINE";
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs uppercase tracking-wide border ${
        isOnline
          ? "border-success text-success bg-success/10"
          : "border-secondary text-secondary bg-secondary-soft/40"
      }`}
    >
      <span
        className={`w-2 h-2 rounded-full ${isOnline ? "bg-success" : "bg-secondary"}`}
      />
      {isOnline ? "ONLINE" : "OFFLINE"}
    </span>
  );
}

export function IncidentTypeBadge({ type }: { type: IncidentType }) {
  return type === "FIRE" ? (
    <span className="inline-flex items-center px-2 py-0.5 text-xs uppercase tracking-wide border border-highlight text-highlight bg-highlight/10 font-medium">
      CHÁY
    </span>
  ) : (
    <span className="inline-flex items-center px-2 py-0.5 text-xs uppercase tracking-wide border border-warning text-black bg-warning/25 font-medium">
      RÒ GAS
    </span>
  );
}

export function IncidentStatusBadge({
  status,
  severity,
}: {
  status: IncidentStatus;
  severity?: IncidentSeverity;
}) {
  if (status === "OPEN") {
    const isAlarm = severity === "ALARM";
    return (
      <span
        className={`inline-flex items-center px-2 py-0.5 text-xs uppercase tracking-wide border ${
          isAlarm
            ? "border-highlight bg-highlight text-white font-semibold"
            : "border-warning bg-warning/30 text-black font-medium"
        }`}
      >
        ĐANG MỞ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-xs uppercase tracking-wide border border-secondary text-secondary">
      ĐÃ ĐÓNG
    </span>
  );
}

export function CommandTypeBadge({ type }: { type: CommandType }) {
  const labels: Record<CommandType, string> = {
    PUMP_ON: "BẬT BƠM",
    PUMP_OFF: "TẮT BƠM",
    SILENCE_ALARM: "TẮT CÒI",
  };

  return (
    <span className="inline-flex items-center px-2 py-0.5 text-[11px] uppercase tracking-wide border border-black text-black font-medium">
      {labels[type]}
    </span>
  );
}

export function CommandStatusBadge({ status }: { status: CommandStatus }) {
  const styles: Record<CommandStatus, string> = {
    EXECUTED: "border-success text-success bg-success/10",
    REJECTED: "border-highlight text-highlight bg-highlight/10 font-medium",
    TIMEOUT: "border-warning text-black bg-warning/25 font-medium",
    PENDING: "border-secondary text-secondary bg-secondary-soft/40",
  };

  const labels: Record<CommandStatus, string> = {
    EXECUTED: "ĐÃ THỰC THI",
    REJECTED: "ĐÃ TỪ CHỐI",
    TIMEOUT: "HẾT HẠN",
    PENDING: "ĐANG CHỜ",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] uppercase tracking-wide border ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

export function TriggerSourceBadge({
  source,
}: {
  source?: IncidentTriggerSource;
}) {
  if (source === "MANUAL_BUTTON") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[11px] uppercase tracking-wide border border-black bg-black text-white font-medium">
        THỦ CÔNG
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-[11px] uppercase tracking-wide border border-secondary text-secondary">
      TỰ ĐỘNG
    </span>
  );
}
