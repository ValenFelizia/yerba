import { defineConfig } from "vite";

// Relative base so the built panel loads from whatever folder or scheme the
// Tauri host serves tray/panel/dist from. No network is needed at runtime.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    // One bundle and no dynamic imports, so Vite's modulepreload polyfill is
    // dead weight; leaving it out keeps the built JS free of fetch() calls.
    modulePreload: { polyfill: false },
  },
});
