import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

type D1Statement = {
  bind(...values: unknown[]): { run(): Promise<unknown> };
};

type D1Binding = {
  prepare(query: string): D1Statement;
};

type BackupEnvironment = {
  ORDERS_BACKUP_DB?: D1Binding;
  BACKUP_WEBHOOK_SECRET?: string;
  BACKUP_ENCRYPTION_KEY?: string;
};

type ScheduledController = {
  cron: string;
  scheduledTime: number;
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

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function encryptOrderPayload(payload: unknown, encodedKey: string): Promise<string> {
  const rawKey = decodeBase64(encodedKey);
  if (rawKey.byteLength !== 32) throw new Error("backup_encryption_key_invalid");
  const keyData = new Uint8Array(rawKey).buffer;
  const key = await crypto.subtle.importKey("raw", keyData, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return JSON.stringify({
    version: 1,
    algorithm: "AES-256-GCM",
    iv: encodeBase64(iv),
    ciphertext: encodeBase64(new Uint8Array(ciphertext)),
  });
}

async function callBackupFunction(secret: string, body: Record<string, unknown>) {
  const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"];
  const publishableKey = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!supabaseUrl || !publishableKey) throw new Error("backup_supabase_configuration_missing");

  const response = await fetch(
    `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/backup-sync`,
    {
      method: "POST",
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const result = await response.json().catch(() => null) as { error?: string; orders?: Array<Record<string, unknown>> } | null;
  if (!response.ok || !result) {
    throw new Error(result?.error ?? `backup_sync_http_${response.status}`);
  }
  return result;
}

async function runOrderBackup(env: BackupEnvironment) {
  const db = env.ORDERS_BACKUP_DB;
  const webhookSecret = env.BACKUP_WEBHOOK_SECRET;
  const encryptionKey = env.BACKUP_ENCRYPTION_KEY;
  if (!db || !webhookSecret || !encryptionKey) {
    throw new Error("backup_runtime_configuration_missing");
  }

  const pulled = await callBackupFunction(webhookSecret, { action: "pull", limit: 50 });
  const orders = Array.isArray(pulled.orders) ? pulled.orders : [];
  const completed: Array<{ id: string; enqueuedAt: string }> = [];
  const failed: Array<{ id: string; code: string }> = [];

  for (const order of orders) {
    const id = typeof order["id"] === "string" ? order["id"] : "";
    const orderCode = typeof order["order_code"] === "string" ? order["order_code"] : "";
    const enqueuedAt = typeof order["backup_enqueued_at"] === "string" ? order["backup_enqueued_at"] : "";
    if (!id || !orderCode || !enqueuedAt) {
      if (id) failed.push({ id, code: "invalid_backup_record" });
      continue;
    }

    try {
      const encryptedPayload = await encryptOrderPayload(order, encryptionKey);
      await db.prepare(
        `INSERT INTO backup_orders
          (id, order_code, idempotency_key, encrypted_payload, payload_version, sync_status, synced_at, last_error_code)
         VALUES (?, ?, ?, ?, 1, 'synced', CURRENT_TIMESTAMP, NULL)
         ON CONFLICT(id) DO UPDATE SET
          order_code = excluded.order_code,
          idempotency_key = excluded.idempotency_key,
          encrypted_payload = excluded.encrypted_payload,
          payload_version = 1,
          sync_status = 'synced',
          synced_at = CURRENT_TIMESTAMP,
          last_error_code = NULL`,
      ).bind(id, orderCode, `supabase:${id}`, encryptedPayload).run();
      completed.push({ id, enqueuedAt });
    } catch (error) {
      console.error(JSON.stringify({
        message: "order backup write failed",
        orderId: id,
        error: error instanceof Error ? error.message : "unknown",
      }));
      failed.push({ id, code: "d1_write_failed" });
    }
  }

  if (completed.length > 0) {
    await callBackupFunction(webhookSecret, { action: "ack", items: completed });
  }
  if (failed.length > 0) {
    await callBackupFunction(webhookSecret, { action: "fail", items: failed });
  }

  console.log(JSON.stringify({
    message: "order backup sync finished",
    pulled: orders.length,
    backedUp: completed.length,
    failed: failed.length,
  }));
}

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

  async scheduled(_controller: ScheduledController, env: unknown) {
    await runOrderBackup(env as BackupEnvironment);
  },
};
