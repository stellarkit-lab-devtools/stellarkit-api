"use strict";
/**
 * Minimal server-side proxy for the browser demo.
 *
 * - Forwards only GET requests; every other method gets 405.
 * - Forwards only paths that start with an allow-listed prefix.
 * - Never forwards cookies in either direction.
 * - Adds X-API-Key from its own environment, so the key never reaches the browser.
 *
 * Env:
 *   STELLARKIT_URL      upstream StellarKit API (default http://localhost:3000)
 *   STELLARKIT_API_KEY  key added to every upstream request (optional)
 *   PROXY_PORT          port to listen on (default 8787)
 */
const http = require("http");
const https = require("https");

const DEFAULT_ALLOWED_PREFIXES = ["/account/", "/stream/payments/"];

// Request headers passed upstream. Everything else (cookie, authorization,
// any client-supplied x-api-key, …) is dropped.
const FORWARD_REQUEST_HEADERS = ["accept", "accept-language", "cache-control", "last-event-id", "if-none-match"];

// Response headers never sent back to the browser.
const BLOCKED_RESPONSE_HEADERS = new Set(["set-cookie", "set-cookie2", "connection", "keep-alive", "transfer-encoding"]);

function isAllowedPath(rawUrl, prefixes) {
  if (typeof rawUrl !== "string" || !rawUrl.startsWith("/")) return false;
  const pathname = rawUrl.split("?")[0];
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  // Refuse traversal and backslashes, encoded or not.
  if (decoded.includes("..") || decoded.includes("\\") || decoded.includes("//")) return false;
  return prefixes.some((prefix) => pathname.startsWith(prefix));
}

function createProxy(options = {}) {
  const upstream = new URL(options.upstream || process.env.STELLARKIT_URL || "http://localhost:3000");
  const apiKey = options.apiKey !== undefined ? options.apiKey : process.env.STELLARKIT_API_KEY;
  const prefixes = options.allowedPrefixes || DEFAULT_ALLOWED_PREFIXES;
  const transport = upstream.protocol === "https:" ? https : http;
  const basePath = upstream.pathname.replace(/\/$/, "");

  return http.createServer((req, res) => {
    const reject = (status, message) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: { type: "ProxyRejected", message } }));
    };

    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return reject(405, "Only GET requests are forwarded.");
    }
    if (!isAllowedPath(req.url, prefixes)) {
      return reject(403, "Path is not on the proxy allow-list.");
    }

    const headers = {};
    for (const name of FORWARD_REQUEST_HEADERS) {
      if (req.headers[name] !== undefined) headers[name] = req.headers[name];
    }
    if (apiKey) headers["x-api-key"] = apiKey;

    const upstreamReq = transport.request(
      {
        protocol: upstream.protocol,
        hostname: upstream.hostname,
        port: upstream.port || undefined,
        method: "GET",
        path: basePath + req.url,
        headers,
      },
      (upstreamRes) => {
        const outHeaders = {};
        for (const [name, value] of Object.entries(upstreamRes.headers)) {
          if (!BLOCKED_RESPONSE_HEADERS.has(name.toLowerCase())) outHeaders[name] = value;
        }
        res.writeHead(upstreamRes.statusCode || 502, outHeaders);
        if (typeof res.flushHeaders === "function") res.flushHeaders();
        upstreamRes.pipe(res); // streams SSE through unchanged
      }
    );

    upstreamReq.on("error", () => {
      if (!res.headersSent) reject(502, "Upstream StellarKit API is unreachable.");
      else res.end();
    });
    req.on("close", () => upstreamReq.destroy());
    upstreamReq.end();
  });
}

module.exports = { createProxy, isAllowedPath, DEFAULT_ALLOWED_PREFIXES };

if (require.main === module) {
  const port = Number(process.env.PROXY_PORT) || 8787;
  createProxy().listen(port, () => {
    console.log(`[proxy] listening on http://localhost:${port} -> ${process.env.STELLARKIT_URL || "http://localhost:3000"}`);
    if (!process.env.STELLARKIT_API_KEY) console.log("[proxy] STELLARKIT_API_KEY not set; forwarding without a key");
  });
}
