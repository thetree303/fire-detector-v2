import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import {
  extractApiError,
  fireApi,
  type CommandItem,
  type CommandStatus,
  type CommandType,
} from "../api/fireApi";
import PageContainer from "../components/PageContainer";
import PaginationBar from "../components/PaginationBar";
import {
  CommandStatusBadge,
  CommandTypeBadge,
} from "../components/StatusBadge";
import { useStatus } from "../context/StatusContext";

const REJECT_REASON_LABELS: Record<string, string> = {
  GAS_HAZARD: "Khóa bơm do rò rỉ gas (GAS_HAZARD)",
  PUMP_LIMIT: "Quá giới hạn bơm (PUMP_LIMIT)",
  NOT_IN_ALARM: "Không ở trạng thái báo động (NOT_IN_ALARM)",
  INVALID: "Tham số không hợp lệ (INVALID)",
  BROKER_UNAVAILABLE: "Mất kết nối MQTT Broker (BROKER_UNAVAILABLE)",
};

function formatRejectReason(reason: string | null): string {
  if (!reason) return "-";
  return REJECT_REASON_LABELS[reason] ?? reason;
}

function formatAckInfo(issuedAt: string, ackedAt: string | null): string {
  if (!ackedAt) return "-";
  const ackMs = new Date(ackedAt).getTime();
  const issuedMs = new Date(issuedAt).getTime();
  const timeText = new Date(ackedAt).toLocaleString("vi-VN");
  if (
    !Number.isFinite(ackMs) ||
    !Number.isFinite(issuedMs) ||
    ackMs < issuedMs
  ) {
    return timeText;
  }
  const diffMs = ackMs - issuedMs;
  const latency =
    diffMs < 1000 ? `+${diffMs} ms` : `+${(diffMs / 1000).toFixed(1)}s`;
  return `${timeText} (${latency})`;
}

export default function CommandsPage() {
  const { status } = useStatus();
  const controllers = (status?.devices ?? []).filter(
    (d) => d.device_type === "CONTROLLER",
  );

  const [items, setItems] = useState<CommandItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [deviceFilter, setDeviceFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<CommandType | "">("");
  const [statusFilter, setStatusFilter] = useState<CommandStatus | "">("");
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fireApi
      .listCommands({
        device_id: deviceFilter || undefined,
        command_type: typeFilter || undefined,
        status: statusFilter || undefined,
        page,
        page_size: pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = extractApiError(
          err,
          "Không thể tải lịch sử lệnh điều khiển.",
        );
        setError(parsed.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [deviceFilter, typeFilter, statusFilter, page, pageSize, reloadTick]);

  return (
    <PageContainer
      title="LỊCH SỬ LỆNH ĐIỀU KHIỂN"
      subtitle={`Nhật ký thao tác bơm / tắt còi từ xa (${total} lệnh được ghi nhận)`}
      actions={
        <>
          <select
            value={deviceFilter}
            onChange={(e) => {
              setLoading(true);
              setDeviceFilter(e.target.value);
              setPage(1);
            }}
            className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
          >
            <option value="">Tất cả thiết bị</option>
            {controllers.map((d) => (
              <option key={d.device_id} value={d.device_id}>
                {d.device_id} - {d.device_name}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setLoading(true);
              setTypeFilter(e.target.value as CommandType | "");
              setPage(1);
            }}
            className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
          >
            <option value="">Tất cả lệnh</option>
            <option value="PUMP_ON">Bật bơm (PUMP_ON)</option>
            <option value="PUMP_OFF">Tắt bơm (PUMP_OFF)</option>
            <option value="SILENCE_ALARM">Tắt còi (SILENCE_ALARM)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setLoading(true);
              setStatusFilter(e.target.value as CommandStatus | "");
              setPage(1);
            }}
            className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="EXECUTED">Thực thi (EXECUTED)</option>
            <option value="REJECTED">Từ chối (REJECTED)</option>
            <option value="TIMEOUT">Hết hạn (TIMEOUT)</option>
            <option value="PENDING">Đang chờ (PENDING)</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-black text-xs uppercase hover:bg-black hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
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

      <div className="border border-secondary-soft overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-secondary-soft bg-secondary-soft/20 text-[11px] uppercase tracking-wider text-secondary">
              <th className="py-3 px-4 font-medium">ID</th>
              <th className="py-3 px-4 font-medium">Thiết bị</th>
              <th className="py-3 px-4 font-medium">Lệnh</th>
              <th className="py-3 px-4 font-medium">Người gửi</th>
              <th className="py-3 px-4 font-medium">Trạng thái</th>
              <th className="py-3 px-4 font-medium">Lý do từ chối</th>
              <th className="py-3 px-4 font-medium">Thời điểm gửi</th>
              <th className="py-3 px-4 font-medium">Phản hồi (ACK)</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-10 text-center text-xs uppercase text-secondary"
                >
                  Đang tải lịch sử lệnh điều khiển...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-10 text-center text-xs uppercase text-secondary"
                >
                  Chưa có lệnh điều khiển nào phù hợp bộ lọc.
                </td>
              </tr>
            ) : (
              items.map((cmd) => (
                <tr
                  key={cmd.command_id}
                  className="border-b border-secondary-soft text-xs bg-white hover:bg-secondary-soft/20 transition-colors"
                >
                  <td className="py-3 px-4 font-mono font-semibold">
                    #{cmd.command_id}
                  </td>
                  <td className="py-3 px-4 font-mono uppercase">
                    {cmd.device_id}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex flex-col items-center">
                      <CommandTypeBadge type={cmd.command_type} />
                      {cmd.duration_sec ? (
                        <span className="font-semibold text-secondary text-[11px] px-1.5 py-0.5 tracking-wide">
                          {cmd.duration_sec}s
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    {cmd.issued_by_full_name || cmd.issued_by_username ? (
                      <div>
                        <div className="font-medium text-black">
                          {cmd.issued_by_full_name ?? cmd.issued_by_username}
                        </div>
                        {cmd.issued_by_username && (
                          <div className="text-[11px] font-mono text-secondary">
                            @{cmd.issued_by_username}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-secondary">Hệ thống / Đã xóa</span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <CommandStatusBadge status={cmd.status} />
                  </td>
                  <td className="py-3 px-4 text-highlight">
                    {formatRejectReason(cmd.reject_reason)}
                  </td>
                  <td className="py-3 px-4 text-secondary whitespace-nowrap">
                    {new Date(cmd.issued_at).toLocaleString("vi-VN")}
                  </td>
                  <td className="py-3 px-4 text-secondary whitespace-nowrap">
                    {formatAckInfo(cmd.issued_at, cmd.acked_at)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar
        page={page}
        pageSize={pageSize}
        total={total}
        loading={loading}
        onPageChange={(nextPage) => {
          setLoading(true);
          setPage(nextPage);
        }}
        onPageSizeChange={(nextSize) => {
          setLoading(true);
          setPageSize(nextSize);
          setPage(1);
        }}
      />
    </PageContainer>
  );
}
