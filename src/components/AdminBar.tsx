import { useAuth } from "../lib/auth";
import type { PostKind } from "../lib/admin";
import { Link, useRouter } from "../lib/router";
import { useSite } from "../lib/site";
import { Icon, type IconName } from "./Icon";

const NEW_LABEL: Partial<Record<PostKind, string>> = { log: "새 로그", diary: "새 일기" };

/**
 * 로그인한 관리자에게만 보이는 화면 아래 띠. 지금 보는 화면에서 할 수 있는 일(새 글 · 이 글 편집)을 건다.
 * 방문자 화면에는 아무것도 더하지 않는다.
 */
export function AdminBar() {
  const { admin, logout } = useAuth();
  const { route } = useRouter();
  const { to, pair, shelved } = useSite();
  if (admin !== true || route.section === "admin" || route.section === "backup" || route.section === "login") return null;
  const kind = (["log", "diary"] as PostKind[]).find((k) => k === route.section);
  // 지금 보는 화면에서 고칠 수 있는 것 [라벨, 주소]
  const here: Record<string, [string, string][]> = {
    "": [["페어 설정", to("admin", "pairs", pair.id)]],
    profile: route.id ? [["이 인물 편집", to("admin", "subject", route.id)]] : [["인물", to("admin", "subject")], ["주변 인물", to("admin", "person")]],
    profile2: [["인물", to("admin", "subject")]],
    // 타임라인의 본문 읽기 화면(/timeline/<글 id>)에서는 그 글을 고친다
    timeline: route.id ? [["이 글 편집", to("admin", "story", route.id)]] : [["＋ 새 항목", to("admin", "chapter", "new")], ["타임라인 편집", to("admin", "chapter")]],
    gallery: [["갤러리 편집", to("admin", "gallery")]],
    links: [["이웃", to("admin", "neighbor")]],
    au: route.id ? [["이 AU 편집", to("admin", "au", route.id)]] : [["＋ 새 AU", to("admin", "au", "new")], ["AU 목록 편집", to("admin", "au")]],
  };
  const chapterItems: [string, string][] = [["＋ 새 타임라인 항목", to("admin", "chapter", "new")], ["타임라인 편집", to("admin", "chapter")]];
  // 모음집에 넣은 페어의 홈 한 장 — 어느 주소로 들어와도 그 한 장이라 타임라인 항목도 여기서 건다
  const shelfHome = shelved && !(route.id && (route.section === "log" || route.section === "timeline"));
  const items = shelfHome ? [...here[""], ...chapterItems] : (here[route.section] ?? []);
  // 아이콘만 보이는 둥근 띠 — 이름은 올리면 뜨고(title · 풍선), 화면 읽기에는 aria-label 로 읽힌다
  const item = (label: string, href: string, icon: IconName) => (
    <Link key={href} to={href} aria-label={label} data-tip={label}>
      <Icon name={icon} />
    </Link>
  );
  return (
    <nav className="adm-bar" aria-label="관리">
      {kind ? item(NEW_LABEL[kind] ?? "", to("admin", kind, "new"), "plus") : null}
      {kind && kind !== "diary" && route.id ? item("이 글 편집", to("admin", kind, route.id), "pencil") : null}
      {items.map(([label, href]) => item(label.replace(/^＋\s*/, ""), href, label.startsWith("＋") ? "plus" : "pencil"))}
      {item("로그 백업", to("backup"), "archive")}
      {item("관리", to("admin"), "settings")}
      <button type="button" aria-label="로그아웃" data-tip="로그아웃" onClick={() => logout().then(() => window.location.reload())}>
        <Icon name="logout" />
      </button>
    </nav>
  );
}
