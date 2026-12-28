import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { useJson } from "../lib/data";
import { byVolAndPage, pad2 } from "../lib/format";
import { Link } from "../lib/router";
import { pairPath, useSite } from "../lib/site";
import type { StoryMeta } from "../lib/types";

/** § 03 Story — 한 줄에 한 권 (Log 목록과 같은 줄: 권 · 제목과 초록 · 쪽) */
export function Story() {
  const { pair, to } = useSite();
  useTitle(`Story — ${pair.name}`);
  const raw = useJson<StoryMeta[]>(pairPath(pair, "stories.json"), []);
  // 1권부터 오름차순
  const stories = [...raw].sort(byVolAndPage);

  return (
    <div className="page story">
      <Header />
      <div className="st-wrap">
        <div className="st-head">
          <div className="tl-head-text">
            <h1 className="page-title">
              Story<sup>[{pad2(stories.length)}]</sup>
            </h1>
          </div>
        </div>
        <ol className="lgl">
          {stories.map((s) => (
            <li key={s.id}>
              <Link to={to("story", s.id)} aria-label={`Vol.${s.vol} ${s.title}`} className="lgr">
                <span className="lgr-no display">Vol. {pad2(s.vol)}</span>
                <span className="lgr-main">
                  <span className="lgr-title">{s.title}</span>
                  {s.abstract ? <span className="lgr-ex muted">{s.abstract}</span> : null}
                </span>
                <span className="lgr-chips mono" />
                <span className="lgr-meta mono muted">{s.pages ? `pp. ${s.pages}` : ""}</span>
              </Link>
            </li>
          ))}
        </ol>
        {stories.length === 0 ? <p className="muted center-note">아직 등록된 스토리가 없어요.</p> : null}

      </div>
    </div>
  );
}

