import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  fireApi,
  type IncidentItem,
  type IncidentStatus,
  type IncidentType,
} from '../api/fireApi';
import PageContainer from '../components/PageContainer';
import { IncidentStatusBadge, IncidentTypeBadge } from '../components/StatusBadge';

export default function IncidentsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<IncidentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<IncidentType | ''>('');
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pageSize = 15;

  useEffect(() => {
    let cancelled = false;
    fireApi
      .getIncidents({
        status: statusFilter || undefined,
        incident_type: typeFilter || undefined,
        page,
        page_size: pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('Không thể tải danh sách sự cố.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [statusFilter, typeFilter, page, reloadTick]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <PageContainer
      title="LỊCH SỬ SỰ CỐ"
      subtitle={`Tổng cộng ${total} sự cố được ghi nhận`}
      actions={
        <>
          <select
            value={statusFilter}
            onChange={(e) => {
              setLoading(true);
              setStatusFilter(e.target.value as IncidentStatus | '');
              setPage(1);
            }}
            className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="OPEN">Đang mở (OPEN)</option>
            <option value="CLOSED">Đã đóng (CLOSED)</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setLoading(true);
              setTypeFilter(e.target.value as IncidentType | '');
              setPage(1);
            }}
            className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
          >
            <option value="">Tất cả loại</option>
            <option value="FIRE">Cháy (FIRE)</option>
            <option value="GAS_LEAK">Rò gas (GAS_LEAK)</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadTick((t) => t + 1);
            }}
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

      <div className="border border-secondary-soft overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-secondary-soft bg-secondary-soft/20 text-[11px] uppercase tracking-wider text-secondary">
              <th className="py-3 px-4 font-medium">ID</th>
              <th className="py-3 px-4 font-medium">Thiết bị</th>
              <th className="py-3 px-4 font-medium">Loại</th>
              <th className="py-3 px-4 font-medium">Trạng thái</th>
              <th className="py-3 px-4 font-medium">Đỉnh (Lửa / Khói / Gas)</th>
              <th className="py-3 px-4 font-medium">Bơm</th>
              <th className="py-3 px-4 font-medium">Bắt đầu</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs uppercase text-secondary">
                  Đang tải danh sách sự cố...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs uppercase text-secondary">
                  Chưa có sự cố nào phù hợp bộ lọc.
                </td>
              </tr>
            ) : (
              items.map((inc) => (
                <tr
                  key={inc.incident_id}
                  onClick={() => navigate(`/incidents/${inc.incident_id}`)}
                  className="border-b border-secondary-soft hover:bg-secondary-soft/25 cursor-pointer text-xs transition-colors"
                >
                  <td className="py-3 px-4 font-semibold">#{inc.incident_id}</td>
                  <td className="py-3 px-4 uppercase">{inc.device_id}</td>
                  <td className="py-3 px-4">
                    <IncidentTypeBadge type={inc.incident_type} />
                  </td>
                  <td className="py-3 px-4">
                    <IncidentStatusBadge status={inc.status} severity={inc.severity} />
                  </td>
                  <td className="py-3 px-4 font-mono">
                    {inc.peak_flame} / {inc.peak_smoke} / {inc.peak_gas}
                  </td>
                  <td className="py-3 px-4 uppercase">
                    {inc.pump_activated ? (
                      <span className="text-highlight font-medium">ĐÃ BẬT</span>
                    ) : (
                      <span className="text-secondary">KHÔNG</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-secondary">
                    {new Date(inc.started_at).toLocaleString('vi-VN')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs uppercase text-secondary">
          <span>
            Trang {page} / {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setLoading(true);
                setPage((p) => Math.max(1, p - 1));
              }}
              className="p-1.5 border border-secondary-soft hover:border-black disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 text-black" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => {
                setLoading(true);
                setPage((p) => Math.min(totalPages, p + 1));
              }}
              className="p-1.5 border border-secondary-soft hover:border-black disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 text-black" />
            </button>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
