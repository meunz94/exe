import { useCallback, useEffect, useRef, useState } from "react";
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
  const { pair, to, theme } = useSite();
  const { admin } = useAuth();
  const list = useJson<AuMeta[] | null>(pairPath(pair, "au.json"), null);
  const logs = useJson<LogMeta[]>(pairPath(pair, "logs.json"), []);
  const au = id ? list?.find((a) => a.id === id) : undefined;
  useTitle(`${au ? au.title : "AU"} — ${pair.name}`);

  // 나란히 놓인 카드의 이름 높이를 맞춘다 — 소개 줄 수가 달라도 소개 칸을 가장 긴 쪽 높이로 맞춰, 이름이 더 높은 쪽에 나란히 선다
  const levelNames = useCallback((grid: HTMLElement | null) => {
    if (!grid) return;
    const run = () => {
      const cards = [...grid.querySelectorAll<HTMLElement>(".pf2-card")];
      const briefs = cards.map((c) => c.querySelector<HTMLElement>(".au-brief"));
      // 소개가 없는 카드의 빈 칸은 평소에는 접어 둔다(간격이 남지 않게) — 높이를 맞출 때만 편다
      briefs.forEach((b) => {
        if (!b) return;
        b.style.minHeight = "";
        b.style.display = b.childElementCount ? "" : "none";
      });
      // 좁은 화면에서 카드가 위아래로 쌓이면 맞출 것이 없다
      if (cards.length < 2 || cards.some((c) => c.offsetTop !== cards[0].offsetTop)) return;
      const tall = Math.max(...briefs.map((b) => b?.offsetHeight ?? 0));
      if (!tall) return;
      briefs.forEach((b) => {
        if (!b) return;
        b.style.display = "";
        b.style.minHeight = `${tall}px`;
      });
    };
    run();
    const watch = new ResizeObserver(run);
    watch.observe(grid);
    return () => watch.disconnect();
  }, []);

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
          <section ref={levelNames} className="pf2-grid" style={{ "--n": Math.max(1, people.length) } as React.CSSProperties}>
            {people.map((p, i) => (
              <article key={i} className="pf2-item">
                {p.role ? (
                  <span className="au-role display" style={{ color: (theme === "dark" ? p.roleColorDark || p.roleColor : p.roleColor) || undefined }}>
                    {p.role}
                  </span>
                ) : null}
                <div className="pf2-card">
                  {p.image ? <img src={publicUrl(p.image)} alt="" className="pf2-img" style={framed(p.imagePos, p.imageZoom)} /> : null}
                  <span className="pf2-text">
                    {/* 큰 이름 오른쪽에 두 줄(작은 윗줄 · 아랫줄)이 붙고, 그 아래에 소개가 글머리표 없이 줄글로 온다 */}
                    <span className="pf2-head">
                      <span className="pf2-name">{p.name}</span>
                      {p.alt || p.sub ? (
                        <span className="au-side">
                          {p.alt ? <span className="au-alt">{p.alt}</span> : null}
                          {p.sub ? <span className="au-meta">{p.sub}</span> : null}
                        </span>
                      ) : null}
                    </span>
                    <span className="au-brief">
                      {(p.brief ?? []).map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </span>
                  </span>
                </div>
              </article>
            ))}
          </section>
          {au.synopsis ? (
            <section className="pf2-synopsis">
              <p>{au.synopsis}</p>
            </section>
          ) : null}
          {mine.length ? (
            <section className="sh-logs">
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

/** 관리 화면에서 정한 그림의 자리·확대 — 확대는 보이는 자리를 중심으로 커진다(관리 화면의 틀과 같은 계산) */
function framed(pos?: string, zoom?: number): React.CSSProperties | undefined {
  if (!pos && !(zoom && zoom > 1)) return undefined;
  const at = pos || "50% 0%";
  return { objectPosition: at, ...(zoom && zoom > 1 ? { transform: `scale(${zoom})`, transformOrigin: at } : {}) };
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
const PER_ROW = 6;
const NARROW = "(max-width: 720px)";
function Strip({ list }: { list: AuMeta[] }) {
  const { to, theme } = useSite();
  // 띠가 많아져도 높이가 줄지 않도록 한 줄에 PER_ROW 개까지만 놓고, 줄 수에 맞춰 고르게 나눈다 (7개 → 4 + 3)
  const rows = Math.max(1, Math.ceil(list.length / PER_ROW));
  const per = Math.ceil(list.length / rows);
  // 넓은 화면에서는 줄마다 하나씩 펴져 있고, 좁은 화면(세로로 쌓임)에서는 전체에서 하나만 펴진다
  // 처음 펴져 있는 띠는 들어올 때마다 무작위로 고른다 — 줄마다 하나씩, 좁은 화면용으로는 그중 한 줄의 것
  const [opens, setOpens] = useState<Record<number, number>>(() =>
    Object.fromEntries(Array.from({ length: rows }, (_, r) => [r, Math.floor(Math.random() * Math.min(per, list.length - r * per))])),
  );
  const [last, setLast] = useState(() => {
    const r = Math.floor(Math.random() * rows);
    return r * per + (opens[r] ?? 0);
  });
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const setOpen = (i: number) => {
    setLast(i);
    setOpens((o) => ({ ...o, [Math.floor(i / per)]: i % per }));
  };
  // 띠 위를 훑고 지나갈 때마다 펴졌다 접히지 않도록, 잠깐 머문 띠만 편다
  const wait = useRef<number | undefined>(undefined);
  const hover = (i: number) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setOpen(i), 90);
  };
  useEffect(() => () => window.clearTimeout(wait.current), []);
  return (
    <div className="aus-wrap" onPointerLeave={() => window.clearTimeout(wait.current)}>
      {Array.from({ length: rows }, (_, r) => list.slice(r * per, r * per + per)).map((row, r) => (
      <ol
        key={r}
        className="aus"
        style={{ "--n": per } as React.CSSProperties}
      >
        {row.map((a, li) => {
          const i = r * per + li;
          const isOpen = narrow ? i === last : (opens[r] ?? 0) === li;
          const own = (theme === "dark" ? a.colorDark || a.color : a.color) || "";
          const ink = own ? inkOn(own) : undefined;
          return (
            <li
              key={a.id}
              className={"aus-item" + (isOpen ? " is-open" : "") + (a.cover ? " has-cover" : "") + (a.warn ? " has-warn" : "")}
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
                  if (isOpen) return;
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
                {a.warn ? (
                  <span className="aus-warn" role="img" aria-label="경고">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round">
                      <path d="M12 4.5v9.5" />
                      <path d="M12 19.4v.1" />
                    </svg>
                  </span>
                ) : null}
                <span className="aus-no mono" aria-hidden="true">
                  {pad2(i + 1)}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      ))}
    </div>
  );
}
