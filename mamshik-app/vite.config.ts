import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { handleApi } from "./server/handler.mjs";

function apiPlugin(): Plugin {
  return {
    name: "haejulge-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) {
          next();
          return;
        }
        try {
          const host = req.headers.host || "127.0.0.1";
          const url = new URL(req.url, `http://${host}`);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(", "));
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = Buffer.concat(chunks);
          const request = new Request(url, {
            method: req.method,
            headers,
            body:
              req.method === "GET" || req.method === "HEAD" ? undefined : body,
          });
          const response = await handleApi(request);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "서버 오류" }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), apiPlugin()],
  define: {
    "process.env.TESS_ENV": JSON.stringify("production"),
  },
});
