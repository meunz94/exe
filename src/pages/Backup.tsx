import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTitle } from "../components/Head";
import { Icon } from "../components/Icon";
import { useAuth } from "../lib/auth";
import {
  applyAppend,
  compareAppend,
  deleteLog,
  getBackup,
  getMsgs,
  rawUrl,
  saveBackupMeta,
  saveLogMeta,
  searchBackup,
  uploadLog,
  type AppendInfo,
  type BackupIndex,
  type BackupLog,
  type BackupMark,
  type BackupMsg,
  type Found,
  type Viewer,
} from "../lib/backup";
import { Link, useRouter, withPair } from "../lib/router";
import { loadJson } from "../lib/data";
import { pairPath, useSite } from "../lib/site";
import type { Pair, SubjectsFile } from "../lib/types";
import "../styles/backup.css";

/**
 * 로그 백업 — /backup[/<로그 id>] (다른 페어는 /<페어>/backup). 로그인한 관리자만 본다.
 * 올린 채팅 로그를 페어별로 묶어 읽고, 찾고, 북마크하고, 끌어서 고른 글을 발췌기나 글 초안으로 보낸다.
 * 로그 · 북마크 · 읽기 화면 설정은 서버에, 읽던 자리는 이 기기에 남는다.
 */

const CHUNK = 150;
const QUOTE_URL: string = import.meta.env.VITE_QUOTE_URL || "https://vance.love/quote/";
const POS_KEY = "bk.pos";
/** 글 편집기가 새 글을 열 때 한 번 집어 가는 자리 */
export const INCOMING_KEY = "vz.incoming";

const errText = (e: unknown) => (e instanceof Error ? e.message : "오류가 났어요");
const uid = () => Math.random().toString(36).slice(2, 9);
const num = (n: number) => n.toLocaleString();
const readPos = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(POS_KEY) ?? "{}") || {};
  } catch {
    return {};
  }
};

/* ───────── 읽기 화면 설정 ───────── */
const VFONTS = [
  { id: "pretendard", name: "Pretendard", css: "'Pretendard Variable', sans-serif" },
  { id: "notoserif", name: "Noto Serif KR", css: "'Noto Serif KR', serif" },
  { id: "notosans", name: "Noto Sans KR", css: "'Noto Sans KR', sans-serif" },
  { id: "tangba", name: "탕바", css: "'Tangba', serif" },
  { id: "limgul", name: "림굴", css: "'Limgul', sans-serif" },
];
const VDEF = { dq: "#191d23", fg: "#333840", bg: "#ffffff", font: "pretendard", size: 16, weight: 400, dweight: 400, ls: 0, lh: 1.85, gap: 0.7, indent: 0, width: 760, justify: false, charBreak: false };
type V = typeof VDEF;
const viewerOf = (v: Viewer): V => ({ ...VDEF, ...(v as Partial<V>) });
function viewerStyle(v: V): React.CSSProperties {
  return {
    "--v-dq": v.dq,
    "--v-fg": v.fg,
    "--v-bg": v.bg,
    "--v-fw": v.weight,
    "--v-dfw": v.dweight,
    "--v-gap": `${v.gap}em`,
    "--v-indent": `${v.indent}em`,
    "--v-width": `${v.width}px`,
    "--v-font": (VFONTS.find((f) => f.id === v.font) ?? VFONTS[0]).css,
    "--v-size": `${v.size}px`,
    "--v-ls": `${v.ls}em`,
    "--v-lh": v.lh,
  } as React.CSSProperties;
}
/** 읽기 화면에서 고를 수 있는 글꼴은 이 화면에 들어올 때만 받는다 */
function useViewerFonts() {
  useEffect(() => {
    if (document.getElementById("bk-fonts")) return;
    const link = document.createElement("link");
    link.id = "bk-fonts";
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700&family=Noto+Serif+KR:wght@400;700&display=swap";
    document.head.append(link);
  }, []);
}

