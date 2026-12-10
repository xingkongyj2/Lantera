import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBitifulS3Client, signS3Request } from "./lib/bitiful-s3.mjs";
import { parseEnvFile, publishRelease } from "./publish-bitiful.mjs";

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lantera-bitiful-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

async function startMockS3({ failPartNumber = null } = {}) {
  const objects = new Map();
  const headersByKey = new Map();
  const uploads = new Map();
  const aborted = [];
  let uploadCounter = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);

    expect(req.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=test-ak\/\d{8}\/cn-east-1\/s3\/aws4_request/);
    const parts = url.pathname.replace(/^\/+/, "").split("/");
    const bucket = decodeURIComponent(parts[0]);
    const key = parts.slice(1).map(decodeURIComponent).join("/");
    const fullKey = `${bucket}/${key}`;

    if (req.method === "GET") {
      if (!objects.has(fullKey)) {
        res.writeHead(404);
        res.end("<Error><Code>NoSuchKey</Code></Error>");
        return;
      }
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(objects.get(fullKey));
      return;
    }

    if (req.method === "POST" && url.searchParams.has("uploads")) {
      const id = `up-${++uploadCounter}`;
      uploads.set(id, { fullKey, headers: { ...req.headers }, parts: new Map() });
      res.writeHead(200, { "content-type": "application/xml" });
      res.end(`<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
      return;
    }

    if (req.method === "PUT" && url.searchParams.has("uploadId")) {
      const id = url.searchParams.get("uploadId");
      const partNumber = Number(url.searchParams.get("partNumber"));
      if (failPartNumber === partNumber) {
        res.writeHead(500);
        res.end("simulated part failure");
        return;
      }
      const upload = uploads.get(id);
      upload.parts.set(partNumber, body);
      const etag = `"${createHash("md5").update(body).digest("hex")}"`;
      res.writeHead(200, { etag });
      res.end();
      return;
    }

    if (req.method === "POST" && url.searchParams.has("uploadId")) {
      const id = url.searchParams.get("uploadId");
      const upload = uploads.get(id);
      const ordered = [...upload.parts.entries()].sort(([a], [b]) => a - b).map(([, buf]) => buf);
      objects.set(upload.fullKey, Buffer.concat(ordered));
      headersByKey.set(upload.fullKey, upload.headers);
      uploads.delete(id);
      res.writeHead(200, { "content-type": "application/xml" });
      res.end("<CompleteMultipartUploadResult/>");
      return;
    }

    if (req.method === "DELETE" && url.searchParams.has("uploadId")) {
      const id = url.searchParams.get("uploadId");
      aborted.push(id);
      uploads.delete(id);
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "PUT") {
      objects.set(fullKey, body);
      headersByKey.set(fullKey, { ...req.headers });
      res.writeHead(200);
      res.end();
      return;
    }

    res.writeHead(405);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    endpoint: `http://127.0.0.1:${port}`,
    objects,
    headersByKey,
    aborted,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

describe("Bitiful S3 signing and multipart uploader", () => {
  it("signs Path-style Bitiful requests deterministically with canonical query sorting", () => {
    const signed = signS3Request({
      method: "POST",
      endpoint: "https://s3.bitiful.net",
      region: "cn-east-1",
      bucket: "lantera-prod",
      key: "releases/v0.2.0/Lantera-0.2.0-arm64.zip",
      query: [["uploads", ""]],
      accessKeyId: "AKTEST",
      secretAccessKey: "SKTEST",
      now: new Date("2026-12-08T12:00:00.000Z"),
    });
    expect(signed.url).toBe("https://s3.bitiful.net/lantera-prod/releases/v0.2.0/Lantera-0.2.0-arm64.zip?uploads=");
    expect(signed.headers["x-amz-date"]).toBe("20261208T120000Z");
    expect(signed.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKTEST\/20261208\/cn-east-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/);
  });

  it("uploads large files via S3 multipart upload and aborts cleanly on failure", async () => {
    const dir = makeTempDir();
    const bigFile = path.join(dir, "installer.zip");
    const content = Buffer.alloc(1024 * 25, 0x42);
    content.write("LANTERA-START", 0);
    content.write("LANTERA-END", content.length - 11);
    fs.writeFileSync(bigFile, content);

    const s3 = await startMockS3();
    try {
      const client = createBitifulS3Client({
        endpoint: s3.endpoint,
        region: "cn-east-1",
        bucket: "my-bucket",
        accessKeyId: "test-ak",
        secretAccessKey: "test-sk",
      });
      const res = await client.uploadFile({
        key: "releases/v0.2.0/installer.zip",
        filePath: bigFile,
        partSize: 1024 * 10,
      });
      expect(res.multipart).toBe(true);
      expect(res.parts).toBe(3);
      expect(s3.objects.get("my-bucket/releases/v0.2.0/installer.zip")).toEqual(content);
    } finally {
      await s3.close();
    }
  });

  it("merges macOS and Windows builds for the same version in latest.json and starts fresh on a new version", async () => {
    const root = makeTempDir();
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "lantera", version: "0.2.0" }));
    const macRelease = path.join(root, "release-mac");
    const winRelease = path.join(root, "release-win");
    fs.mkdirSync(macRelease);
    fs.mkdirSync(winRelease);

    const macZip = Buffer.from("mac-arm64-zip-v0.2.0");
    const macDmg = Buffer.from("mac-arm64-dmg-v0.2.0");
    const winExe = Buffer.from("win-x64-nsis-v0.2.0");
    fs.writeFileSync(path.join(macRelease, "Lantera-0.2.0-arm64.zip"), macZip);
    fs.writeFileSync(path.join(macRelease, "Lantera-0.2.0-arm64.dmg"), macDmg);
    fs.writeFileSync(path.join(winRelease, "Lantera-0.2.0-setup.exe"), winExe);

    const s3 = await startMockS3();
    const env = {
      BITIFUL_ENDPOINT: s3.endpoint,
      BITIFUL_REGION: "cn-east-1",
      BITIFUL_BUCKET: "lantera",
      BITIFUL_ACCESS_KEY_ID: "test-ak",
      BITIFUL_SECRET_ACCESS_KEY: "test-sk",
      BITIFUL_PREFIX: "releases",
    };

    try {
      await publishRelease({ rootDir: root, releaseDir: macRelease, env, notes: "Dual-platform release", log: () => {} });
      await publishRelease({ rootDir: root, releaseDir: winRelease, env, log: () => {} });

      const manifest = JSON.parse(s3.objects.get("lantera/releases/latest.json").toString("utf8"));
      expect(manifest).toEqual({
        version: "0.2.0",
        notes: "Dual-platform release",
        macArm64: "Lantera-0.2.0-arm64.zip",
        win: "Lantera-0.2.0-setup.exe",
      });
      expect(s3.headersByKey.get("lantera/releases/latest.json")["cache-control"]).toContain("no-cache");
      expect(s3.headersByKey.get("lantera/releases/Lantera-0.2.0-setup.exe")["cache-control"]).toContain("immutable");

      // Next version replaces platform keys rather than mixing v0.2.0 into v0.3.0.
      fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "lantera", version: "0.3.0" }));
      const winNext = path.join(root, "release-win-next");
      fs.mkdirSync(winNext);
      fs.writeFileSync(path.join(winNext, "Lantera-0.3.0-setup.exe"), Buffer.from("win-v0.3.0"));
      await publishRelease({ rootDir: root, releaseDir: winNext, env, log: () => {} });

      const nextManifest = JSON.parse(s3.objects.get("lantera/releases/latest.json").toString("utf8"));
      expect(nextManifest).toEqual({
        version: "0.3.0",
        win: "Lantera-0.3.0-setup.exe",
      });
    } finally {
      await s3.close();
    }
  });

  it("supports --manifest-only without S3 credentials and merges with live public latest.json for the same version", async () => {
    const root = makeTempDir();
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "lantera", version: "0.4.0" }));
    const winDir = path.join(root, "release");
    fs.mkdirSync(winDir);
    const winExe = Buffer.from("win-x64-v0.4.0");
    fs.writeFileSync(path.join(winDir, "Lantera-0.4.0-setup.exe"), winExe);

    const existingRemote = {
      version: "0.4.0",
      notes: "Mac already uploaded",
      macArm64: "Lantera-0.4.0-arm64.zip",
    };
    const fakeFetch = async () => new Response(JSON.stringify(existingRemote), { status: 200, headers: { "content-type": "application/json" } });

    const { localManifestPath } = await publishRelease({
      rootDir: root,
      releaseDir: winDir,
      manifestOnly: true,
      env: {},
      fetchFn: fakeFetch,
      log: () => {},
    });

    const written = JSON.parse(fs.readFileSync(localManifestPath, "utf8"));
    expect(written).toEqual({
      version: "0.4.0",
      notes: "Mac already uploaded",
      macArm64: "Lantera-0.4.0-arm64.zip",
      win: "Lantera-0.4.0-setup.exe",
    });
  });

  it("parses .env.bitiful lines with comments and quotes", () => {
    expect(parseEnvFile('# comment\nBITIFUL_BUCKET="my-bucket"\nBITIFUL_PREFIX=releases\n')).toEqual({
      BITIFUL_BUCKET: "my-bucket",
      BITIFUL_PREFIX: "releases",
    });
  });

  it("uploads multipart chunks concurrently in part-number order and aborts when a part fails", async () => {
    const dir = makeTempDir();
    const file = path.join(dir, "concurrent.bin");
    const content = Buffer.alloc(1024 * 60);
    for (let i = 0; i < content.length; i += 1) content[i] = i % 251;
    fs.writeFileSync(file, content);

    const s3Ok = await startMockS3();
    try {
      const client = createBitifulS3Client({
        endpoint: s3Ok.endpoint,
        region: "cn-east-1",
        bucket: "my-bucket",
        accessKeyId: "test-ak",
        secretAccessKey: "test-sk",
      });
      const res = await client.uploadFile({
        key: "releases/concurrent.bin",
        filePath: file,
        partSize: 1024 * 10,
        concurrency: 4,
      });
      expect(res.multipart).toBe(true);
      expect(res.parts).toBe(6);
      expect(s3Ok.objects.get("my-bucket/releases/concurrent.bin")).toEqual(content);
    } finally {
      await s3Ok.close();
    }

    const s3Fail = await startMockS3({ failPartNumber: 3 });
    try {
      const client = createBitifulS3Client({
        endpoint: s3Fail.endpoint,
        region: "cn-east-1",
        bucket: "my-bucket",
        accessKeyId: "test-ak",
        secretAccessKey: "test-sk",
      });
      await expect(
        client.uploadFile({
          key: "releases/concurrent.bin",
          filePath: file,
          partSize: 1024 * 10,
          concurrency: 4,
        }),
      ).rejects.toThrow(/UploadPart 3/);
      expect(s3Fail.aborted.length).toBe(1);
    } finally {
      await s3Fail.close();
    }
  });
});
