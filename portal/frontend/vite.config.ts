import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // Для локальной разработки фронта: API портала из docker-compose
    proxy: { "/api": "http://localhost:8080" },
  },
});
