/** 관리 화면에서 쓰는 선 아이콘 (24 격자, 선 굵기 1.8) */
const PATHS = {
  back: "M19 12H5M11 6l-6 6 6 6",
  plus: "M12 5v14M5 12h14",
  pencil: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4",
  logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  chevron: "M9 6l6 6-6 6",
  quote: "M5 17V11a4 4 0 0 1 4-4M13 17V11a4 4 0 0 1 4-4M5 13h4v4H5zM13 13h4v4h-4z",
  note: "M5 5h9v14H5zM17 8h2M17 12h2M8 9h3M8 13h3",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.5h0",
  speakers: "M4 6h10v7H9l-3 3v-3H4zM16 10h4v7h-2v3l-3-3h-3",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0",
  users: "M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.5A6 6 0 0 1 21 20",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  music: "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
  layers: "M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4",
  file: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  book: "M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4zM5 17a3 3 0 0 1 3-3h10",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  archive: "M4 5h16v4H4zM5 9v10h14V9M10 13h4",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  message: "M4 5h16v11H9l-5 4z",
  comment: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
