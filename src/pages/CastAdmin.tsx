import { useEffect, useMemo, useState } from "react";
import { listEntries, saveEntry, type Entry } from "../lib/admin";
import { CAST_MAIN, castFromAu, castFromProfile, castIdOfAu, speakersOf, type CastSpeaker } from "../lib/cast";
import { useJson } from "../lib/data";
import { pairPath, useSite } from "../lib/site";
import type { AuMeta, Subject, SubjectsFile } from "../lib/types";
import { SaveBar, Top } from "./Admin";

const BLANK: CastSpeaker = { name: "", aliases: "", desc: "", as: "" };
const tidy = (list: CastSpeaker[]) => list.map((c) => ({ name: c.name.trim(), aliases: c.aliases.trim(), desc: c.desc.trim(), as: c.as })).filter((c) => c.name);

/**
 * 화자 — 편집기의 화자 분리에 넘길 인물을 묶음별로 고친다.
 * 묶음은 본편 하나와 AU 마다 하나. 본편 묶음을 아직 저장하지 않았으면 인물 + 주변 인물에서 가져온 값이 보인다(화자 분리도 그 값을 쓴다).
 */
export function CastAdmin() {
  const { pair, to } = useSite();
  const { subjects, people } = useJson<SubjectsFile>(pairPath(pair, "subjects.json"), { subjects: [], people: [] });
  const aus = useJson<AuMeta[]>(pairPath(pair, "au.json"), []);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [setId, setSetId] = useState(CAST_MAIN);
  const [failed, setFailed] = useState("");
  const [count, setCount] = useState(0);

  useEffect(() => {
    let live = true;
    listEntries("cast", pair.id)
      .then((rows) => live && setEntries(rows))
      .catch((e) => live && setFailed(e instanceof Error ? e.message : "불러오지 못했어요"));
    return () => {
      live = false;
    };
  }, [pair.id]);

  const entry = entries?.find((e) => e.id === setId);
  const au = setId === CAST_MAIN ? undefined : aus.find((a) => castIdOfAu(a.id) === setId);
  /** 이 묶음에 "가져오기" 로 채울 값 — 본편은 인물 + 주변 인물, AU 는 그 AU 의 인물 카드 */
  const source = useMemo(() => (au ? castFromAu(au, subjects) : castFromProfile(subjects, people)), [au, subjects, people]);

  return (
    <>
      <Top back={to("admin")} backLabel="관리" title="화자" count={count} narrowBack />
      {failed ? <p className="mono am-save-note err">{failed}</p> : null}
      {entries ? (
        <CastSet
          // 묶음을 바꾸거나 저장하면 새로 편다. 저장한 적 없는 본편은 인물 목록이 늦게 와도 그 값으로 다시 편다
          key={`${setId}/${entry ? JSON.stringify(entry.data) : `new/${setId === CAST_MAIN ? source.length : 0}`}`}
          first={entry ? speakersOf(entry) : setId === CAST_MAIN ? source : []}
          stored={!!entry}
          source={source}
          sourceLabel={au ? "AU 인물에서 가져오기" : "인물에서 가져오기"}
          subjects={subjects}
          onCount={setCount}
          picker={
            <select className="field" value={setId} aria-label="묶음" onChange={(e) => setSetId(e.target.value)}>
              <option value={CAST_MAIN}>본편</option>
              {aus.map((a) => (
                <option key={a.id} value={castIdOfAu(a.id)}>
                  AU · {a.title}
                </option>
              ))}
            </select>
          }
          onSave={async (speakers) => {
            await saveEntry({ kind: "cast", pair: pair.id, id: setId, isNew: !entry, status: "public", data: { speakers } });
            setEntries(await listEntries("cast", pair.id));
          }}
        />
      ) : null}
    </>
  );
}

function CastSet({
  first,
  stored,
  source,
  sourceLabel,
  subjects,
  picker,
  onCount,
  onSave,
}: {
  first: CastSpeaker[];
  /** 이미 저장된 묶음인지 — 아니면 보이는 값이 있어도 저장할 것이 있다 */
  stored: boolean;
  source: CastSpeaker[];
  sourceLabel: string;
  subjects: Subject[];
  picker: React.ReactNode;
  onCount: (n: number) => void;
  onSave: (speakers: CastSpeaker[]) => Promise<void>;
}) {
  const [list, setList] = useState(first);
  const [saved] = useState(() => JSON.stringify(stored ? tidy(first) : []));
  const [note, setNote] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);
  const named = list.filter((c) => c.name.trim()).length;
  useEffect(() => onCount(named), [named, onCount]);

  const patch = (i: number, p: Partial<CastSpeaker>) => setList(list.map((c, k) => (k === i ? { ...c, ...p } : c)));
  const save = async () => {
    setBusy(true);
    setNote({ text: "저장하는 중…", error: false });
    try {
      await onSave(tidy(list));
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "저장하지 못했어요", error: true });
      setBusy(false);
    }
  };

  return (
    <>
      <div className="am-cast-pick">
        {picker}
        <button type="button" className="ed-mini mono" disabled={!source.length} onClick={() => setList(source)}>
          {sourceLabel}
        </button>
      </div>
      <ol className="am-cast">
        {list.map((c, i) => (
          <li key={i} className="am-cast-row">
            <label className="ed-f">
              <span className="mono muted">이름</span>
              <input className="field" type="text" value={c.name} onChange={(e) => patch(i, { name: e.target.value })} />
            </label>
            <label className="ed-f">
              <span className="mono muted">다른 이름</span>
              <input className="field" type="text" value={c.aliases} onChange={(e) => patch(i, { aliases: e.target.value })} />
            </label>
            <label className="ed-f">
              <span className="mono muted">본문에 적힐 이름</span>
              <select className="field" value={c.as} onChange={(e) => patch(i, { as: e.target.value })}>
                <option value="">이름 그대로</option>
                {subjects.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.id} ({x.name})
                  </option>
                ))}
              </select>
            </label>
            <label className="ed-f am-cast-desc">
              <span className="mono muted">설명</span>
              <input className="field" type="text" value={c.desc} onChange={(e) => patch(i, { desc: e.target.value })} />
            </label>
            <button type="button" className="ed-mini mono am-cast-del" aria-label={`${c.name || "이 화자"} 빼기`} onClick={() => setList(list.filter((_, k) => k !== i))}>
              빼기
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="ed-mini mono am-cast-add" onClick={() => setList([...list, { ...BLANK }])}>
        ＋ 화자 추가
      </button>
      <SaveBar note={note.text} error={note.error} busy={busy} dirty={JSON.stringify(tidy(list)) !== saved} onSave={save} />
    </>
  );
}
