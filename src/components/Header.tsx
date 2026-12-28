import { useEffect, useState } from "react";
import ThemeToggle from "./ThemeToggle";
import { BgmPlayer } from "./BgmPlayer";
import { createPortal } from "react-dom";
import { Link, useRouter } from "../lib/router";
import { hasSection, pairPath, useSite } from "../lib/site";
import { useAuth } from "../lib/auth";
import { DATA_FROM_API, useJson } from "../lib/data";
import { PairSwitch } from "./PairSwitch";
import { playNavTick } from "../lib/click";

export const SECTIONS: { id: string; label: string; ko: string }[] = [
  { id: "profile", label: "Profile", ko: "프로필" },
  { id: "profile2", label: "Profile", ko: "간단 프로필" }, // 메뉴에서 고른 홈에만 (lib/site 의 hasSection)
  { id: "timeline", label: "Timeline", ko: "타임라인" },
  { id: "story", label: "Story", ko: "스토리" },
  { id: "log", label: "Log", ko: "로그" },
  { id: "au", label: "AU", ko: "어나더 유니버스" }, // AU 가 한 편이라도 있는 홈에만 (관리자에게는 늘 보인다)
  { id: "diary", label: "Diary", ko: "일기장" },
  { id: "gallery", label: "Gallery", ko: "갤러리" },
  { id: "links", label: "Links", ko: "이웃 · 방명록" },
];

/** 지금 홈이 쓰는 메뉴만 — 번호는 남은 것끼리 다시 매겨진다 */
export function useSections() {
  const { pair, shelved } = useSite();
  const { admin } = useAuth();
  const au = useJson<unknown[]>(DATA_FROM_API && !shelved ? pairPath(pair, "au.json") : null, []);
  // 모음집에 넣은 페어의 홈은 한 장뿐이라 메뉴가 없다
  return shelved ? [] : SECTIONS.filter((s) => (s.id === "au" ? DATA_FROM_API && (au.length > 0 || admin === true) : hasSection(pair, s.id)));
}

/**
 * 섹션 페이지 상단 바. 왼쪽 페어 이름, 가운데 메뉴(현재 섹션에 점), 오른쪽은
 * "§ 01" 같은 섹션 번호 또는 "← Log" 같은 뒤로가기.
 * 모바일에선 메뉴가 Menu 버튼 → 전체 화면 목록으로 바뀐다.
 */
export function Header({ right, back }: { right?: React.ReactNode; back?: { to: string; label: string } }) {
  const { pair, to, theme, toggleTheme, shelved } = useSite();
  const { route, back: goBack } = useRouter();
  const [open, setOpen] = useState(false);
  const sections = useSections();

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const backLink = back ? (
    <Link
      to={back.to}
      className="hdr-back display"
      onClick={(e) => {
        // 보던 목록(페이지·필터·스크롤)으로 돌아간다. 직접 링크로 들어왔으면 목록 첫 화면
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        goBack(back.to);
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M19 12H5M11 6l-6 6 6 6" />
      </svg>
      {back.label}
    </Link>
  ) : null;

  // 모음집에 넣은 페어 — 홈이 한 장뿐이라 브랜드 링크도 메뉴도 없다.
  // 랜딩과 같은 자리 배치: 가운데 밝기 토글, 오른쪽 HOMES. 음악은 왼쪽.
  // 좁은 화면에서는 다른 홈처럼 셋 다 Menu 안으로 들어간다
  if (shelved)
    return (
      <>
        <header className="hdr hdr-shelved">
          <span className="hdr-brand-wrap">
            <BgmPlayer compact className="desktop-only" />
            {/* 좁은 화면: 왼쪽에 굵은 화살표(홈 포탈로). 로그 화면에서는 그 자리에 ← Log 가 선다 */}
            {backLink ?? <PairSwitch arrow className="mobile-only" />}
          </span>
          <ThemeToggle theme={theme} onToggle={toggleTheme} className="desktop-only" />
          <span className="hdr-right desktop-only">
            <PairSwitch />
          </span>
          <button type="button" className="hdr-menu display mobile-only" onClick={() => setOpen(true)}>
            Menu
          </button>
        </header>
        {open ? <MobileMenu onClose={() => setOpen(false)} /> : null}
      </>
    );

  return (
    <>
      <header className="hdr">
        <span className="hdr-brand-wrap">
          <Link to={to()} className="hdr-brand display wide">
            {pair.name}
          </Link>
          {backLink}
        </span>
        <nav aria-label="주요 메뉴" className="hdr-nav desktop-only">
          {sections.map((s) => (
            <Link key={s.id} to={to(s.id)} aria-current={route.section === s.id ? "page" : undefined} onClick={playNavTick}>
              {s.label}
              <span className="hdr-dot" />
            </Link>
          ))}
        </nav>
        <span className="hdr-right desktop-only">
          {right ?? null}
          <BgmPlayer compact />
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
        </span>
        <button type="button" className="hdr-menu display mobile-only" onClick={() => setOpen(true)}>
          Menu
        </button>
      </header>
      {open ? <MobileMenu onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function MobileMenu({ onClose }: { onClose: () => void }) {
  const { pair, to, theme, toggleTheme, shelved } = useSite();
  const { route } = useRouter();
  const sections = useSections();
  // 페이지 전환 애니메이션(transform)이 걸린 조상 안에서는 fixed 가 뷰포트 기준이 아니게 되므로 body 로 꺼낸다.
  // body 는 .app 바깥이라 페어 강조색을 직접 넘겨준다.
  const accent = theme === "dark" ? pair.accentDark : pair.accent;
  return createPortal(
    <div className="mmenu" role="dialog" aria-label="메뉴" style={{ "--accent": accent } as React.CSSProperties}>
      <header className="mmenu-head">
        <span className="mmenu-tools">
          <ThemeToggle theme={theme} onToggle={toggleTheme} className="mmenu-theme" />
          <BgmPlayer compact />
        </span>
        <button type="button" className="mmenu-close display" onClick={onClose}>
          Close <span>×</span>
        </button>
      </header>
      <h1 className="mmenu-title display wide">
        {pair.abstractTitle || pair.name}
        <span className="accent">.</span>
      </h1>
      <nav aria-label="주요 메뉴" className="mmenu-nav">
        {sections.map((s, i) => {
          const cur = route.section === s.id;
          return (
            <Link
              key={s.id}
              to={to(s.id)}
              onClick={() => {
                playNavTick();
                onClose();
              }}
            >
              <span className="mono" style={{ color: cur ? "var(--accent)" : "var(--muted)" }}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="mmenu-label display wide">
                {s.label}
                {cur ? <span className="accent">.</span> : null}
              </span>
              <span className="mmenu-ko muted">{s.ko}</span>
            </Link>
          );
        })}
      </nav>
      {/* 모음집에 넣은 페어는 헤더의 화살표가 홈 포탈 입구라 메뉴 안에는 두지 않는다 */}
      {shelved ? null : <PairSwitch className="mmenu-pair" onClick={onClose} />}
    </div>,
    document.body,
  );
}
