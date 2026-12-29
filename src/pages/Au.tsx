import { useEffect, useRef, useState } from "react";
import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { useAuth } from "../lib/auth";
import { useJson } from "../lib/data";
import { pad2 } from "../lib/format";
import { Link } from "../lib/router";
import { pairPath, useSite } from "../lib/site";
import type { AuMeta, LogMeta } from "../lib/types";
import { publicUrl } from "../lib/url";
import { LogList } from "./Log";

/**
 * AU(Another Universe) — 본편과 다른 설정으로 논 이야기 묶음.
 *   /au        세로 띠 목록: 번호 순으로 선 띠에 마우스를 올리면 가로로 길어지며 표지가 보인다. 누르면 그 AU 로 간다
 *   /au/<id>   한 편: 인물 카드 2장(간단 프로필과 같은 카드) + 시놉시스 + 이 AU 의 로그
 * 로그는 Log 에 쓰는 글 그대로다 — 글의 구분을 AU 로 하고 어느 AU 인지 고르면 여기에 묶인다.
 */
export function Au({ id }: { id: string }) {
  const { pair, to } = useSite();
  const { admin } = useAuth();
  const list = useJson<AuMeta[] | null>(pairPath(pair, "au.json"), null);
  const logs = useJson<LogMeta[]>(pairPath(pair, "logs.json"), []);
  const au = id ? list?.find((a) => a.id === id) : undefined;
  useTitle(`${au ? au.title : "AU"} — ${pair.name}`);

  if (id) {
    if (!list) return <div className="page au"><Header back={{ to: to("au"), label: "AU" }} /></div>;
    if (!au)
      return (
        <div className="page center-page">
          <h1 className="page-title">404</h1>
          <span className="page-sub">없는 AU 예요.</span>
        </div>
      );
    const mine = logs.filter((l) => l.au === au.id);
    const people = au.profiles.filter((p) => p.name || p.image);
    return (
      <div className="page au">
        <Header back={{ to: to("au"), label: "AU" }} />
        <div className="sh-entry au-entry" style={{ "--cols": 2 } as React.CSSProperties}>
          <div className="lg-head sh-entry-head">
            <div className="tl-head-text">
              <h1 className="page-title">
                {au.title}
                {admin === true ? (
                  <Link to={to("admin", "au", au.id)} className="mono adm-inline">
                    편집
                  </Link>
                ) : null}
              </h1>
              {au.sub ? <span className="page-sub">{au.sub}</span> : null}
            </div>
          </div>
          <h2 className="sh-h2 sh-h2-profile display">
            Profile<sup>[{pad2(people.length)}]</sup>
          </h2>
          <section className="pf2-grid" style={{ "--n": Math.max(1, people.length) } as React.CSSProperties}>
            {people.map((p, i) => (
              <article key={i} className="pf2-item">
                <div className="pf2-card">
                  {p.image ? <img src={publicUrl(p.image)} alt="" className="pf2-img" /> : null}
                  <span className="pf2-text">
                    <span className="pf2-head">
                      <span className="pf2-name">{p.name}</span>
                      {p.sub ? (
                        <span className="pf2-sub">
                          <span className="pf2-meta">{p.sub}</span>
                        </span>
                      ) : null}
                      {p.keywords?.length ? (
                        <span className="pf2-keys">
                          {p.keywords.map((k) => (
                            <span key={k} className="pf2-key">
                              {k}
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </span>
                    {p.brief?.length ? (
                      <ul className="pf2-brief">
                        {p.brief.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    ) : null}
                  </span>
                </div>
              </article>
            ))}
          </section>
          {au.synopsis ? (
            <section className="pf2-synopsis">
              <span className="tag">Synopsis</span>
              <p>{au.synopsis}</p>
            </section>
          ) : null}
          {mine.length ? (
            <section className="sh-logs">
              <h2 className="sh-h2 display">
                Log<sup>[{pad2(mine.length)}]</sup>
              </h2>
              <LogList logs={mine} />
            </section>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="page au">
      <Header />
      <div className="lg-wrap">
        <div className="lg-head">
          <div className="tl-head-text">
            <h1 className="page-title">
              AU<sup>[{pad2(list?.length ?? 0)}]</sup>
            </h1>
          </div>
        </div>
        {list && list.length === 0 ? <p className="muted center-note">아직 AU 가 없어요.</p> : null}
        {list?.length ? <Strip list={list} /> : null}
      </div>
    </div>
  );
}

/** 띠 색 위에 올릴 글자색 — 밝은 색이면 검정, 어두운 색이면 흰색 */
function inkOn(color: string): string | undefined {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return undefined;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#17181c" : "#ffffff";
}

/**
 * 세로 띠 목록 — AU 가 번호 순으로 좁은 세로 띠로 서 있고, 마우스를 올린 띠가 가로로 길어지며 표지를 보인다(펴진 띠에 제목은 없다).
 * 표지는 1920×1080 규격이라 펴진 띠는 정확히 16:9 이고, 표지는 처음부터 그 크기로 놓여 띠가 열리는 만큼만 드러난다(커지거나 잘리지 않는다).
 * 마우스가 떠나도 마지막에 편 띠는 그대로 펴져 있다(줄이 늘 꽉 차 있도록). 처음에는 1번이 펴져 있다.
 * 손가락으로는 한 번 누르면 펴지고, 펴진 띠를 누르면 그 AU 로 간다.
 * 띠 색은 AU 마다 따로 고를 수 있다(관리 화면의 "띠 색") — 안 고르면 페어 강조색과 옅은 강조색이 번갈아 칠해진다.
 */
function Strip({ list }: { list: AuMeta[] }) {
  const { to, theme } = useSite();
  const [open, setOpen] = useState(0);
  // 띠 위를 훑고 지나갈 때마다 펴졌다 접히지 않도록, 잠깐 머문 띠만 편다
  const wait = useRef<number | undefined>(undefined);
  const hover = (i: number) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setOpen(i), 90);
  };
  useEffect(() => () => window.clearTimeout(wait.current), []);
  return (
    <div className="aus-wrap">
      <ol
        className={"aus" + (list.length > 10 ? " is-many" : "")}
        style={{ "--n": list.length } as React.CSSProperties}
        onPointerLeave={() => window.clearTimeout(wait.current)}
      >
        {list.map((a, i) => {
          const own = (theme === "dark" ? a.colorDark || a.color : a.color) || "";
          const ink = own ? inkOn(own) : undefined;
          return (
            <li
              key={a.id}
              className={"aus-item" + (i === open ? " is-open" : "") + (a.cover ? " has-cover" : "")}
              style={own ? ({ "--aus-bg": own, ...(ink ? { "--aus-fg": ink } : {}) } as React.CSSProperties) : undefined}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") hover(i);
              }}
            >
              <Link
                to={to("au", a.id)}
                className="aus-link"
                aria-label={a.title}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) setOpen(i);
                }}
                onClick={(e) => {
                  window.clearTimeout(wait.current);
                  if (i === open) return;
                  // 마우스로 누르면 바로 간다 — 한 번 눌러 펴는 것은 손가락일 때만
                  if (window.matchMedia("(hover: hover)").matches) return;
                  e.preventDefault();
                  setOpen(i);
                }}
              >
                {a.cover ? <img src={publicUrl(a.cover)} alt="" className="aus-cover" loading="lazy" /> : null}
                <span className="aus-vt display" aria-hidden="true">
                  {a.title}
                </span>
                <span className="aus-ht display" aria-hidden="true">
                  {a.title}
                </span>
                <span className="aus-go" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 17L17 7M9 7h8v8" />
                  </svg>
                </span>
                <span className="aus-no mono" aria-hidden="true">
                  {pad2(i + 1)}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
