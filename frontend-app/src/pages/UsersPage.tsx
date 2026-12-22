import {
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Unlock,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import {
  extractApiError,
  fireApi,
  type AdminUserItem,
  type UpdateUserRequest,
  type UserRole,
} from "../api/fireApi";
import PageContainer from "../components/PageContainer";
import PaginationBar from "../components/PaginationBar";
import { useAuth } from "../context/AuthContext";

const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,50}$/;

function userErrorToVietnamese(code: string | null, fallback: string): string {
  switch (code) {
    case "USERNAME_EXISTS":
      return "Tên đăng nhập này đã tồn tại trong hệ thống.";
    case "LAST_ADMIN_PROTECTED":
      return "Không thể hạ quyền hoặc khóa tài khoản ADMIN hoạt động cuối cùng.";
    case "USER_NOT_FOUND":
      return "Không tìm thấy tài khoản người dùng.";
    default:
      return fallback;
  }
}

export default function UsersPage() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "">("");
  const [activeFilter, setActiveFilter] = useState<"" | "true" | "false">("");
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create User State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("OPERATOR");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit User State
  const [editingUser, setEditingUser] = useState<AdminUserItem | null>(null);
  const [editRole, setEditRole] = useState<UserRole>("OPERATOR");
  const [editIsActive, setEditIsActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Quick Toggle State
  const [togglingUserId, setTogglingUserId] = useState<number | null>(null);

  // Debounce từ khóa tìm kiếm 300ms trước khi gọi API
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  useEffect(() => {
    let cancelled = false;
    fireApi
      .listUsers({
        search: debouncedSearch || undefined,
        role: roleFilter || undefined,
        is_active: activeFilter === "" ? undefined : activeFilter === "true",
        page,
        page_size: pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        setUsers(res.items);
        setTotalUsers(res.total);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = extractApiError(
          err,
          "Không thể tải danh sách người dùng.",
        );
        setError(parsed.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, roleFilter, activeFilter, page, pageSize, reloadTick]);

  const startEditing = (target: AdminUserItem) => {
    setEditingUser(target);
    setEditRole(target.role);
    setEditIsActive(target.is_active);
    setEditError(null);
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const username = newUsername.trim();
    const fullName = newFullName.trim();

    if (!USERNAME_REGEX.test(username)) {
      setCreateError(
        "Tên đăng nhập phải dài 3–50 ký tự và chỉ gồm chữ, số, '.', '_', '-'.",
      );
      return;
    }
    if (!fullName || fullName.length > 100) {
      setCreateError("Họ tên bắt buộc nhập (tối đa 100 ký tự).");
      return;
    }
    if (newPassword.length < 6) {
      setCreateError("Mật khẩu phải có ít nhất 6 ký tự.");
      return;
    }

    setCreating(true);
    try {
      const created = await fireApi.createUser({
        username,
        password: newPassword,
        full_name: fullName,
        role: newRole,
      });
      toast.success(
        `Đã tạo tài khoản "${created.username}" (${created.role}).`,
      );
      setNewUsername("");
      setNewFullName("");
      setNewPassword("");
      setNewRole("OPERATOR");
      setShowCreateForm(false);
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      const parsed = extractApiError(
        err,
        "Không thể tạo tài khoản người dùng.",
      );
      const msg = userErrorToVietnamese(parsed.code, parsed.message);
      setCreateError(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);

    const payload: UpdateUserRequest = {
      role: editRole,
      is_active: editIsActive,
    };

    setSavingEdit(true);
    try {
      const updated = await fireApi.updateUser(editingUser.user_id, payload);
      toast.success(`Đã cập nhật tài khoản "${updated.username}".`);
      setEditingUser(null);
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      const parsed = extractApiError(err, "Không thể cập nhật tài khoản.");
      const msg = userErrorToVietnamese(parsed.code, parsed.message);
      setEditError(msg);
      toast.error(msg);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (target: AdminUserItem) => {
    setTogglingUserId(target.user_id);
    try {
      const updated = await fireApi.updateUser(target.user_id, {
        is_active: !target.is_active,
      });
      toast.success(
        updated.is_active
          ? `Đã mở khóa tài khoản "${updated.username}".`
          : `Đã khóa tài khoản "${updated.username}".`,
      );
      if (editingUser?.user_id === updated.user_id) {
        setEditingUser(updated);
        setEditIsActive(updated.is_active);
      }
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      const parsed = extractApiError(
        err,
        "Không thể cập nhật trạng thái tài khoản.",
      );
      const msg = userErrorToVietnamese(parsed.code, parsed.message);
      toast.error(msg);
    } finally {
      setTogglingUserId(null);
    }
  };

  return (
    <PageContainer
      title="QUẢN LÝ NGƯỜI DÙNG"
      subtitle="Quản trị tài khoản OPERATOR & ADMIN (hệ thống bảo vệ tài khoản ADMIN hoạt động cuối cùng)"
      actions={
        <>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-secondary-soft text-xs uppercase hover:border-black transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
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
            {showCreateForm ? "Đóng form" : "Thêm người dùng"}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Create User Form */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateUser}
            className="border border-black p-5 bg-white space-y-4"
          >
            <div className="border-b border-secondary-soft pb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide">
                Tạo tài khoản người dùng mới
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Tên đăng nhập
                </label>
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="operator01"
                  className="w-full border border-secondary px-3 py-2 text-sm font-mono focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Họ và tên
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Mật khẩu (tối thiểu 6 ký tự)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Vai trò
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full border border-secondary px-3 py-2 text-sm bg-white focus:outline-none focus:border-black"
                >
                  <option value="OPERATOR">
                    OPERATOR (Giám sát & Điều khiển)
                  </option>
                  <option value="ADMIN">ADMIN (Toàn quyền quản trị)</option>
                </select>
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
                {creating ? "Đang tạo..." : "Tạo tài khoản"}
              </button>
            </div>
          </form>
        )}

        {/* Edit User Panel */}
        {editingUser && (
          <form
            onSubmit={handleSaveEdit}
            className="border-2 border-black p-5 bg-white space-y-4"
          >
            <div className="flex items-center justify-between border-b border-secondary-soft pb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide">
                Chỉnh sửa tài khoản #{editingUser.user_id} -{" "}
                <span className="font-mono">{editingUser.username}</span>
              </h2>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 border border-secondary-soft hover:border-black cursor-pointer"
                aria-label="Đóng chỉnh sửa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Vai trò
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full border border-secondary px-3 py-2 text-sm bg-white focus:outline-none focus:border-black"
                >
                  <option value="OPERATOR">OPERATOR</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] uppercase text-secondary mb-1.5">
                  Trạng thái tài khoản
                </label>
                <select
                  value={editIsActive ? "active" : "inactive"}
                  onChange={(e) => setEditIsActive(e.target.value === "active")}
                  className="w-full border border-secondary px-3 py-2 text-sm bg-white focus:outline-none focus:border-black"
                >
                  <option value="active">Đang hoạt động</option>
                  <option value="inactive">Đã khóa (vô hiệu hóa)</option>
                </select>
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
                onClick={() => setEditingUser(null)}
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

        {error && (
          <div className="border border-highlight bg-highlight/10 p-3 text-xs text-highlight">
            {error}
          </div>
        )}

        {/* Users Filter Bar & Table */}
        <div>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
            <h2 className="text-sm font-medium uppercase tracking-wide">
              Danh sách người dùng ({totalUsers})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-secondary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm username, họ tên..."
                  className="border border-secondary pl-8 pr-3 py-1.5 text-xs bg-white text-black focus:outline-none focus:border-black w-52"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => {
                  setLoading(true);
                  setRoleFilter(e.target.value as UserRole | "");
                  setPage(1);
                }}
                className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
              >
                <option value="">Tất cả vai trò</option>
                <option value="ADMIN">ADMIN</option>
                <option value="OPERATOR">OPERATOR</option>
              </select>

              <select
                value={activeFilter}
                onChange={(e) => {
                  setLoading(true);
                  setActiveFilter(e.target.value as "" | "true" | "false");
                  setPage(1);
                }}
                className="border border-secondary px-3 py-1.5 text-xs uppercase bg-white text-black"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="true">Hoạt động</option>
                <option value="false">Đã khóa</option>
              </select>
            </div>
          </div>

          <div className="border border-secondary-soft overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-secondary-soft bg-secondary-soft/20 text-[11px] uppercase text-secondary">
                  <th className="py-2.5 px-4 font-medium">ID</th>
                  <th className="py-2.5 px-4 font-medium">Tên đăng nhập</th>
                  <th className="py-2.5 px-4 font-medium">Họ và tên</th>
                  <th className="py-2.5 px-4 font-medium">Vai trò</th>
                  <th className="py-2.5 px-4 font-medium">Trạng thái</th>
                  <th className="py-2.5 px-4 font-medium">Ngày tạo</th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading && users.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-xs uppercase text-secondary"
                    >
                      Đang tải danh sách người dùng...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-xs uppercase text-secondary"
                    >
                      Chưa có tài khoản nào.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const isSelf = currentUser?.user_id === u.user_id;
                    const isToggling = togglingUserId === u.user_id;
                    const isEditing = editingUser?.user_id === u.user_id;

                    return (
                      <tr
                        key={u.user_id}
                        className={`border-b border-secondary-soft text-xs ${
                          isEditing ? "bg-secondary-soft/20" : "bg-white"
                        }`}
                      >
                        <td className="py-3 px-4 font-mono text-secondary">
                          #{u.user_id}
                        </td>
                        <td className="py-3 px-4 font-mono font-medium">
                          {u.username}{" "}
                          {isSelf && (
                            <span className="ml-1 px-1.5 py-0.5 text-[10px] uppercase bg-black text-white font-sans">
                              Bạn
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">{u.full_name}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] uppercase border ${
                              u.role === "ADMIN"
                                ? "border-black bg-black text-white font-medium"
                                : "border-secondary text-black"
                            }`}
                          >
                            {u.role === "ADMIN" && (
                              <Shield className="w-3 h-3" />
                            )}
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4  whitespace-nowrap">
                          {u.is_active ? (
                            <span className="inline-flex px-2 py-0.5 text-[11px] uppercase border border-success text-success bg-success/10">
                              Hoạt động
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 text-[11px] uppercase border border-highlight text-highlight bg-highlight/10">
                              Đã khóa
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-secondary">
                          {new Date(u.created_at).toLocaleDateString("vi-VN")}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditing(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] uppercase border border-secondary-soft text-black hover:border-black transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Sửa
                            </button>
                            <button
                              type="button"
                              disabled={isToggling}
                              onClick={() => void handleToggleActive(u)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] uppercase border transition-colors cursor-pointer disabled:opacity-50 ${
                                u.is_active
                                  ? "border-secondary-soft text-highlight hover:border-highlight hover:bg-highlight/10"
                                  : "border-success text-success hover:bg-success/10"
                              }`}
                            >
                              {u.is_active ? (
                                <>
                                  <Lock className="w-3 h-3" />
                                  {isToggling ? "..." : "Khóa"}
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3 h-3" />
                                  {isToggling ? "..." : "Mở khóa"}
                                </>
                              )}
                            </button>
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
            total={totalUsers}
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
        </div>
      </div>
    </PageContainer>
  );
}
