import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";

function serveHomepage(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((request, _response, next) => {
    if (request.url?.split("?")[0] === "/") request.url = "/cyberquest/home.html";
    next();
  });
}

export default defineConfig({
  plugins: [react(), {
    name: "cyberquest-homepage",
    configureServer: serveHomepage,
    configurePreviewServer: serveHomepage,
  }],
  server: {
    // Для локальной разработки фронта: API портала из docker-compose
    proxy: { "/api": "http://localhost:8080" },
  },
});
