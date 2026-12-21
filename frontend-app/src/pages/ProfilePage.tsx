import { KeyRound, Save, Shield, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { extractApiError, fireApi } from "../api/fireApi";
import PageContainer from "../components/PageContainer";
import { useAuth } from "../context/AuthContext";

const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,50}$/;

function profileErrorToVietnamese(code: string | null, fallback: string): string {
  switch (code) {
    case "USERNAME_EXISTS":
      return "Tên đăng nhập này đã được sử dụng, vui lòng chọn tên khác.";
    default:
      return fallback;
  }
}

function passwordErrorToVietnamese(code: string | null, fallback: string): string {
  switch (code) {
    case "INVALID_CREDENTIALS":
      return "Mật khẩu hiện tại không chính xác.";
    case "SAME_PASSWORD":
      return "Mật khẩu mới phải khác mật khẩu hiện tại.";
    case "TOO_MANY_REQUESTS":
      return "Bạn thao tác quá nhiều lần, vui lòng thử lại sau 1 phút.";
    default:
      return fallback;
  }
}

export default function ProfilePage() {
  const { user, updateUserProfile } = useAuth();

  // Form 1: Cập nhật tên đăng nhập & họ tên
  const [username, setUsername] = useState(() => user?.username ?? "");
  const [fullName, setFullName] = useState(() => user?.full_name ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Form 2: Đổi mật khẩu
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);

    const trimmedUsername = username.trim();
    const trimmedName = fullName.trim();

    if (!USERNAME_REGEX.test(trimmedUsername)) {
      setProfileError(
        "Tên đăng nhập phải dài 3–50 ký tự và chỉ gồm chữ, số, '.', '_', '-'.",
      );
      return;
    }
    if (!trimmedName || trimmedName.length > 100) {
      setProfileError("Họ và tên bắt buộc nhập (tối đa 100 ký tự).");
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await fireApi.updateMe({
        username: trimmedUsername,
        full_name: trimmedName,
      });
      updateUserProfile(updated);
      setUsername(updated.username);
      setFullName(updated.full_name);
      toast.success("Đã cập nhật thông tin hồ sơ.");
    } catch (err) {
      const parsed = extractApiError(err, "Không thể cập nhật hồ sơ.");
      const msg = profileErrorToVietnamese(parsed.code, parsed.message);
      setProfileError(msg);
      toast.error(msg);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (!currentPassword) {
      setPasswordError("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Xác nhận mật khẩu mới không khớp.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }

    setSavingPassword(true);
    try {
      await fireApi.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Đã đổi mật khẩu thành công.");
    } catch (err) {
      const parsed = extractApiError(err, "Không thể đổi mật khẩu.");
      const msg = passwordErrorToVietnamese(parsed.code, parsed.message);
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) return null;

  return (
    <PageContainer
      title="HỒ SƠ CÁ NHÂN"
      subtitle="Cập nhật tên đăng nhập, họ tên hiển thị và thay đổi mật khẩu tài khoản"
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Section 1: Profile Info & Update Username / Full Name */}
        <form
          onSubmit={handleSaveProfile}
          className="border border-secondary-soft bg-white p-6 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-secondary-soft pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-black">
                <UserRound className="w-4 h-4" />
                Thông tin tài khoản
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] uppercase border ${
                  user.role === "ADMIN"
                    ? "border-black bg-black text-white font-medium"
                    : "border-secondary text-black"
                }`}
              >
                {user.role === "ADMIN" && <Shield className="w-3 h-3" />}
                {user.role}
              </span>
            </div>

            {user.created_at && (
              <div className="text-xs text-secondary">
                Ngày tạo tài khoản:{" "}
                <span className="text-black font-medium">
                  {new Date(user.created_at).toLocaleDateString("vi-VN")}
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="profile-username"
                className="block text-[11px] uppercase text-secondary mb-1.5"
              >
                Tên đăng nhập
              </label>
              <input
                id="profile-username"
                type="text"
                required
                minLength={3}
                maxLength={50}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full border border-secondary px-3 py-2 text-sm font-mono focus:outline-none focus:border-black"
              />
              <p className="text-[11px] text-secondary mt-1">
                3–50 ký tự gồm chữ cái, chữ số và ký tự &apos;.&apos;, &apos;_&apos;, &apos;-&apos;.
              </p>
            </div>

            <div>
              <label
                htmlFor="profile-full-name"
                className="block text-[11px] uppercase text-secondary mb-1.5"
              >
                Họ và tên hiển thị
              </label>
              <input
                id="profile-full-name"
                type="text"
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
              />
            </div>

            {profileError && (
              <div className="border border-highlight bg-highlight/10 px-3 py-2 text-xs text-highlight">
                {profileError}
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-black text-white text-xs uppercase tracking-wider font-medium hover:bg-black/85 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingProfile ? "Đang lưu..." : "Lưu thông tin"}
            </button>
          </div>
        </form>

        {/* Section 2: Change Password */}
        <form
          onSubmit={handleChangePassword}
          className="border border-secondary-soft bg-white p-6 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="border-b border-secondary-soft pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-black">
                <KeyRound className="w-4 h-4" />
                Đổi mật khẩu
              </div>
              <p className="text-[11px] text-secondary mt-1">
                Chỉ chủ tài khoản mới có thể tự đổi mật khẩu của chính mình (giới hạn tối đa 5 lần/phút).
              </p>
            </div>

            <div>
              <label
                htmlFor="current-password"
                className="block text-[11px] uppercase text-secondary mb-1.5"
              >
                Mật khẩu hiện tại
              </label>
              <input
                id="current-password"
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
              />
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="block text-[11px] uppercase text-secondary mb-1.5"
              >
                Mật khẩu mới (tối thiểu 6 ký tự)
              </label>
              <input
                id="new-password"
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
              <label
                htmlFor="confirm-password"
                className="block text-[11px] uppercase text-secondary mb-1.5"
              >
                Xác nhận mật khẩu mới
              </label>
              <input
                id="confirm-password"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border border-secondary px-3 py-2 text-sm focus:outline-none focus:border-black"
              />
            </div>

            {passwordError && (
              <div className="border border-highlight bg-highlight/10 px-3 py-2 text-xs text-highlight">
                {passwordError}
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-black text-white text-xs uppercase tracking-wider font-medium hover:bg-black/85 disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {savingPassword ? "Đang cập nhật..." : "Đổi mật khẩu"}
            </button>
          </div>
        </form>
      </div>
    </PageContainer>
  );
}
