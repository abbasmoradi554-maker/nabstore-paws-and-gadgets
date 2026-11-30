const DEFAULT_ENDPOINT = "https://s3.ir-thr-at1.arvanstorage.ir";
const DEFAULT_REGION = "ir-thr-at1";
const DEFAULT_BUCKET = "nabstore-assets-test-2026";
const encoder = new TextEncoder();
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function config() {
  const accessKey = process.env["ARVAN_ACCESS_KEY"];
  const secretKey = process.env["ARVAN_SECRET_KEY"];
  if (!accessKey || !secretKey) throw new Error("arvan_storage_not_configured");
  return {
    accessKey,
    secretKey,
    endpoint: process.env["ARVAN_S3_ENDPOINT"] || DEFAULT_ENDPOINT,
    region: process.env["ARVAN_REGION"] || DEFAULT_REGION,
    bucket: process.env["ARVAN_BUCKET"] || DEFAULT_BUCKET,
  };
}

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)))
    .map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string | Uint8Array): Promise<string> {
  const data = typeof value === "string" ? encoder.encode(value) : new Uint8Array(value);
  return hex(await crypto.subtle.digest("SHA-256", data.buffer as ArrayBuffer));
}

async function hmac(key: Uint8Array, value: string): Promise<Uint8Array> {
  const keyBytes = new Uint8Array(key);
  const data = encoder.encode(value);
  const cryptoKey = await crypto.subtle.importKey("raw", keyBytes.buffer as ArrayBuffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, data.buffer as ArrayBuffer));
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function signedObjectRequest(method: "GET" | "HEAD" | "PUT", key: string, body?: Uint8Array, contentType?: string): Promise<Response> {
  const settings = config();
  const endpoint = new URL(settings.endpoint);
  const canonicalUri = `/${awsEncode(settings.bucket)}/${key.split("/").map(awsEncode).join("/")}`;
  const url = new URL(endpoint.origin + canonicalUri);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = method === "PUT" && body ? await sha256(body) : EMPTY_SHA256;

  const canonicalHeadersMap: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (method === "PUT" && contentType) {
    canonicalHeadersMap["content-type"] = contentType;
    canonicalHeadersMap["cache-control"] = "public, max-age=31536000, immutable";
  }
  const headerNames = Object.keys(canonicalHeadersMap).sort();
  const canonicalHeaders = headerNames.map((name) => `${name}:${(canonicalHeadersMap[name] ?? "").trim()}\n`).join("");
  const signedHeaders = headerNames.join(";");
  const canonicalRequest = [
    method, canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${settings.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonicalRequest),
  ].join("\n");

  const dateKey = await hmac(encoder.encode(`AWS4${settings.secretKey}`), dateStamp);
  const regionKey = await hmac(dateKey, settings.region);
  const serviceKey = await hmac(regionKey, "s3");
  const signingKey = await hmac(serviceKey, "aws4_request");
  const signature = hex(await hmac(signingKey, stringToSign));
  const authorization = `AWS4-HMAC-SHA256 Credential=${settings.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers = new Headers({
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: authorization,
  });
  if (method === "PUT" && contentType) {
    headers.set("Content-Type", contentType);
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  }
  const init: RequestInit = { method, headers };
  if (method === "PUT" && body) {
    init.body = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
  }
  return fetch(url.toString(), init);
}

export async function putArvanProductImage(key: string, body: Uint8Array, contentType: string): Promise<Response> {
  if (!/^products\/[a-f0-9-]+\.(jpg|png|webp|avif)$/.test(key)) throw new Error("invalid_storage_key");
  return signedObjectRequest("PUT", key, body, contentType);
}

export async function getArvanProductImage(key: string, method: "GET" | "HEAD" = "GET"): Promise<Response> {
  if (!/^products\/[a-f0-9-]+\.(jpg|png|webp|avif)$/.test(key)) throw new Error("invalid_storage_key");
  return signedObjectRequest(method, key);
}
