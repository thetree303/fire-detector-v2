import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  ChartLine,
  Cpu,
  LogOut,
  SlidersHorizontal,
  Terminal,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import type { DeviceStatusItem } from "../api/fireApi";
import { useAuth } from "../context/AuthContext";
import { useStatus } from "../context/StatusContext";

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const NAV_ITEMS = [
  { to: "/", label: "TỔNG QUAN", icon: Activity, end: true },
  { to: "/charts", label: "BIỂU ĐỒ", icon: ChartLine, end: false },
  { to: "/incidents", label: "SỰ CỐ", icon: AlertTriangle, end: false },
  { to: "/commands", label: "LỊCH SỬ LỆNH", icon: Terminal, end: false },
] as const;

const ADMIN_NAV_ITEMS = [
  { to: "/devices", label: "THIẾT BỊ & NGƯỠNG", icon: SlidersHorizontal, end: false },
  { to: "/users", label: "NGƯỜI DÙNG", icon: Users, end: false },
] as const;

function getDeviceDotClass(device: DeviceStatusItem): string {
  if (device.status !== "ONLINE") return "bg-secondary";
  const state = device.latest_reading?.system_state;
  if (state === "ALARM_FIRE") return "bg-highlight animate-ping";
  if (state === "ALARM_GAS" || state === "WARNING") return "bg-warning";
  return "bg-success";
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { user, pushState, logout, enablePush } = useAuth();
  const { status, selectedDeviceId, setSelectedDeviceId } = useStatus();
  const navigate = useNavigate();

  const devices = (status?.devices ?? []).filter(
    (d) => d.device_type === "CONTROLLER",
  );
  const openCount = status?.open_incidents.length ?? 0;
  const isAdmin = user?.role === "ADMIN";

  const handleLogout = async () => {
    await logout();
    onClose();
    navigate("/login", { replace: true });
  };

  const renderContent = (mobile: boolean) => (
    <div className="flex flex-col h-full bg-white text-black">
      {/* Brand Header */}
      <div className="px-5 py-4 border-b border-secondary-soft flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            navigate("/");
            if (mobile) onClose();
          }}
          className="flex items-center gap-2 text-left cursor-pointer bg-transparent border-0 p-0"
        >
          <div>
            <div className="text-base font-semibold uppercase tracking-tight leading-none">
              FIRE<span className="text-secondary">DETECTOR</span>
            </div>
            <div className="text-[10px] uppercase tracking-widest text-secondary mt-0.5">
              SMART SYSTEM V2
            </div>
          </div>
        </button>

        {mobile && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng menu"
            className="lg:hidden p-1.5 border border-secondary-soft hover:border-black cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
        {/* Live Devices Selector */}
        <div>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-secondary mb-2.5 px-1">
            <span>Thiết bị giám sát</span>
            <span>{devices.length}</span>
          </div>

          {devices.length === 0 ? (
            <div className="border border-secondary-soft p-3 text-xs text-secondary">
              Chưa có thiết bị nào.
            </div>
          ) : (
            <div className="space-y-1.5">
              {devices.map((dev) => {
                const isSelected = dev.device_id === selectedDeviceId;
                return (
                  <button
                    key={dev.device_id}
                    type="button"
                    onClick={() => {
                      setSelectedDeviceId(dev.device_id);
                      if (mobile) onClose();
                    }}
                    className={`w-full text-left px-3 py-2.5 border transition-colors cursor-pointer ${
                      isSelected
                        ? "border-black bg-black text-white"
                        : "border-secondary-soft bg-white text-black hover:border-black"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-medium uppercase truncate">
                        <Cpu className="w-3.5 h-3.5 shrink-0" />
                        {dev.device_id}
                      </span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${getDeviceDotClass(dev)}`}
                      />
                    </div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        isSelected ? "text-white/70" : "text-secondary"
                      }`}
                    >
                      {dev.device_name} · {dev.zone_code}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <div>
          <div className="text-[11px] uppercase tracking-wider text-secondary mb-2.5 px-1">
            Điều hướng
          </div>
          <nav className="space-y-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={mobile ? onClose : undefined}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 text-xs uppercase tracking-wide border transition-colors ${
                    isActive
                      ? "border-black bg-black text-white font-medium"
                      : "border-transparent text-black hover:border-secondary-soft"
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  {label}
                </span>
                {to === "/incidents" && openCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] bg-highlight text-white font-semibold">
                    {openCount}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Admin Navigation Links */}
        {isAdmin && (
          <div>
            <div className="text-[11px] uppercase tracking-wider text-secondary mb-2.5 px-1">
              Quản trị
            </div>
            <nav className="space-y-1">
              {ADMIN_NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={mobile ? onClose : undefined}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-3 py-2.5 text-xs uppercase tracking-wide border transition-colors ${
                      isActive
                        ? "border-black bg-black text-white font-medium"
                        : "border-transparent text-black hover:border-secondary-soft"
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {label}
                  </span>
                </NavLink>
              ))}
            </nav>
          </div>
        )}
      </div>

      {/* Footer: Push Status & User Account */}
      <div className="border-t border-secondary-soft p-4 space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-tight">
            <span className="flex items-center gap-1.5 text-secondary">
              {pushState === "active" ? (
                <Bell className="w-3.5 h-3.5 text-success" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-secondary" />
              )}
              Web Push
            </span>
            {pushState === "active" ? (
              <span className="text-success font-medium">Đã bật</span>
            ) : pushState === "unconfigured" ? (
              <span className="text-secondary">Chưa cấu hình</span>
            ) : pushState === "unsupported" ? (
              <span className="text-secondary">Không hỗ trợ</span>
            ) : pushState === "ios_install_required" ? (
              <button
                type="button"
                onClick={() => void enablePush()}
                className="underline text-black hover:text-highlight cursor-pointer bg-transparent border-0 p-0 text-[11px] uppercase"
              >
                Cài PWA
              </button>
            ) : pushState === "denied" ? (
              <span className="text-highlight">Bị chặn</span>
            ) : (
              <button
                type="button"
                onClick={() => void enablePush()}
                className="underline text-black hover:text-highlight cursor-pointer bg-transparent border-0 p-0 text-[11px] uppercase"
              >
                Bật ngay
              </button>
            )}
          </div>
          {pushState === "ios_install_required" && (
            <p className="text-[10px] text-secondary leading-snug">
              Safari → Chia sẻ → Thêm vào MH chính
            </p>
          )}
        </div>

        {user && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-secondary-soft">
            <NavLink
              to="/profile"
              onClick={mobile ? onClose : undefined}
              title="Quản lý hồ sơ & đổi mật khẩu"
              className={({ isActive }) =>
                `flex items-center gap-2 min-w-0 flex-1 px-2 py-1.5 border transition-colors ${
                  isActive
                    ? "border-black bg-black text-white"
                    : "border-transparent hover:border-secondary-soft text-black"
                }`
              }
            >
              <UserCog className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">
                  {user.full_name}
                </div>
                <div className="text-[10px] uppercase tracking-wider opacity-70 truncate">
                  {user.username} · {user.role}
                </div>
              </div>
            </NavLink>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Đăng xuất"
              className="p-2 border border-secondary-soft hover:border-black hover:bg-black hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-secondary-soft h-screen sticky top-0">
        {renderContent(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/40 z-40 lg:hidden"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.2 }}
              className="fixed inset-y-0 left-0 w-72 z-50 border-r border-secondary-soft lg:hidden"
            >
              {renderContent(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
