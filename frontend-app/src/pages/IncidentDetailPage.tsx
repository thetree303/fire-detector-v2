import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { fireApi, type IncidentDetailResponse } from "../api/fireApi";
import PageContainer from "../components/PageContainer";
import {
  CommandStatusBadge,
  CommandTypeBadge,
  IncidentStatusBadge,
  IncidentTypeBadge,
  TriggerSourceBadge,
} from "../components/StatusBadge";

export default function IncidentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<IncidentDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    fireApi
      .getIncidentDetail(id)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError(`Không tìm thấy sự cố #${id}.`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <PageContainer
      title={`CHI TIẾT SỰ CỐ #${id ?? ""}`}
      subtitle={
        detail
          ? `Thiết bị ${detail.incident.device_id} · Mức độ ${detail.incident.severity}`
          : "Thông tin sự cố và lịch sử thao tác"
      }
      actions={
        <Link
          to="/incidents"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-black text-xs uppercase hover:bg-black hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Quay lại danh sách
        </Link>
      }
    >
      {loading ? (
        <div className="border border-secondary-soft p-12 text-center text-xs uppercase text-secondary">
          Đang tải chi tiết sự cố...
        </div>
      ) : error || !detail ? (
        <div className="border border-highlight bg-highlight/10 p-4 text-xs text-highlight">
          {error ?? "Không có dữ liệu."}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Summary Grid */}
          <div className="border-t border-l border-secondary-soft grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <div className="p-4 grid-border">
              <div className="text-[11px] uppercase text-secondary">
                Loại & Trạng thái
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <IncidentTypeBadge type={detail.incident.incident_type} />
                <IncidentStatusBadge
                  status={detail.incident.status}
                  severity={detail.incident.severity}
                />
                <TriggerSourceBadge source={detail.incident.trigger_source} />
              </div>
            </div>

            <div className="p-4 grid-border">
              <div className="text-[11px] uppercase text-secondary">
                Đỉnh cảm biến (Lửa / Gas)
              </div>
              <div className="mt-2 text-lg font-medium font-mono">
                <span className="text-highlight">
                  {detail.incident.peak_flame}
                </span>{" "}
                / <span>{detail.incident.peak_gas}</span>
              </div>
            </div>

            <div className="p-4 grid-border">
              <div className="text-[11px] uppercase text-secondary">
                Kích hoạt bơm nước
              </div>
              <div className="mt-2 text-lg font-medium uppercase">
                {detail.incident.pump_activated ? (
                  <span className="text-highlight">ĐÃ KÍCH HOẠT</span>
                ) : (
                  <span className="text-secondary">KHÔNG KÍCH HOẠT</span>
                )}
              </div>
            </div>

            <div className="p-4 grid-border">
              <div className="text-[11px] uppercase text-secondary">
                Thời gian
              </div>
              <div className="mt-1.5 text-xs">
                <div>
                  Bắt đầu:{" "}
                  {new Date(detail.incident.started_at).toLocaleString("vi-VN")}
                </div>
                <div className="text-secondary mt-0.5">
                  Kết thúc:{" "}
                  {detail.incident.closed_at
                    ? new Date(detail.incident.closed_at).toLocaleString(
                        "vi-VN",
                      )
                    : "Đang diễn ra"}
                </div>
              </div>
            </div>
          </div>

          {/* Commands History During Incident */}
          <div>
            <h2 className="text-sm font-medium uppercase tracking-wide mb-3">
              Lịch sử lệnh điều khiển trong sự cố ({detail.commands.length})
            </h2>
            <div className="border border-secondary-soft overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-secondary-soft bg-secondary-soft/20 text-[11px] uppercase text-secondary">
                    <th className="py-2.5 px-4 font-medium">ID</th>
                    <th className="py-2.5 px-4 font-medium">Lệnh</th>
                    <th className="py-2.5 px-4 font-medium">Thời lượng</th>
                    <th className="py-2.5 px-4 font-medium">Người gửi</th>
                    <th className="py-2.5 px-4 font-medium">Kết quả</th>
                    <th className="py-2.5 px-4 font-medium">Lý do từ chối</th>
                    <th className="py-2.5 px-4 font-medium">Thời điểm gửi</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.commands.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-8 text-center text-xs uppercase text-secondary"
                      >
                        Không có lệnh điều khiển thủ công nào trong sự cố này.
                      </td>
                    </tr>
                  ) : (
                    detail.commands.map((cmd) => (
                      <tr
                        key={cmd.command_id}
                        className="border-b border-secondary-soft text-xs"
                      >
                        <td className="py-2.5 px-4 font-mono font-medium">
                          #{cmd.command_id}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <CommandTypeBadge type={cmd.command_type} />
                        </td>
                        <td className="py-2.5 px-4 font-mono">
                          {cmd.duration_sec ? `${cmd.duration_sec}s` : "-"}
                        </td>
                        <td className="py-2.5 px-4">
                          {cmd.issued_by_full_name || cmd.issued_by_username ? (
                            <span>
                              {cmd.issued_by_full_name ?? cmd.issued_by_username}
                              {cmd.issued_by_username ? (
                                <span className="ml-1 text-[11px] font-mono text-secondary">
                                  @{cmd.issued_by_username}
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-secondary">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <CommandStatusBadge status={cmd.status} />
                        </td>
                        <td className="py-2.5 px-4 text-highlight">
                          {cmd.reject_reason ?? "-"}
                        </td>
                        <td className="py-2.5 px-4 text-secondary whitespace-nowrap">
                          {new Date(cmd.issued_at).toLocaleString("vi-VN")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
