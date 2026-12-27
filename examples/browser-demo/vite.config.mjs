import { defineConfig } from "vite";

const proxyPort = Number(process.env.PROXY_PORT) || 8787;

// The browser only ever talks to /api/*. Vite forwards that to proxy.js,
// which holds the API key. Nothing here reads STELLARKIT_API_KEY.
export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://localhost:${proxyPort}`,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
});
