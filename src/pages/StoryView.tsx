import { useMemo } from "react";
import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { Blocks } from "../components/Blocks";
import { splitFootnotes } from "../lib/content";
import { stripFrontmatter, useJson, useText } from "../lib/data";
import { pad2 } from "../lib/format";
import { Link } from "../lib/router";
import { pairPath, useSite } from "../lib/site";
import type { Chapter, StoryMeta, SubjectsFile } from "../lib/types";

/** § 02 Timeline — 챕터에 붙은 본문 읽기 화면 (/timeline/<글 id>). 본문은 로그 뷰어와 같은 블록으로 그린다 */
export function StoryView({ id }: { id: string }) {
  const { pair, to, shelved } = useSite();
  const stories = useJson<StoryMeta[]>(pairPath(pair, "stories.json"), []);
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  const chapters = useJson<Chapter[]>(pairPath(pair, "timeline.json"), []);
  const s = stories.find((x) => x.id === id);
  const chapterIdx = s?.chapter ? chapters.findIndex((c) => c.id === s.chapter) : -1;
  const chapter = chapters[chapterIdx];
  // 이전·다음은 같은 챕터 안에서만
  const siblings = s ? stories.filter((x) => x.chapter === s.chapter) : [];
  const at = siblings.findIndex((x) => x.id === id);
  const prev = siblings[at - 1];
  const next = siblings[at + 1];
  const raw = useText(s ? `${pair.id}/${s.path}` : null);
  useTitle(`${s?.title ?? "Timeline"} — ${pair.name}`);
  const { body, notes } = useMemo(() => splitFootnotes(stripFrontmatter(raw ?? "")), [raw]);
  // 모음집에 넣은 페어는 타임라인이 홈 한 장 안에 있다
  const list = shelved ? to() : to("timeline");
  const home = chapter ? `${list}#${chapter.id}` : list;

  return (
    <div className="page story-view">
      <Header back={{ to: home, label: "Timeline" }} />
      {s ? (
        <article className="sv">
          <div className="sv-head">
            {chapter ? (
              <Link to={home} className="mono muted sv-vol">
                TIMELINE {pad2(chapterIdx)} · {chapter.title}
              </Link>
            ) : null}
            <h1 className="display sv-title">{s.title}</h1>
          </div>

          {raw === null ? null : <Blocks md={body} subjects={subjects} />}

          <div aria-hidden="true" className="dots">
            ···
          </div>

          {notes.length ? (
            <ol className="sv-notes muted">
              {notes.map((n) => (
                <li key={n.n} id={`fn-${n.n}`}>
                  {n.text}
                </li>
              ))}
            </ol>
          ) : null}

          {prev || next ? (
            <nav aria-label="이전·다음" className="sv-nav">
              {prev ? (
                <Link to={to("timeline", prev.id)}>
                  <span className="mono muted">← PREV</span>
                  {prev.title}
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link to={to("timeline", next.id)} className="right">
                  <span className="mono muted">NEXT →</span>
                  {next.title}
                </Link>
              ) : null}
            </nav>
          ) : null}
        </article>
      ) : null}
    </div>
  );
}
