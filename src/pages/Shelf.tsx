import { useTitle } from "../components/Head";
import { Header } from "../components/Header";
import { useJson } from "../lib/data";
import { pad2 } from "../lib/format";
import { pairPath, useSite } from "../lib/site";
import type { LogMeta, SubjectsFile } from "../lib/types";
import { LogLabel } from "./Log";
import { Profile2Body } from "./Profile2";

/**
 * 모음집에 넣은 페어의 홈 — 따로 홈을 차릴 만큼은 아닌 페어를 한 장으로 정리한다.
 * 페어 이름, 간단 프로필(`profile2` 와 같은 카드 · 시놉시스), 로그 라벨. 메뉴도 랜딩도 없다.
 * 이런 페어는 홈 포탈에서 카드 대신 목록 한 줄로 나온다 (components/PairSwitch).
 */
export function ShelfEntry() {
  const { pair } = useSite();
  useTitle(pair.name);
  const logs = useJson<LogMeta[]>(pairPath(pair, "logs.json"), []);
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  // 제목 · 프로필 카드 줄 · 로그가 같은 폭에 선다 — 폭은 카드 줄(한 줄에 최대 3명)을 따라가고, 1명이어도 2명 폭은 쓴다
  const cols = Math.min(3, Math.max(2, subjects.length));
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
        {logs.length ? (
          <section className="sh-logs">
            <h2 className="sh-h2 display">
              Log<sup>[{pad2(logs.length)}]</sup>
            </h2>
            <div className="lg-grid">
              {logs.map((l) => (
                <LogLabel key={l.id} l={l} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
