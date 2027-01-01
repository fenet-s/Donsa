import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export interface StoredFile {
  key: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
}

export interface FileStorage {
  put(key: string, data: Buffer, mimeType: string): Promise<StoredFile>;
  get(key: string): Promise<{ data: Buffer; mimeType: string } | null>;
  delete(key: string): Promise<void>;
}

const IMAGE_SIGNATURES: Array<{ mime: string; check: (b: Buffer) => boolean }> = [
  {
    mime: "image/jpeg",
    check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: "image/png",
    check: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    mime: "image/webp",
    check: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString("ascii") === "RIFF" &&
      b.subarray(8, 12).toString("ascii") === "WEBP",
  },
];

export function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  for (const sig of IMAGE_SIGNATURES) {
    if (sig.check(buf)) return sig.mime;
  }
  return null;
}

export class LocalDiskStorage implements FileStorage {
  constructor(private readonly baseDir: string) {}

  private resolveSafe(key: string): string {
    const clean = key.replace(/\\/g, "/").replace(/^\/+/, "");
    const target = path.resolve(this.baseDir, clean);
    const root = path.resolve(this.baseDir);
    if (!target.startsWith(root + path.sep) && target !== root) {
      throw new Error("Invalid storage path");
    }
    return target;
  }

  async put(key: string, data: Buffer, mimeType: string): Promise<StoredFile> {
    const target = this.resolveSafe(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    await fs.writeFile(`${target}.meta.json`, JSON.stringify({ mimeType }));
    const sha256 = crypto.createHash("sha256").update(data).digest("hex");
    return { key, sha256, sizeBytes: data.length, mimeType };
  }

  async get(key: string): Promise<{ data: Buffer; mimeType: string } | null> {
    try {
      const target = this.resolveSafe(key);
      const data = await fs.readFile(target);
      let mimeType = "application/octet-stream";
      try {
        const meta = JSON.parse(await fs.readFile(`${target}.meta.json`, "utf8")) as {
          mimeType?: string;
        };
        if (meta.mimeType) mimeType = meta.mimeType;
      } catch {
        // ignore missing meta
      }
      return { data, mimeType };
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      const target = this.resolveSafe(key);
      await fs.rm(target, { force: true });
      await fs.rm(`${target}.meta.json`, { force: true });
    } catch {
      // ignore
    }
  }
}
