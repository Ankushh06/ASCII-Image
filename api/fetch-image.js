const dns = require("node:dns");
const net = require("node:net");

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

async function handler(req, res) {
  if (req.method !== "GET") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  const reqUrl = new URL(req.url || "/", "http://localhost");
  const targetUrl =
    (req.query && typeof req.query.url === "string" ? req.query.url : null) ||
    reqUrl.searchParams.get("url") ||
    "";

  try {
    const { buf, contentType } = await fetchExternalImage(targetUrl);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    });
    res.end(buf);
  } catch (err) {
    res.writeHead(err.statusCode || 502, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ error: err.message }));
  }
}

handler.validatePublicHttpUrl = validatePublicHttpUrl;
handler.fetchExternalImage = fetchExternalImage;

module.exports = handler;
