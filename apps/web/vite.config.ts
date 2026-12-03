import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Em desenvolvimento a API roda à parte; o proxy mantém tudo na MESMA origem (cookies SameSite, sem CORS)
    proxy: { "/api": { target: "http://localhost:3001", changeOrigin: false } },
  },
  build: { sourcemap: false },
});
