import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, withPair } from "../lib/router";
import { useJson } from "../lib/data";
import { pairPath, useSite } from "../lib/site";
import type { Pair, SubjectsFile } from "../lib/types";
import { publicUrl } from "../lib/url";
import { usePairRipple } from "./PairRipple";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 홈 포탈의 입구 — 랜딩 우상단(데스크톱)과 모바일 메뉴 하단에서 같이 쓴다.
 * 누르면 전체 화면에 홈 목록이 뜨고, 고르면 그 홈으로 넘어간다. 홈이 하나면 안 그린다.
 */
export function PairSwitch({ className = "", onClick, arrow = false }: { className?: string; onClick?: () => void; arrow?: boolean }) {
  const { pairs } = useSite();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (pairs.length < 2) return null;
  return (
    <>
      {arrow ? (
        // 모음집에 넣은 페어의 좁은 화면 헤더 — 굵은 화살표 하나가 홈 포탈로 나가는 입구다
        <button ref={trigger} type="button" className={`pair-arrow ${className}`} aria-haspopup="dialog" aria-expanded={open} aria-label="홈 목록" onClick={() => setOpen(true)}>
          <svg width="22" height="16" viewBox="0 0 22 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden="true">
            <path d="M21 8H3M9 2L3 8l6 6" />
          </svg>
        </button>
      ) : (
        // 원 안의 우상향 화살표 — 홈 포탈로 나가는 입구
        <button ref={trigger} type="button" className={`pair-sw ${className}`} aria-haspopup="dialog" aria-expanded={open} aria-label="홈 목록" onClick={() => setOpen(true)}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3.5 10.5l7-7M5 3.5h5.5V9" />
          </svg>
        </button>
      )}
      {open ? (
        <HomePortal
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
          onPick={() => {
            setOpen(false);
            onClick?.();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * 전체 화면 홈 포탈 — 홈마다 정사각 사진 카드 한 장, 2×2 로 놓인다. 지금 홈의 카드는 강조색 테두리가 있고 누르면 닫히기만 한다.
 * 모음집에 넣은 페어는 카드 없이 그 아래에 작은 동그란 썸네일로 가로로 늘어선다.
 */
function HomePortal({ onClose, onPick }: { onClose: () => void; onPick: () => void }) {
  const { site, homes, entries, pair, theme } = useSite();
  const { switchPair } = usePairRipple();
  const box = useRef<HTMLDivElement>(null);
  const colorOf = (p: typeof pair) => (theme === "dark" ? p.accentDark : p.accent);

  useEffect(() => {
    box.current?.focus(); // 초점은 목록 상자로 — 닫기 버튼에 두면 열자마자 테두리가 뜬다
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const pathOf = (p: typeof pair) => withPair(p.id === site.defaultPair ? "" : p.id);
  const pick = (p: typeof pair) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (p.id === pair.id) {
      onClose();
      return;
    }
    // 누른 지점(키보드면 카드 가운데)에서 파동이 번진다
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || r.left + r.width / 2;
    const y = e.clientY || r.top + r.height / 2;
    onPick();
    switchPair(pathOf(p), { x, y });
  };

  // body 는 .app 바깥이라 강조색을 직접 넘겨준다 (모바일 메뉴와 같은 이유로 body 에 그린다)
  return createPortal(
    <div ref={box} tabIndex={-1} className="hportal" role="dialog" aria-modal="true" aria-label="홈 목록" style={{ "--accent": colorOf(pair) } as React.CSSProperties}>
      <header className="hportal-head">
        <button type="button" className="mmenu-close display" onClick={onClose}>
          Close <span>×</span>
        </button>
      </header>
      <div className="hportal-body">
        <ul className="hportal-grid">
          {homes.map((p, i) => (
            <li key={p.id} style={{ "--c": colorOf(p), "--i": i } as React.CSSProperties}>
              <Link to={pathOf(p)} className="tk" aria-current={p.id === pair.id ? "page" : undefined} onClick={pick(p)}>
                <TicketFace pair={p} index={i} />
              </Link>
            </li>
          ))}
        </ul>
        {entries.length ? (
          <ul className="hportal-row">
            {entries.map((p, i) => (
              <li key={p.id} style={{ "--c": colorOf(p), "--i": homes.length + i } as React.CSSProperties}>
                <Link to={pathOf(p)} className="hc" aria-current={p.id === pair.id ? "page" : undefined} aria-label={`${p.name} — ${p.subjectsLine}`} onClick={pick(p)}>
                  <EntryThumb pair={p} />
                  <span className="hc-name display">{p.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/** 홈 카드의 내용 — 사진 위에 번호—코드 · 이름 / 인물 · 세계관(제작자) · 소개글 */
function TicketFace({ pair: p, index }: { pair: Pair; index: number }) {
  const image = p.portalImage || p.slides.map((s) => s.right || s.left).find(Boolean) || "";
  const text = p.portalText || p.synopsis || p.abstractTitle;
  return (
    <>
      <span className="tk-img">{image ? <img src={publicUrl(image)} alt="" loading="lazy" /> : null}</span>
      <span className="tk-info">
        <span className="tk-meta display">
          <span>{pad(index + 1)}</span>
          <span className="tk-rule" />
          <span>{p.code}</span>
        </span>
        <span className="tk-name display wide">{p.name}</span>
        <span className="tk-stub">
          <span className="tk-who">
            <span className="tk-dot" />
            {p.subjectsLine}
          </span>
          {p.tagline ? <span className="tk-by mono">{p.tagline}</span> : null}
          {text ? <span className="tk-text">{text}</span> : null}
        </span>
      </span>
    </>
  );
}

/**
 * 모음집에 넣은 페어의 동그란 썸네일. 그림은 포탈이미지 → 첫 랜딩 그림 → 첫 인물 그림 순으로 찾고,
 * 아무것도 없으면 코드 글자(LLM)가 들어간다.
 */
function EntryThumb({ pair: p }: { pair: Pair }) {
  const own = p.portalImage || p.slides.map((s) => s.right || s.left).find(Boolean) || "";
  const { subjects } = useJson<SubjectsFile>(own ? null : pairPath(p, "subjects.json"), { subjects: [], people: [] });
  const image = own || subjects.map((s) => s.image).find(Boolean) || "";
  return <span className="hc-img">{image ? <img src={publicUrl(image)} alt="" loading="lazy" /> : <span className="display">{p.code}</span>}</span>;
}
