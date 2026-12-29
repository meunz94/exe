import { useEffect, useMemo, useState } from "react";
import { splitSpeakers, type SplitSeg } from "../lib/admin";
import { parseBlocks } from "../lib/content";

/** 화자 후보 한 명 — label 이 `이름: 대사` 의 이름으로 들어간다 (이 사이트의 글은 인물 ID 를 쓴다: `vance: …`) */
export interface SpeakerChar {
  label: string;
  name: string;
  aliases?: string;
  desc?: string;
}
interface Part {
  text: string;
  /** 문단 사이 빈 줄 */
  sep: boolean;
  /** AI 에 보내지 않는 문단 (이미 이름이 붙은 대사 · 그림 · 각주 · 제목 · HTML) */
  skip: boolean;
}
interface Row {
  part: number;
  text: string;
  segs: SplitSeg[];
  /** AI 가 가장 많이 말했다고 본 사람 ("" = 대사 없음) */
  ai: string;
  /** 지금 고른 이름 ("" = 지문) */
  who: string;
  failed: boolean;
}

const UNKNOWN = "???";
/** 한 번에 보내는 글자 수(약 20초 분량)와 같이 보내는 묶음 수 */
const BATCH = 3000;
const PARALLEL = 3;

/** 글을 문단으로 나누고, AI 에 보낼 문단을 가린다 */
function plan(text: string): Part[] {
  let fence = false;
  let details = false;
  return text.split(/(\n\s*\n)/).map((p, i) => {
    if (i % 2) return { text: p, sep: true, skip: true };
    const t = p.trim();
    let skip = !t;
    const ticks = (t.match(/^```/gm) ?? []).length;
    if (fence || ticks) {
      skip = true;
      if (ticks % 2) fence = !fence;
    } else if (details || /^<details[\s>]/.test(t)) {
      skip = true;
      details = !/<\/details>\s*$/.test(t);
    } else if (!skip && (/^(#{1,6}\s|!\[|\[\^[^\]]+\]:|<|>|-{3,}\s*$)/.test(t) || parseBlocks(t)[0]?.type === "d")) skip = true;
    return { text: p, sep: false, skip };
  });
}

const QUOTES: [string, string][] = [['"', '"'], ["“", "”"], ["「", "」"], ["『", "』"]];
function unquote(t: string): string {
  const s = t.trim();
  for (const [a, b] of QUOTES) if (s.length > 1 && s.startsWith(a) && s.endsWith(b) && !s.slice(1, -1).includes(a) && !s.slice(1, -1).includes(b)) return s.slice(1, -1).trim();
  return s;
}

/** 고른 화자대로 문단을 `이름: 대사` 로 바꾼다 */
function build(row: Row, names: string[], opt: { split: boolean; unquote: boolean }): string {
  if (!row.who) return row.text;
  const nameOf = (sp: number) => {
    const n = sp > 0 ? (names[sp - 1] ?? UNKNOWN) : UNKNOWN;
    return n === row.ai ? row.who : n; // AI 가 고른 사람을 다른 사람으로 바꿨으면 그 사람의 대사가 전부 따라간다
  };
  const fix = (t: string) => (opt.unquote ? unquote(t) : t.trim());
  const segs = [...row.segs].sort((a, b) => a[0] - b[0]);
  if (!opt.split || !segs.some((x) => typeof x[2] === "number")) {
    // 문단 전체에 이름을 붙인다. 원문에 적혀 있던 이름표(`이름 |`)는 뗀다
    let t = row.text;
    for (const [a, b, sp] of [...segs].reverse()) if (sp === "x") t = t.slice(0, a) + t.slice(b);
    return `${row.who}: ${fix(t)}`;
  }
  const out: { who?: string; text: string }[] = [];
  let pos = 0;
  const narr = (t: string) => {
    if (/[\p{L}\p{N}]/u.test(t)) out.push({ text: t.trim() });
  };
  for (const [a, b, sp] of segs) {
    if (a < pos) continue;
    narr(row.text.slice(pos, a));
    const t = row.text.slice(a, b);
    const last = out[out.length - 1];
    if (sp === "x") {
      /* 원문의 이름표는 버린다 */
    } else if (sp === "t") {
      // 번역은 바로 앞 대사의 아랫줄로
      if (last?.who) last.text += `\n${t.trim()}`;
      else narr(t);
    } else out.push({ who: nameOf(sp), text: fix(t) });
    pos = b;
  }
  narr(row.text.slice(pos));
  return out.map((x) => (x.who ? `${x.who}: ${x.text}` : x.text)).join("\n\n");
}

/**
 * 화자 분리 — 글(전체 또는 고른 부분)을 AI 에 보내 문단마다 누가 말했는지 받아 오고,
 * 확인 화면에서 이름을 고친 뒤 `이름: 대사` 꼴로 돌려준다.
 */
export function SpeakerSplit({
  text,
  chars,
  sets,
  setId,
  onSet,
  onApply,
  onClose,
}: {
  text: string;
  chars: SpeakerChar[];
  /** 고를 수 있는 화자 묶음(본편 · AU) — 바꾸면 그 묶음으로 처음부터 다시 읽는다 */
  sets?: { id: string; label: string }[];
  setId?: string;
  onSet?: (id: string) => void;
  onApply: (next: string) => void;
  onClose: () => void;
}) {
  const parts = useMemo(() => plan(text), [text]);
  const names = useMemo(() => chars.map((c) => c.label), [chars]);
  const [rows, setRows] = useState<Row[] | null>(null);
  // 묶음이 바뀌면 앞의 결과를 버리고 다시 읽는다
  const [seenChars, setSeenChars] = useState(chars);
  if (seenChars !== chars) {
    setSeenChars(chars);
    setRows(null);
  }
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [split, setSplit] = useState(false);
  const [unq, setUnq] = useState(false);

  // 줄 단위로 보낸다 (AI 와 주고받는 형식이 한 줄에 한 문단이다). 여러 줄짜리 문단은 줄마다 받아 다시 합친다
  const units = useMemo(() => {
    const out: { part: number; off: number; text: string }[] = [];
    parts.forEach((p, i) => {
      if (p.skip) return;
      let off = p.text.length - p.text.trimStart().length;
      for (const line of p.text.trim().split("\n")) {
        if (line.trim()) out.push({ part: i, off, text: line });
        off += line.length + 1;
      }
    });
    return out;
  }, [parts]);
  const empty = units.length ? "" : "화자를 붙일 문단이 없어요. (이미 이름이 붙은 문단은 건드리지 않아요.)";

  useEffect(() => {
    let alive = true;
    if (!units.length) return;
    (async () => {
      // 글을 작은 묶음으로 나눠 몇 개씩 같이 보낸다 — 한 번에 길게 보내면 1분 넘게 진행 표시가 멈춘 채로 있고, 100초를 넘기면 끊긴다
      const batches: [number, number][] = [];
      for (let i = 0; i < units.length; ) {
        let n = 0;
        let size = 0;
        while (i + n < units.length && (n === 0 || size + units[i + n].text.length <= BATCH)) size += units[i + n++].text.length;
        batches.push([i, n]);
        i += n;
      }
      const got: (SplitSeg[] | null)[] = Array(units.length).fill(null);
      const who = chars.map(({ name, aliases, desc }) => ({ name, aliases, desc }));
      let done = 0;
      let next = 0;
      setProgress(`AI 가 읽는 중… 0 / ${units.length} 줄`);
      const worker = async () => {
        while (alive && next < batches.length) {
          const [i, n] = batches[next++];
          const res = await splitSpeakers(units.slice(i, i + n).map((u) => u.text), who);
          res.results.forEach((r, k) => (got[i + k] = r));
          done += n;
          if (alive) setProgress(`AI 가 읽는 중… ${done} / ${units.length} 줄`);
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker));
      if (!alive) return;
      const byPart = new Map<number, Row>();
      units.forEach((u, k) => {
        const p = parts[u.part];
        const row = byPart.get(u.part) ?? { part: u.part, text: p.text.trim(), segs: [], ai: "", who: "", failed: false };
        const lead = p.text.length - p.text.trimStart().length;
        if (!got[k]) row.failed = true;
        for (const [a, b, sp] of got[k] ?? []) row.segs.push([a + u.off - lead, b + u.off - lead, sp]);
        byPart.set(u.part, row);
      });
      for (const row of byPart.values()) {
        // 가장 길게 말한 사람이 그 문단의 화자
        const len = new Map<number, number>();
        for (const [a, b, sp] of row.segs) if (typeof sp === "number") len.set(sp, (len.get(sp) ?? 0) + b - a);
        const top = [...len.entries()].sort((x, y) => y[1] - x[1])[0];
        if (top) row.ai = row.who = top[0] > 0 ? (names[top[0] - 1] ?? UNKNOWN) : UNKNOWN;
      }
      setRows([...byPart.values()].sort((a, b) => a.part - b.part));
    })().catch((e) => alive && setError(e instanceof Error ? e.message : "화자 분리에 실패했어요"));
    return () => {
      alive = false;
    };
  }, [parts, units, chars, names]);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  const apply = () => {
    if (!rows) return;
    const next = parts.map((p) => p.text);
    for (const row of rows) {
      const p = parts[row.part].text;
      const lead = p.slice(0, p.length - p.trimStart().length);
      const tail = p.slice(p.trimEnd().length);
      next[row.part] = lead + build(row, names, { split, unquote: unq }) + tail;
    }
    onApply(next.join(""));
  };

  // 여러 화자가 같은 이름으로 적히면(예: 별명 둘이 한 인물로) 고르는 칸에는 한 번만 나온다
  const options = ["", ...new Set(names), UNKNOWN];
  const picker =
    sets && sets.length > 1 && onSet ? (
      <select className="sp-set" value={setId} aria-label="화자 묶음" onChange={(e) => onSet(e.target.value)}>
        {sets.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>
    ) : null;
  const changed = rows?.filter((r) => r.who).length ?? 0;

  // 읽는 동안(과 실패했을 때)은 편집기 위에 작은 창만 띄운다. 결과가 오면 확인 화면으로 넘어간다
  if (!rows)
    return (
      <div className="sp-pop" role="dialog" aria-label="화자 분리">
        <div className="sp-pop-box">
          <b>화자 분리</b>
          <p className={error || empty ? "err" : ""}>{error || empty || progress || "AI 가 읽는 중…"}</p>
          {error || empty ? null : <span className="sp-spin" aria-hidden="true" />}
          <button type="button" className="ed-mini" onClick={onClose}>
            {error || empty ? "닫기" : "취소"}
          </button>
        </div>
      </div>
    );

  return (
    <div className="sp" role="dialog" aria-label="화자 분리">
      <header className="sp-top">
        <b>화자 분리</b>
        {picker}
        <span className="mono muted sp-count">{rows ? `대사 ${changed} · 전체 ${rows.length} 문단` : ""}</span>
        <button type="button" className="ed-mini mono" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn-solid" disabled={!rows || !changed} onClick={apply}>
          반영
        </button>
      </header>
      {rows ? (
        <>
          <div className="sp-opts">
            <label className="am-check">
              <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
              <span>지문과 대사가 섞인 문단은 대사만 떼어 따로 적기</span>
            </label>
            <label className="am-check">
              <input type="checkbox" checked={unq} onChange={(e) => setUnq(e.target.checked)} />
              <span>대사의 따옴표 벗기기</span>
            </label>
          </div>
          <ol className="sp-list">
            {rows.map((r, i) => (
              <li key={r.part} className={`sp-row${r.who ? " on" : ""}`}>
                <select
                  value={r.who}
                  aria-label="화자"
                  onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, who: e.target.value } : x)))}
                >
                  {options.map((n) => (
                    <option key={n} value={n}>
                      {n ? (chars.find((c) => c.label === n && c.name !== n) ? `${n} (${chars.find((c) => c.label === n)?.name})` : n) : "지문"}
                    </option>
                  ))}
                </select>
                <p>
                  <Marked text={r.text} segs={r.segs} />
                  {r.failed ? <span className="mono sp-fail"> · AI 가 이 문단은 판정하지 못했어요</span> : null}
                </p>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className={`sp-wait mono${error || empty ? " err" : ""}`}>{error || empty || progress || "AI 가 읽는 중…"}</p>
      )}
    </div>
  );
}

/** 문단에서 AI 가 대사로 본 부분에 밑줄을 긋는다 */
function Marked({ text, segs }: { text: string; segs: SplitSeg[] }) {
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const [a, b, sp] of [...segs].sort((x, y) => x[0] - y[0])) {
    if (a < pos || typeof sp !== "number") continue;
    out.push(text.slice(pos, a), <mark key={a}>{text.slice(a, b)}</mark>);
    pos = b;
  }
  out.push(text.slice(pos));
  return <>{out}</>;
}
