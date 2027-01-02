import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "../components/Icon";
import { useTitle } from "../components/Head";
import { deleteEntry, deletePair, listEntries, orderEntries, saveEntry, savePairs, saveSettings, uploadImage, type Entry } from "../lib/admin";
import { useAuth } from "../lib/auth";
import { clearDataCache, useJson } from "../lib/data";
import { Link, useRouter, withPair } from "../lib/router";
import { KINDS, PAIR_FIELDS, SITE_FIELDS, formToPair, formToSite, fromForm, pairToForm, siteToForm, toForm, type Field, type Form, type FormCtx, type KindDef } from "../lib/schema";
import { pairPath, useSite } from "../lib/site";
import type { Slide, StoryMeta, SubjectsFile } from "../lib/types";
import { publicUrl } from "../lib/url";
import { CastAdmin } from "./CastAdmin";

const PAIR_KINDS = ["subject", "person", "chapter", "gallery", "track", "au"];
const GLOBAL_KINDS = ["neighbor", "guest", "comment"];
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * 관리 화면 — /admin (다른 페어는 /<페어>/admin).
 *   /admin                 메뉴
 *   /admin/<종류>          목록 (인물 · 타임라인 · 갤러리 · 링크 · 방명록 …)
 *   /admin/<종류>/<id|new> 입력 폼
 *   /admin/pairs[/<id|new>] 페어 · /admin/site 사이트 설정
 * 넓은 화면은 왼쪽 메뉴 + 오른쪽 내용, 좁은 화면은 메뉴 → 목록 → 폼으로 한 단계씩 들어간다.
 */
export function Admin({ id, sub }: { id: string; sub: string }) {
  const { admin } = useAuth();
  const { pair, to } = useSite();
  const { navigate } = useRouter();
  useTitle(`관리 — ${pair.name}`);

  if (admin === null) return null;
  if (admin === false)
    return (
      <div className="page center-page">
        <span className="page-sub">로그인이 필요해요.</span>
        <button type="button" className="btn-solid" onClick={() => navigate("/login")}>
          로그인
        </button>
      </div>
    );

  const def = KINDS[id];
  let body: React.ReactNode = null;
  if (def) body = sub ? <EntryForm key={`${pair.id}/${id}/${sub}`} def={def} id={sub} /> : <EntryList key={`${pair.id}/${id}`} def={def} />;
  else if (id === "pairs") body = sub ? <PairForm key={sub} id={sub} /> : <PairList />;
  else if (id === "site") body = <SiteForm />;
  else if (id === "cast") body = <CastAdmin key={pair.id} />;

  return (
    <div className="am" data-depth={!id ? 0 : !sub ? 1 : 2}>
      <aside className="am-side">
        <div className="am-side-head">
          <Link to={to()} className="am-home" aria-label={`${pair.name} 로 돌아가기`} title={pair.name}>
            <Icon name="back" size={16} />
          </Link>
          <b className="display">관리</b>
        </div>
        <Menu current={id === "pairs" && sub === pair.id ? "pair" : id} />
      </aside>
      <main className="am-main">{body}</main>
    </div>
  );
}

