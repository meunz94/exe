import { useEffect, useMemo, useState } from "react";
import { PairRippleProvider, usePairRipple } from "./components/PairRipple";
import { BgmProvider } from "./lib/bgm";
import { useJson } from "./lib/data";
import { hasSection, pairPath } from "./lib/site";
import type { Track } from "./lib/types";
import { loadJson } from "./lib/data";
import { RouterProvider, useRouter } from "./lib/router";
import { SiteProvider, useSite } from "./lib/site";
import { useTheme } from "./lib/theme";
import type { Pair, Site } from "./lib/types";
import { Landing } from "./pages/Landing";
import { Profile } from "./pages/Profile";
import { Profile2 } from "./pages/Profile2";
import { SubjectPage } from "./pages/Subject";
import { Timeline } from "./pages/Timeline";
import { StoryView } from "./pages/StoryView";
import { Log } from "./pages/Log";
import { LogView } from "./pages/LogView";
import { Diary } from "./pages/Diary";
import { Gallery } from "./pages/Gallery";
import { Links } from "./pages/Links";
import { ShelfEntry } from "./pages/Shelf";
import { Login } from "./pages/Login";
import { Editor } from "./pages/Editor";
import { Admin } from "./pages/Admin";
import { Au } from "./pages/Au";
import { Backup } from "./pages/Backup";
import { AdminBar } from "./components/AdminBar";
import type { PostKind } from "./lib/admin";
import { AuthProvider } from "./lib/auth";
import { DATA_FROM_API } from "./lib/data";

export default function App() {
  const [site, setSite] = useState<Site | null>(null);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, toggleTheme] = useTheme();

  useEffect(() => {
    Promise.all([loadJson<Site>("site.json"), loadJson<Pair[]>("pairs.json")])
      .then(([s, p]) => {
        setSite(s);
        setPairs(p);
      })
      .catch((e) => setError(String(e)));
  }, []);

  const pairIds = useMemo(() => (pairs ?? []).map((p) => p.id), [pairs]);

  if (error) return <p className="mono" style={{ padding: 48 }}>데이터를 불러오지 못했어요 — {error}</p>;
  if (!site || !pairs || pairs.length === 0) return null;

  return (
    <RouterProvider pairIds={pairIds} defaultPair={site.defaultPair}>
      <SiteProvider site={site} pairs={pairs} theme={theme} toggleTheme={toggleTheme}>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </SiteProvider>
    </RouterProvider>
  );
}

/** 옮겨 간 주소 — 새 주소로 바꿔 넣는다 (뒤로 가기에 남지 않게) */
function Moved({ to }: { to: string }) {
  const { navigate } = useRouter();
  useEffect(() => navigate(to, true), [to, navigate]);
  return null;
}

function Shell() {
  const { route } = useRouter();
  const { pair, theme, shelved, to } = useSite();
  const accent = theme === "dark" ? pair.accentDark : pair.accent;
  // BGM 은 앱 전체에서 하나 — 페이지를 옮겨도 이어지고, 페어가 바뀌면 그 페어의 목록으로 넘어간다
  const playlist = useJson<Track[]>(pairPath(pair, "playlist.json"), []);

  let page: React.ReactNode;
  // 모음집에 넣은 페어의 홈은 한 장뿐 — 로그 주소와 타임라인 본문 주소만 그 글을 열고, 나머지 주소(예전 메뉴 주소 포함)는 전부 그 한 장이다
  // 로그인은 어느 홈의 메뉴도 아니다 — 주소는 /login 하나
  const bare = DATA_FROM_API && route.section === "admin" && ["log", "story", "diary"].includes(route.id);
  if (DATA_FROM_API && !route.pairId && route.section === "login") page = <Login />;
  // 글 편집기: /admin/<종류>/<id|new> (다른 페어는 /<페어>/admin/…)
  else if (bare) page = <Editor key={`${pair.id}/${route.id}/${route.sub}`} kind={route.id as PostKind} id={route.sub || "new"} />;
  // 관리 화면: /admin[/<종류>[/<id>]]
  else if (DATA_FROM_API && route.section === "admin") page = <Admin id={route.id} sub={route.sub} />;
  // 로그 백업: /backup[/<로그 id>] — 로그인한 관리자만
  else if (DATA_FROM_API && route.section === "backup") page = <Backup id={route.id} />;
  else if (DATA_FROM_API && !shelved && route.section === "au") page = <Au key={route.id} id={route.id} />;
  // 예전 스토리 주소는 타임라인으로 — /story/<id> 는 그 글의 읽기 화면
  else if (!shelved && route.section === "story") page = <Moved to={to("timeline", route.id)} />;
  else if (shelved)
    page =
      route.section === "log" && route.id ? <LogView id={route.id} /> : route.section === "timeline" && route.id ? <StoryView key={route.id} id={route.id} /> : <ShelfEntry key={pair.id} />;
  else
  // 이 홈에 없는 메뉴의 주소로 들어오면 없는 페이지
  switch (route.section && !hasSection(pair, route.section) ? "404" : route.section) {
    case "":
      page = <Landing key={pair.id} />;
      break;
    case "profile":
      page = route.id ? <SubjectPage key={route.id} id={route.id} /> : <Profile />;
      break;
    case "profile2":
      page = <Profile2 key={pair.id} id={route.id} />;
      break;
    case "timeline":
      page = route.id ? <StoryView key={route.id} id={route.id} /> : <Timeline />;
      break;
    case "log":
      page = route.id ? <LogView id={route.id} /> : <Log />;
      break;
    case "diary":
      page = <Diary id={route.id} />;
      break;
    case "gallery":
      page = <Gallery />;
      break;
    case "links":
      page = <Links />;
      break;
    default:
      page = <NotFound />;
  }

  return (
    <BgmProvider tracks={playlist}>
      <PairRippleProvider>
        <div className="app" style={{ "--accent": accent } as React.CSSProperties} data-section={shelved ? "shelf" : route.section || "landing"}>
          <PageFade routeKey={route.section === "backup" ? "backup" : route.section === "admin" ? `${route.pairId}/admin/${bare ? route.id : ""}` : shelved && !(route.id && (route.section === "log" || route.section === "timeline")) ? route.pairId : `${route.pairId}/${route.section}/${route.id}`} path={route.path}>
            {page}
          </PageFade>
          <AdminBar />
        </div>
      </PairRippleProvider>
    </BgmProvider>
  );
}

/** 페이지 전환 페이드인. 페어 전환 파동으로 들어온 페이지는 파동이 대신하므로 페이드하지 않는다 */
function PageFade({ routeKey, path, children }: { routeKey: string; path: string; children: React.ReactNode }) {
  const { noFadePath } = usePairRipple();
  return (
    <div key={routeKey} className={noFadePath === path ? "page-fade no-fade" : "page-fade"}>
      {children}
    </div>
  );
}

function NotFound() {
  return (
    <div className="page center-page">
      <h1 className="page-title">404</h1>
      <span className="page-sub">없는 페이지예요.</span>
    </div>
  );
}
