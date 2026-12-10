import { createHash, createHmac } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";

export const DEFAULT_BITIFUL_ENDPOINT = "https://s3.bitiful.net";
export const DEFAULT_BITIFUL_REGION = "cn-east-1";
const DEFAULT_PART_SIZE = 8 * 1024 * 1024;
const DEFAULT_PART_CONCURRENCY = 6;
const DEFAULT_REQUEST_TIMEOUT_MS = 35_000;
const MAX_RETRIES = 6;

function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

export function encodeRfc3986(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function encodeS3Key(key) {
  return String(key)
    .replace(/^\/+/, "")
    .split("/")
    .map(encodeRfc3986)
    .join("/");
}

function formatAmzDate(date) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function canonicalQueryString(params) {
  if (!params || !params.length) return "";
  return [...params]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v ?? "")])
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

export function signS3Request({
  method,
  endpoint,
  region,
  bucket,
  key,
  query = [],
  headers = {},
  body = Buffer.alloc(0),
  accessKeyId,
  secretAccessKey,
  now = new Date(),
}) {
  const base = new URL(endpoint);
  const encodedBucket = encodeRfc3986(bucket);
  const encodedKey = encodeS3Key(key);
  const basePath = base.pathname.replace(/\/+$/, "");
  // Bitiful S4 recommends Path-style S3 addressing (/<bucket>/<key>).
  const canonicalUri = `${basePath}/${encodedBucket}/${encodedKey}`;
  const canonicalQuery = canonicalQueryString(query);
  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = sha256Hex(body);

  const normalizedHeaders = new Map();
  normalizedHeaders.set("host", base.host);
  normalizedHeaders.set("x-amz-content-sha256", payloadHash);
  normalizedHeaders.set("x-amz-date", amzDate);
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || v === null || v === "") continue;
    normalizedHeaders.set(k.toLowerCase(), String(v).trim().replace(/\s+/g, " "));
  }

  const sortedHeaderNames = [...normalizedHeaders.keys()].sort();
  const canonicalHeaders = sortedHeaderNames.map((name) => `${name}:${normalizedHeaders.get(name)}\n`).join("");
  const signedHeaders = sortedHeaderNames.join(";");

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const requestHeaders = {};
  for (const [k, v] of normalizedHeaders.entries()) {
    if (k === "host") continue;
    requestHeaders[k] = v;
  }
  requestHeaders.authorization = authorization;

  const url = `${base.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  return { url, headers: requestHeaders };
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function extractXmlTag(xml, tag) {
  const match = new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(xml);
  return match ? match[1].trim() : null;
}

async function withRetries(fn, label, retries = MAX_RETRIES) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (error?.noRetry || attempt === retries) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(attempt * 1000, 5_000)));
    }
  }
  const cause = lastError?.cause?.message ? ` (${lastError.cause.message})` : "";
  throw new Error(`${label} failed after ${retries} attempts: ${lastError?.message ?? lastError}${cause}`);
}

export function createBitifulS3Client({
  endpoint = DEFAULT_BITIFUL_ENDPOINT,
  region = DEFAULT_BITIFUL_REGION,
  bucket,
  accessKeyId,
  secretAccessKey,
  fetchFn = globalThis.fetch,
}) {
  if (!bucket) throw new Error("BITIFUL_BUCKET is required.");
  if (!accessKeyId || !secretAccessKey) throw new Error("BITIFUL_ACCESS_KEY_ID and BITIFUL_SECRET_ACCESS_KEY are required.");

  async function send({ method, key, query = [], headers = {}, body = Buffer.alloc(0), timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS }) {
    const bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    const signed = signS3Request({
      method,
      endpoint,
      region,
      bucket,
      key,
      query,
      headers,
      body: bodyBuf,
      accessKeyId,
      secretAccessKey,
    });
    const response = await fetchFn(signed.url, {
      method,
      headers: signed.headers,
      body: method === "GET" || method === "HEAD" || method === "DELETE" ? undefined : bodyBuf,
      ...(timeoutMs > 0 && typeof AbortSignal?.timeout === "function" ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    });
    return response;
  }

  async function getObjectText(key) {
    return withRetries(async () => {
      const response = await send({ method: "GET", key });
      if (response.status === 404) return null;
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        const error = new Error(`GET ${key} failed (${response.status}): ${text.slice(0, 300)}`);
        if (response.status >= 400 && response.status < 500) error.noRetry = true;
        throw error;
      }
      return response.text();
    }, `GET ${key}`, 3);
  }

  async function putObject({ key, body, contentType, cacheControl }) {
    const bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    await withRetries(async () => {
      const response = await send({
        method: "PUT",
        key,
        headers: {
          ...(contentType ? { "content-type": contentType } : {}),
          ...(cacheControl ? { "cache-control": cacheControl } : {}),
        },
        body: bodyBuf,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`PUT ${key} returned HTTP ${response.status}: ${text.slice(0, 300)}`);
      }
    }, `PUT ${key}`);
  }

  async function uploadFile({
    key,
    filePath,
    contentType = "application/octet-stream",
    cacheControl,
    partSize = DEFAULT_PART_SIZE,
    concurrency = DEFAULT_PART_CONCURRENCY,
    onProgress = () => {},
  }) {
    const stat = fs.statSync(filePath);
    const total = stat.size;
    if (total <= partSize) {
      const data = await fsp.readFile(filePath);
      await putObject({ key, body: data, contentType, cacheControl });
      onProgress({ uploaded: total, total });
      return { key, size: total, multipart: false };
    }

    const uploadId = await withRetries(async () => {
      const initResp = await send({
        method: "POST",
        key,
        query: [["uploads", ""]],
        headers: {
          ...(contentType ? { "content-type": contentType } : {}),
          ...(cacheControl ? { "cache-control": cacheControl } : {}),
        },
      });
      if (!initResp.ok) {
        const text = await initResp.text().catch(() => "");
        throw new Error(`CreateMultipartUpload ${key} failed (${initResp.status}): ${text.slice(0, 300)}`);
      }
      const initXml = await initResp.text();
      const id = extractXmlTag(initXml, "UploadId");
      if (!id) throw new Error(`CreateMultipartUpload ${key} returned no UploadId.`);
      return id;
    }, `CreateMultipartUpload (${key})`);

    const parts = [];
    let uploaded = 0;
    const handle = await fsp.open(filePath, "r");
    try {
      const totalParts = Math.ceil(total / partSize);
      const workerCount = Math.max(1, Math.min(Math.floor(concurrency) || 1, totalParts));
      let nextPartNumber = 1;
      let firstError = null;

      async function uploadNextPart() {
        while (!firstError) {
          const partNumber = nextPartNumber++;
          if (partNumber > totalParts) return;
          const offset = (partNumber - 1) * partSize;
          const length = Math.min(partSize, total - offset);
          const chunk = Buffer.allocUnsafe(length);
          let filled = 0;
          while (filled < length) {
            const { bytesRead } = await handle.read(chunk, filled, length - filled, offset + filled);
            if (bytesRead <= 0) break;
            filled += bytesRead;
          }
          const partBuf = filled === length ? chunk : chunk.subarray(0, filled);
          try {
            const etag = await withRetries(async () => {
              const partResp = await send({
                method: "PUT",
                key,
                query: [
                  ["partNumber", String(partNumber)],
                  ["uploadId", uploadId],
                ],
                body: partBuf,
              });
              if (!partResp.ok) {
                const text = await partResp.text().catch(() => "");
                throw new Error(`UploadPart ${partNumber} returned HTTP ${partResp.status}: ${text.slice(0, 300)}`);
              }
              const tag = partResp.headers.get("etag");
              if (!tag) throw new Error(`UploadPart ${partNumber} returned no ETag header.`);
              return tag;
            }, `UploadPart ${partNumber}/${totalParts} (${key})`);

            parts.push({ partNumber, etag });
            uploaded += partBuf.length;
            onProgress({ uploaded, total });
          } catch (error) {
            if (!firstError) firstError = error;
            return;
          }
        }
      }

      await Promise.all(Array.from({ length: workerCount }, () => uploadNextPart()));
      if (firstError) throw firstError;

      // S3 CompleteMultipartUpload requires PartNumber elements in ascending order.
      parts.sort((a, b) => a.partNumber - b.partNumber);
      const completeXml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        "<CompleteMultipartUpload>",
        ...parts.map((part) => `  <Part><PartNumber>${part.partNumber}</PartNumber><ETag>${escapeXml(part.etag)}</ETag></Part>`),
        "</CompleteMultipartUpload>",
      ].join("\n");

      await withRetries(async () => {
        const completeResp = await send({
          method: "POST",
          key,
          query: [["uploadId", uploadId]],
          headers: { "content-type": "application/xml" },
          body: Buffer.from(completeXml, "utf8"),
          timeoutMs: 60_000,
        });
        if (!completeResp.ok) {
          const text = await completeResp.text().catch(() => "");
          throw new Error(`CompleteMultipartUpload ${key} failed (${completeResp.status}): ${text.slice(0, 300)}`);
        }
      }, `CompleteMultipartUpload (${key})`);
      return { key, size: total, multipart: true, parts: parts.length };
    } catch (error) {
      await send({
        method: "DELETE",
        key,
        query: [["uploadId", uploadId]],
        timeoutMs: 30_000,
      }).catch(() => {});
      throw error;
    } finally {
      await handle.close();
    }
  }

  return { getObjectText, putObject, uploadFile };
}