const MENU_ICON: Record<string, IconName> = {
  pair: "settings", subject: "user", person: "users", chapter: "clock", gallery: "image", track: "music", au: "layers",
  log: "file", story: "book", diary: "calendar", backup: "archive", pairs: "grid", site: "settings",
  link: "link", neighbor: "home", guest: "message", comment: "comment", cast: "speakers",
};
function Menu({ current }: { current: string }) {
  const { pair, pairs, site, to } = useSite();
  const { navigate } = useRouter();
  const item = (key: string, label: string, href: string) => (
    <Link key={key} to={href} className="am-menu-item" aria-current={current === key ? "page" : undefined}>
      <Icon name={MENU_ICON[key] ?? "file"} />
      <span>{label}</span>
    </Link>
  );
  return (
    <nav className="am-menu" aria-label="관리 메뉴">
      {/* 어느 페어를 고칠지 고른다 — 아래 묶음은 고른 페어의 것 */}
      <label className="am-pick">
        <span className="sr-only">고칠 페어</span>
        <select value={pair.id} onChange={(e) => navigate(withPair(e.target.value === site.defaultPair ? "" : e.target.value, "admin"))}>
          {pairs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {item("pair", "페어 설정", to("admin", "pairs", pair.id))}
      {PAIR_KINDS.map((k) => item(k, KINDS[k].label, to("admin", k)))}
      {item("cast", "화자", to("admin", "cast"))}
      <span className="mono muted am-menu-h">글</span>
      {item("log", "로그", to("log"))}
      {item("diary", "일기", to("diary"))}
      {item("backup", "로그 백업", to("backup"))}
      <span className="mono muted am-menu-h">사이트</span>
      {item("pairs", "페어 목록", to("admin", "pairs"))}
      {item("site", "사이트 설정", to("admin", "site"))}
      {GLOBAL_KINDS.map((k) => item(k, KINDS[k].label, to("admin", k)))}
    </nav>
  );
}

/** 폼·목록이 같이 쓰는 값들 */
function useCtx(count = 0): FormCtx {
  const { pair, pairs } = useSite();
  const { subjects } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  return useMemo(() => ({ pair, pairs, subjects, count }), [pair, pairs, subjects, count]);
}
const scopeOf = (def: KindDef, pairId: string) => (def.scope === "pair" ? pairId : "");

export function Top({ back, backLabel, title, count, narrowBack, children }: { back: string; backLabel: string; title: string; narrowBack?: boolean; count?: number; children?: React.ReactNode }) {
  return (
    <header className="am-top">
      {/* narrowBack: 옆 메뉴가 보이는 넓은 화면에서는 숨긴다 (좁은 화면에서는 메뉴로 돌아가는 유일한 길) */}
      <Link to={back} className={`am-back${narrowBack ? " narrow" : ""}`}>
        <Icon name="back" size={16} />
        {backLabel}
      </Link>
      <h1 className="am-title">
        <span>{title}</span>
        {count != null ? <span className="am-count">{count}</span> : null}
      </h1>
      <span className="am-top-tools">{children}</span>
    </header>
  );
}

/* ───────── 목록 ───────── */

function EntryList({ def }: { def: KindDef }) {
  const { pair, to } = useSite();
  const scope = scopeOf(def, pair.id);
  const base = (id = "") => to("admin", def.kind, id);
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [note, setNote] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  /** 그 자리에서 펼쳐 고치는 목록: 펼친 줄의 id ("new" = 새 항목) */
  const [openId, setOpenId] = useState("");
  // 넓은 화면의 타임라인 · 플레이리스트 · AU 는 목록 오른쪽에 편집 칸을 따로 둔다 (좁으면 그 줄 아래에 펼치거나, AU 는 편집 페이지로 간다)
  const wide = useWide();
  const pane = useRef<HTMLDivElement>(null);
  // 아래쪽 줄을 눌러 열면 편집 칸의 머리가 보이게 화면을 맞춘다
  useEffect(() => {
    const el = pane.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, [openId]);
  const side = wide && (def.kind === "chapter" || def.kind === "track" || def.kind === "au");
  /** 누르면 이 화면 안에서 열리는 목록인지 */
  const here = def.inline || side;
  const form = (id: string) => (
    <>
      <EntryForm
        key={id}
        def={def}
        id={id}
        embedded={{
          onSaved: (nid) => {
            if (id === "new") setOpenId(nid);
            load();
          },
          onRemoved: () => {
            setOpenId("");
            if (id !== "new") load();
          },
        }}
      />
      {def.kind === "chapter" && id !== "new" ? <ChapterBodies chapter={id} /> : null}
    </>
  );

  const load = () =>
    listEntries(def.kind, scope)
      .then(setRows)
      .catch((e) => setNote(errText(e, "불러오지 못했어요")));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.kind, scope]);

  const move = async (i: number, by: number) => {
    if (!rows) return;
    const next = [...rows];
    const [it] = next.splice(i, 1);
    next.splice(i + by, 0, it);
    setRows(next);
    try {
      await orderEntries(def.kind, scope, next.map((r) => r.id));
      // 인물 번호(01, 02)는 순서를 따른다
      if (def.kind === "subject")
        for (const [n, r] of next.entries()) {
          const no = String(n + 1).padStart(2, "0");
          if (r.data.no !== no) await saveEntry({ kind: def.kind, pair: scope, id: r.id, status: r.status, data: { ...r.data, no } });
        }
      clearDataCache();
      if (def.kind === "subject") load();
    } catch (e) {
      setNote(errText(e, "순서를 바꾸지 못했어요"));
      load();
    }
  };

  /** 갤러리: 여러 장을 한 번에 — 파일 이름이 제목이 된다 */
  const addImages = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    for (const [i, f] of images.entries()) {
      setNote(`올리는 중… ${i + 1} / ${images.length}`);
      try {
        const image = await uploadImage(f);
        await saveEntry({ kind: def.kind, pair: scope, id: "", isNew: true, status: "public", data: { title: f.name.replace(/\.[^.]+$/, ""), caption: "", image } });
      } catch (e) {
        setNote(errText(e, "올리지 못했어요"));
        break;
      }
    }
    if (images.length) setNote((n) => (n.startsWith("올리는 중") ? "" : n));
    clearDataCache();
    load();
  };

  return (
    <>
      <Top back={to("admin")} backLabel="관리" title={def.label} count={rows?.length}>
        {def.kind === "gallery" ? (
          <button type="button" className="ed-mini mono" onClick={() => pick.current?.click()}>
            ＋ 여러 장 올리기
          </button>
        ) : null}
        {here ? (
          <button type="button" className="btn-solid am-add" onClick={() => setOpenId(openId === "new" ? "" : "new")}>
            ＋ 추가
          </button>
        ) : (
        <Link to={base("new")} className="btn-solid am-add">
          ＋ 추가
        </Link>
        )}
      </Top>
      {note ? <p className="am-note mono">{note}</p> : null}
      {def.inline && !side && openId === "new" ? <div className="am-acc-body new">{form("new")}</div> : null}
      <div className={side ? "am-split" : undefined}>
      <ol className="am-list">
        {(rows ?? []).map((r, i) => (
          <li key={r.id} className={`am-row${here ? " acc" : ""}`} data-open={openId === r.id || undefined}>
            {def.sortable ? (
              <span className="am-move">
                <button type="button" aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button type="button" aria-label="아래로" disabled={i === (rows?.length ?? 0) - 1} onClick={() => move(i, 1)}>
                  ↓
                </button>
              </span>
            ) : null}
            <Link
              to={base(r.id)}
              className="am-row-main"
              aria-expanded={here ? openId === r.id : undefined}
              onClick={
                here
                  ? (e) => {
                      e.preventDefault();
                      setOpenId(openId === r.id ? "" : r.id);
                    }
                  : undefined
              }
            >
              {typeof r.data.image === "string" && r.data.image ? <img src={publicUrl(r.data.image)} alt="" loading="lazy" className={def.kind === "neighbor" ? "whole" : undefined} /> : null}
              <span className="am-row-text">
                <b>{def.title(r.data) || "(제목 없음)"}</b>
                {def.sub?.(r.data) ? <span className="muted">{def.sub(r.data)}</span> : null}
              </span>
              {r.status === "hidden" ? <span className="mono am-badge">숨김</span> : null}
              <span aria-hidden="true" className="muted am-chev">
                ›
              </span>
            </Link>
            {def.inline && !side && openId === r.id ? <div className="am-acc-body">{form(r.id)}</div> : null}
          </li>
        ))}
      </ol>
      {side && openId ? <div ref={pane} className="am-acc-body am-pane">{form(openId)}</div> : null}
      </div>
      {rows && rows.length === 0 ? <p className="muted am-empty">아직 없어요.</p> : null}
      <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { addImages([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </>
  );
}

/** 편집 칸을 옆에 둘 만큼 넓은 화면인지 */
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1280px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1280px)");
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/** 타임라인 챕터에 붙은 본문 글들 — 누르면 글 편집기로, 맨 아래에서 새 글을 붙인다 */
function ChapterBodies({ chapter }: { chapter: string }) {
  const { pair, to } = useSite();
  const stories = useJson<StoryMeta[]>(pairPath(pair, "stories.json"), []);
  // 순서를 바꾼 직후에는 서버 목록이 다시 오기 전까지 이 순서로 보여 준다
  const [order, setOrder] = useState<string[] | null>(null);
  const [note, setNote] = useState("");
  const all = order ? order.map((id) => stories.find((s) => s.id === id)).filter((s): s is StoryMeta => !!s) : stories;
  const mine = all.filter((s) => s.chapter === chapter);
  /** 이 챕터 안에서 한 칸 옮긴다 — 다른 챕터의 글은 제자리 */
  const move = async (i: number, by: number) => {
    const ids = all.map((s) => s.id);
    const a = ids.indexOf(mine[i].id);
    const b = ids.indexOf(mine[i + by].id);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    setOrder(ids);
    try {
      await orderEntries("story", pair.id, ids);
      clearDataCache();
      setNote("");
    } catch (e) {
      setOrder(null);
      setNote(errText(e, "순서를 바꾸지 못했어요"));
    }
  };
  return (
    <div className="am-bodies">
      <h2 className="am-h2 display">본문</h2>
      {note ? <p className="am-note mono">{note}</p> : null}
      {mine.map((s, i) => (
        <div key={s.id} className="am-body-row">
          {mine.length > 1 ? (
            <span className="am-move row">
              <button type="button" aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button type="button" aria-label="아래로" disabled={i === mine.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
            </span>
          ) : null}
          <Link to={to("admin", "story", s.id)} className="am-body-link">
            <b>{s.title}</b>
            {s._status === "hidden" ? <span className="mono am-badge">숨김</span> : null}
            <span aria-hidden="true" className="muted">
              ›
            </span>
          </Link>
        </div>
      ))}
      <Link to={`${to("admin", "story", "new")}?chapter=${encodeURIComponent(chapter)}`} className="ed-mini mono am-body-add">
        ＋ 본문 추가
      </Link>
    </div>
  );
}

/* ───────── 입력 칸 ───────── */

/** "x% y%" → [x, y] (0~100). 비었거나 읽을 수 없으면 위쪽 가운데 */
function readPos(pos: string): [number, number] {
  const m = /^\s*([\d.]+)%\s+([\d.]+)%\s*$/.exec(pos);
  return m ? [Math.min(100, Number(m[1])), Math.min(100, Number(m[2]))] : [50, 0];
}

/**
 * 잘려 보이는 그림의 자리 잡기 — 화면에 나올 틀(비율)을 그대로 보여 주고, 그림을 끌어서 틀 안에 보일 자리를, 막대로 확대를 정한다.
 * 확대 1 은 틀을 꽉 채우는 크기 — 그보다 작게는 못 줄인다(빈 자리가 생기므로). 그림은 틀 밖으로 넘치는 만큼만 움직인다.
 */
function FrameField({ src, ratio, pos, onPos, zoom, onZoom }: { src: string; ratio: number; pos: string; onPos: (v: string) => void; zoom: number; onZoom: (v: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number; ox: number; oy: number } | null>(null);
  const [px, py] = readPos(pos);
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const img = box.current?.querySelector("img");
    if (!box.current || !img || !img.naturalWidth) return;
    const { width: w, height: h } = box.current.getBoundingClientRect();
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    // 틀 밖으로 넘치는 길이 — 이만큼만 움직일 수 있다
    drag.current = { x: e.clientX, y: e.clientY, px, py, ox: img.naturalWidth * scale * zoom - w, oy: img.naturalHeight * scale * zoom - h };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
    const nx = d.ox > 0.5 ? clamp(d.px - ((e.clientX - d.x) / d.ox) * 100) : d.px;
    const ny = d.oy > 0.5 ? clamp(d.py - ((e.clientY - d.y) / d.oy) * 100) : d.py;
    onPos(`${nx}% ${ny}%`);
  };
  const up = () => {
    drag.current = null;
  };
  return (
    <div className="am-frame-wrap">
      <div ref={box} className="am-frame" style={{ aspectRatio: String(ratio) }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <img src={publicUrl(src)} alt="" draggable={false} style={{ objectPosition: `${px}% ${py}%`, transform: `scale(${zoom})`, transformOrigin: `${px}% ${py}%` }} />
      </div>
      <label className="am-zoom mono muted">
        <span>확대</span>
        <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => onZoom(Number(e.target.value))} />
        <span>{zoom.toFixed(2)}×</span>
      </label>
      <span className="mono muted">끌어서 자리 잡기</span>
    </div>
  );
}

function ImageField({ value, onChange, whole, frame }: { value: string; onChange: (v: string) => void; whole?: boolean; frame?: { ratio: number; pos: string; onPos: (v: string) => void; zoom: number; onZoom: (v: number) => void } }) {
  const pick = useRef<HTMLInputElement>(null);
  const [state, setState] = useState("");
  const up = async (file?: File) => {
    if (!file) return;
    setState("올리는 중…");
    try {
      onChange(await uploadImage(file));
      setState("");
    } catch (e) {
      setState(errText(e, "올리지 못했어요"));
    }
  };
  return (
    <div className={"ed-photo" + (frame && value ? " has-frame" : "")}>
      {value ? frame ? <FrameField src={value} ratio={frame.ratio} pos={frame.pos} onPos={frame.onPos} zoom={frame.zoom} onZoom={frame.onZoom} /> : <img src={publicUrl(value)} alt="" className={whole ? "whole" : undefined} /> : null}
      <button type="button" className="ed-mini mono" onClick={() => pick.current?.click()}>
        {value ? "바꾸기" : "올리기"}
      </button>
      {value ? (
        <button type="button" className="ed-mini mono" onClick={() => onChange("")}>
          빼기
        </button>
      ) : null}
      {state ? <span className="mono muted">{state}</span> : null}
      <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { up(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

function ColorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
  return (
    <span className="am-color">
      <input type="color" value={hex} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label="색 고르기" />
      <input className="field mono" type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder="#RRGGBB" maxLength={9} />
    </span>
  );
}

/** 단독(왼쪽·오른쪽 따로)인가 — 정해 두지 않은 예전 슬라이드는 양쪽에 그림이 있을 때만 단독 */
const isSplit = (x: Slide) => x.split ?? (!!x.left && !!x.right);
function SlidesField({ value, onChange }: { value: Slide[]; onChange: (v: Slide[]) => void }) {
  const set = (i: number, patch: Partial<Slide>) => onChange(value.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) => {
    const next = [...value];
    const [it] = next.splice(i, 1);
    next.splice(i + by, 0, it);
    onChange(next);
  };
  return (
    <div className="am-slides">
      {value.map((x, i) => (
        <div key={i} className="am-slide">
          <div className="am-slide-head mono">
            <span>{String(i + 1).padStart(2, "0")}</span>
            <span className="am-seg" role="group" aria-label="그림 구성">
              <button type="button" aria-pressed={!isSplit(x)} onClick={() => set(i, { split: false })}>
                페어
              </button>
              <button type="button" aria-pressed={isSplit(x)} onClick={() => set(i, { split: true })}>
                단독
              </button>
            </span>
            <span className="am-move row">
              <button type="button" aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button type="button" aria-label="아래로" disabled={i === value.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
              <button type="button" onClick={() => onChange(value.filter((_, k) => k !== i))}>
                빼기
              </button>
            </span>
          </div>
          {isSplit(x) ? (
            <div className="am-slide-imgs">
              <div className="ed-f">
                <span className="mono muted">왼쪽</span>
                <ImageField value={x.left} onChange={(v) => set(i, { left: v })} />
              </div>
              <div className="ed-f">
                <span className="mono muted">오른쪽</span>
                <ImageField value={x.right} onChange={(v) => set(i, { right: v })} />
              </div>
            </div>
          ) : (
            <div className="ed-f">
              <span className="mono muted">사진</span>
              {/* 페어는 한 장 — 왼쪽 자리에 담는다 (예전에 오른쪽에만 넣은 값도 그대로 보인다) */}
              <ImageField value={x.left || x.right} onChange={(v) => set(i, x.left || !x.right ? { left: v } : { right: v })} />
            </div>
          )}
          <label className="ed-f">
            <span className="mono muted">캡션</span>
            <input className="field" type="text" value={x.caption} onChange={(e) => set(i, { caption: e.target.value })} />
          </label>
          <label className="ed-f">
            <span className="mono muted">나오는 인물</span>
            <input className="field" type="text" value={(x.who ?? []).join(", ")} onChange={(e) => set(i, { who: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
          </label>
        </div>
      ))}
      <button type="button" className="ed-mini mono" onClick={() => onChange([...value, { left: "", right: "", caption: "", who: [], split: false }])}>
        ＋ 슬라이드 추가
      </button>
    </div>
  );
}

function Fields({ fields, form, setForm, ctx }: { fields: Field[]; form: Form; setForm: (f: Form) => void; ctx: FormCtx }) {
  const set = (k: string, v: unknown) => setForm({ ...form, [k]: v });
  return (
    <div className="am-fields">
      {fields.map((f) => {
        if (f.show && !f.show(ctx)) return null;
        const v = form[f.key];
        const text = typeof v === "string" ? v : "";
        if (f.type === "head")
          return (
            <h2 key={f.key} className="am-h2 display">
              <span>{f.labelOf?.(ctx) ?? f.label}</span>
              {f.toggle ? (
                <label className="am-switch">
                  <span>{f.toggle.label}</span>
                  <input type="checkbox" role="switch" checked={!!form[f.toggle.key]} onChange={(e) => set(f.toggle!.key, e.target.checked)} />
                  <i aria-hidden="true" />
                </label>
              ) : null}
            </h2>
          );
        if (f.type === "check")
          return (
            <label key={f.key} className={`am-check${f.half ? " half" : ""}`}>
              <input type="checkbox" checked={!!v} onChange={(e) => set(f.key, e.target.checked)} />
              <span>{f.label}</span>
            </label>
          );
        if (f.type === "checks") {
          const list = (v as string[]) ?? [];
          return (
            <fieldset key={f.key} className="am-checks">
              <legend className="mono muted">{f.label}</legend>
              {(f.options?.(ctx) ?? []).map(([val, label]) => (
                <label key={val} className="am-check">
                  <input type="checkbox" checked={list.includes(val)} onChange={(e) => set(f.key, e.target.checked ? [...list, val] : list.filter((x) => x !== val))} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          );
        }
        if (f.type === "slides") return <SlidesField key={f.key} value={(v as Slide[]) ?? []} onChange={(x) => set(f.key, x)} />;
        // 그림 칸은 안에 버튼이 여럿이라 label 로 감싸지 않는다
        const Wrap = f.type === "image" || f.type === "color" ? "div" : "label";
        return (
          <Wrap key={f.key} className={`ed-f${f.half ? "" : " wide2"}`}>
            <span className="mono muted">{f.label}</span>
            {f.type === "image" ? (
              <ImageField
                value={text}
                onChange={(x) => set(f.key, x)}
                whole={f.whole}
                frame={f.frame ? { ratio: f.frame.ratio, pos: String(form[f.frame.posKey] ?? ""), onPos: (x) => set(f.frame!.posKey, x), zoom: Math.max(1, Math.min(3, Number(form[f.frame.zoomKey]) || 1)), onZoom: (x) => set(f.frame!.zoomKey, x) } : undefined}
              />
            ) : f.type === "color" ? (
              <ColorField value={text} onChange={(x) => set(f.key, x)} />
            ) : f.type === "select" ? (
              <select className="field" value={text} onChange={(e) => set(f.key, e.target.value)}>
                {(f.options?.(ctx) ?? []).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            ) : f.type === "area" || f.type === "lines" || f.type === "md" ? (
              <textarea className={`field${f.type === "md" ? " am-md" : ""}`} rows={f.rows ?? 4} value={text} onChange={(e) => set(f.key, e.target.value)} spellCheck={false} />
            ) : (
              <input className="field" type={f.type === "date" ? "date" : "text"} value={text} onChange={(e) => set(f.key, e.target.value)} />
            )}
          </Wrap>
        );
      })}
    </div>
  );
}

/** 폼 아래(좁은 화면은 화면 아래에 붙는) 저장 줄 */
export function SaveBar({ note, error, busy, dirty, onSave, onDelete }: { note: string; error: boolean; busy: boolean; dirty: boolean; onSave: () => void; onDelete?: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="am-save">
      {onDelete ? (
        <button type="button" className="ed-mini mono ed-del" onClick={() => (sure ? onDelete() : setSure(true))}>
          {sure ? "한 번 더 누르면 지워요" : "지우기"}
        </button>
      ) : null}
      <span className={`mono am-save-note${error ? " err" : ""}`} role="status">
        {note}
      </span>
      <button type="button" className="btn-solid" disabled={busy || !dirty} onClick={onSave}>
        저장
      </button>
    </div>
  );
}

/* ───────── 항목 하나 ───────── */

function EntryForm({ def, id, embedded }: { def: KindDef; id: string; embedded?: { onSaved: (id: string) => void; onRemoved: () => void } }) {
  const isNew = id === "new";
  const { pair, to } = useSite();
  const { navigate } = useRouter();
  const scope = scopeOf(def, pair.id);
  const listPath = to("admin", def.kind);
  const [old, setOld] = useState<Entry | null>(null);
  const [count, setCount] = useState(0);
  const ctx = useCtx(count);
  const [form, setForm] = useState<Form>(() => toForm(def.fields, def.kind === "person" ? { with: "A" } : def.kind === "comment" ? { source: "사람", target: "guestbook" } : {}));
  const [ownId, setOwnId] = useState("");
  const [status, setStatus] = useState<"public" | "hidden">("public");
  const [saved, setSaved] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    listEntries(def.kind, scope)
      .then((rows) => {
        if (!alive) return;
        setCount(rows.length);
        const row = rows.find((r) => r.id === id) ?? null;
        if (!isNew && !row) return setNote({ text: "없는 항목이에요", error: true });
        if (row) {
          const f = toForm(def.fields, row.data, def.load);
          setOld(row);
          setForm(f);
          setStatus(row.status);
          setSaved(JSON.stringify([f, row.status]));
        }
        setLoaded(true);
      })
      .catch((e) => alive && setNote({ text: errText(e, "불러오지 못했어요"), error: true }));
    return () => {
      alive = false;
    };
  }, [def, scope, id, isNew]);

  const print = JSON.stringify([form, status]);
  const dirty = loaded && print !== saved;

  const save = async () => {
    if (def.ownId && isNew && !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(ownId)) return setNote({ text: "ID 는 영문 소문자·숫자·- 로 적어 주세요", error: true });
    setBusy(true);
    setNote({ text: "저장하는 중…", error: false });
    try {
      const values = fromForm(def.fields, form);
      const data = def.dump ? def.dump(values, old?.data ?? null, ctx) : values;
      const res = await saveEntry({ kind: def.kind, pair: scope, id: isNew ? ownId : id, isNew, status, data });
      clearDataCache();
      setSaved(print);
      setNote({ text: "저장했어요", error: false });
      if (embedded) embedded.onSaved(res.id);
      else if (isNew) navigate(`${listPath}/${encodeURIComponent(res.id)}`, true);
    } catch (e) {
      setNote({ text: errText(e, "저장하지 못했어요"), error: true });
    }
    setBusy(false);
  };
  const remove = async () => {
    try {
      await deleteEntry(def.kind, scope, id);
      clearDataCache();
      if (embedded) {
        embedded.onRemoved();
        return;
      }
      navigate(listPath, true);
    } catch (e) {
      setNote({ text: errText(e, "지우지 못했어요"), error: true });
    }
  };

  const statusPick = def.hideable ? (
    <label className="ed-status">
      <span className="sr-only">공개 범위</span>
      <select value={status} onChange={(e) => setStatus(e.target.value as "public" | "hidden")}>
        <option value="public">공개</option>
        <option value="hidden">숨김</option>
      </select>
    </label>
  ) : null;
  return (
    <>
      {embedded ? (
        statusPick ? <div className="am-acc-tools">{statusPick}</div> : null
      ) : (
        <Top back={listPath} backLabel={def.label} title={isNew ? `새 ${def.label}` : def.title(form) || def.label}>
          {statusPick}
        </Top>
      )}
      {loaded ? (
        <>
          {def.ownId ? (
            <div className="am-fields">
              <label className="ed-f wide2">
                <span className="mono muted">ID</span>
                <input className="field mono" type="text" value={isNew ? ownId : id} disabled={!isNew} onChange={(e) => setOwnId(e.target.value.trim().toLowerCase())} />
              </label>
            </div>
          ) : null}
          <Fields fields={def.fields} form={form} setForm={setForm} ctx={ctx} />
        </>
      ) : null}
      <SaveBar note={note.text} error={note.error} busy={busy} dirty={dirty || (isNew && loaded)} onSave={save} onDelete={isNew ? undefined : remove} />
    </>
  );
}

/* ───────── 페어 · 사이트 ───────── */

function PairList() {
  const { pairs, site, to } = useSite();
  const [note, setNote] = useState("");
  const move = async (i: number, by: number) => {
    const next = [...pairs];
    const [it] = next.splice(i, 1);
    next.splice(i + by, 0, it);
    try {
      await savePairs(next.map((p, n) => ({ id: p.id, sort: n, data: p as unknown as Record<string, unknown> })));
      window.location.reload();
    } catch (e) {
      setNote(errText(e, "순서를 바꾸지 못했어요"));
    }
  };
  return (
    <>
      <Top back={to("admin")} backLabel="관리" title="페어" count={pairs.length}>
        <Link to={to("admin", "pairs", "new")} className="btn-solid am-add">
          ＋ 새 페어
        </Link>
      </Top>
      {note ? <p className="am-note mono">{note}</p> : null}
      <ol className="am-list">
        {pairs.map((p, i) => (
          <li key={p.id} className="am-row">
            <span className="am-move">
              <button type="button" aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button type="button" aria-label="아래로" disabled={i === pairs.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
            </span>
            <Link to={to("admin", "pairs", p.id)} className="am-row-main">
              <span className="am-swatch" style={{ background: p.accent }} />
              <span className="am-row-text">
                <b>{p.name}</b>
                <span className="muted mono">
                  /{p.id === site.defaultPair ? "" : p.id}
                  {p.id === site.defaultPair ? " (기본)" : ""}
                  {p.shelved ? " · 모음집" : ""}
                </span>
              </span>
              <span aria-hidden="true" className="muted">
                ›
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}

function PairForm({ id }: { id: string }) {
  const isNew = id === "new";
  const { pair, pairs, site, to } = useSite();
  const ctx = useCtx();
  const old = pairs.find((p) => p.id === id);
  // 딸린 글이 있는 페어를 지우려 할 때 — 종류별 개수를 보여 주고 한 번 더 묻는다
  const [ask, setAsk] = useState<Record<string, number> | null>(null);
  const [form, setForm] = useState<Form>(() => toForm(PAIR_FIELDS, pairToForm(old ?? { accent: "#1821CF", accentDark: "#6DEE00" })));
  const [newId, setNewId] = useState("");
  const [saved, setSaved] = useState(() => JSON.stringify(form));
  const [note, setNote] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);
  if (!isNew && !old) return <p className="muted am-empty">없는 페어예요.</p>;

  const save = async () => {
    const pid = isNew ? newId : id;
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(pid)) return setNote({ text: "ID 는 영문 소문자·숫자로 적어 주세요", error: true });
    if (isNew && pairs.some((p) => p.id === pid)) return setNote({ text: "이미 있는 ID 예요", error: true });
    setBusy(true);
    try {
      await savePairs([{ id: pid, sort: isNew ? pairs.length : pairs.findIndex((p) => p.id === pid), data: formToPair(fromForm(PAIR_FIELDS, form), pid) }]);
      setSaved(JSON.stringify(form));
      // 페어 목록은 앱이 처음 뜰 때 한 번 읽는다 — 새로 읽어 반영한다
      window.location.assign(to("admin", "pairs", pid));
    } catch (e) {
      setNote({ text: errText(e, "저장하지 못했어요"), error: true });
      setBusy(false);
    }
  };
  // 기본 페어는 지울 수 없다 (서버도 막는다)
  const removable = !isNew && id !== site.defaultPair;
  const remove = async (withItems: boolean) => {
    setBusy(true);
    setNote({ text: "", error: false });
    try {
      const res = await deletePair(id, withItems);
      if (!res.ok) {
        setAsk(res.counts);
        setBusy(false);
        return;
      }
      // 지운 페어의 주소에 머물 수 없다 — 기본 페어의 페어 목록으로 나가며 새로 읽는다
      window.location.assign("/admin/pairs");
    } catch (e) {
      setNote({ text: errText(e, "지우지 못했어요"), error: true });
      setBusy(false);
    }
  };
  return (
    <>
      <Top back={id === pair.id ? to("admin") : to("admin", "pairs")} backLabel={id === pair.id ? "관리" : "페어"} narrowBack={id === pair.id} title={isNew ? "새 페어" : (old?.name ?? id)} />
      <div className="am-fields">
        <label className="ed-f wide2">
          <span className="mono muted">ID</span>
          <input className="field mono" type="text" value={isNew ? newId : id} disabled={!isNew} onChange={(e) => setNewId(e.target.value.trim().toLowerCase())} />
        </label>
      </div>
      <Fields fields={PAIR_FIELDS} form={form} setForm={setForm} ctx={ctx} />
      {ask ? (
        <div className="am-ask" role="alertdialog" aria-label="딸린 글도 지울지 확인">
          <p>
            이 페어에 딸린 글이 있어요 — {Object.entries(ask).map(([k, n]) => `${PAIR_ITEM_LABEL[k] ?? k} ${n}`).join(" · ")}.
            <br />
            글과 그림 파일까지 모두 지울까요? 지우면 되돌릴 수 없어요.
          </p>
          <div className="am-ask-btns">
            <button type="button" className="ed-mini mono ed-del" disabled={busy} onClick={() => remove(true)}>
              글까지 모두 지우기
            </button>
            <button type="button" className="ed-mini mono" disabled={busy} onClick={() => setAsk(null)}>
              취소
            </button>
          </div>
        </div>
      ) : null}
      <SaveBar note={note.text} error={note.error} busy={busy} dirty={isNew || JSON.stringify(form) !== saved} onSave={save} onDelete={removable && !ask ? () => remove(false) : undefined} />
    </>
  );
}
const PAIR_ITEM_LABEL: Record<string, string> = { subject: "인물", person: "주변 인물", chapter: "타임라인", story: "타임라인 본문", log: "로그", diary: "일기", gallery: "갤러리", track: "음악", au: "AU", cast: "화자 묶음", comment: "댓글" };

function SiteForm() {
  const { site, to } = useSite();
  const ctx = useCtx();
  const [form, setForm] = useState<Form>(() => toForm(SITE_FIELDS, siteToForm(site)));
  const [saved] = useState(() => JSON.stringify(form));
  const [note, setNote] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveSettings({ site: formToSite(form, site) });
      window.location.reload();
    } catch (e) {
      setNote({ text: errText(e, "저장하지 못했어요"), error: true });
      setBusy(false);
    }
  };
  return (
    <>
      <Top back={to("admin")} backLabel="관리" title="사이트 설정" />
      <Fields fields={SITE_FIELDS} form={form} setForm={setForm} ctx={ctx} />
      <SaveBar note={note.text} error={note.error} busy={busy} dirty={JSON.stringify(form) !== saved} onSave={save} />
    </>
  );
}
