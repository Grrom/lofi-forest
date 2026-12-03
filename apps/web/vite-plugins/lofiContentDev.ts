import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

export const ALLOWED_CONTENT_EXTENSIONS = new Set(['.json', '.tmj', '.png']);
export const DEFAULT_DEBOUNCE_MS = 100;
export const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB

export type ContentEventKind = 'asset' | 'map' | 'biome' | 'catalog';

export interface LofiContentEventData {
  kind: ContentEventKind;
  ids: string[];
  paths: string[];
}

export interface LofiContentWsPayload {
  type: 'custom';
  event: 'lofi:content';
  data: LofiContentEventData;
}

export interface ContentWatcherLike {
  add?(paths: string | readonly string[]): unknown;
  on(event: 'add' | 'change' | 'unlink', listener: (filePath: string) => void): unknown;
  off?(event: 'add' | 'change' | 'unlink', listener: (filePath: string) => void): unknown;
}

export interface WsSenderLike {
  send(payload: LofiContentWsPayload): void;
}

export interface LofiContentDevOptions {
  /** Absolute path to the assets root directory. Defaults to `<root>/public/assets`. */
  assetsDir?: string;
  /** Debounce window in milliseconds for content watcher events. Defaults to 100. */
  debounceMs?: number;
}

export interface AttachContentWatcherOptions {
  assetsDir: string;
  watcher: ContentWatcherLike;
  ws: WsSenderLike;
  debounceMs?: number;
  regenerateCatalog?: (assetsDir: string) => unknown | Promise<unknown>;
}

export interface ContentWatcherHandle {
  dispose: () => void;
}

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

/**
 * Pure helper that resolves a relative path inside the content assets root.
 * Allows only `.json`, `.tmj`, and `.png` files under `root`, and rejects
 * `..` traversal, absolute paths, NUL bytes, and symlink escapes.
 */
export function resolveContentPath(root: string, rel: string): string {
  if (typeof rel !== 'string' || rel.trim().length === 0) {
    throw new Error('Content path must be a non-empty string');
  }
  if (rel.includes('\0')) {
    throw new Error('Content path must not contain NUL bytes');
  }
  if (
    isAbsolute(rel) ||
    rel.startsWith('/') ||
    rel.startsWith('\\') ||
    /^[a-zA-Z]:/.test(rel)
  ) {
    throw new Error(`Absolute content paths are not allowed: "${rel}"`);
  }
  if (rel.endsWith('/') || rel.endsWith('\\')) {
    throw new Error(`Content path must refer to a file, not a directory: "${rel}"`);
  }

  const rawSegments = rel.split(/[/\\]/);
  if (rawSegments.some((seg) => seg === '..')) {
    throw new Error(`Parent directory traversal ("..") is not allowed: "${rel}"`);
  }

  const ext = extname(rel).toLowerCase();
  if (!ALLOWED_CONTENT_EXTENSIONS.has(ext)) {
    throw new Error(`Disallowed content file extension "${ext || '(none)'}" for "${rel}"`);
  }

  const resolvedRoot = resolve(root);
  const realRoot = existsSync(resolvedRoot) ? realpathSync(resolvedRoot) : resolvedRoot;
  const target = resolve(realRoot, rel);

  const relFromRoot = relative(realRoot, target);
  if (!relFromRoot || relFromRoot.startsWith('..') || isAbsolute(relFromRoot)) {
    throw new Error(`Path escapes content root: "${rel}"`);
  }

  // Verify no existing ancestor or target is a symlink escaping realRoot.
  const targetSegments = relFromRoot.split(sep);
  let cursor = realRoot;
  for (const segment of targetSegments) {
    cursor = join(cursor, segment);
    let stat;
    try {
      stat = lstatSync(cursor);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        break;
      }
      throw err;
    }

    if (stat.isSymbolicLink()) {
      let resolvedLink: string;
      try {
        resolvedLink = realpathSync(cursor);
      } catch {
        throw new Error(`Dangling or unreadable symlink rejected: "${rel}"`);
      }
      const linkRel = relative(realRoot, resolvedLink);
      if (linkRel.startsWith('..') || isAbsolute(linkRel)) {
        throw new Error(`Symlink escapes content root: "${rel}"`);
      }
      cursor = resolvedLink;
    }
  }

  return target;
}

/**
 * Returns true only for loopback remote addresses (`127.0.0.0/8`, `::1`, or
 * IPv4-mapped `::ffff:127.0.0.0/8`).
 */
export function isLoopbackAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  const addr = remoteAddress.trim().toLowerCase();
  if (addr === '::1') return true;

  const ipv4 = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  const parts = ipv4.split('.');
  if (parts.length === 4 && parts[0] === '127') {
    return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
  }
  return false;
}

/**
 * True for private LAN (`10/8`, `172.16/12`, `192.168/16`) and Tailscale
 * (`100.64/10`) IPv4 addresses, including their IPv4-mapped IPv6 form.
 */
