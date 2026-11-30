import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, withPair } from "../lib/router";
import { useSite } from "../lib/site";
import { publicUrl } from "../lib/url";
import { usePairRipple } from "./PairRipple";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 홈 포탈의 입구 — 랜딩 우상단(데스크톱)과 모바일 메뉴 하단에서 같이 쓴다.
 * 누르면 전체 화면에 홈 목록이 뜨고, 고르면 그 홈으로 넘어간다. 홈이 하나면 안 그린다.
 */
export function PairSwitch({ className = "", onClick }: { className?: string; onClick?: () => void }) {
  const { pairs } = useSite();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (pairs.length < 2) return null;
  return (
    <>
      <button ref={trigger} type="button" className={`pair-sw ${className}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span className="pair-sw-name display wide">Homes</span>
        <span className="pair-sw-count mono">{pad(pairs.length)}</span>
        <span className="pair-sw-arrow" aria-hidden="true">
          ↗
        </span>
      </button>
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

/** 전체 화면 홈 포탈 — 홈마다 정사각 사진 카드 한 장, 2×2 로 놓인다. 지금 홈의 카드는 강조색 테두리가 있고 누르면 닫히기만 한다 */
function HomePortal({ onClose, onPick }: { onClose: () => void; onPick: () => void }) {
  const { site, pairs, pair, theme } = useSite();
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

  // body 는 .app 바깥이라 강조색을 직접 넘겨준다 (모바일 메뉴와 같은 이유로 body 에 그린다)
  return createPortal(
    <div ref={box} tabIndex={-1} className="hportal" role="dialog" aria-modal="true" aria-label="홈 목록" style={{ "--accent": colorOf(pair) } as React.CSSProperties}>
      <header className="hportal-head">
        <button type="button" className="mmenu-close display" onClick={onClose}>
          Close <span>×</span>
        </button>
      </header>
      <ul className="hportal-grid">
        {pairs.map((p, i) => {
          const cur = p.id === pair.id;
          const to = withPair(p.id === site.defaultPair ? "" : p.id);
          const image = p.portalImage || p.slides.map((s) => s.right || s.left).find(Boolean) || "";
          const text = p.portalText || p.synopsis || p.abstractTitle;
          return (
            <li key={p.id} style={{ "--c": colorOf(p), "--i": i } as React.CSSProperties}>
              <Link
                to={to}
                className="tk"
                aria-current={cur ? "page" : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  if (cur) {
                    onClose();
                    return;
                  }
                  // 누른 지점(키보드면 카드 가운데)에서 파동이 번진다
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX || r.left + r.width / 2;
                  const y = e.clientY || r.top + r.height / 2;
                  onPick();
                  switchPair(to, { x, y });
                }}
              >
                <span className="tk-img">{image ? <img src={publicUrl(image)} alt="" loading="lazy" /> : null}</span>
                <span className="tk-info">
                  <span className="tk-meta display">
                    <span>{pad(i + 1)}</span>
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
              </Link>
            </li>
          );
        })}
      </ul>
    </div>,
    document.body,
  );
}
