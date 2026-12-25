import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// where the gateway or the mock server of `bun run dev` answers
const gateway = process.env.GATEWAY || "http://127.0.0.1:8399";

export default defineConfig(({ command }) => ({
  // relative, so the page also works below a path a proxy adds. The gateway
  // writes the depth of a deep link into index.html
  base: command === "serve" ? "/admin/" : "./",
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "font-licenses",
      apply: "build",
      generateBundle() {
        const source = readFileSync(path.resolve(import.meta.dirname, "src/fonts/LICENSES.txt"));
        this.emitFile({ type: "asset", fileName: "assets/font-licenses-2.txt", source });
      },
    },
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: {
    outDir: "../internal/adminpage/web2",
    emptyOutDir: true,
    target: "es2023",
    // a data: url is refused by the content policy of the page
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    reportCompressedSize: false,
  },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT) || 5183,
    strictPort: true,
    proxy: { "/admin/api": { target: gateway, changeOrigin: false } },
  },
}));
