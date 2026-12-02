import { createClient } from "npm:@supabase/supabase-js@2";

type OutboxItem = { id: string; enqueuedAt: string };
type FailedItem = { id: string; code: string };

function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let serviceKey = legacyServiceKey;

  if (!serviceKey) {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const candidate = parsed.default;
        if (typeof candidate === "string" && candidate.startsWith("sb_secret_")) {
          serviceKey = candidate;
        }
      } catch {
        // Report a generic configuration error below.
      }
    }
  }

  if (!url || !serviceKey) throw new Error("server_configuration_missing");

  const fetchWithSecretKey: typeof fetch = (input, init) => {
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    if (serviceKey!.startsWith("sb_secret_") && headers.get("Authorization") === `Bearer ${serviceKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", serviceKey!);
    return fetch(input, { ...init, headers });
  };

  return createClient(url, serviceKey, {
    global: { fetch: fetchWithSecretKey },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function constantTimeEqual(left: string, right: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const a = new Uint8Array(leftHash);
  const b = new Uint8Array(rightHash);
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const admin = serviceClient();
    const { data: config, error: configError } = await admin
      .from("backup_webhook_config")
      .select("secret")
      .eq("id", 1)
      .maybeSingle();

    if (configError || !config?.secret) {
      console.error("backup-sync secret configuration is unavailable");
      return json({ error: "backup_unavailable" }, 503);
    }

    const authorization = request.headers.get("Authorization") ?? "";
    const suppliedSecret = authorization.match(/^Bearer\\s+(.+)$/i)?.[1] ?? "";
    if (!suppliedSecret || !(await constantTimeEqual(suppliedSecret, config.secret))) {
      return json({ error: "unauthorized" }, 401);
    }

    const body = await request.json().catch(() => null) as
      | { action?: unknown; limit?: unknown; items?: unknown }
      | null;
    if (!body || typeof body.action !== "string") return json({ error: "invalid_request" }, 400);

    if (body.action === "pull") {
      const limit = typeof body.limit === "number" && Number.isInteger(body.limit)
        ? Math.min(Math.max(body.limit, 1), 50)
        : 50;

      const { data: pending, error: pendingError } = await admin
        .from("backup_outbox")
        .select("order_id,order_code,created_at")
        .is("synced_at", null)
        .order("created_at", { ascending: true })
        .limit(limit);

      if (pendingError) {
        console.error("backup-sync could not read pending outbox rows", pendingError.message);
        return json({ error: "outbox_read_failed" }, 500);
      }

      const rows = pending ?? [];
      if (rows.length === 0) return json({ orders: [] });

      const ids = rows.map((row) => row.order_id);
      const { data: orders, error: ordersError } = await admin
        .from("orders")
        .select("id,order_code,customer_name,mobile,province,city,address,postal_code,notes,items,total_toman,status,created_at")
        .in("id", ids);

      if (ordersError) {
        console.error("backup-sync could not read source orders", ordersError.message);
        return json({ error: "orders_read_failed" }, 500);
      }

      const enqueuedAtById = new Map(rows.map((row) => [row.order_id, row.created_at]));
      const result = (orders ?? []).map((order) => ({
        ...order,
        backup_enqueued_at: enqueuedAtById.get(order.id) ?? null,
      }));
      return json({ orders: result });
    }

    if (body.action === "ack") {
      if (!Array.isArray(body.items) || body.items.length > 50) {
        return json({ error: "invalid_ack_items" }, 400);
      }
      let acknowledged = 0;
      for (const raw of body.items) {
        const item = raw as Partial<OutboxItem>;
        if (!validUuid(item.id) || typeof item.enqueuedAt !== "string") continue;
        const now = new Date().toISOString();
        const { data, error } = await admin
          .from("backup_outbox")
          .update({ synced_at: now, last_attempt_at: now, last_error_code: null })
          .eq("order_id", item.id)
          .eq("created_at", item.enqueuedAt)
          .is("synced_at", null)
          .select("order_id");
        if (error) {
          console.error("backup-sync acknowledgement failed", error.message);
          return json({ error: "ack_failed" }, 500);
        }
        acknowledged += data?.length ?? 0;
      }
      return json({ acknowledged });
    }

    if (body.action === "fail") {
      if (!Array.isArray(body.items) || body.items.length > 50) {
        return json({ error: "invalid_failure_items" }, 400);
      }
      let markedFailed = 0;
      for (const raw of body.items) {
        const item = raw as Partial<FailedItem>;
        if (!validUuid(item.id)) continue;
        const { data: current, error: readError } = await admin
          .from("backup_outbox")
          .select("attempts")
          .eq("order_id", item.id)
          .maybeSingle();
        if (readError) {
          console.error("backup-sync retry counter read failed", readError.message);
          continue;
        }
        const now = new Date().toISOString();
        const { error } = await admin
          .from("backup_outbox")
          .update({
            attempts: (current?.attempts ?? 0) + 1,
            last_attempt_at: now,
            last_error_code: typeof item.code === "string" ? item.code.slice(0, 80) : "backup_failed",
          })
          .eq("order_id", item.id);
        if (!error) markedFailed += 1;
      }
      return json({ markedFailed });
    }

    return json({ error: "unsupported_action" }, 400);
  } catch (error) {
    console.error("backup-sync internal error", error instanceof Error ? error.message : "unknown");
    return json({ error: "backup_sync_failed" }, 500);
  }
});
