import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b, c] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0 ||
      a >= 224
    );
  }
  if (net.isIPv6(address)) {
    const normalized = address.toLowerCase();
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80:")
    );
  }
  return false;
}

async function validateUrl(url) {
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only HTTP and HTTPS addresses are allowed.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing credentials are not allowed.");
  }
  if (!url.hostname) {
    throw new Error("Invalid address.");
  }

  const addresses = await dns.lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("This address is not available.");
  }
}

function proxyUrl(rawUrl) {
  if (!rawUrl) return null;
  try {
    return rawUrl.startsWith("http://") || rawUrl.startsWith("https://")
      ? rawUrl
      : new URL(rawUrl, "https://duckduckgo.com").href;
  } catch {
    return null;
  }
}

function rewriteHtml(html, baseUrl) {
  const rewriteAttribute = (tag, attribute) => {
    const pattern = new RegExp(`(${attribute}\\s*=\\s*)(["'])(.*?)\\2`, "gi");
    return tag.replace(pattern, (match, prefix, quote, value) => {
      if (!value || value.startsWith("data:") || value.startsWith("javascript:") || value.startsWith("mailto:")) {
        return match;
      }
      try {
        const absolute = new URL(value, baseUrl.href).href;
        return `${prefix}${quote}/proxy?url=${encodeURIComponent(absolute)}${quote}`;
      } catch {
        return match;
      }
    });
  };

  html = html.replace(/<(a|link|img|script|iframe|video|audio|source)\b[^>]*>/gi, (tag, element) => {
    let rewritten = rewriteAttribute(tag, "href");
    rewritten = rewriteAttribute(rewritten, "src");
    rewritten = rewriteAttribute(rewritten, "poster");
    if (element.toLowerCase() === "form") return rewritten;
    return rewritten;
  });

  html = html.replace(/<base\b[^>]*>/gi, "");
  html = html.replace(/<meta[^>]+http-equiv=["']content-security-policy["'][^>]*>/gi, "");
  html = html.replace(/<head\b[^>]*>/i, (tag) => `${tag}<meta name="referrer" content="no-referrer">`);
  html = html.replace(/<form\b([^>]*)>/gi, (tag, attrs) => {
    const actionMatch = attrs.match(/action\s*=\s*["']([^"']*)["']/i);
    if (!actionMatch) return tag;
    try {
      const action = new URL(actionMatch[1] || baseUrl.href, baseUrl.href).href;
      return `<form${attrs.replace(/action\s*=\s*["'][^"']*["']/i, `action="/proxy"`)}><input type="hidden" name="url" value="${escapeHtml(action)}">`;
    } catch {
      return tag;
    }
  });
  return html;
}

function rewriteCss(css, baseUrl) {
  return css.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (match, quote, value) => {
    if (!value || value.startsWith("data:") || value.startsWith("#")) return match;
    try {
      const absolute = new URL(value, baseUrl.href).href;
      return `url(${quote}/proxy?url=${encodeURIComponent(absolute)}${quote})`;
    } catch {
      return match;
    }
  });
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

async function fetchWithRedirects(url, requestHeaders, redirects = 5) {
  for (let index = 0; index <= redirects; index += 1) {
    await validateUrl(url);
    const response = await fetch(url, {
      redirect: "manual",
      headers: {
        "user-agent": requestHeaders["user-agent"] || "Mozilla/5.0",
        "accept-language": requestHeaders["accept-language"] || "en-US,en;q=0.9",
        accept: requestHeaders.accept || "*/*"
      }
    });

    if (response.status >= 300 && response.status < 400 && response.headers.has("location")) {
      url = new URL(response.headers.get("location"), url);
      continue;
    }
    return { response, url };
  }
  throw new Error("Too many redirects.");
}

async function serveProxy(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  let target = requestUrl.searchParams.get("url");

  if (req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const params = new URLSearchParams(body);
    target = params.get("url") || target;
    params.delete("url");
    if (target && [...params.keys()].length) {
      const targetUrl = new URL(target);
      for (const [key, value] of params) targetUrl.searchParams.append(key, value);
      target = targetUrl.href;
    }
  }

  if (!target) {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("No target address provided.");
    return;
  }

  try {
    let url;
    try {
      url = new URL(target);
    } catch {
      url = new URL(`https://duckduckgo.com/html/?q=${encodeURIComponent(target)}`);
    }

    const { response, url: finalUrl } = await fetchWithRedirects(url, req.headers);
    const contentType = response.headers.get("content-type") || "application/octet-stream";

    if (contentType.includes("text/html")) {
      const html = await response.text();
      res.writeHead(response.status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-frame-options": "ALLOWALL"
      });
      res.end(rewriteHtml(html, finalUrl));
      return;
    }
    if (contentType.includes("text/css")) {
      const css = await response.text();
      res.writeHead(response.status, {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "public, max-age=3600"
      });
      res.end(rewriteCss(css, finalUrl));
      return;
    }

    const arrayBuffer = await response.arrayBuffer();
    res.writeHead(response.status, {
      "content-type": contentType,
      "cache-control": "public, max-age=3600"
    });
    res.end(Buffer.from(arrayBuffer));
  } catch (error) {
    res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset="utf-8"><title>Unable to open page</title><style>body{font-family:system-ui;background:#09090b;color:#fafafa;padding:48px}a{color:#a78bfa}</style><h1>Unable to open this page</h1><p>${escapeHtml(error.message || "The remote server could not be reached.")}</p><p><a href="/">Return home</a></p>`);
  }
}

async function serveStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  if (requestUrl.pathname === "/") {
    res.writeHead(200, { "content-type": MIME_TYPES[".html"] });
    res.end(await readFile(path.join(PUBLIC_DIR, "index.html")));
    return;
  }

  const relativePath = path.normalize(decodeURIComponent(requestUrl.pathname)).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.join(PUBLIC_DIR, relativePath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const data = await readFile(filePath);
    res.writeHead(200, { "content-type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  if (requestUrl.pathname === "/proxy") {
    await serveProxy(req, res);
  } else {
    await serveStatic(req, res);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Aurora Proxy listening on http://localhost:${PORT}`);
});
