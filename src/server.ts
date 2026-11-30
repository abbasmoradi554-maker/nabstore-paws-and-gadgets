import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { getArvanProductImage } from "./lib/arvan-storage.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

async function serveArvanProductImage(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const prefix = "/api/storage/";
  if (!url.pathname.startsWith(prefix)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  let key = "";
  try {
    key = decodeURIComponent(url.pathname.slice(prefix.length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!/^products\/[a-f0-9-]+\.(jpg|png|webp|avif)$/.test(key)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const upstream = await getArvanProductImage(key, request.method);
    if (!upstream.ok) {
      return new Response("Image unavailable", {
        status: upstream.status === 404 ? 404 : 502,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes((contentType.split(";")[0] ?? "").trim().toLowerCase())) {
      return new Response("Unsupported image type", { status: 415 });
    }
    const headers = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    });
    return new Response(request.method === "HEAD" ? null : upstream.body, { status: 200, headers });
  } catch (error) {
    console.error("Arvan product image proxy failed", error);
    return new Response("Image service unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const storageResponse = await serveArvanProductImage(request);
      if (storageResponse) return storageResponse;
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);

      // SSR HTML contains the current route manifest and hashed asset references.
      // Never let an edge/browser cache keep an older app shell after a Preview deploy:
      // stale HTML paired with a newer route bundle can surface client-side 404s.
      const contentType = normalized.headers.get("content-type") ?? "";
      if (contentType.includes("text/html")) {
        const headers = new Headers(normalized.headers);
        headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
        headers.set("CDN-Cache-Control", "no-store");
        headers.set("Cloudflare-CDN-Cache-Control", "no-store");
        return new Response(normalized.body, {
          status: normalized.status,
          statusText: normalized.statusText,
          headers,
        });
      }

      return normalized;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
