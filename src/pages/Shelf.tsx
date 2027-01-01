import { useState } from "react";
import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { useJson } from "../lib/data";
import { pad2 } from "../lib/format";
import { pairPath, useSite } from "../lib/site";
import type { Chapter, LogMeta, StoryMeta, SubjectsFile } from "../lib/types";
import { LogList } from "./Log";
import { Profile2Body } from "./Profile2";
import { ChapterBody, Chapters } from "./Timeline";

/**
 * 모음집에 넣은 페어의 홈 — 따로 홈을 차릴 만큼은 아닌 페어를 한 장으로 정리한다.
 * 페어 이름, 간단 프로필(`profile2` 와 같은 카드 · 시놉시스), 타임라인(항목이 있을 때만), 로그 목록. 메뉴도 랜딩도 없다.
 * 이런 페어는 홈 포탈에서 카드 대신 목록 한 줄로 나온다 (components/PairSwitch).
 */
export function ShelfEntry() {
  const { pair } = useSite();
  useTitle(pair.name);
  const logs = useJson<LogMeta[]>(pairPath(pair, "logs.json"), []);
  const chapters = useJson<Chapter[]>(pairPath(pair, "timeline.json"), []);
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  // 제목 · 프로필 카드 줄 · 로그가 같은 폭에 선다 — 폭은 카드 줄(한 줄에 최대 3명)을 따라가고, 1명이어도 2명 폭은 쓴다
  const cols = Math.min(3, Math.max(2, subjects.length));
  // 넓은 화면의 타임라인 모양은 페어 설정에서 고른다
  const click = pair.shelfTimeline === "click";
  const sub = [pair.subjectsLine, pair.tagline].filter(Boolean).join(" · ");
  return (
    <div className="page shelf-entry">
      <Header />
      <div className="sh-entry" style={{ "--cols": cols } as React.CSSProperties}>
        <div className="lg-head sh-entry-head">
          <div className="tl-head-text">
            <h1 className="page-title">{pair.name}</h1>
            {sub ? <span className="page-sub">{sub}</span> : null}
          </div>
        </div>
        <h2 className="sh-h2 sh-h2-profile display">
          Profile<sup>[{pad2(subjects.length)}]</sup>
        </h2>
        <Profile2Body link={false} />
        {chapters.length ? (
          <section className="sh-timeline">
            <h2 className="sh-h2 display">
              Timeline<sup>[{pad2(chapters.length)}]</sup>
            </h2>
            {/* 넓은 화면: 가로 선 위에 점이 늘어선다 — 점 아래로 모두 펼치거나(.sh-tl-track), 누른 항목만 펼친다(ClickTrack) */}
            {click ? (
              <ClickTrack chapters={chapters} />
            ) : (
              <div className="sh-tl-track">
                <Chapters chapters={chapters} />
              </div>
            )}
            {/* 좁은 화면: 제목 줄만 세로로 서고, 누른 항목만 펼친다 */}
            <FoldList chapters={chapters} />
          </section>
        ) : null}
        {logs.length ? (
          <section className="sh-logs">
            <h2 className="sh-h2 display">
              Log<sup>[{pad2(logs.length)}]</sup>
            </h2>
            <LogList logs={logs} />
          </section>
        ) : null}
      </div>
    </div>
  );
}

/** 가로 선의 점을 누르면 그 항목의 내용이 아래에 펼쳐진다 (넓은 화면 전용) */
function ClickTrack({ chapters }: { chapters: Chapter[] }) {
  // 처음에는 아무것도 고르지 않은 상태 — 고른 항목을 한 번 더 누르면 그 상태로 돌아간다
  const [sel, setSel] = useState<string | null>(null);
  const cur = chapters.find((c) => c.id === sel);
  return (
    <div className="sh-tlc">
      <div className="sh-tlc-track" data-none={cur ? undefined : ""}>
        {chapters.map((c, i) => {
          const numColor = c.major ? "var(--accent)" : "var(--fg)";
          return (
            <button key={c.id} type="button" className="sh-tlc-stop" aria-pressed={c === cur} onClick={() => setSel(c === cur ? null : c.id)}>
              <span className="display tl-num" style={{ color: numColor }}>
                {pad2(i)}
              </span>
              <span className="mono tl-kind">{c.day}</span>
              <span aria-hidden="true" className="sh-tlc-rail">
                <span className="sh-tlc-dot" style={{ background: numColor }} />
              </span>
              <span className="sh-tlc-title">{c.title}</span>
            </button>
          );
        })}
      </div>
      {cur ? (
        <div className="sh-tlc-panel">
          <ChapterBody key={cur.id} c={cur} />
        </div>
      ) : null}
    </div>
  );
}

/** 좁은 화면의 타임라인 — 번호 · 라벨 · 제목 줄만 세로 선에 서고, 누른 항목 하나만 내용이 펼쳐진다 */
function FoldList({ chapters }: { chapters: Chapter[] }) {
  const { pair } = useSite();
  const stories = useJson<StoryMeta[]>(pairPath(pair, "stories.json"), []);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="sh-tlf">
      {chapters.map((c, i) => {
        const numColor = c.major ? "var(--accent)" : "var(--fg)";
        // 제목뿐인 항목은 펼칠 것이 없다
        const has = !!c.body?.trim() || c.scenes.length > 0 || c.stories?.length > 0 || stories.some((s) => s.chapter === c.id);
        const on = has && open === c.id;
        return (
          <div key={c.id} className="sh-tlf-item">
            <button type="button" className="sh-tlf-head" aria-expanded={has ? on : undefined} disabled={!has} onClick={() => setOpen(on ? null : c.id)}>
              <span aria-hidden="true" className="sh-tlf-dot" style={{ background: numColor }} />
              <span className="display tl-num" style={{ color: numColor }}>
                {pad2(i)}
              </span>
              <span className="sh-tlf-text">
                <span className="mono tl-kind">{c.day}</span>
                <span className="sh-tlf-title">{c.title}</span>
              </span>
              {has ? (
                <span aria-hidden="true" className="mono sh-tlf-mark">
                  {on ? "−" : "+"}
                </span>
              ) : null}
            </button>
            {on ? (
              <div className="sh-tlf-body">
                <ChapterBody c={c} />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
