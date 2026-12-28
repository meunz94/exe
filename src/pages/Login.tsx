import { useState } from "react";
import { useAuth } from "../lib/auth";
import { useRouter } from "../lib/router";

/** /login — 관리자 로그인. 로그인돼 있으면 로그아웃 버튼만 보인다 */
export function Login() {
  const { admin, login, logout } = useAuth();
  const { navigate } = useRouter();
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    const message = await login(pw);
    setBusy(false);
    if (message) setError(message);
    else {
      // 보이는 범위가 달라졌으니 첫 화면부터 새로 받는다
      window.location.assign(import.meta.env.BASE_URL || "/");
    }
  };

  return (
    <div className="page center-page">
      <form className="lv-lock login" onSubmit={submit} aria-label="로그인">
        <span className="mono muted lv-lock-k">{admin ? "SIGNED IN" : "SIGN IN"}</span>
        {admin ? (
          <div className="lv-lock-row">
            <button type="button" className="btn-solid" onClick={() => navigate("/")}>
              홈으로
            </button>
            <button type="button" className="btn-solid" onClick={() => logout().then(() => window.location.assign(import.meta.env.BASE_URL || "/"))}>
              로그아웃
            </button>
          </div>
        ) : (
          <>
            <div className="lv-lock-row">
              <input
                type="password"
                value={pw}
                onChange={(e) => {
                  setPw(e.target.value);
                  setError("");
                }}
                placeholder="비밀번호"
                className="field"
                autoComplete="current-password"
                autoFocus
                aria-invalid={!!error || undefined}
              />
              <button type="submit" className="btn-solid" disabled={!pw || busy || admin === null}>
                들어가기
              </button>
            </div>
            {error ? <span className="mono lv-lock-err">{error}</span> : null}
          </>
        )}
      </form>
    </div>
  );
}
