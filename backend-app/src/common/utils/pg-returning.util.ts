/**
 * TypeORM với PostgreSQL trả về tuple `[rows[], affectedCount]` cho các câu lệnh
 * `UPDATE ... RETURNING` và `DELETE ... RETURNING`.
 * Hàm này trích xuất chính xác mảng `rows[]` trả về.
 */
export function extractReturningRows<T>(raw: unknown): T[] {
  if (!Array.isArray(raw)) return [];
  if (Array.isArray(raw[0])) return raw[0] as T[];
  return raw as T[];
}
