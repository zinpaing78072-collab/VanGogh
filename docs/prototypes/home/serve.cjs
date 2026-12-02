#!/usr/bin/env node
/* Zero-dependency static server for the Home prototypes.
 *
 * The pages link the real `frontend/` stylesheets, so the server is rooted at
 * the repo, not this folder. Opening http://127.0.0.1:8646/ redirects to the
 * gallery.
 *
 *   node serve.cjs            → http://127.0.0.1:8646
 *   PORT=9000 node serve.cjs
 *
 * `file://` works as well; this exists so relative paths and keyboard tests
 * behave like the app.
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const HOME = "/docs/prototypes/home";
const PORT = Number(process.env.PORT) || 8646;
const HOST = "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://" + HOST + ":" + PORT);
  let pathname = decodeURIComponent(url.pathname);

  if (pathname === "/") {
    res.writeHead(302, { Location: HOME + "/index.html" });
    res.end();
    return;
  }

  const file = path.resolve(ROOT, "." + pathname);
  if (!file.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }

  fs.readFile(file, (error, data) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found: " + pathname);
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log("Home prototypes → http://" + HOST + ":" + PORT + HOME + "/index.html");
});
