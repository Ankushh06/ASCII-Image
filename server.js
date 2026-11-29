/**
 * Zero-dependency Node.js localhost server for ASCII Cascade animations.
 * Serves the static web app from ./public and reads ./art.txt live via /api/art.
 */

const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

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

const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024;

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")) return true;
    if (lower.startsWith("::ffff:")) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function validatePublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error("Invalid URL"), { statusCode: 400 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw Object.assign(new Error("Only http:// or https:// image URLs are allowed"), {
      statusCode: 400,
    });
  }
  const host = parsed.hostname;
  if (!host || host === "localhost" || host.endsWith(".local")) {
    throw Object.assign(new Error("Local/private URLs are not allowed"), { statusCode: 403 });
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw Object.assign(new Error("Private IP URLs are not allowed"), { statusCode: 403 });
    }
    return parsed;
  }
  const records = await dns.promises.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw Object.assign(new Error("Host resolves to a restricted address"), { statusCode: 403 });
  }
  return parsed;
}

async function fetchExternalImage(rawUrl, hopsLeft = 3) {
  const validUrl = await validatePublicHttpUrl(rawUrl);
  const res = await fetch(validUrl.toString(), {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": "ASCIICascade/1.0" },
  });

  if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
    if (hopsLeft <= 0) {
      throw Object.assign(new Error("Too many redirects"), { statusCode: 502 });
    }
    const nextUrl = new URL(res.headers.get("location"), validUrl).toString();
    return fetchExternalImage(nextUrl, hopsLeft - 1);
  }

  if (!res.ok) {
    throw Object.assign(new Error(`Upstream returned HTTP ${res.status}`), { statusCode: 502 });
  }

  const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!contentType.startsWith("image/")) {
    throw Object.assign(new Error("URL did not return an image"), { statusCode: 415 });
  }

  const lenHeader = Number.parseInt(res.headers.get("content-length") || "0", 10);
  if (lenHeader > MAX_REMOTE_IMAGE_BYTES) {
    throw Object.assign(new Error("Remote image exceeds 8 MB limit"), { statusCode: 413 });
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_REMOTE_IMAGE_BYTES) {
    throw Object.assign(new Error("Remote image exceeds 8 MB limit"), { statusCode: 413 });
  }
  return { buf, contentType };
}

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

const MAX_ART_BYTES = 2 * 1024 * 1024;

function sendText(res, statusCode, body, contentType = "text/plain; charset=utf-8") {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendJson(res, statusCode, data) {
  sendText(res, statusCode, JSON.stringify(data), MIME_TYPES[".json"]);
}

function readRequestJson(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => reject(err));
  });
}

/**
 * Create the HTTP server instance serving the UI and /api/art.
 */
function createAppServer(options = {}) {
  const publicDir = options.publicDir || PUBLIC_DIR;
  const artPath = options.artPath || ART_PATH;

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");

    if (reqUrl.pathname === "/api/art") {
      if (req.method === "POST") {
        try {
          const payload = await readRequestJson(req, MAX_ART_BYTES);
          if (!payload || typeof payload.art !== "string" || !payload.art.trim()) {
            sendJson(res, 400, { error: "Missing non-empty 'art' string" });
            return;
          }
          await fs.promises.writeFile(artPath, payload.art, "utf8");
          sendJson(res, 200, { ok: true, filename: path.basename(artPath) });
        } catch (err) {
          sendJson(res, err.statusCode || 500, { error: err.message });
        }
        return;
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        sendText(res, 405, "Method Not Allowed");
        return;
      }

      fs.readFile(artPath, "utf8", (err, data) => {
        if (err) {
          sendJson(res, 404, { error: "art.txt not found" });
          return;
        }
        sendJson(res, 200, { art: data, filename: path.basename(artPath) });
      });
      return;
    }

    if (reqUrl.pathname === "/api/fetch-image") {
      if (req.method !== "GET") {
        sendText(res, 405, "Method Not Allowed");
        return;
      }
      const targetUrl = reqUrl.searchParams.get("url") || "";
      try {
        const { buf, contentType } = await fetchExternalImage(targetUrl);
        res.writeHead(200, {
          "Content-Type": contentType,
          "Cache-Control": "no-store",
        });
        res.end(buf);
      } catch (err) {
        sendJson(res, err.statusCode || 502, { error: err.message });
      }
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
  validatePublicHttpUrl,
};
