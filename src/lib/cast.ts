import type { SpeakerChar } from "../components/SpeakerSplit";
import type { Entry } from "./admin";
import type { AuMeta, Person, Subject } from "./types";

/**
 * 화자 분리에 쓰는 인물 묶음 — 관리 화면의 "화자" 탭에서 고친다 (프로필용 인물 · 주변 인물과는 따로다).
 * 페어마다 본편 묶음 하나(id `main`)와 AU 마다 묶음 하나(id `au.<AU id>`)가 있다.
 * AU 로그를 분리할 때는 그 AU 의 묶음만 쓴다 — 본편 이름과 섞이지 않는다.
 */
export interface CastSpeaker {
  /** AI 에게 알려 줄 이름 */
  name: string;
  /** 다른 이름들 (쉼표로) */
  aliases: string;
  desc: string;
  /** 본문에 적힐 이름 — 인물 ID(`vance: 대사`). 비우면 name 그대로 적힌다 */
  as: string;
}
export const CAST_MAIN = "main";
export const castIdOfAu = (auId: string) => `au.${auId}`;

export const speakersOf = (e?: Entry): CastSpeaker[] =>
  (((e?.data.speakers as Partial<CastSpeaker>[] | undefined) ?? []) as Partial<CastSpeaker>[]).map((x) => ({ name: x.name ?? "", aliases: x.aliases ?? "", desc: x.desc ?? "", as: x.as ?? "" }));

/** 본편 묶음을 정하기 전에 쓰던 값 — 이 페어의 인물 + 주변 인물 */
export function castFromProfile(subjects: Subject[], people: Person[]): CastSpeaker[] {
  const seen = new Set<string>();
  return [
    ...subjects.map((x) => ({ name: x.name, aliases: [x.big, x.id].filter((a) => a && a !== x.name).join(", "), desc: x.role ?? "", as: x.id })),
    ...people.map((x) => ({
      name: x.name,
      aliases: "",
      desc: (x.rels ? Object.values(x.rels).map((r) => r?.relation).filter(Boolean).join(" · ") : x.relation) ?? "",
      as: "",
    })),
  ].filter((c) => c.name && !seen.has(c.as || c.name) && seen.add(c.as || c.name));
}

/** AU 인물 카드에서 — n 번째 카드는 이 페어의 n 번째 인물로 적힌다 */
export function castFromAu(au: AuMeta, subjects: Subject[]): CastSpeaker[] {
  return au.profiles
    .map((p, i) => ({ name: p.name, aliases: p.alt ?? "", desc: p.role ?? "", as: subjects[i]?.id ?? "" }))
    .filter((c) => c.name);
}

export const toSpeakerChars = (list: CastSpeaker[]): SpeakerChar[] =>
  list.filter((c) => c.name.trim()).map((c) => ({ label: c.as || c.name.trim(), name: c.name.trim(), aliases: c.aliases, desc: c.desc }));
