import { useEffect, useState } from "react";
import { Blocks } from "../components/Blocks";
import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { DATA_FROM_API, stripFrontmatter, useJson, useText } from "../lib/data";
import { api, useAuth } from "../lib/auth";
import { dotDate } from "../lib/format";
import { decryptText, recallPassword, rememberPassword } from "../lib/lock";
import { Link } from "../lib/router";
import { pairPath, useSite } from "../lib/site";
import type { LogMeta, SubjectsFile } from "../lib/types";
import { publicUrl } from "../lib/url";

/** § 04 Log — 뷰어 (사진 유무에 따라 figure 생략) */
export function LogView({ id }: { id: string }) {
  const { pair, to, shelved } = useSite();
  const logs = useJson<LogMeta[]>(pairPath(pair, "logs.json"), []);
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  const idx = logs.findIndex((l) => l.id === id || String(l.no) === id);
  const l = logs[idx];
  const { admin } = useAuth();
  // 잠긴 글도 로그인한 관리자는 그대로 읽는다
  const open = !!l && (!l.locked || admin === true);
  const raw = useText(l && open ? `${pair.id}/${l.path}` : null);
  useTitle(`${l ? `No.${l.no} ${l.title}` : "Log"} — ${pair.name}`);
  // 목록은 번호 내림차순: 이전 = 더 작은 번호(idx+1), 다음 = 더 큰 번호(idx-1)
  const prev = logs[idx + 1];
  const next = logs[idx - 1];
  const tags = l ? l.tags.map((t) => `#${t}`).join(" ") : "";
  const meta = l ? [dotDate(l.date), l.kind, tags].filter(Boolean).join(" · ") : "";

  return (
    <div className="page log-view">
      {/* 모음집에 넣은 페어는 로그 목록이 홈 한 장 안에 있다 */}
      <Header back={{ to: shelved ? to() : to("log"), label: "Log" }} />
      {l ? (
        <article className="lv">
          <div className="lv-head">
            <span className="display lv-no" style={{ color: l.photo ? "var(--accent)" : "var(--fg)" }}>
              {l.no}
            </span>
            <div className="lv-head-text">
              <h1 className="lv-title">{l.title}</h1>
              {l.subtitle ? <span className="lv-subtitle muted">{l.subtitle}</span> : null}
              <span className="mono muted">{meta}</span>
            </div>
          </div>

          {l.photo ? (
            <figure className="lv-figure">
              {l.photo === "placeholder" ? <div className="lv-photo-ph mono muted">[로그 사진 / 스크린샷]</div> : <img src={publicUrl(l.photo)} alt={l.caption || ""} />}
              {l.caption ? <figcaption className="mono muted">Fig. 1 — {l.caption}</figcaption> : null}
            </figure>
          ) : null}

          {!open ? (
            <LockedBody key={`${pair.id}/${l.id}`} lockId={`${pair.id}/${l.id}`} pairId={pair.id} id={l.id} cipher={l.cipher ?? ""} subjects={subjects} />
          ) : raw === null ? null : (
            <Blocks md={stripFrontmatter(raw)} subjects={subjects} />
          )}

          <div aria-hidden="true" className="dots">
            ···
          </div>

          <div className="lv-foot">
            <span />
            <span className="lv-nav">
              {prev ? <Link to={to("log", prev.id)}>← No.{prev.no}</Link> : <span />}
              {next ? <Link to={to("log", next.id)}>No.{next.no} →</Link> : null}
            </span>
          </div>
        </article>
      ) : null}
    </div>
  );
}

/** 잠금 글 본문 — 비밀번호를 받아 복호화한다. key 로 글마다 새로 만들어지므로 상태가 섞이지 않는다 */
/** 비밀번호로 본문을 받는다. 예전 방식(본문이 암호문으로 실려 있음)이면 브라우저에서 풀고, 아니면 서버가 비밀번호를 확인한 뒤 내준다. 틀리면 null */
async function openLocked(cipher: string, pairId: string, id: string, password: string): Promise<string | null> {
  if (cipher) return decryptText(cipher, password);
  if (!DATA_FROM_API) return null;
  try {
    return (await api<{ body: string }>("unlock", "POST", { kind: "log", pair: pairId, id, password })).body;
  } catch (e) {
    if ((e as { status?: number }).status === 429) throw e;
    return null;
  }
}

function LockedBody({ lockId, pairId, id, cipher, subjects }: { lockId: string; pairId: string; id: string; cipher: string; subjects: SubjectsFile["subjects"] }) {
  const [plain, setPlain] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "wrong" | "many">("idle");

  // 이 세션에서 이미 푼 적이 있으면 바로 연다
  useEffect(() => {
    const saved = recallPassword(lockId);
    if (!saved) return;
    let alive = true;
    openLocked(cipher, pairId, id, saved)
      .then((t) => alive && t !== null && setPlain(t))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [lockId, cipher, pairId, id]);

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) return;
    setState("busy");
    let t: string | null;
    try {
      t = await openLocked(cipher, pairId, id, pw);
    } catch {
      setState("many");
      return;
    }
    if (t === null) {
      setState("wrong");
      return;
    }
    rememberPassword(lockId, pw);
    setPlain(t);
    setState("idle");
  };

  if (plain !== null) return <Blocks md={plain} subjects={subjects} />;
  return (
    <form className="lv-lock" onSubmit={unlock} aria-label="잠긴 글">
      <span className="mono muted lv-lock-k">LOCKED</span>
      <p className="lv-lock-text muted">비밀번호가 있어야 읽을 수 있는 글이에요.</p>
      <div className="lv-lock-row">
        <input
          type="password"
          value={pw}
          onChange={(e) => {
            setPw(e.target.value);
            if (state === "wrong" || state === "many") setState("idle");
          }}
          placeholder="비밀번호"
          className="field"
          autoComplete="off"
          aria-invalid={state === "wrong" || undefined}
        />
        <button type="submit" className="btn-solid" disabled={!pw || state === "busy"}>
          열기
        </button>
      </div>
      {state === "wrong" ? <span className="mono lv-lock-err">비밀번호가 맞지 않아요.</span> : null}
      {state === "many" ? <span className="mono lv-lock-err">여러 번 틀렸어요. 잠시 뒤에 다시 시도해 주세요.</span> : null}
    </form>
  );
}
