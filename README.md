# vance.zip — LIMBIC SYSTEM

OC × 캐논 페어 아카이브. 2026-11 에 `LIMBIC SYSTEM — TRPG 아카이브` 시안대로 전면 재구성했다.
Vite + React, GitHub Pages(커스텀 도메인 vance.zip). 내용은 Cloudflare Worker API(`vance.zip/api`, D1 + R2)에 있고, 사이트에서 로그인해 고친다 → [docs/ADMIN-PLAN.md](docs/ADMIN-PLAN.md).
2026-12-28 까지는 노션에서 관리했다(그때의 동기화 스크립트 · `public/data` 는 git 기록에 있다).

## 구조

```
src/
  App.tsx     라우팅 (/, /profile, /timeline, /story, /log, /au, /diary, /links, /admin, /backup — 다른 페어는 /<pairId>/...)
  pages/      화면 · components/ 공용 조각 · lib/ 데이터·라우터·테마 · styles/ 토큰과 레이아웃
worker/       API (Cloudflare Worker): src/index.js · migrations/ · scripts/(옮길 때 쓴 도구)
workers/guestbook-proxy.js   방명록 쓰기 프록시
```

## 실행

```bash
npm install
npm run api          # 로컬 API (wrangler dev, 처음엔 npm run api:migrate)
npm run dev          # vite — /api 는 로컬 API 로. 실제 내용을 보려면 VZ_API=https://vance.zip npm run dev
npm run build        # tsc → vite build (dist/)
cd worker && npx wrangler deploy   # API 배포. 사이트는 main 에 푸시하면 배포된다
```

## 테마

라이트/다크는 OS 설정을 따르고, 헤더 오른쪽 끝의 작은 `dark`/`light` 글자로 바꿀 수 있다(브라우저에 저장).
`?theme=dark` 쿼리로도 강제된다. 페어마다 강조색(라이트/다크)이 따로 있다.

## 이전 사이트

2026-11-05 이전의 3D 책상 버전은 git 기록에 있다(`a86de81` ~ `bc4db8f`).
