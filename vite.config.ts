import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Bind to 0.0.0.0 so the preview proxy can reach the app. The API server also
// listens on 0.0.0.0 (HOST env, see server/index.ts) so the Vite proxy can
// reach it; and keep host/origin checks off so the preview host is accepted.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: true,
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET || "http://127.0.0.1:4177",
        changeOrigin: true,
      },
    },
  },
});
