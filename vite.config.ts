import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 커스텀 도메인(vance.zip) 루트에서 서빙되므로 base 는 "/" 가 기본.
const base = process.env.VITE_BASE ?? "/";

// VZ_API=https://vance.zip 로 띄우면 로컬 화면이 실제 API 를 읽는다 (보기만 — 로그인 쿠키는 https 전용이라 붙지 않는다)
const api = { target: process.env.VZ_API ?? "http://127.0.0.1:8788", changeOrigin: true };

export default defineConfig({
  base,
  plugins: [react()],
  // 로컬에서는 /api 를 wrangler dev(npm run api)로 넘긴다 — 배포에서는 Cloudflare 가 vance.zip/api/* 를 Worker 로 보낸다
  server: { proxy: { "/api": api } },
  preview: { proxy: { "/api": api } },
});
