import { Menu } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useStatus } from "../context/StatusContext";
import { subscribeForegroundMessages } from "../utils/firebase";
import Sidebar from "./Sidebar";

export default function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { refreshStatus } = useStatus();
  const navigate = useNavigate();

  useEffect(() => {
    let cleanup = () => {};
    void subscribeForegroundMessages((payload) => {
      const title =
        payload.notification?.title ??
        payload.data?.title ??
        "Cảnh báo hệ thống";
      const body = payload.notification?.body ?? payload.data?.body ?? "";
      const targetUrl = payload.data?.url ?? "/";

      toast.custom(
        (t) => (
          <div className="bg-white border-2 border-highlight p-4 max-w-sm shadow-sm">
            <div className="text-xs font-semibold uppercase text-highlight">
              {title}
            </div>
            {body && <div className="text-xs text-black mt-1">{body}</div>}
            <div className="flex items-center gap-3 mt-3">
              <button
                type="button"
                onClick={() => {
                  toast.dismiss(t.id);
                  navigate(targetUrl);
                }}
                className="px-2.5 py-1 text-[11px] uppercase bg-black text-white cursor-pointer"
              >
                Xem chi tiết
              </button>
              <button
                type="button"
                onClick={() => toast.dismiss(t.id)}
                className="text-[11px] uppercase text-secondary hover:text-black cursor-pointer bg-transparent border-0"
              >
                Đóng
              </button>
            </div>
          </div>
        ),
        { duration: 8000 },
      );

      void refreshStatus();
    }).then((unsub) => {
      cleanup = unsub;
    });

    return () => cleanup();
  }, [navigate, refreshStatus]);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-white text-black">
      {/* Mobile Topbar */}
      <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-secondary-soft px-4 py-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Mở menu"
          className="p-1.5 border border-secondary-soft hover:border-black cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold uppercase tracking-tight">
            FIRE<span className="text-secondary">DETECTOR</span>
          </span>
        </div>
        <div className="w-8" />
      </header>

      <Sidebar isOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <main className="flex-1 min-w-0 px-5 md:px-10 py-6 md:py-8">
        {children}
      </main>
    </div>
  );
}
