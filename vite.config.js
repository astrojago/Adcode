import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2020",
    cssMinify: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/codemirror/") ||
            id.includes("node_modules/@codemirror/view/") ||
            id.includes("node_modules/@codemirror/state/") ||
            id.includes("node_modules/@codemirror/language/") ||
            id.includes("node_modules/@codemirror/commands/") ||
            id.includes("node_modules/@codemirror/search/") ||
            id.includes("node_modules/@codemirror/autocomplete/") ||
            id.includes("node_modules/@codemirror/lint/") ||
            id.includes("node_modules/@codemirror/theme-one-dark/")
          ) {
            return "cm-core";
          }
        },
      },
    },
  },
});
