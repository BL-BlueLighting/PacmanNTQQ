import fs from "node:fs";
import path from "node:path";
import type { Session } from "electron";
import type { RuntimeConfig } from "../shared/types.js";
import { isPathInside } from "../core/util.js";

const registeredSessions = new WeakSet<object>();

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function errorResponse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function safeRealRoot(root: string): string {
  try {
    return fs.realpathSync(root);
  } catch {
    return path.resolve(root);
  }
}

function resolveServedFile(root: string, relativePath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relativePath);
  } catch {
    return null;
  }
  decoded = decoded.replace(/^\/+/, "");
  if (!decoded || decoded.includes("\0")) return null;
  const candidate = path.resolve(root, decoded);
  if (!isPathInside(root, candidate)) return null;
  let stat: fs.Stats;
  try {
    stat = fs.statSync(candidate);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;
  try {
    const realRoot = safeRealRoot(root);
    const realFile = fs.realpathSync(candidate);
    if (!isPathInside(realRoot, realFile)) return null;
    return realFile;
  } catch {
    return null;
  }
}

function resolvePluginFile(runtime: RuntimeConfig, pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(segments[0]!);
  } catch {
    return null;
  }
  const plugin = runtime.plugins.find((item) => item.slug === slug);
  if (!plugin) return null;
  const relative = segments.slice(1).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }).join("/");
  return resolveServedFile(plugin.path, relative);
}

function serveFile(file: string, method: string): Response {
  let content: Buffer;
  try {
    content = fs.readFileSync(file);
  } catch {
    return notFound();
  }
  const extension = path.extname(file).toLowerCase();
  const headers: Record<string, string> = {
    "content-type": MIME_TYPES[extension] ?? "application/octet-stream",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "access-control-allow-origin": "*",
  };
  if (method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(new Uint8Array(content), { status: 200, headers });
}

export function installProtocolForSession(session: Session, runtime: RuntimeConfig): void {
  if (registeredSessions.has(session)) return;
  registeredSessions.add(session);
  const scheme = runtime.scheme;
  if (session.protocol.isProtocolRegistered(scheme)) return;

  session.protocol.handle(scheme, async (request) => {
    try {
      const url = new URL(request.url);
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "Method not allowed");
      }
      if (url.hostname === "loader") {
        const file = resolveServedFile(runtime.loaderRoot, url.pathname);
        return file ? serveFile(file, request.method) : notFound();
      }
      if (url.hostname === "plugin") {
        const file = resolvePluginFile(runtime, url.pathname);
        return file ? serveFile(file, request.method) : notFound();
      }
      return notFound();
    } catch (error) {
      return errorResponse(500, error instanceof Error ? error.message : "Protocol error");
    }
  });
}

export function loaderRendererUrl(runtime: RuntimeConfig): string {
  return `${runtime.scheme}://loader/renderer.mjs`;
}

export function pluginAssetUrl(runtime: RuntimeConfig, slug: string, relative: string): string {
  const normalized = relative.replace(/^\.\//, "").replace(/^\/+/, "");
  const encoded = normalized
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${runtime.scheme}://plugin/${encodeURIComponent(slug)}/${encoded}`;
}
