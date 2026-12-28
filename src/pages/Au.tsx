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
 *   /au        갤러리형 목록: 표지(16:9) 썸네일만. 누르면 그 AU 로 간다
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
        {list?.length ? <Grid list={list} /> : null}
      </div>
    </div>
  );
}

/**
 * 갤러리형 목록 — 표지(1920×1080, 16:9)만 보인다 — 글자 없음. 누르면 그 AU 로 간다.
 */
function Grid({ list }: { list: AuMeta[] }) {
  const { to } = useSite();
  return (
    <ol className="aug">
      {list.map((a) => (
        <li key={a.id}>
          <Link to={to("au", a.id)} className="aug-item" aria-label={a.title}>
            <span className="aug-cover">{a.cover ? <img src={publicUrl(a.cover)} alt="" loading="lazy" /> : null}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
