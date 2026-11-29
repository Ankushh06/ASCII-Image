/**
 * Zero-dependency Node.js localhost server for ASCII Cascade animations.
 * Serves the static web app from ./public and mounts the shared ./api handlers.
 */

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const { createArtHandler } = require("./api/art");
const fetchImageHandler = require("./api/fetch-image");

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const ART_PATH = path.join(ROOT_DIR, "art.txt");
const DEFAULT_PORT = Number.parseInt(process.env.PORT || "3000", 10);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};

/**
 * Resolve a URL pathname safely inside PUBLIC_DIR, preventing directory traversal.
 */
function resolvePublicPath(requestPath, publicDir = PUBLIC_DIR) {
  const cleanPath = requestPath === "/" ? "/index.html" : requestPath;
  const decoded = decodeURIComponent(cleanPath.split("?")[0]);
  const target = path.resolve(publicDir, `.${decoded}`);
  const rootWithSep = publicDir.endsWith(path.sep) ? publicDir : publicDir + path.sep;
  if (target !== publicDir && !target.startsWith(rootWithSep)) {
    return null;
  }
  return target;
}

function sendText(res, statusCode, body, contentType = "text/plain; charset=utf-8") {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/**
 * Create the HTTP server instance serving the UI, /api/art, and /api/fetch-image.
 */
function createAppServer(options = {}) {
  const publicDir = options.publicDir || PUBLIC_DIR;
  const artHandler = createArtHandler(options.artPath || ART_PATH);

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");

    if (reqUrl.pathname === "/api/art") {
      artHandler(req, res);
      return;
    }

    if (reqUrl.pathname === "/api/fetch-image") {
      await fetchImageHandler(req, res);
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendText(res, 405, "Method Not Allowed");
      return;
    }

    let filePath;
    try {
      filePath = resolvePublicPath(reqUrl.pathname, publicDir);
    } catch {
      sendText(res, 400, "Bad Request");
      return;
    }

    if (!filePath) {
      sendText(res, 403, "Forbidden");
      return;
    }

    fs.stat(filePath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        sendText(res, 404, "Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || "application/octet-stream";
      fs.readFile(filePath, (readErr, buf) => {
        if (readErr) {
          sendText(res, 500, "Internal Server Error");
          return;
        }
        res.writeHead(200, {
          "Content-Type": mime,
          "Cache-Control": "no-store",
        });
        if (req.method === "HEAD") {
          res.end();
        } else {
          res.end(buf);
        }
      });
    });
  });
}

function startServer(port = DEFAULT_PORT, maxRetries = 10) {
  const server = createAppServer();

  function tryListen(candidatePort, retriesLeft) {
    const onError = (err) => {
      if (err.code === "EADDRINUSE" && !process.env.PORT && retriesLeft > 0) {
        server.removeListener("listening", onListening);
        tryListen(candidatePort + 1, retriesLeft - 1);
        return;
      }
      console.error(`Failed to start server: ${err.message}`);
      process.exitCode = 1;
    };

    const onListening = () => {
      server.removeListener("error", onError);
      const addr = server.address();
      const activePort = typeof addr === "object" && addr ? addr.port : candidatePort;
      console.log(`ASCII Cascade running at http://localhost:${activePort}`);
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(candidatePort, "127.0.0.1");
  }

  tryListen(port, maxRetries);
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createAppServer,
  resolvePublicPath,
  startServer,
  validatePublicHttpUrl: fetchImageHandler.validatePublicHttpUrl,
};
