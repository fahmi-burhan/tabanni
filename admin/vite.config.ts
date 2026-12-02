import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

// Panel admin: dibangun ke dist/admin dan dilayani Express di /admin.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/admin/",
  plugins: [vue(), tailwindcss()],
  build: {
    outDir: fileURLToPath(new URL("../dist/admin", import.meta.url)),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // Saat pengembangan, API dan gambar diteruskan ke server Express (npm start).
    proxy: {
      "/admin/api": "http://127.0.0.1:3420",
      "/admin/images": "http://127.0.0.1:3420",
    },
  },
});
