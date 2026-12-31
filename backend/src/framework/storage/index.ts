import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

const FILE_CONTENT_PREFIX = '/admin-api/infra/file/content/';
const DEV_FALLBACK_FILE_SECRET = 'ruoyi_fastify_access_secret_dev_change_me_2026';

function resolveFileSigningKey(): Buffer {
  const baseSecret = process.env.FILE_SIGNING_SECRET || process.env.JWT_ACCESS_SECRET;
  if (!baseSecret && process.env.NODE_ENV === 'production') {
    throw new Error('Production requires FILE_SIGNING_SECRET or JWT_ACCESS_SECRET');
  }
  return createHmac('sha256', baseSecret || DEV_FALLBACK_FILE_SECRET)
    .update('file-url-signing-v1')
    .digest();
}

export function stripFileContentSignature(url: string): string {
  if (!url.startsWith(FILE_CONTENT_PREFIX)) return url;
  return url.split('?')[0];
}

export function extractFileContentPath(url: string): string | null {
  if (!url.startsWith(FILE_CONTENT_PREFIX)) return null;
  const path = url.slice(FILE_CONTENT_PREFIX.length).split('?')[0];
  return path && !path.includes('..') ? path : null;
}

export function signFileContentUrl(urlOrPath: string, tenantId: number, ttlSeconds = 3600): string {
  if (!urlOrPath) return urlOrPath;
  const storagePath = extractFileContentPath(urlOrPath);
  if (!storagePath) {
    return urlOrPath;
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac('sha256', resolveFileSigningKey())
    .update(`${tenantId}:${storagePath}:${exp}`)
    .digest('base64url');
  return `${FILE_CONTENT_PREFIX}${storagePath}?tid=${tenantId}&exp=${exp}&sig=${sig}`;
}

export function verifyFileContentSignature(
  storagePath: string,
  tenantId: number,
  exp: number,
  sig: string
): boolean {
  if (!Number.isInteger(tenantId) || tenantId < 1 || !Number.isInteger(exp) || !sig) {
    return false;
  }
  if (exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expected = createHmac('sha256', resolveFileSigningKey())
    .update(`${tenantId}:${storagePath}:${exp}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  return sigBuf.length === expBuf.length && timingSafeEqual(sigBuf, expBuf);
}

export interface StoredFileResult {
  path: string;
  url: string;
  storage: 'local' | 's3';
}

export interface StorageDriver {
  readonly name: 'local' | 's3';
  save(input: { buffer: Buffer; originalName: string; mimeType: string; folder: string }): Promise<StoredFileResult>;
  read(storagePath: string): Promise<{ buffer: Buffer; contentType?: string } | null>;
  remove(storagePath: string): Promise<void>;
}

function buildObjectKey(folder: string, originalName: string): string {
  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
  const ext = extname(originalName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 16);
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${safeFolder}/${datePart}/${randomUUID()}${ext}`;
}

class LocalStorageDriver implements StorageDriver {
  readonly name = 'local' as const;
  private readonly rootDir: string;
  private readonly publicBaseUrl: string;

  constructor() {
    this.rootDir = resolve(process.cwd(), process.env.STORAGE_LOCAL_DIR ?? './uploads');
    this.publicBaseUrl = (process.env.STORAGE_PUBLIC_BASE_URL ?? '/admin-api/infra/file/content').replace(/\/$/, '');
  }

  private resolveSafePath(storagePath: string): string {
    const clean = storagePath.replace(/^\/+/, '');
    const full = resolve(this.rootDir, clean);
    if (full !== this.rootDir && !full.startsWith(`${this.rootDir}${sep}`)) {
      throw new Error('Invalid storage path');
    }
    return full;
  }

  async save(input: { buffer: Buffer; originalName: string; mimeType: string; folder: string }): Promise<StoredFileResult> {
    const key = buildObjectKey(input.folder, input.originalName);
    const fullPath = this.resolveSafePath(key);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, input.buffer);
    return {
      path: key,
      url: `${this.publicBaseUrl}/${key}`,
      storage: 'local',
    };
  }

  async read(storagePath: string): Promise<{ buffer: Buffer; contentType?: string } | null> {
    try {
      const fullPath = this.resolveSafePath(storagePath);
      const buffer = await readFile(fullPath);
      return { buffer };
    } catch {
      return null;
    }
  }

  async remove(storagePath: string): Promise<void> {
    try {
      const fullPath = this.resolveSafePath(storagePath);
      await unlink(fullPath);
    } catch {
      // already removed
    }
  }
}

class S3StorageDriver implements StorageDriver {
  readonly name = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl: string;

  constructor() {
    this.bucket = process.env.S3_BUCKET ?? '';
    this.publicBaseUrl = (process.env.S3_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
    this.client = new S3Client({
      region: process.env.S3_REGION ?? 'us-east-1',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
      credentials:
        process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.S3_ACCESS_KEY_ID,
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }

  async save(input: { buffer: Buffer; originalName: string; mimeType: string; folder: string }): Promise<StoredFileResult> {
    const key = buildObjectKey(input.folder, input.originalName);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: input.buffer,
        ContentType: input.mimeType,
      })
    );
    const url = this.publicBaseUrl
      ? `${this.publicBaseUrl}/${key}`
      : `/admin-api/infra/file/content/${key}`;
    return { path: key, url, storage: 's3' };
  }

  async read(storagePath: string): Promise<{ buffer: Buffer; contentType?: string } | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: storagePath })
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      return { buffer: Buffer.from(bytes), contentType: res.ContentType };
    } catch {
      return null;
    }
  }

  async remove(storagePath: string): Promise<void> {
    await this.client
      .send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storagePath }))
      .catch(() => {});
  }
}

let cachedDriver: StorageDriver | null = null;

export function getStorageDriver(): StorageDriver {
  if (cachedDriver) return cachedDriver;
  if (process.env.STORAGE_DRIVER === 's3' && process.env.S3_BUCKET) {
    cachedDriver = new S3StorageDriver();
  } else {
    cachedDriver = new LocalStorageDriver();
  }
  return cachedDriver;
}

export function getLocalUploadsRoot(): string {
  return join(resolve(process.cwd(), process.env.STORAGE_LOCAL_DIR ?? './uploads'));
}