/* ───────── 메시지 ───────── */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const FENCE = /```[\s\S]*?```/g;
const HTMLBLOCK = /<(div|table|style|section|details|svg|ul|ol|figure|iframe)\b[\s\S]*<\/\1>/gi;
/** 따옴표로 묶인 대사는 따로 칠하고, *지문* 은 별표만 뺀다. 찾은 글자는 표시한다 */
function inline(text: string, hl: string): string {
  let h = esc(text)
    .replace(/&quot;[^\n]*?&quot;|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/g, (m) => `<span class="dq">${m}</span>`)
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/\*/g, "");
  if (hl) h = h.replace(new RegExp(`(${esc(hl).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![^<]*>)`, "gi"), "<mark>$1</mark>");
  return h;
}
type Part = { html: string } | { raw: string; kind: "code" | "html" };
/** 코드 블록 · HTML 위젯은 접어 둔다 */
function parts(text: string, hl: string): Part[] {
  const folds: [string, "code" | "html"][] = [];
  const keep = (raw: string, kind: "code" | "html") => `\n\uE000${folds.push([raw, kind]) - 1}\uE000\n`;
  return text
    .replace(FENCE, (m) => keep(m, "code"))
    .replace(HTMLBLOCK, (m) => keep(m, "html"))
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const m = /^\uE000(\d+)\uE000$/.exec(p);
      return m ? { raw: folds[+m[1]][0], kind: folds[+m[1]][1] } : { html: inline(p, hl) };
    });
}
function Fold({ raw, kind }: { raw: string; kind: "code" | "html" }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{kind === "html" ? "위젯" : "코드 블록"} (눌러서 펼치기)</summary>
      {/* 위젯은 펼칠 때만, 바깥과 끊긴 틀 안에 그린다 */}
      {open && kind === "html" ? <iframe sandbox="" srcDoc={raw} title="위젯" /> : open ? <pre>{raw}</pre> : null}
    </details>
  );
}
const Msg = memo(function Msg({ who, color, m, i, mark, hl, onMark, onNote }: { who: string; color?: string; m: BackupMsg; i: number; mark?: BackupMark; hl: string; onMark: (i: number, m: BackupMsg) => void; onNote: (id: string, note: string) => void }) {
  const body = useMemo(() => parts(m[2], hl), [m, hl]);
  return (
    <article className={`m${m[1] ? " user" : ""}${mark ? " marked" : ""}`} data-i={i}>
      <div className="mh">
        <b style={color ? { color } : undefined}>{who}</b>
        <span className="no">#{i + 1}</span>
        <button type="button" className="bm" title={mark ? "북마크 지우기" : "북마크"} onClick={() => onMark(i, m)}>
          {mark ? "★" : "☆"}
        </button>
      </div>
      {mark ? <input className="note" type="text" placeholder="메모" value={mark.note} onChange={(e) => onNote(mark.id, e.target.value)} /> : null}
      <div className="mb">{body.map((p, k) => ("html" in p ? <p key={k} dangerouslySetInnerHTML={{ __html: p.html }} /> : <Fold key={k} raw={p.raw} kind={p.kind} />))}</div>
    </article>
  );
});

/** 이름 색 — 그 페어 인물의 고유색. 이름이 맞는 인물을 먼저 찾고, 없으면 캐릭터는 첫 인물 · 유저는 끝 인물 */
type Cast = { name: string; light: string; dark: string }[];
function nameColor(cast: Cast, who: string, isUser: boolean, dark: boolean): string | undefined {
  if (!cast.length) return undefined;
  const c = cast.find((x) => x.name && (who.includes(x.name) || x.name.includes(who))) ?? (isUser ? (cast.length > 1 ? cast[cast.length - 1] : undefined) : cast[0]);
  return (dark ? c?.dark : c?.light) || undefined;
}
/** 배경이 어두운가 (#rrggbb) */
const isDark = (hex: string) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000 < 128 : false;
};

function speaker(l: BackupLog, m: BackupMsg, pairName: string): string {
  if (m[1]) return l.userName || m[0] || "유저";
  if (l.charName && l.charName !== "Character") return l.charName;
  return m[0] && m[0] !== "Character" ? m[0] : pairName || "캐릭터";
}

