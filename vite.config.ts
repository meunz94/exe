import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 커스텀 도메인(vance.zip) 루트에서 서빙되므로 base 는 "/" 가 기본.
const base = process.env.VITE_BASE ?? "/";

export default defineConfig({
  base,
  plugins: [react()],
  // 로컬에서는 /api 를 wrangler dev(npm run api)로 넘긴다 — 배포에서는 Cloudflare 가 vance.zip/api/* 를 Worker 로 보낸다
  server: { proxy: { "/api": "http://127.0.0.1:8788" } },
  preview: { proxy: { "/api": "http://127.0.0.1:8788" } },
});
