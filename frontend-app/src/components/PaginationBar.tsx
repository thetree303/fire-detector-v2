import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  pageSizeOptions?: readonly number[];
  loading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 15, 30] as const;

export default function PaginationBar({
  page,
  pageSize,
  total,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  loading = false,
  onPageChange,
  onPageSizeChange,
}: PaginationBarProps) {
  if (total === 0) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, total);

  const btnClass =
    'p-1.5 border border-secondary-soft hover:border-black disabled:opacity-35 disabled:hover:border-secondary-soft disabled:cursor-not-allowed transition-colors cursor-pointer bg-white';

  return (
    <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs uppercase text-secondary">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Đang xem <span className="text-black font-medium">{start}–{end}</span> /{' '}
          <span className="text-black font-medium">{total}</span>
        </span>
        <label className="inline-flex items-center gap-1.5">
          <span>Số dòng:</span>
          <select
            value={pageSize}
            disabled={loading}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="border border-secondary-soft px-2 py-1 text-xs bg-white text-black focus:outline-none focus:border-black cursor-pointer disabled:opacity-50"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <span className="mr-1">
          Trang <span className="text-black font-medium">{safePage}</span> / {totalPages}
        </span>
        <button
          type="button"
          aria-label="Trang đầu"
          title="Trang đầu"
          disabled={loading || safePage <= 1}
          onClick={() => onPageChange(1)}
          className={btnClass}
        >
          <ChevronsLeft className="w-4 h-4 text-black" />
        </button>
        <button
          type="button"
          aria-label="Trang trước"
          title="Trang trước"
          disabled={loading || safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          className={btnClass}
        >
          <ChevronLeft className="w-4 h-4 text-black" />
        </button>
        <button
          type="button"
          aria-label="Trang sau"
          title="Trang sau"
          disabled={loading || safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          className={btnClass}
        >
          <ChevronRight className="w-4 h-4 text-black" />
        </button>
        <button
          type="button"
          aria-label="Trang cuối"
          title="Trang cuối"
          disabled={loading || safePage >= totalPages}
          onClick={() => onPageChange(totalPages)}
          className={btnClass}
        >
          <ChevronsRight className="w-4 h-4 text-black" />
        </button>
      </div>
    </div>
  );
}
