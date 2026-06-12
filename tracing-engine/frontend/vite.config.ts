import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api/* is proxied to the Trace Collector.
// In docker-compose, VITE_PROXY_TARGET=http://collector:8003.
const target = process.env.VITE_PROXY_TARGET || "http://localhost:8003";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    proxy: {
      "/api": {
        target,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
