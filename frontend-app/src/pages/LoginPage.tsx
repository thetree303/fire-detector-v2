import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: string } | null)?.from || "/";

  if (user) {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      navigate(from, { replace: true });
    } catch {
      setError("Tên đăng nhập hoặc mật khẩu không chính xác.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-black flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-md border border-black p-8">
        <div className="flex items-center gap-3 pb-6 mb-6 border-b border-secondary-soft">
          <div>
            <h1 className="text-2xl font-semibold uppercase tracking-tight leading-none">
              FIRE<span className="text-secondary">DETECTOR</span>
            </h1>
            <p className="text-[11px] uppercase tracking-widest text-secondary mt-1">
              HỆ THỐNG GIÁM SÁT BÁO CHÁY V2
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="username"
              className="block text-xs uppercase tracking-wide text-secondary mb-1.5"
            >
              Tên đăng nhập
            </label>
            <input
              id="username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full border border-secondary px-3 py-2.5 text-sm bg-white text-black focus:outline-none focus:border-black"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs uppercase tracking-wide text-secondary mb-1.5"
            >
              Mật khẩu
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full border border-secondary px-3 py-2.5 text-sm bg-white text-black focus:outline-none focus:border-black"
            />
          </div>

          {error && (
            <div className="border border-highlight bg-highlight/10 px-3 py-2 text-xs text-highlight">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 bg-black text-white text-xs uppercase tracking-widest font-medium hover:bg-black/85 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting ? "ĐANG ĐĂNG NHẬP..." : "ĐĂNG NHẬP"}
          </button>
        </form>
      </div>
    </div>
  );
}
