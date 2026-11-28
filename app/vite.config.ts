import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The app is static files only. "./" makes it work from GitHub Pages or an offline copy.
export default defineConfig({
  root: "app",
  base: "./",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
