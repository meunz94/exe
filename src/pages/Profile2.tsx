import { Fragment, useEffect, useRef, useState } from "react";
import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { Markdown } from "../components/Markdown";
import { useJson } from "../lib/data";
import { Link } from "../lib/router";
import { hasSection, pairPath, useSite, useSubjectColors } from "../lib/site";
import type { SubjectsFile } from "../lib/types";
import { publicUrl } from "../lib/url";

/**
 * 간단 프로필 — 인물마다 카드 한 장(그림 · 이름 · 한 줄 프로필 · 키워드 칩 · 특징 몇 줄)과 그 아래 시놉시스.
 * 페어 DB 의 메뉴에 `profile2` 를 고른 홈에만 나온다.
 * 인물 페이지에 본문이 있으면 카드를 눌렀을 때 그 서술이 카드 아래로 펼쳐진다(한 번에 한 명, 다시 누르면 접힌다).
 * /profile2/<인물 ID> 로 들어오면 그 인물이 펼쳐진 채로 열린다.
 * 자세한 프로필(`profile`)도 있는 홈이면 펼친 자리에서(본문이 없으면 카드에서 바로) 그 인물 상세로 이어진다.
 */
export function Profile2({ id = "" }: { id?: string }) {
  const { pair } = useSite();
  useTitle(`Profile — ${pair.name}`);
  return (
    <div className="page profile2">
      <Header />
      <Profile2Body id={id} />
    </div>
  );
}

/** 간단 프로필의 본문(카드 줄 + 시놉시스). 모음집 항목 페이지도 이것을 그대로 쓴다 — 거기서는 자세한 프로필로 가는 링크가 없다(link=false) */
export function Profile2Body({ id = "", link = true }: { id?: string; link?: boolean }) {
  const { pair, to } = useSite();
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), {
    subjects: [],
    people: [],
  });
  const colors = useSubjectColors(subjects);
  const detail = link && hasSection(pair, "profile");
  const synopsis = pair.synopsis || pair.relation.text;
  // 주소가 /profile2/<인물 ID> 면 그 인물이 펼쳐진 채로 열린다
  const [openId, setOpenId] = useState<string | null>(id || null);
  const panel = useRef<HTMLElement>(null);
  const bodyOf = (s: (typeof subjects)[number]) =>
    s.sections.filter((x) => x.md.trim());
  const open = subjects.find((s) => s.id === openId) ?? null;
  const openIdx = open ? subjects.indexOf(open) : -1;
  // 펼치면 서술이 보이는 데까지 따라 내려간다
  useEffect(() => {
    if (!openId) return;
    panel.current?.scrollIntoView({
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [openId]);

  // 펼친 서술 — 누른 카드 바로 다음 자리에 끼워 넣는다 (한 열이면 그 카드 아래, 여러 열이면 카드 줄 아래 전체 폭)
  const detailPanel = open ? (
    <section
      key={open.id}
      ref={panel}
      aria-label={`${open.name} 프로필`}
      className="pf2-detail"
      style={{ "--c": colors[openIdx] } as React.CSSProperties}
    >
      <header className="pf2-detail-head">
        <h2 className="pf2-detail-name">
          {open.name}
          {open.role ? <span className="muted">{open.role}</span> : null}
        </h2>
        <span className="pf2-detail-tools">
          {detail ? (
            <Link to={to("profile", open.id)} className="mono">
              View profile ↗
            </Link>
          ) : null}
          <button
            type="button"
            className="mmenu-close display"
            onClick={() => setOpenId(null)}
          >
            Close <span>×</span>
          </button>
        </span>
      </header>
      {bodyOf(open).map((x, _, all) => (
        <article key={x.no + x.en} className="pf2-sec">
          {/* 본문에 ## 제목 없이 글만 쓴 인물은 제목 줄 없이 글만 */}
          {all.length > 1 || x.en !== "About" ? (
            <h3 className="pf2-sec-h">
              <span className="mono muted">{x.no}</span>
              <span className="display">{x.en}</span>
              {x.ko !== x.en ? <span className="muted">{x.ko}</span> : null}
            </h3>
          ) : null}
          <Markdown md={x.md} className="body14" />
        </article>
      ))}
    </section>
  ) : null;

  return (
    <>
      <section
        className="pf2-grid"
        style={{ "--n": Math.min(3, Math.max(1, subjects.length)) } as React.CSSProperties /* 한 줄에 최대 3명 */}
      >
        {subjects.map((s, i) => {
          // 이름 옆 한 줄 — 스펙 앞의 두 값 (예: 35세 · 남성)
          const meta = s.specs
            .slice(0, 2)
            .map((x) => x.v)
            .join(" · ");
          const brief = s.brief?.length ? s.brief : s.role ? [s.role] : [];
          const card = (
            <>
              {s.image ? (
                <img src={publicUrl(s.image)} alt="" className="pf2-img" />
              ) : null}
              <span className="pf2-text">
                <span className="pf2-head">
                  <span className="pf2-name">{s.name}</span>
                  <span className="pf2-sub">
                    {s.big && s.big !== s.name ? (
                      <span className="pf2-big">{s.big}</span>
                    ) : null}
                    {meta ? <span className="pf2-meta">{meta}</span> : null}
                  </span>
                  {s.keywords?.length ? (
                    <span className="pf2-keys">
                      {s.keywords.map((k) => (
                        <span key={k} className="pf2-key">
                          {k}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
                {brief.length ? (
                  <ul className="pf2-brief">
                    {brief.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                ) : null}
              </span>
            </>
          );
          return (
            <Fragment key={s.id}>
              <article className="pf2-item">
                {bodyOf(s).length ? (
                  <button
                    type="button"
                    className="pf2-card"
                    aria-expanded={s.id === openId}
                    aria-label={`${s.name} 프로필 ${s.id === openId ? "접기" : "펼치기"}`}
                    style={{ "--c": colors[i] } as React.CSSProperties}
                    onClick={() => setOpenId(s.id === openId ? null : s.id)}
                  >
                    {card}
                  </button>
                ) : detail ? (
                  <Link
                    to={to("profile", s.id)}
                    className="pf2-card"
                    aria-label={`${s.name} 프로필 보기`}
                    style={{ "--c": colors[i] } as React.CSSProperties}
                  >
                    {card}
                  </Link>
                ) : (
                  <div className="pf2-card">{card}</div>
                )}
              </article>
              {s.id === openId ? detailPanel : null}
            </Fragment>
          );
        })}
      </section>
      {synopsis ? (
        <section className="pf2-synopsis">
          <span className="tag">Synopsis</span>
          <p>{synopsis}</p>
        </section>
      ) : null}
    </>
  );
}