export function isPrivateNetworkAddress(remoteAddress: string | undefined): boolean {
  const addr = (remoteAddress ?? '').trim().toLowerCase().replace(/^::ffff:/, '');
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(addr)) return false;
  const [a, b, c, d] = addr.split('.').map(Number) as [number, number, number, number];
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** A write is same-origin when its `Origin` host matches the `Host` it was sent to. */
function isSameOrigin(req: IncomingMessage): boolean {
  const { origin, host } = req.headers ?? {};
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export interface StudioMiddlewareOptions {
  /** Also accept private-network clients (set by `LOFI_STUDIO_ALLOW_LAN=1`). */
  allowLan?: boolean;
}

/** Atomically write a file by writing to a sibling temp file and renaming. */
export async function atomicWriteFile(
  targetPath: string,
  data: Buffer | string
): Promise<void> {
  const dir = dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const tmpPath = join(
    dir,
    `.lofi-tmp-${process.pid}-${Date.now()}-${randomBytes(6).toString('hex')}.tmp`
  );
  try {
    await writeFile(tmpPath, data);
    await rename(tmpPath, targetPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(body);
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body too large');
  }
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError();
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) {
    throw new Error('Request body is empty');
  }
  return JSON.parse(raw) as unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type StudioMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void
) => void;

/**
 * Connect-style middleware implementing `POST /__studio/save`,
 * `POST /__studio/delete`, and `GET /__studio/maps`, restricted to
 * loopback clients (plus private-network ones with `allowLan`) and files under `assetsDir`.
 */
export function createStudioMiddleware(
  assetsDir: string,
  { allowLan = false }: StudioMiddlewareOptions = {}
): StudioMiddleware {
  return (req, res, next) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (
      pathname !== '/__studio/save' &&
      pathname !== '/__studio/delete' &&
      pathname !== '/__studio/maps'
    ) {
      next();
      return;
    }

    const remoteAddress = req.socket?.remoteAddress;
    if (!isLoopbackAddress(remoteAddress)) {
      if (!allowLan || !isPrivateNetworkAddress(remoteAddress)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: loopback requests only' });
        return;
      }
      // Stops other websites open in a LAN browser from writing files.
      if (req.method !== 'GET' && !isSameOrigin(req)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: cross-origin request' });
        return;
      }
    }

    if (pathname === '/__studio/maps') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      void (async () => {
        try {
          const mapsDir = join(assetsDir, 'maps');
          const entries = await readdir(mapsDir, { withFileTypes: true });
          const maps = entries
            .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.tmj'))
            .map((e) => basename(e.name, extname(e.name)))
            .sort(compareLex);
          sendJson(res, 200, { ok: true, maps });
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            sendJson(res, 200, { ok: true, maps: [] });
            return;
          }
          sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      return;
    }

    void (async () => {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { ok: false, error: err.message });
          return;
        }
        sendJson(res, 400, {
          ok: false,
          error: `Invalid JSON body: ${err instanceof Error ? err.message : String(err)}`,
        });
        return;
      }

      if (!isPlainObject(body) || typeof body.path !== 'string') {
        sendJson(res, 400, { ok: false, error: 'Body must be a JSON object with string "path"' });
        return;
      }

      let targetPath: string;
      try {
        targetPath = resolveContentPath(assetsDir, body.path);
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      if (pathname === '/__studio/save') {
        const hasText = typeof body.text === 'string';
        const hasBase64 = typeof body.base64 === 'string';
        if (hasText === hasBase64) {
          sendJson(res, 400, {
            ok: false,
            error: 'Body must provide exactly one of "text" or "base64" as a string',
          });
          return;
        }

        const data = hasText
          ? Buffer.from(body.text as string, 'utf8')
          : Buffer.from(body.base64 as string, 'base64');

        try {
          await atomicWriteFile(targetPath, data);
        } catch (err) {
          sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
          return;
        }

        sendJson(res, 200, { ok: true, path: toPosixPath(body.path) });
        return;
      }

      // POST /__studio/delete
      try {
        await unlink(targetPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          sendJson(res, 404, { ok: false, error: 'File not found' });
          return;
        }
        sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      sendJson(res, 200, { ok: true, path: toPosixPath(body.path) });
    })();
  };
}

/**
 * Classify a relative path under `assetsDir` into `{ kind, id }` for a
 * `lofi:content` websocket event, or `null` if the path should be ignored.
 */
export function classifyContentChange(
  relPath: string
): { kind: ContentEventKind; id: string } | null {
  const norm = toPosixPath(relPath).replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (!norm) return null;

  const segments = norm.split('/');
  if (segments.some((seg) => !seg || seg.startsWith('.'))) return null;

  const fileName = segments[segments.length - 1];
  if (fileName === 'catalog.json' || fileName.endsWith('.tmp')) return null;

  const ext = extname(fileName).toLowerCase();
  if (!ALLOWED_CONTENT_EXTENSIONS.has(ext)) return null;

  if (segments[0] === 'defs' && segments.length >= 4) {
    return { kind: 'asset', id: segments[2] };
  }
  if (segments[0] === 'maps' && ext === '.tmj') {
    return { kind: 'map', id: basename(fileName, ext) };
  }
  if (segments[0] === 'biomes' && ext === '.json') {
    return { kind: 'biome', id: basename(fileName, ext) };
  }
  if (segments[0] === 'achievements' && ext === '.json') {
    return { kind: 'catalog', id: basename(fileName, ext) };
  }

  return { kind: 'catalog', id: basename(fileName, ext) };
}

