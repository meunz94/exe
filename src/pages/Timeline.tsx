import { Chat } from "../components/Chat";
import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { Markdown } from "../components/Markdown";
import { splitFootnotes } from "../lib/content";
import { DATA_FROM_API, useJson } from "../lib/data";
import { useAuth } from "../lib/auth";
import { pad2 } from "../lib/format";
import { Link } from "../lib/router";
import { pairPath, useSite } from "../lib/site";
import type { Chapter, StoryMeta, SubjectsFile } from "../lib/types";

/** § 02 Timeline — 챕터별 고정 번호 + 요약 + 장면 말풍선 + 그 챕터의 본문(읽기 화면 /timeline/<글 id>) */
export function Timeline() {
  const { pair } = useSite();
  useTitle(`Timeline — ${pair.name}`);
  const chapters = useJson<Chapter[]>(pairPath(pair, "timeline.json"), []);

  return (
    <div className="page timeline">
      <Header />
      <div className="tl-wrap">
        <div className="tl-head">
          <div className="tl-head-text">
            <h1 className="page-title">
              Timeline<sup>[{pad2(chapters.length)}]</sup>
            </h1>
          </div>
        </div>
        <Chapters chapters={chapters} />
      </div>
    </div>
  );
}

/** 챕터 줄들 — Timeline 화면과 모음집에 넣은 페어의 홈 한 장(pages/Shelf)이 같이 쓴다 */
export function Chapters({ chapters }: { chapters: Chapter[] }) {
  return (
    <>
      {chapters.map((c, i) => {
        const numColor = c.major ? "var(--accent)" : "var(--fg)";
        return (
          <section key={c.id} id={c.id} className="tl-chapter" style={{ "--tl-dot": numColor } as React.CSSProperties}>
            <div className="tl-num-col">
              <div className="tl-sticky">
                <span className="display tl-num" style={{ color: numColor }}>
                  {pad2(i)}
                </span>
                <span className="tl-meta mono">
                  <span className="tl-kind">{c.day}</span>
                </span>
              </div>
            </div>
            <div aria-hidden="true" className="tl-axis desktop-only">
              <span className="tl-axis-line" />
              <span className="tl-axis-dot" style={{ background: numColor }} />
            </div>
            <ChapterBody c={c} />
          </section>
        );
      })}
    </>
  );
}

/** 한 챕터의 내용 — 제목(관리자에게는 편집 링크) · 요약 · 장면 말풍선 · 본문 링크 */
export function ChapterBody({ c }: { c: Chapter }) {
  const { pair, to } = useSite();
  const stories = useJson<StoryMeta[]>(pairPath(pair, "stories.json"), []);
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  const storyOf = (id: string) => stories.find((s) => s.id === id);
  const { admin } = useAuth();
  // 본문 글의 "타임라인" 칸이 기준이다 (예전 파일에는 챕터에 목록이 들어 있다)
  const storiesOf = (c: Chapter) => (DATA_FROM_API ? stories.filter((s) => s.chapter === c.id).map((s) => s.id) : c.stories);
  const { body, notes } = splitFootnotes(c.body);
  return (
    <div className="tl-body">
      <div className="tl-text">
        <h2 className="tl-title">
          {c.title}
          {admin === true ? (
            <>
              <Link to={to("admin", "chapter", c.id)} className="mono adm-inline">
                편집
              </Link>
              <Link to={`${to("admin", "story", "new")}?chapter=${encodeURIComponent(c.id)}`} className="mono adm-inline">
                본문 추가
              </Link>
            </>
          ) : null}
        </h2>
        <Markdown md={body} className="body14" />
        {notes.length ? (
          <ol className="tl-notes muted">
            {notes.map((n) => (
              <li key={n.n} id={`fn-${n.n}`}>
                {n.text}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
      {c.scenes.length ? (
        <div className="tl-scenes">
          {c.scenes.map((s) => (
            <div key={s.no} className="tl-scene">
              <span className="mono muted tl-scene-label">
                SCENE {s.no}
                {s.place ? ` · ${s.place}` : ""}
              </span>
              <Chat lines={s.lines} subjects={subjects} />
            </div>
          ))}
        </div>
      ) : null}
      {storiesOf(c).length ? (
        <div className="tl-logs">
          <span className="mono muted">Log —</span>
          {storiesOf(c).map((id) => (
            <Link key={id} to={to("timeline", id)}>
              {storyOf(id)?.title ?? id} <span aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
