import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DATA_FROM_API, clearDataCache } from "./data";

/** 관리자 로그인 상태. 세션은 HttpOnly 쿠키라 스크립트에서는 /api/me 로만 알 수 있다 */
interface AuthCtx {
  /** null = 아직 확인 중 */
  admin: boolean | null;
  /** 성공하면 null, 실패하면 보여 줄 문장 */
  login: (password: string) => Promise<string | null>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({ admin: false, login: async () => "로그인을 쓸 수 없어요", logout: async () => {} });

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error || `오류 ${res.status}`), { status: res.status });
  return data as T;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<boolean | null>(DATA_FROM_API ? null : false);

  useEffect(() => {
    if (!DATA_FROM_API) return;
    api<{ admin: boolean }>("me")
      .then((d) => setAdmin(d.admin))
      .catch(() => setAdmin(false));
  }, []);

  const login = useCallback(async (password: string) => {
    try {
      await api("login", "POST", { password });
      clearDataCache();
      setAdmin(true);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "로그인하지 못했어요";
    }
  }, []);

  const logout = useCallback(async () => {
    await api("logout", "POST", {}).catch(() => {});
    clearDataCache();
    setAdmin(false);
  }, []);

  const value = useMemo(() => ({ admin, login, logout }), [admin, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  return useContext(Ctx);
}
