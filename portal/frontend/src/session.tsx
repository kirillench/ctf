import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Me } from "./api";

type SessionCtx = {
  me: Me | null;
  loading: boolean;
  receivedAt: number;
  refresh: () => Promise<Me | null>;
  logout: () => Promise<void>;
};

const Ctx = createContext<SessionCtx>(null!);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [receivedAt, setReceivedAt] = useState(Date.now);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<Me>("/api/me");
      setReceivedAt(Date.now());
      setMe(data);
      return data;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setMe(null);
        return null;
      }
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" });
    setMe(null);
  }, []);

  useEffect(() => {
    refresh().catch(() => setLoading(false));
  }, [refresh]);

  const track = me?.role === "participant" && !me.must_change_password;
  useEffect(() => {
    if (!track) return;
    let active = true;
    let timer: number | undefined;
    let pending: AbortController | undefined;
    async function ping() {
      window.clearTimeout(timer);
      if (document.hidden || pending || !active) return;
      pending = new AbortController();
      const timeout = window.setTimeout(() => pending?.abort(), 8000);
      try {
        await api("/api/me/presence", { method: "POST", signal: pending.signal });
      } catch (e) {
        if (e instanceof ApiError && [401, 403].includes(e.status)) active = false;
      } finally {
        window.clearTimeout(timeout);
        pending = undefined;
        if (active && !document.hidden) timer = window.setTimeout(ping, 25000);
      }
    }
    ping();
    document.addEventListener("visibilitychange", ping);
    return () => {
      active = false;
      window.clearTimeout(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", ping);
    };
  }, [track]);

  return <Ctx.Provider value={{ me, loading, receivedAt, refresh, logout }}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
