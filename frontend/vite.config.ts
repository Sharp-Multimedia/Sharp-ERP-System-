/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { seoPages } from "./vite-seo";

const backend = process.env.VITE_BACKEND_URL ?? "http://127.0.0.1:8000";
// Phones only allow camera access on HTTPS, so `npm run dev:https` serves a self-signed cert on the LAN.
const https = process.argv.includes("--https");

export default defineConfig({
  plugins: [react(), tailwindcss(), seoPages(), ...(https ? [basicSsl()] : [])],
  resolve: { alias: { "@": "/src" } },
  build: {
    rollupOptions: {
      output: {
        // Stable vendor chunks cache well across app releases (and for the offline shell).
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          data: ["@tanstack/react-query"],
          forms: ["react-hook-form", "@hookform/resolvers", "zod"],
          i18n: ["i18next", "react-i18next"],
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    // Dev only: lets a Cloudflare quick tunnel reach the local app (Meta needs public legal pages + webhook while testing).
    allowedHosts: [".trycloudflare.com"],
    // Same-origin proxy so session + CSRF cookies work without CORS.
    // xfwd sends X-Forwarded-Proto so Django sees the HTTPS origin and CSRF checks pass.
    proxy: { "/api": { target: backend, changeOrigin: false, xfwd: true } },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
});