/* ───────── 읽는 곳 ───────── */
interface Win {
  start: number;
  msgs: BackupMsg[];
  total: number;
}
function Reader({ log, pairName, cast, at, flash, hl, marks, viewer, onMark, onNote, onPos }: { log: BackupLog; pairName: string; cast: Cast; at: number; flash: boolean; hl: string; marks: BackupMark[]; viewer: V; onMark: (i: number, m: BackupMsg) => void; onNote: (id: string, note: string) => void; onPos: (i: number, total: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState<Win | null>(null);
  const [error, setError] = useState("");
  const winRef = useRef<Win | null>(null);
  const busy = useRef(true);
  const fix = useRef<{ jump: number } | { before: number } | null>(null);
  const top = useRef(at);
  const timer = useRef(0);

  const scrollTo = (i: number) => {
    const el = list.current?.querySelector<HTMLElement>(`.m[data-i="${i}"]`);
    if (el && box.current) box.current.scrollTop += el.getBoundingClientRect().top - box.current.getBoundingClientRect().top - 16;
    return el;
  };
  /** 화면 맨 위에 걸친 메시지 번호 */
  const topIndex = () => {
    const y = box.current?.getBoundingClientRect().top ?? 0;
    for (const e of list.current?.children ?? []) if (e.getBoundingClientRect().bottom > y + 20) return Number((e as HTMLElement).dataset.i);
    return winRef.current?.start ?? 0;
  };

  /** 위 · 아래 끝에 가까워지면 이어서 불러온다 */
  const more = useCallback(async () => {
    const w = winRef.current;
    const el = box.current;
    if (busy.current || !w || !el) return;
    const end = w.start + w.msgs.length;
    try {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 1200 && end < w.total) {
        busy.current = true;
        const d = await getMsgs(log.id, end, CHUNK);
        setWin((x) => (x ? { ...x, msgs: [...x.msgs, ...d.msgs] } : x));
      } else if (el.scrollTop < 800 && w.start > 0) {
        busy.current = true;
        const from = Math.max(0, w.start - CHUNK);
        const d = await getMsgs(log.id, from, w.start - from);
        fix.current = { before: el.scrollHeight };
        setWin((x) => (x ? { ...x, start: from, msgs: [...d.msgs, ...x.msgs] } : x));
      }
    } catch (e) {
      busy.current = false;
      setError(errText(e));
    }
  }, [log.id]);

  useEffect(() => {
    let alive = true;
    const want = Math.max(0, Math.min(at, log.count - 1));
    getMsgs(log.id, Math.max(0, want - 20), CHUNK)
      .then((d) => {
        if (!alive) return;
        fix.current = { jump: Math.min(want, d.total - 1) };
        setWin({ start: d.from, msgs: d.msgs, total: d.total });
      })
      .catch((e) => alive && setError(errText(e)));
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
    // 로그나 가려는 자리가 바뀌면 부모가 key 를 바꿔 새로 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    winRef.current = win;
    if (!win) return;
    const f = fix.current;
    fix.current = null;
    if (f && "jump" in f) {
      const el = scrollTo(f.jump);
      if (el && flash) {
        el.classList.add("flash");
        setTimeout(() => el.classList.remove("flash"), 1600);
      }
      top.current = f.jump;
      onPos(f.jump, win.total);
    } else if (f && box.current) box.current.scrollTop += box.current.scrollHeight - f.before; // 위에 붙여도 보던 자리가 밀리지 않게
    busy.current = false;
    void more();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win]);

  // 글자 크기 · 폭이 바뀌어도 보던 메시지에 머문다
  const vkey = JSON.stringify(viewer);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) return void (first.current = false);
    scrollTo(top.current);
  }, [vkey]);

  const onScroll = () => {
    void more();
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (busy.current || !winRef.current) return;
      const i = topIndex();
      top.current = i;
      onPos(i, winRef.current.total);
      localStorage.setItem(POS_KEY, JSON.stringify({ ...readPos(), [log.id]: i }));
    }, 150);
  };

  const dark = isDark(viewer.bg);
  return (
    <div className="reader" ref={box} onScroll={onScroll}>
      {error ? <p className="empty">{error}</p> : null}
      <div id="bk-msgs" ref={list} className={`msgs${viewer.justify ? " justify" : ""}${viewer.charBreak ? " charbreak" : ""}`} style={viewerStyle(viewer)}>
        {win?.msgs.map((m, k) => {
          const i = win.start + k;
          const who = speaker(log, m, pairName);
          return <Msg key={i} who={who} color={nameColor(cast, who, !!m[1], dark)} m={m} i={i} mark={marks.find((b) => b.i === i)} hl={hl} onMark={onMark} onNote={onNote} />;
        })}
      </div>
    </div>
  );
}

/* ───────── 창 ───────── */
function Dialog({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog className="dlg" ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="dlg-in">{children}</div>
    </dialog>
  );
}
/** 한 번 더 눌러야 지워지는 버튼 */
function SureButton({ label, onSure }: { label: string; onSure: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <button type="button" className="btn danger" onClick={() => (sure ? onSure() : setSure(true))}>
      {sure ? "삭제 — 한 번 더 누르기" : label}
    </button>
  );
}
const pairOptions = (pairs: Pair[]) => (
  <>
    {pairs.map((p) => (
      <option key={p.id} value={p.id}>
        {p.name}
      </option>
    ))}
    <option value="">기타</option>
  </>
);

