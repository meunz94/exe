import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Blocks } from "../components/Blocks";
import { Markdown } from "../components/Markdown";
import { useTitle } from "../components/Head";
import { KIND_LABEL, KIND_SECTION, deletePost, getPost, getRevision, listRevisions, savePost, uploadImage, type PostKind, type PostStatus } from "../lib/admin";
import { useAuth } from "../lib/auth";
import { splitFootnotes } from "../lib/content";
import { clearDataCache, useJson } from "../lib/data";
import { useRouter } from "../lib/router";
import { pairPath, useSite, useSubjectColors } from "../lib/site";
import type { AuMeta, Chapter, SubjectsFile } from "../lib/types";
import { SpeakerSplit, type SpeakerChar } from "../components/SpeakerSplit";
import { publicUrl } from "../lib/url";

type Fields = Record<string, string>;
type Tab = "write" | "preview" | "props";
interface Draft {
  fields: Fields;
  body: string;
  status: PostStatus;
  at: string;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const EMPTY: Record<PostKind, () => Fields> = {
  log: () => ({ title: "", date: today(), kind: "ORIGINAL", au: "", subtitle: "", tags: "", photo: "", caption: "" }),
  story: () => ({ title: "", vol: "1", pages: "", abstract: "", affiliations: "", chapter: "" }),
  diary: () => ({ title: "", date: today(), author: "" }),
};
/** 서버의 값 → 입력 칸 (목록은 한 칸에 적는 글자로) */
function toFields(kind: PostKind, data: Record<string, unknown>): Fields {
  const f = EMPTY[kind]();
  for (const k of Object.keys(f)) {
    const v = data[k];
    f[k] = Array.isArray(v) ? v.join(k === "tags" ? ", " : "\n") : v == null ? "" : String(v);
  }
  return f;
}
/** 입력 칸 → 서버로 보낼 값 */
function toData(f: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = { ...f };
  if ("tags" in f) out.tags = f.tags.split(/[,\n]/).map((t) => t.trim().replace(/^#/, "")).filter(Boolean);
  if ("affiliations" in f) out.affiliations = f.affiliations.split("\n").map((t) => t.trim()).filter(Boolean);
  if ("vol" in f) out.vol = Number(f.vol) || 0;
  return out;
}

/** 화면 키보드가 올라온 높이를 --kb 에 넣는다 — 도구 줄이 키보드 바로 위에 붙도록 */
function useKeyboardInset(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => ref.current?.style.setProperty("--kb", `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, [ref]);
}

/**
 * 글 편집기 — /admin/<종류>/<id|new> (페어 접두어는 다른 화면과 같다).
 * 넓은 화면은 왼쪽 쓰기 + 오른쪽 미리보기, 좁은 화면은 쓰기 · 미리보기 · 속성 탭.
 */
export function Editor({ kind, id }: { kind: PostKind; id: string }) {
  const isNew = id === "new";
  const { admin } = useAuth();
  const { pair, to } = useSite();
  const { navigate } = useRouter();
  const { subjects, people } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  const aus = useJson<AuMeta[]>(kind === "log" ? pairPath(pair, "au.json") : null, []);
  // 화자 후보: 이 페어의 인물 + 주변 인물 (그 밖은 ???)
  const speakerChars = useMemo<SpeakerChar[]>(() => {
    const seen = new Set<string>();
    return [
      // 글 속의 이름은 인물 ID 로 적는다 (`vance: 대사`) — 화면에서는 그 인물의 색·이름으로 바뀐다
      ...subjects.map((x) => ({ label: x.id, name: x.name, aliases: [x.big, x.id].filter((a) => a && a !== x.name).join(", "), desc: x.role })),
      ...people.map((x) => ({ label: x.name, name: x.name, desc: x.rels ? Object.values(x.rels).map((r) => r?.relation).filter(Boolean).join(" · ") : x.relation })),
    ].filter((c) => c.name && !seen.has(c.label) && seen.add(c.label));
  }, [subjects, people]);
  const [splitting, setSplitting] = useState<{ text: string; start: number; end: number } | null>(null);
  const chapters = useJson<Chapter[]>(kind === "story" ? pairPath(pair, "timeline.json") : null, []);
  const speakerColors = useSubjectColors(subjects);

  const draftKey = `draft:${pair.id}:${kind}:${id}`;
  const readDraft = (): Draft | null => {
    try {
      return JSON.parse(localStorage.getItem(draftKey) ?? "null");
    } catch {
      return null;
    }
  };

  // 로그 백업에서 "초안으로" 보낸 글 — 새 글을 열 때 한 번만 집어 온다
  const [incoming] = useState(() => {
    if (!isNew) return "";
    try {
      const d = JSON.parse(sessionStorage.getItem("vz.incoming") ?? "null");
      if (d?.pair !== pair.id || d?.kind !== kind || typeof d.body !== "string") return "";
      sessionStorage.removeItem("vz.incoming");
      return d.body as string;
    } catch {
      return "";
    }
  });
  const [fields, setFields] = useState<Fields>(EMPTY[kind]);
  const [body, setBody] = useState(incoming);
  const [status, setStatus] = useState<PostStatus>("hidden");
  const [password, setPassword] = useState("");
  const [hasLock, setHasLock] = useState(false);
  const [loaded, setLoaded] = useState(isNew);
  const [saved, setSaved] = useState(() => (isNew ? JSON.stringify([EMPTY[kind](), "", "hidden"]) : "")); // 마지막으로 저장된 내용의 지문
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("write");
  const [draft, setDraft] = useState<Draft | null>(() => {
    const d = isNew && !incoming ? readDraft() : null;
    return d && (d.body || d.fields?.title) ? d : null;
  });
  const [revisions, setRevisions] = useState<{ at: string; size: number }[]>([]);
  const [sure, setSure] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const filePick = useRef<HTMLInputElement>(null);
  const photoPick = useRef<HTMLInputElement>(null);
  useKeyboardInset(root);
  useTitle(`${isNew ? `새 ${KIND_LABEL[kind]}` : `${KIND_LABEL[kind]} 편집`} — ${pair.name}`);

  const print = useMemo(() => JSON.stringify([fields, body, status]), [fields, body, status]);
  const dirty = loaded && print !== saved;

  // 불러오기
  useEffect(() => {
    if (admin !== true || isNew) return;
    let alive = true;
    const stored = readDraft();
    getPost(kind, pair.id, id)
      .then((p) => {
        if (!alive) return;
        const f = toFields(kind, p.data);
        setFields(f);
        setBody(p.body);
        setStatus(p.status);
        setHasLock(p.hasLock);
        const now = JSON.stringify([f, p.body, p.status]);
        setSaved(now);
        setLoaded(true);
        if (stored && JSON.stringify([stored.fields, stored.body, stored.status]) !== now) setDraft(stored);
      })
      .catch((e) => alive && setNote({ text: e instanceof Error ? e.message : "불러오지 못했어요", error: true }));
    listRevisions(kind, pair.id, id)
      .then((r) => alive && setRevisions(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, kind, id, pair.id]);

  // 쓰는 중인 글은 이 기기에 잠깐 남겨 둔다 (저장하면 지운다)
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ fields, body, status, at: new Date().toISOString() }));
      } catch {
        /* 저장 공간이 없으면 넘어간다 */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [dirty, fields, body, status, draftKey]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // 글 칸은 내용만큼 늘어난다 (칸 안에서 따로 스크롤하지 않는다)
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const scroller = el.closest<HTMLElement>(".ed-col");
    const top = scroller?.scrollTop ?? 0;
    const pageTop = window.scrollY;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
    if (scroller) scroller.scrollTop = top;
    window.scrollTo({ top: pageTop });
  }, [body, tab, loaded]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setFields((f) => ({ ...f, [k]: e.target.value }));

  /** 고른 부분을 바꾸고 커서를 다시 놓는다 */
  const edit = useCallback((fn: (sel: string, all: string, start: number, end: number) => { text: string; from: number; to: number; tail?: string }) => {
    const el = area.current;
    if (!el) return;
    const start = el.selectionStart, end = el.selectionEnd;
    const r = fn(el.value.slice(start, end), el.value, start, end);
    const next = el.value.slice(0, start) + r.text + el.value.slice(end) + (r.tail ?? "");
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + r.from, start + r.to);
    });
  }, []);
  const wrap = (mark: string, hint: string) => edit((sel) => ({ text: `${mark}${sel || hint}${mark}`, from: mark.length, to: mark.length + (sel || hint).length }));
  const quote = () =>
    edit((sel) => {
      const text = (sel || "인용").split("\n").map((l) => `> ${l}`).join("\n");
      return { text, from: 0, to: text.length };
    });
  const footnote = () =>
    edit((_sel, all) => {
      const n = Math.max(0, ...[...all.matchAll(/\[\^(\d+)\]/g)].map((m) => Number(m[1]))) + 1;
      return { text: `[^${n}]`, from: `[^${n}]`.length, to: `[^${n}]`.length, tail: `${all.endsWith("\n") ? "" : "\n"}\n[^${n}]: ` };
    });

  const addImages = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    setNote({ text: `이미지 올리는 중… (${images.length})` });
    try {
      const urls = [];
      for (const f of images) urls.push(await uploadImage(f));
      const text = urls.map((u) => `![](${u})`).join("\n\n");
      edit((_s, all, start) => {
        const lead = start > 0 && !all.slice(0, start).endsWith("\n\n") ? (all.slice(0, start).endsWith("\n") ? "\n" : "\n\n") : "";
        return { text: `${lead}${text}\n\n`, from: lead.length + text.length + 2, to: lead.length + text.length + 2 };
      });
      setNote(null);
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "이미지를 올리지 못했어요", error: true });
    }
  };
  const setPhoto = async (file?: File) => {
    if (!file) return;
    setNote({ text: "사진 올리는 중…" });
    try {
      const url = await uploadImage(file);
      setFields((f) => ({ ...f, photo: url }));
      setNote(null);
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "사진을 올리지 못했어요", error: true });
    }
  };

  const save = async () => {
    if (busy || !loaded) return;
    if (status === "locked" && !password && !hasLock) {
      setTab("props");
      setNote({ text: "잠금 글에는 비밀번호가 필요해요", error: true });
      return;
    }
    setBusy(true);
    setNote({ text: "저장하는 중…" });
    try {
      const res = await savePost({ kind, pair: pair.id, id: isNew ? "" : id, status, password: password || undefined, data: toData(fields), body });
      clearDataCache();
      localStorage.removeItem(draftKey);
      setSaved(print);
      setDraft(null);
      setPassword("");
      if (status === "locked") setHasLock(true);
      setNote({ text: "저장했어요" });
      if (isNew) navigate(to("admin", kind, res.id), true);
      else listRevisions(kind, pair.id, id).then(setRevisions).catch(() => {});
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "저장하지 못했어요", error: true });
    }
    setBusy(false);
  };
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const remove = async () => {
    if (!sure) return setSure(true);
    try {
      await deletePost(kind, pair.id, id);
      clearDataCache();
      localStorage.removeItem(draftKey);
      setSaved(print);
      navigate(to(KIND_SECTION[kind]), true);
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "지우지 못했어요", error: true });
    }
  };
  const restore = async (at: string) => {
    try {
      const r = await getRevision(kind, pair.id, id, at);
      setFields(toFields(kind, r.data));
      setBody(r.body);
      setNote({ text: "이전 저장본을 불러왔어요. 저장을 눌러야 반영돼요." });
      setTab("write");
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "불러오지 못했어요", error: true });
    }
  };

  const shownBody = useDeferredValue(body);
  const preview = useMemo(() => {
    if (kind === "log") return <Blocks md={shownBody} subjects={subjects} />;
    const { body: md } = splitFootnotes(shownBody);
    return kind === "story" ? <Markdown md={md} speakers={subjects.map((s) => s.name)} speakerColors={speakerColors} /> : <Markdown md={md} className="body14" />;
  }, [kind, shownBody, subjects, speakerColors]);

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

  const backTo = isNew ? to(KIND_SECTION[kind]) : kind === "diary" ? to("diary", id) : to(KIND_SECTION[kind], id);
  const statuses: [PostStatus, string][] = kind === "log" ? [["public", "공개"], ["locked", "잠금"], ["hidden", "숨김"]] : [["public", "공개"], ["hidden", "숨김"]];

  return (
    <div className="ed" ref={root} data-tab={tab}>
      <header className="ed-top">
        <button
          type="button"
          className="ed-back mono"
          onClick={() => {
            if (!dirty || window.history.length < 1) navigate(backTo);
            else if (note?.text === "저장하지 않은 내용이 있어요. 한 번 더 누르면 나가요.") navigate(backTo);
            else setNote({ text: "저장하지 않은 내용이 있어요. 한 번 더 누르면 나가요.", error: true });
          }}
        >
          <Icon name="back" size={18} />
          {KIND_LABEL[kind]}
        </button>
        <span className="ed-where mono muted">
          {pair.name} · {isNew ? "새 글" : kind === "story" ? id : `No.${id}`}
        </span>
        <label className="ed-status">
          <span className="sr-only">공개 범위</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as PostStatus)}>
            {statuses.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-solid ed-save" onClick={save} disabled={busy || !loaded || (!dirty && !isNew && !password)}>
          저장
        </button>
      </header>

      {note || draft ? (
        <div className={`ed-note mono${note?.error ? " err" : ""}`} role="status">
          {note ? <span>{note.text}</span> : null}
          {draft && !note ? (
            <>
              <span>이 기기에 저장하지 않은 글이 남아 있어요 ({draft.at.slice(0, 16).replace("T", " ")}).</span>
              <button
                type="button"
                onClick={() => {
                  setFields(draft.fields);
                  setBody(draft.body);
                  setStatus(draft.status);
                  setLoaded(true);
                  setDraft(null);
                }}
              >
                불러오기
              </button>
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(draftKey);
                  setDraft(null);
                }}
              >
                버리기
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      <nav className="ed-tabs mono" aria-label="편집 화면">
        {(["write", "preview", "props"] as Tab[]).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t === "write" ? "쓰기" : t === "preview" ? "미리보기" : "속성"}
          </button>
        ))}
      </nav>

      <div className="ed-main">
        <div className="ed-col ed-write">
          <section className="ed-pane-write">
            <input className="ed-title" type="text" value={fields.title} onChange={set("title")} placeholder="제목" aria-label="제목" />
            <div className="ed-tools mono" role="toolbar" aria-label="글 도구">
              <button type="button" onClick={() => wrap("**", "굵게")} title="굵게">
                <b>B</b>
              </button>
              <button type="button" onClick={() => wrap("*", "기울임")} title="기울임">
                <i>I</i>
              </button>
              <button type="button" onClick={quote} title="인용">
                <Icon name="quote" size={18} />
              </button>
              <button type="button" onClick={footnote} title="각주">
                <Icon name="note" size={18} />
              </button>
              <button type="button" onClick={() => filePick.current?.click()} title="이미지 넣기">
                <Icon name="image" size={18} />
              </button>
              <button
                type="button"
                title="AI 로 화자 분리 (고른 부분이 있으면 그 부분만)"
                onClick={() => {
                  const el = area.current;
                  if (!el || !body.trim()) return;
                  const some = el.selectionEnd > el.selectionStart;
                  const start = some ? el.selectionStart : 0;
                  const end = some ? el.selectionEnd : body.length;
                  setSplitting({ text: body.slice(start, end), start, end });
                }}
              >
                <Icon name="speakers" size={18} />
                <span>화자 분리</span>
              </button>
            </div>
            <textarea
              ref={area}
              className="ed-area"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onPaste={(e) => {
                const files = [...e.clipboardData.files];
                if (files.some((f) => f.type.startsWith("image/"))) {
                  e.preventDefault();
                  addImages(files);
                }
              }}
              onDrop={(e) => {
                const files = [...e.dataTransfer.files];
                if (files.length) {
                  e.preventDefault();
                  addImages(files);
                }
              }}
              placeholder={"본문\n\n이름: 대사\n지문은 그냥 씁니다."}
              aria-label="본문"
              spellCheck={false}
            />
          </section>

          <section className="ed-pane-props" aria-label="속성">
            {kind !== "story" ? (
              <label className="ed-f">
                <span className="mono muted">날짜</span>
                <input className="field" type="date" value={fields.date} onChange={set("date")} />
              </label>
            ) : null}
            {kind === "log" ? (
              <>
                <label className="ed-f">
                  <span className="mono muted">구분</span>
                  <select className="field" value={fields.kind} onChange={set("kind")}>
                    <option value="ORIGINAL">ORIGINAL</option>
                    <option value="AU">AU</option>
                  </select>
                </label>
                {fields.kind === "AU" ? (
                  <label className="ed-f wide2">
                    <span className="mono muted">어느 AU 의 로그인지</span>
                    <select className="field" value={fields.au} onChange={set("au")}>
                      <option value="">고르지 않음</option>
                      {aus.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="ed-f wide2">
                  <span className="mono muted">소제목</span>
                  <input className="field" type="text" value={fields.subtitle} onChange={set("subtitle")} />
                </label>
                <label className="ed-f wide2">
                  <span className="mono muted">태그</span>
                  <input className="field" type="text" value={fields.tags} onChange={set("tags")} />
                </label>
                <div className="ed-f wide2">
                  <span className="mono muted">사진</span>
                  <div className="ed-photo">
                    {fields.photo ? <img src={publicUrl(fields.photo)} alt="" /> : null}
                    <button type="button" className="ed-mini mono" onClick={() => photoPick.current?.click()}>
                      {fields.photo ? "바꾸기" : "올리기"}
                    </button>
                    {fields.photo ? (
                      <button type="button" className="ed-mini mono" onClick={() => setFields((f) => ({ ...f, photo: "" }))}>
                        빼기
                      </button>
                    ) : null}
                  </div>
                </div>
                <label className="ed-f wide2">
                  <span className="mono muted">사진 설명</span>
                  <input className="field" type="text" value={fields.caption} onChange={set("caption")} />
                </label>
              </>
            ) : null}
            {kind === "diary" ? (
              <label className="ed-f">
                <span className="mono muted">작성자</span>
                <input className="field" type="text" value={fields.author} onChange={set("author")} />
              </label>
            ) : null}
            {kind === "story" ? (
              <>
                <label className="ed-f">
                  <span className="mono muted">권</span>
                  <input className="field" type="number" min="0" inputMode="numeric" value={fields.vol} onChange={set("vol")} />
                </label>
                <label className="ed-f">
                  <span className="mono muted">쪽</span>
                  <input className="field" type="text" value={fields.pages} onChange={set("pages")} />
                </label>
                <label className="ed-f wide2">
                  <span className="mono muted">요약</span>
                  <textarea className="field" rows={4} value={fields.abstract} onChange={set("abstract")} />
                </label>
                <label className="ed-f wide2">
                  <span className="mono muted">소속</span>
                  <textarea className="field" rows={2} value={fields.affiliations} onChange={set("affiliations")} />
                </label>
                <label className="ed-f wide2">
                  <span className="mono muted">타임라인</span>
                  <select className="field" value={fields.chapter} onChange={set("chapter")}>
                    <option value="">연결 안 함</option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.day ? `${c.day} · ` : ""}
                        {c.title}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
            {status === "locked" ? (
              <label className="ed-f wide2">
                <span className="mono muted">글 비밀번호{hasLock ? " (바꾸지 않으려면 비워 두기)" : ""}</span>
                <input className="field" type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
              </label>
            ) : null}
            {revisions.length ? (
              <div className="ed-f wide2">
                <span className="mono muted">이전 저장본</span>
                <ul className="ed-revs mono">
                  {revisions.map((r) => (
                    <li key={r.at}>
                      <span>
                        {new Date(r.at).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })} · {(r.size ?? 0).toLocaleString()}자
                      </span>
                      <button type="button" className="ed-mini" onClick={() => restore(r.at)}>
                        불러오기
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!isNew ? (
              <div className="ed-f wide2">
                <button type="button" className="ed-mini mono ed-del" onClick={remove}>
                  {sure ? "정말 지우려면 한 번 더 누르기" : "이 글 지우기"}
                </button>
              </div>
            ) : null}
          </section>
        </div>

        <div className="ed-col ed-preview" aria-label="미리보기">
          <article className={kind === "log" ? "lv ed-sheet" : kind === "story" ? "sv ed-sheet" : "ed-sheet"}>
            <h1 className={kind === "log" ? "lv-title" : kind === "story" ? "display sv-title" : "dy-title"}>{fields.title || "제목"}</h1>
            {preview}
          </article>
        </div>
      </div>

      {splitting ? (
        <SpeakerSplit
          text={splitting.text}
          chars={speakerChars}
          onClose={() => setSplitting(null)}
          onApply={(next) => {
            setBody((b) => b.slice(0, splitting.start) + next + b.slice(splitting.end));
            setSplitting(null);
            setNote({ text: "화자를 붙였어요. 저장을 눌러야 반영돼요." });
          }}
        />
      ) : null}
      <input ref={filePick} type="file" accept="image/*" multiple hidden onChange={(e) => { addImages([...(e.target.files ?? [])]); e.target.value = ""; }} />
      <input ref={photoPick} type="file" accept="image/*" hidden onChange={(e) => { setPhoto(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}