/**
 * Aggregate a batch of relative paths into a single `lofi:content` payload,
 * or `null` if none of the paths are relevant content files.
 */
export function buildContentEventData(
  relPaths: Iterable<string>
): LofiContentEventData | null {
  const kinds = new Set<ContentEventKind>();
  const ids = new Set<string>();
  const paths = new Set<string>();

  for (const rawPath of relPaths) {
    const norm = toPosixPath(rawPath).replace(/^(\.\/)+/, '').replace(/^\/+/, '');
    const classified = classifyContentChange(norm);
    if (!classified) continue;
    kinds.add(classified.kind);
    ids.add(classified.id);
    paths.add(norm);
  }

  if (paths.size === 0) return null;

  const kind: ContentEventKind =
    kinds.size === 1 ? (Array.from(kinds)[0] as ContentEventKind) : 'catalog';

  return {
    kind,
    ids: Array.from(ids).sort(compareLex),
    paths: Array.from(paths).sort(compareLex),
  };
}

function relativeToAssetsDir(assetsDir: string, filePath: string): string | null {
  const resolvedRoot = resolve(assetsDir);
  const resolvedFile = resolve(filePath);

  let rel = relative(resolvedRoot, resolvedFile);
  if ((rel.startsWith('..') || isAbsolute(rel)) && existsSync(resolvedRoot)) {
    const realRoot = realpathSync(resolvedRoot);
    const candidateFile = existsSync(resolvedFile) ? realpathSync(resolvedFile) : resolvedFile;
    rel = relative(realRoot, candidateFile);
  }

  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return null;
  }
  return toPosixPath(rel);
}

/**
 * Watch `assetsDir` via a Chokidar-compatible watcher, regenerate `catalog.json`,
 * and emit debounced `lofi:content` custom websocket events.
 */
export function attachContentWatcher(
  options: AttachContentWatcherOptions
): ContentWatcherHandle {
  const {
    assetsDir,
    watcher,
    ws,
    debounceMs = DEFAULT_DEBOUNCE_MS,
    regenerateCatalog,
  } = options;

  const pendingPaths = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const runRegenerate = async (): Promise<void> => {
    if (regenerateCatalog) {
      await regenerateCatalog(assetsDir);
    }
  };

  const flush = (): void => {
    timer = null;
    if (disposed) return;

    const batch = Array.from(pendingPaths);
    pendingPaths.clear();

    const data = buildContentEventData(batch);
    if (!data) return;

    void (async () => {
      try {
        await runRegenerate();
      } catch (err) {
        console.warn(
          `[lofi-content-dev] Catalog regeneration failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }

      if (disposed) return;
      ws.send({
        type: 'custom',
        event: 'lofi:content',
        data,
      });
    })();
  };

  const onFsEvent = (filePath: string): void => {
    if (disposed) return;
    const relPath = relativeToAssetsDir(assetsDir, filePath);
    if (!relPath) return;
    if (!classifyContentChange(relPath)) return;

    pendingPaths.add(relPath);
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(flush, debounceMs);
  };

  watcher.add?.(assetsDir);
  watcher.on('add', onFsEvent);
  watcher.on('change', onFsEvent);
  watcher.on('unlink', onFsEvent);

  return {
    dispose: () => {
      disposed = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      pendingPaths.clear();
      watcher.off?.('add', onFsEvent);
      watcher.off?.('change', onFsEvent);
      watcher.off?.('unlink', onFsEvent);
    },
  };
}

/**
 * Dev-only Vite plugin providing the loopback-guarded Studio save/delete API,
 * assets directory watcher, catalog regeneration, and `lofi:content` HMR event.
 */
export function lofiContentDev(options: LofiContentDevOptions = {}): Plugin {
  return {
    name: 'lofi-content-dev',
    apply: 'serve',
    configureServer(server) {
      const assetsDir = options.assetsDir ?? resolve(server.config.root, 'public/assets');
      const genCatalogPath = resolve(server.config.root, 'scripts/gen-catalog.ts');

      const regenerateCatalog = async (dir: string): Promise<void> => {
        const mod = (await server.ssrLoadModule(genCatalogPath)) as {
          generateCatalog: (opts: { assetsDir: string }) => unknown;
        };
        mod.generateCatalog({ assetsDir: dir });
      };

      void regenerateCatalog(assetsDir).catch((err) => {
        server.config.logger.warn(
          `[lofi-content-dev] Initial catalog build failed: ${err instanceof Error ? err.message : String(err)}`
        );
      });

      server.middlewares.use(createStudioMiddleware(assetsDir, {
        allowLan: process.env.LOFI_STUDIO_ALLOW_LAN === '1',
      }));

      const handle = attachContentWatcher({
        assetsDir,
        watcher: server.watcher,
        ws: server.ws,
        debounceMs: options.debounceMs,
        regenerateCatalog,
      });

      server.httpServer?.once('close', () => {
        handle.dispose();
      });
    },
  };
}