function ViewerDlg({ v, onChange, onReset, onClose }: { v: V; onChange: (k: keyof V, value: string | number | boolean) => void; onReset: () => void; onClose: () => void }) {
  const range = (k: "size" | "width" | "weight" | "dweight" | "ls" | "lh" | "gap" | "indent", label: string, min: number, max: number, step: number, unit: string) => (
    <label className="f">
      <span>
        {label}{" "}
        <output>
          {v[k]}
          {unit}
        </output>
      </span>
      <input type="range" min={min} max={max} step={step} value={v[k]} onChange={(e) => onChange(k, Number(e.target.value))} />
    </label>
  );
  const color = (k: "dq" | "fg" | "bg", label: string) => (
    <label className="f">
      <span>{label}</span>
      <input type="color" value={v[k]} onChange={(e) => onChange(k, e.target.value)} />
    </label>
  );
  const check = (k: "justify" | "charBreak", label: string) => (
    <label className="chk">
      <input type="checkbox" checked={v[k]} onChange={(e) => onChange(k, e.target.checked)} />
      <span>{label}</span>
    </label>
  );
  return (
    <Dialog onClose={onClose}>
      <h2>읽기 화면 설정</h2>
      <div className="three">
        {color("dq", "\" \" 대사 색")}
        {color("fg", "그 외 글자 색")}
        {color("bg", "배경 색")}
      </div>
      <label className="f">
        <span>폰트</span>
        <select value={v.font} onChange={(e) => onChange("font", e.target.value)}>
          {VFONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <div className="two">
        {range("size", "글자 크기", 12, 24, 1, "px")}
        {range("width", "본문 폭", 480, 1200, 20, "px")}
        {range("weight", "글자 굵기", 100, 900, 100, "")}
        {range("dweight", "대사 굵기", 100, 900, 100, "")}
        {range("ls", "자간", -0.08, 0.2, 0.01, "em")}
        {range("lh", "행간", 1.2, 2.6, 0.05, "")}
        {range("gap", "문단 간격", 0, 2, 0.1, "em")}
        {range("indent", "문단 들여쓰기", 0, 3, 0.5, "em")}
      </div>
      <div className="two">
        {check("justify", "양쪽 정렬")}
        {check("charBreak", "글자 단위로 줄바꿈")}
      </div>
      <div className="foot">
        <SureButton label="기본값으로" onSure={onReset} />
        <button type="button" className="btn primary" onClick={onClose}>
          닫기
        </button>
      </div>
    </Dialog>
  );
}

function LogDlg({ log, pairs, onSaved, onDeleted, onClose }: { log: BackupLog; pairs: Pair[]; onSaved: () => void; onDeleted: () => void; onClose: () => void }) {
  const [f, setF] = useState({ name: log.name, pair: log.pair, charName: log.charName, userName: log.userName });
  const [msg, setMsg] = useState("");
  const text = (k: "name" | "charName" | "userName", label: string) => (
    <label className="f">
      <span>{label}</span>
      <input type="text" value={f[k]} autoComplete="off" onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  const run = (job: Promise<unknown>, then: () => void) => job.then(then).catch((e) => setMsg(errText(e)));
  return (
    <Dialog onClose={onClose}>
      <h2>로그 편집</h2>
      {text("name", "이름")}
      <label className="f">
        <span>페어</span>
        <select value={pairs.some((p) => p.id === f.pair) ? f.pair : ""} onChange={(e) => setF({ ...f, pair: e.target.value })}>
          {pairOptions(pairs)}
        </select>
      </label>
      {text("charName", "캐릭터 쪽 표시 이름")}
      {text("userName", "유저 쪽 표시 이름")}
      {msg ? <p className="msg err">{msg}</p> : null}
      <div className="foot">
        <SureButton label="로그 삭제" onSure={() => run(deleteLog(log.id), onDeleted)} />
        <a className="btn" href={rawUrl(log.id)} download={`${log.name}.jsonl`}>
          원본 내려받기
        </a>
        <button type="button" className="btn" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn primary" onClick={() => run(saveLogMeta({ id: log.id, ...f, name: f.name.trim() || "이름 없음" }), onSaved)}>
          저장
        </button>
      </div>
    </Dialog>
  );
}

const baseName = (f: File) => f.name.normalize("NFC").replace(/\.(jsonl|json|txt)$/i, "");
function UploadDlg({ files, logs, pairs, pairNameOf, defaultPair, onDone, onClose }: { files: File[]; logs: BackupLog[]; pairs: Pair[]; pairNameOf: (l: BackupLog) => string; defaultPair: string; onDone: (last: string) => void; onClose: () => void }) {
  const [pair, setPair] = useState(defaultPair);
  const [rows, setRows] = useState(() => files.map((f) => ({ name: baseName(f), to: logs.find((l) => l.name === baseName(f))?.id ?? "" })));
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // 이어 붙일 파일은 먼저 얼마나 겹치는지 보여 주고 한 번 더 누르게 한다
  const [checked, setChecked] = useState<(AppendInfo | null)[] | null>(null);
  const edit = (k: number, patch: Partial<(typeof rows)[number]>) => {
    setRows(rows.map((r, i) => (i === k ? { ...r, ...patch } : r)));
    setChecked(null);
    setMsg(null);
  };

  const go = async () => {
    setBusy(true);
    try {
      if (!checked && rows.some((r) => r.to)) {
        const infos: (AppendInfo | null)[] = [];
        const lines: string[] = [];
        for (let k = 0; k < files.length; k++) {
          if (!rows[k].to) {
            infos.push(null);
            continue;
          }
          setMsg({ text: `비교하는 중… ${files[k].name}` });
          const info = await compareAppend(rows[k].to, files[k]);
          infos.push(info);
          const a = info.off + 1;
          const z = info.off + info.same;
          const name = logs.find((l) => l.id === rows[k].to)?.name ?? "";
          lines.push(
            `${name}: ` +
              (!info.add
                ? "추가된 부분이 없습니다."
                : info.drop
                  ? `기존 #${num(a)}~#${num(z)}(${num(info.same)}개)이 겹치고, #${num(z + 1)}부터 내용이 다릅니다. 기존의 뒤쪽 ${num(info.drop)}개를 새 파일의 ${num(info.add)}개로 바꿉니다.`
                  : `기존 #${num(a)}~#${num(z)}(${num(info.same)}개)이 겹치고, 그 뒤로 ${num(info.add)}개가 새로 추가됩니다.`),
          );
        }
        setChecked(infos);
        setMsg({ text: lines.join("\n") });
        return;
      }
      let last = "";
      for (let k = 0; k < files.length; k++) {
        const step = (done: number, all: number) => setMsg({ text: `올리는 중… ${k + 1} / ${files.length} (${num(done)} / ${num(all)}개)` });
        const info = checked?.[k];
        if (rows[k].to && info) {
          await applyAppend(rows[k].to, files[k], info, step);
          last = rows[k].to;
        } else last = await uploadLog(files[k], rows[k].name.trim() || files[k].name, pair, step);
      }
      onDone(last);
    } catch (e) {
      setMsg({ text: errText(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={onClose}>
      <h2>로그 올리기</h2>
      <label className="f">
        <span>새 로그의 페어</span>
        <select value={pair} onChange={(e) => setPair(e.target.value)}>
          {pairOptions(pairs)}
        </select>
      </label>
      <div className="f">
        <span>파일 ({files.length}개)</span>
        <div className="files">
          {rows.map((_, k) => (
            <div className="file" key={k}>
              <input type="text" value={rows[k].name} disabled={!!rows[k].to} autoComplete="off" onChange={(e) => edit(k, { name: e.target.value })} />
              <select value={rows[k].to} onChange={(e) => edit(k, { to: e.target.value })}>
                <option value="">새 로그로 올리기</option>
                {logs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {pairNameOf(l)} / {l.name} 에 추가된 부분만 붙이기
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>
      {msg ? <p className={`msg up-msg${msg.error ? " err" : ""}`}>{msg.text}</p> : null}
      <div className="foot">
        <button type="button" className="btn" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={go}>
          {checked ? "이대로 반영" : "올리기"}
        </button>
      </div>
    </Dialog>
  );
}

/* ───────── 화면 ───────── */
type Dlg = { type: "viewer" } | { type: "log"; log: BackupLog } | { type: "upload"; files: File[] } | null;

export function Backup({ id }: { id: string }) {
  const { admin } = useAuth();
  const { pair, pairs, site, to } = useSite();
  const { navigate } = useRouter();
  const [idx, setIdx] = useState<BackupIndex | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"list" | "marks" | "found">("list");
  const [drawer, setDrawer] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [jump, setJump] = useState<{ at?: number; hl: string; n: number }>({ hl: "", n: 0 });
  const [pos, setPos] = useState({ i: 0, total: 0 });
  const [posText, setPosText] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<"all" | "pair" | "log">("all");
  const [found, setFound] = useState<{ msg: string; error?: boolean; results: Found[] }>({ msg: "", results: [] });
  const [sel, setSel] = useState<{ x: number; y: number } | null>(null);
  const filePick = useRef<HTMLInputElement>(null);
  const selbar = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<Record<string, number>>({});
  useTitle("로그 백업");
  useViewerFonts();

  const load = useCallback(() => getBackup().then(setIdx).catch((e) => setError(errText(e))), []);
  useEffect(() => {
    if (admin === true) void load();
  }, [admin, load]);

  const log = idx?.logs.find((l) => l.id === id);
  const pairOf = useCallback((l?: BackupLog) => pairs.find((p) => p.id === l?.pair), [pairs]);
  const pairNameOf = useCallback((l: BackupLog) => pairOf(l)?.name ?? "기타", [pairOf]);
  /** 지금 페어를 맨 위에, 그다음 나머지 페어, 끝에 기타 */
  const groups = useMemo(() => {
    const logs = idx?.logs ?? [];
    const order = [pair, ...pairs.filter((p) => p.id !== pair.id)];
    return [...order.map((p) => ({ key: p.id, name: p.name, logs: logs.filter((l) => l.pair === p.id) })), { key: "", name: "기타", logs: logs.filter((l) => !pairs.some((p) => p.id === l.pair)) }];
  }, [idx, pair, pairs]);
  const viewer = useMemo(() => viewerOf(idx?.viewer ?? {}), [idx?.viewer]);
  /** 지금 읽는 로그의 페어 인물과 고유색 (이름 색 · 발췌기 인물 묶음에 쓴다) */
  const castOf = useCallback(
    (p?: Pair): Promise<Cast> =>
      p
        ? loadJson<SubjectsFile>(pairPath(p, "subjects.json"))
            .then((d) => d.subjects.map((x) => ({ name: x.name, light: x.color || p.accent, dark: x.colorDark || p.accentDark })))
            .catch(() => [])
        : Promise.resolve([]),
    [],
  );
  const [cast, setCast] = useState<Cast>([]);
  const logPair = pairOf(log);
  useEffect(() => {
    let live = true;
    void castOf(logPair).then((c) => live && setCast(c));
    return () => {
      live = false;
    };
  }, [logPair, castOf]);
  const myMarks = useMemo(() => (idx?.marks ?? []).filter((b) => b.log === id), [idx?.marks, id]);

  /** 서버에 저장 (입력이 멎고 0.5초 뒤) */
  const later = (key: "marks" | "viewer", value: BackupMark[] | Viewer) => {
    clearTimeout(saveTimer.current[key]);
    saveTimer.current[key] = window.setTimeout(() => saveBackupMeta({ [key]: value }).catch((e) => console.warn("저장 실패", e)), 500);
  };
  const setMarks = (fn: (m: BackupMark[]) => BackupMark[]) =>
    setIdx((x) => {
      if (!x) return x;
      const marks = fn(x.marks);
      later("marks", marks);
      return { ...x, marks };
    });
  const setViewer = (v: Viewer) => {
    setIdx((x) => (x ? { ...x, viewer: v } : x));
    later("viewer", v);
  };
  const onMark = useCallback(
    (i: number, m: BackupMsg) =>
      setMarks((marks) => (marks.some((b) => b.log === id && b.i === i) ? marks.filter((b) => !(b.log === id && b.i === i)) : [...marks, { id: uid(), log: id, i, note: "", text: m[2].replace(/\s+/g, " ").replace(/\*/g, "").slice(0, 80), at: new Date().toISOString() }])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const onNote = useCallback((mid: string, note: string) => setMarks((marks) => marks.map((b) => (b.id === mid ? { ...b, note } : b))), []);
  const onPos = useCallback((i: number, total: number) => setPos({ i, total }), []);

  const open = (logId: string, at?: number, hl = "") => {
    setJump((j) => ({ at, hl, n: j.n + 1 }));
    setDrawer(false);
    setPosText(null);
    if (logId !== id) navigate(to("backup", logId));
  };

  const search = async () => {
    const text = q.trim();
    if (!text) return;
    setTab("found");
    setFound({ msg: "찾는 중…", results: [] });
    try {
      const d = await searchBackup(text, scope === "log" && log ? { log: log.id } : scope === "pair" ? { pair: log ? log.pair : pair.id } : {});
      setFound({ msg: d.total ? `${num(d.total)}개 메시지에서 찾았습니다.` + (d.total > d.results.length ? ` (앞의 ${d.results.length}개만 표시)` : "") : "찾은 것이 없습니다.", results: d.results });
    } catch (e) {
      setFound({ msg: errText(e), error: true, results: [] });
    }
  };

  /* 끌어서 고른 글 → 발췌 · 복사 · 초안 */
  const selText = () => {
    const s = getSelection();
    const box = document.getElementById("bk-msgs");
    if (!s || !box || !s.rangeCount || s.isCollapsed || !box.contains(s.anchorNode) || !box.contains(s.focusNode)) return "";
    return s.toString().replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  };
  useEffect(() => {
    let t = 0;
    const show = () => {
      clearTimeout(t);
      t = window.setTimeout(() => {
        if (!selText()) return setSel(null);
        const r = getSelection()!.getRangeAt(0).getBoundingClientRect();
        setSel({ x: r.left + r.width / 2, y: r.top - 8 < 60 ? -(r.bottom + 8) : r.top - 8 }); // 위에 자리가 없으면 아래에 (음수로 표시)
      }, 200);
    };
    const hide = () => setSel(null);
    document.addEventListener("selectionchange", show);
    window.addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("selectionchange", show);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);
  useLayoutEffect(() => {
    const el = selbar.current;
    if (!el || !sel) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, sel.x - w / 2))}px`;
    el.style.top = `${sel.y < 0 ? Math.min(innerHeight - h - 8, -sel.y) : sel.y - h}px`;
  }, [sel]);

  /** 이 로그의 페어(기타면 지금 페어)의 새 글로 보낸다 — 편집기가 글을 담은 채 열린다 */
  const toDraft = (kind: "log" | "story", body: string, from = log) => {
    const p = pairOf(from) ?? pair;
    sessionStorage.setItem(INCOMING_KEY, JSON.stringify({ pair: p.id, kind, body }));
    navigate(withPair(p.id === site.defaultPair ? "" : p.id, "admin", kind, "new"));
  };
  const toQuote = (text: string) => {
    // 새 탭으로 발췌기를 열고, 발췌기가 준비됐다고 알려 오면 그 창에만 글을 건넨다 (글이 주소에 남지 않는다)
    const origin = new URL(QUOTE_URL, location.href).origin;
    const w = window.open(QUOTE_URL, "_blank"); // 누른 그 자리에서 열어야 팝업으로 막히지 않는다
    if (!w) return;
    // 발췌기는 이 로그의 페어(없으면 기타)의 인물 묶음으로 열린다. 인물 묶음이 아직 없으면 이 인물들로 하나 만든다
    const p = pairOf(log);
    const chars = castOf(p);
    const on = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== w) return;
      if (e.data?.type === "qt-ready") void chars.then((c) => w.postMessage({ type: "qt-incoming", text, pairId: p?.id ?? "", homes: pairs.map((x) => ({ id: x.id, name: x.name })), chars: c }, origin));
      if (e.data?.type === "qt-taken") removeEventListener("message", on);
    };
    addEventListener("message", on);
    setTimeout(() => removeEventListener("message", on), 600000);
  };
  /** 한 로그의 북마크한 메시지를 순서대로 모아 새 글로 보낸다 */
  const [sending, setSending] = useState("");
  const marksToDraft = async (kind: "log" | "story", l: BackupLog, marks: BackupMark[]) => {
    if (sending) return;
    setSending(l.id);
    try {
      const got = await Promise.all(marks.map((b) => getMsgs(l.id, b.i, 1)));
      const body = got
        .map((d) => d.msgs[0]?.[2].trim() ?? "")
        .filter(Boolean)
        .join("\n\n");
      if (body) toDraft(kind, body, l);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSending("");
    }
  };
  const act = (a: "quote" | "copy" | "log" | "story") => {
    const text = selText();
    if (!text) return;
    if (a === "copy") void navigator.clipboard?.writeText(text);
    else if (a === "quote") toQuote(text);
    else toDraft(a, text);
    setSel(null);
  };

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
  if (error) return <p className="mono" style={{ padding: 48 }}>{error}</p>;
  if (!idx) return null;

  const marksBy = groups.map((g) => ({ ...g, logs: g.logs.map((l) => ({ l, marks: idx.marks.filter((b) => b.log === l.id).sort((a, b) => a.i - b.i) })).filter((x) => x.marks.length) })).filter((g) => g.logs.length);

  return (
    <div className={`bk${drawer ? " open" : ""}`}>
      <aside className="side">
        <div className="sidehead">
          <input type="search" placeholder="검색" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
          <select title="검색 범위" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
            <option value="all">전체</option>
            <option value="pair">이 페어</option>
            <option value="log">이 로그</option>
          </select>
        </div>
        <nav className="tabs">
          {(["list", "marks", "found"] as const).map((t) => (
            <button key={t} type="button" className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {{ list: "목록", marks: "북마크", found: "검색 결과" }[t]}
            </button>
          ))}
        </nav>

        {tab === "list" ? (
          <section className="panel on">
            <div className="row">
              <button type="button" className="btn primary wide" onClick={() => filePick.current?.click()}>
                <Icon name="plus" size={16} />
                로그 올리기
              </button>
            </div>
            <div>
              {/* 로그가 있는 묶음만 보인다 — 빈 페어마다 "없습니다"를 되풀이하지 않는다 */}
              {idx.logs.length ? null : <p className="none">로그가 없습니다.</p>}
              {groups.map((g) =>
                g.logs.length ? (
                  <div className="grp" key={g.key}>
                    <h3>
                      <span>{g.name}</span>
                      <span className="cnt">{g.logs.length}</span>
                    </h3>
                    <div className="tree">
                      {g.logs.map((l) => (
                        <button key={l.id} type="button" className={`item${l.id === id ? " on" : ""}`} onClick={() => open(l.id)}>
                          {l.name}
                          <small>
                            {num(l.count)}개 · {num(Math.round(l.size / 1000))}천 자
                          </small>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          </section>
        ) : null}
        {tab === "marks" ? (
          <section className="panel on">
            {marksBy.length ? null : <p className="none">북마크가 없습니다. 메시지 오른쪽 위의 ☆ 를 누르면 추가됩니다.</p>}
            {marksBy.map((g) => (
              <div className="grp" key={g.key}>
                <h3>{g.name}</h3>
                {g.logs.map(({ l, marks }) => (
                  <div key={l.id}>
                    <h4>
                      <span>{l.name}</span>
                      <button type="button" disabled={!!sending} title="북마크한 메시지를 모아 새 로그 글로" onClick={() => void marksToDraft("log", l, marks)}>
                        로그 초안
                      </button>
                      <button type="button" disabled={!!sending} title="북마크한 메시지를 모아 새 타임라인 본문으로" onClick={() => void marksToDraft("story", l, marks)}>
                        타임라인 초안
                      </button>
                    </h4>
                    {marks.map((b) => (
                      <button key={b.id} type="button" className="item" onClick={() => open(b.log, b.i)}>
                        <span className="n">#{b.i + 1}</span>
                        {b.note ? ` ${b.note}` : ""}
                        <small>{b.text}</small>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </section>
        ) : null}
        {tab === "found" ? (
          <section className="panel on">
            {found.msg ? <p className={`msg${found.error ? " err" : ""}`}>{found.msg}</p> : null}
            <div>
              {found.results.map((r) => {
                const l = idx.logs.find((x) => x.id === r.log);
                return l ? (
                  <button key={`${r.log}/${r.i}`} type="button" className="item" onClick={() => open(r.log, r.i, q.trim())}>
                    <span className="n">
                      {l.name} · #{r.i + 1}
                    </span>
                    <small>
                      {r.pre}
                      <mark>{r.hit}</mark>
                      {r.post}
                    </small>
                  </button>
                ) : null;
              })}
            </div>
          </section>
        ) : null}

        <div className="sidefoot">
          <button type="button" className="btn icon" title="읽기 화면 설정" aria-label="읽기 화면 설정" onClick={() => setDlg({ type: "viewer" })}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
          <a className="btn" href={QUOTE_URL} target="_blank" rel="noreferrer">
            <Icon name="quote" size={16} />
            발췌기
          </a>
          <Link className="btn" to={to("admin")}>
            <Icon name="grid" size={16} />
            관리
          </Link>
          <Link className="btn icon" to={to()} title="홈으로" aria-label="홈으로">
            <Icon name="home" size={18} />
          </Link>
        </div>
      </aside>

      <main className="main">
        <header className="top">
          <button type="button" className="btn icon menu" title="목록" onClick={() => setDrawer(!drawer)}>
            ☰
          </button>
          <div className="title">
            <b>{log?.name}</b>
            <span>{log ? pairNameOf(log) : ""}</span>
          </div>
          {log ? (
            <>
              <label className="pos">
                <input
                  type="number"
                  min={1}
                  max={pos.total}
                  inputMode="numeric"
                  value={posText ?? pos.i + 1}
                  onChange={(e) => setPosText(e.target.value)}
                  onBlur={() => setPosText(null)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    open(log.id, Math.max(1, Math.min(pos.total, Number(posText ?? pos.i + 1) || 1)) - 1);
                    e.currentTarget.blur();
                  }}
                />
                <span>/ {num(pos.total)}</span>
              </label>
              <button type="button" className="btn" onClick={() => setDlg({ type: "log", log })}>
                편집
              </button>
            </>
          ) : null}
        </header>
        {log ? (
          <div className="reader-wrap" onClick={() => setDrawer(false)}>
            <Reader key={`${log.id}/${jump.n}`} log={log} pairName={pairOf(log)?.name ?? ""} cast={cast} at={jump.at ?? readPos()[log.id] ?? 0} flash={jump.at != null && jump.at > 0} hl={jump.hl} marks={myMarks} viewer={viewer} onMark={onMark} onNote={onNote} onPos={onPos} />
          </div>
        ) : (
          <div className="reader" onClick={() => setDrawer(false)}>
            <p className="empty">{id ? "없는 로그입니다." : "왼쪽 목록에서 로그를 고르세요."}</p>
          </div>
        )}
      </main>

      {sel ? (
        // 누를 때 선택이 풀리지 않게
        <div className="selbar" ref={selbar} onMouseDown={(e) => e.preventDefault()}>
          <button type="button" onClick={() => act("quote")}>
            발췌
          </button>
          <button type="button" onClick={() => act("copy")}>
            복사
          </button>
          <button type="button" onClick={() => act("log")}>
            로그 초안
          </button>
          <button type="button" onClick={() => act("story")}>
            타임라인 초안
          </button>
        </div>
      ) : null}

      {dlg?.type === "viewer" ? <ViewerDlg v={viewer} onChange={(k, value) => setViewer({ ...idx.viewer, [k]: value })} onReset={() => setViewer({})} onClose={() => setDlg(null)} /> : null}
      {dlg?.type === "log" ? (
        <LogDlg
          log={dlg.log}
          pairs={pairs}
          onClose={() => setDlg(null)}
          onSaved={() => {
            setDlg(null);
            void load();
          }}
          onDeleted={() => {
            setDlg(null);
            void load();
            navigate(to("backup"), true);
          }}
        />
      ) : null}
      {dlg?.type === "upload" ? (
        <UploadDlg
          files={dlg.files}
          logs={idx.logs}
          pairs={pairs}
          pairNameOf={pairNameOf}
          defaultPair={log ? (pairOf(log)?.id ?? "") : pair.id}
          onClose={() => setDlg(null)}
          onDone={(last) => {
            setDlg(null);
            void load().then(() => last && open(last, last === id ? pos.i : undefined));
          }}
        />
      ) : null}
      <input
        ref={filePick}
        type="file"
        accept=".jsonl,.json,.txt"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) setDlg({ type: "upload", files });
        }}
      />
    </div>
  );
}
