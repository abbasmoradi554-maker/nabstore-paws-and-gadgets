type D1Statement = {
  bind(...values: unknown[]): { run(): Promise<unknown> };
};

type D1Binding = {
  prepare(query: string): D1Statement;
};

export type BackupEnvironment = {
  ORDERS_BACKUP_DB?: D1Binding;
  BACKUP_WEBHOOK_SECRET?: string;
  BACKUP_ENCRYPTION_KEY?: string;
};

type BackupOrder = Record<string, unknown>;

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

async function encryptOrderPayload(payload: BackupOrder, encodedKey: string): Promise<string> {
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
    `${supabaseUrl.replace(/\\/+$/, "")}/functions/v1/backup-sync`,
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
  const result = await response.json().catch(() => null) as
    | { error?: string; orders?: BackupOrder[] }
    | null;
  if (!response.ok || !result) {
    throw new Error(result?.error ?? `backup_sync_http_${response.status}`);
  }
  return result;
}

export async function runOrderBackup(env: BackupEnvironment) {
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
    const enqueuedAt = typeof order["backup_enqueued_at"] === "string"
      ? order["backup_enqueued_at"]
      : "";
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
