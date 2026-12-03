// @vitest-environment node
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachContentWatcher,
  buildContentEventData,
  classifyContentChange,
  createStudioMiddleware,
  isLoopbackAddress,
  isPrivateNetworkAddress,
  lofiContentDev,
  resolveContentPath,
  type ContentWatcherLike,
  type LofiContentWsPayload,
} from './lofiContentDev';

interface MockResponseResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  json: () => unknown;
}

function invokeMiddleware(
  middleware: ReturnType<typeof createStudioMiddleware>,
  options: {
    url: string;
    method?: string;
    remoteAddress?: string;
    body?: string;
  }
): Promise<{ nextCalled: boolean; response: MockResponseResult }> {
  return new Promise((resolvePromise) => {
    const stream = Readable.from(options.body !== undefined ? [options.body] : []);
    const req = Object.assign(stream, {
      url: options.url,
      method: options.method ?? 'POST',
      socket: { remoteAddress: options.remoteAddress },
    }) as unknown as IncomingMessage;

    const headers: Record<string, string> = {};
    let statusCode = 200;
    let body = '';

    const res = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(code: number) {
        statusCode = code;
      },
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = String(value);
      },
      end(chunk?: string | Buffer) {
        if (chunk !== undefined) {
          body += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        }
        resolvePromise({
          nextCalled: false,
          response: {
            statusCode,
            headers,
            body,
            json: () => JSON.parse(body) as unknown,
          },
        });
      },
    } as unknown as ServerResponse;

    middleware(req, res, () => {
      resolvePromise({
        nextCalled: true,
        response: {
          statusCode,
          headers,
          body,
          json: () => JSON.parse(body) as unknown,
        },
      });
    });
  });
}

class FakeWatcher extends EventEmitter implements ContentWatcherLike {
  readonly addedPaths: string[] = [];

  add(paths: string | readonly string[]): void {
    if (typeof paths === 'string') {
      this.addedPaths.push(paths);
    } else {
      this.addedPaths.push(...paths);
    }
  }
}

describe('lofiContentDev Vite plugin', () => {
  let tempRoot: string;
  let assetsDir: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'lofi-content-dev-'));
    assetsDir = join(tempRoot, 'assets');
    mkdirSync(assetsDir, { recursive: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('configures plugin as dev-only with apply: "serve"', () => {
    const plugin = lofiContentDev();
    expect(plugin.name).toBe('lofi-content-dev');
    expect(plugin.apply).toBe('serve');
  });

  describe('resolveContentPath', () => {
    // Acceptance criterion:
    // "`resolveContentPath` rejects `../x`, `/etc/passwd`, and a `.js` extension; accepts `defs/prop/lamp/asset.json`."
    it('rejects ../x, /etc/passwd, and .js extension; accepts defs/prop/lamp/asset.json', () => {
      expect(() => resolveContentPath(assetsDir, '../x')).toThrow();
      expect(() => resolveContentPath(assetsDir, '../x.json')).toThrow();
      expect(() => resolveContentPath(assetsDir, 'defs/../../x.json')).toThrow();
      expect(() => resolveContentPath(assetsDir, '/etc/passwd')).toThrow();
      expect(() => resolveContentPath(assetsDir, '/etc/passwd.json')).toThrow();
      expect(() => resolveContentPath(assetsDir, 'defs/prop/lamp/evil.js')).toThrow();

      const resolved = resolveContentPath(assetsDir, 'defs/prop/lamp/asset.json');
      expect(resolved).toBe(join(realpathSync(assetsDir), 'defs', 'prop', 'lamp', 'asset.json'));
    });

    it('accepts .tmj and .png files under the assets directory', () => {
      expect(resolveContentPath(assetsDir, 'maps/starter.tmj')).toBe(
        join(realpathSync(assetsDir), 'maps', 'starter.tmj')
      );
      expect(resolveContentPath(assetsDir, 'defs/prop/lamp/sprite.png')).toBe(
        join(realpathSync(assetsDir), 'defs', 'prop', 'lamp', 'sprite.png')
      );
    });

    it('rejects symlink escapes via parent directory or target file', () => {
      const outsideDir = join(tempRoot, 'outside');
      mkdirSync(outsideDir, { recursive: true });
      const outsideFile = join(outsideDir, 'secret.json');
      writeFileSync(outsideFile, '{"secret":true}', 'utf8');

      mkdirSync(join(assetsDir, 'defs'), { recursive: true });
      symlinkSync(outsideDir, join(assetsDir, 'defs', 'escape-dir'));
      symlinkSync(outsideFile, join(assetsDir, 'defs', 'escape-file.json'));

      expect(() => resolveContentPath(assetsDir, 'defs/escape-dir/asset.json')).toThrow(
        /symlink/i
      );
      expect(() => resolveContentPath(assetsDir, 'defs/escape-file.json')).toThrow(
        /symlink/i
      );
    });
  });

  describe('loopback guard and Studio save/delete API', () => {
    it('identifies loopback vs non-loopback addresses accurately', () => {
      expect(isLoopbackAddress('127.0.0.1')).toBe(true);
      expect(isLoopbackAddress('::1')).toBe(true);
      expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);

      expect(isLoopbackAddress('192.168.1.42')).toBe(false);
      expect(isLoopbackAddress('::ffff:10.0.0.5')).toBe(false);
      expect(isLoopbackAddress('0.0.0.0')).toBe(false);
      expect(isLoopbackAddress(undefined)).toBe(false);
    });

    // Acceptance criterion:
    // "Non-loopback request gets 403 (unit test with a fake req)."
    it('rejects non-loopback requests with 403 without writing files', async () => {
      const middleware = createStudioMiddleware(assetsDir);

      const lanSave = await invokeMiddleware(middleware, {
        url: '/__studio/save',
        method: 'POST',
        remoteAddress: '192.168.1.42',
        body: JSON.stringify({
          path: 'defs/prop/lamp/asset.json',
          text: '{"id":"lamp"}',
        }),
      });
      expect(lanSave.nextCalled).toBe(false);
      expect(lanSave.response.statusCode).toBe(403);
      expect(existsSync(join(assetsDir, 'defs/prop/lamp/asset.json'))).toBe(false);

      const ipv6LanDelete = await invokeMiddleware(middleware, {
        url: '/__studio/delete',
        method: 'POST',
        remoteAddress: '::ffff:10.0.0.5',
        body: JSON.stringify({ path: 'defs/prop/lamp/asset.json' }),
      });
      expect(ipv6LanDelete.response.statusCode).toBe(403);

      const missingAddr = await invokeMiddleware(middleware, {
        url: '/__studio/save',
        method: 'POST',
        remoteAddress: undefined,
        body: JSON.stringify({
          path: 'defs/prop/lamp/asset.json',
          text: '{"id":"lamp"}',
        }),
      });
      expect(missingAddr.response.statusCode).toBe(403);
    });

    // Acceptance criterion:
    // "Save writes the file and a delete removes it."
    it('saves text and base64 files atomically and deletes them via endpoints', async () => {
      const middleware = createStudioMiddleware(assetsDir);

      // Save text file
      const saveTextRes = await invokeMiddleware(middleware, {
        url: '/__studio/save',
        method: 'POST',
        remoteAddress: '127.0.0.1',
        body: JSON.stringify({
          path: 'defs/prop/lamp/asset.json',
          text: '{"id":"lamp","name":"Lamp"}\n',
        }),
      });
      expect(saveTextRes.response.statusCode).toBe(200);
      const savedJsonPath = join(assetsDir, 'defs/prop/lamp/asset.json');
      expect(readFileSync(savedJsonPath, 'utf8')).toBe('{"id":"lamp","name":"Lamp"}\n');

      // Ensure no temp files were left behind
      const dirEntries = readdirSync(join(assetsDir, 'defs/prop/lamp'));
      expect(dirEntries).toEqual(['asset.json']);

      // Save base64 binary file (PNG bytes) over IPv6 loopback
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const saveBinRes = await invokeMiddleware(middleware, {
        url: '/__studio/save',
        method: 'POST',
        remoteAddress: '::1',
        body: JSON.stringify({
          path: 'defs/prop/lamp/sprite.png',
          base64: pngBytes.toString('base64'),
        }),
      });
      expect(saveBinRes.response.statusCode).toBe(200);
      const savedPngPath = join(assetsDir, 'defs/prop/lamp/sprite.png');
      expect(readFileSync(savedPngPath)).toEqual(pngBytes);

      // Delete file
      const deleteRes = await invokeMiddleware(middleware, {
        url: '/__studio/delete',
        method: 'POST',
        remoteAddress: '::ffff:127.0.0.1',
        body: JSON.stringify({ path: 'defs/prop/lamp/asset.json' }),
      });
      expect(deleteRes.response.statusCode).toBe(200);
      expect(existsSync(savedJsonPath)).toBe(false);

      // Deleting an already-deleted file returns 404
      const deleteAgainRes = await invokeMiddleware(middleware, {
        url: '/__studio/delete',
        method: 'POST',
        remoteAddress: '127.0.0.1',
        body: JSON.stringify({ path: 'defs/prop/lamp/asset.json' }),
      });
      expect(deleteAgainRes.response.statusCode).toBe(404);
    });

    it('passes non-studio routes to next()', async () => {
      const middleware = createStudioMiddleware(assetsDir);
      const res = await invokeMiddleware(middleware, {
        url: '/assets/catalog.json',
        method: 'GET',
        remoteAddress: '192.168.1.42',
      });
      expect(res.nextCalled).toBe(true);
    });

    it('rejects invalid paths and non-POST methods on studio routes', async () => {
      const middleware = createStudioMiddleware(assetsDir);

      const getRes = await invokeMiddleware(middleware, {
        url: '/__studio/save',
        method: 'GET',
        remoteAddress: '127.0.0.1',
      });
      expect(getRes.response.statusCode).toBe(405);

      const badPathRes = await invokeMiddleware(middleware, {
        url: '/__studio/save',
        method: 'POST',
        remoteAddress: '127.0.0.1',
        body: JSON.stringify({ path: '../escape.json', text: '{}' }),
      });
      expect(badPathRes.response.statusCode).toBe(400);
    });

    it('lists saved .tmj maps via GET /__studio/maps and guards loopback', async () => {
      const middleware = createStudioMiddleware(assetsDir);

      const denied = await invokeMiddleware(middleware, {
        url: '/__studio/maps',
        method: 'GET',
        remoteAddress: '192.168.1.10',
      });
      expect(denied.response.statusCode).toBe(403);

      const emptyRes = await invokeMiddleware(middleware, {
        url: '/__studio/maps',
        method: 'GET',
        remoteAddress: '127.0.0.1',
      });
      expect(emptyRes.response.statusCode).toBe(200);
      expect(emptyRes.response.json()).toEqual({ ok: true, maps: [] });

      mkdirSync(join(assetsDir, 'maps'), { recursive: true });
      writeFileSync(join(assetsDir, 'maps/starter.tmj'), '{}', 'utf8');
      writeFileSync(join(assetsDir, 'maps/cabin.tmj'), '{}', 'utf8');
      writeFileSync(join(assetsDir, 'maps/notes.txt'), 'ignore', 'utf8');

      const listRes = await invokeMiddleware(middleware, {
        url: '/__studio/maps',
        method: 'GET',
        remoteAddress: '::1',
      });
      expect(listRes.response.statusCode).toBe(200);
      expect(listRes.response.json()).toEqual({ ok: true, maps: ['cabin', 'starter'] });
    });
  });

  describe('content watcher and debounced lofi:content websocket event', () => {
    it('classifies asset, map, biome, and catalog paths and ignores catalog.json and temp files', () => {
      expect(classifyContentChange('defs/prop/lamp/asset.json')).toEqual({
        kind: 'asset',
        id: 'lamp',
      });
      expect(classifyContentChange('defs/prop/lamp/sprite.png')).toEqual({
        kind: 'asset',
        id: 'lamp',
      });
      expect(classifyContentChange('maps/starter.tmj')).toEqual({
        kind: 'map',
        id: 'starter',
      });
      expect(classifyContentChange('biomes/forest.json')).toEqual({
        kind: 'biome',
        id: 'forest',
      });
      expect(classifyContentChange('achievements/world-traveler.json')).toEqual({
        kind: 'catalog',
        id: 'world-traveler',
      });
      expect(classifyContentChange('catalog.json')).toBeNull();
      expect(classifyContentChange('defs/prop/lamp/.lofi-tmp-123.tmp')).toBeNull();
      expect(classifyContentChange('defs/prop/lamp/readme.txt')).toBeNull();

      expect(
        buildContentEventData(['defs/prop/lamp/asset.json', 'biomes/forest.json'])
      ).toEqual({
        kind: 'catalog',
        ids: ['forest', 'lamp'],
        paths: ['biomes/forest.json', 'defs/prop/lamp/asset.json'],
      });
    });

    // Acceptance criterion:
    // "A file change causes one debounced `lofi:content` event naming the kind and ids (test with fake watcher)."
    it('emits one debounced lofi:content event with kind and ids and regenerates catalog', async () => {
      vi.useFakeTimers();

      const watcher = new FakeWatcher();
      const sent: LofiContentWsPayload[] = [];
      const regenerateCatalog = vi.fn();

      const handle = attachContentWatcher({
        assetsDir,
        watcher,
        ws: { send: (payload) => sent.push(payload) },
        debounceMs: 100,
        regenerateCatalog,
      });

      expect(watcher.addedPaths).toEqual([assetsDir]);

      // Rapid burst of events for the same asset within 100ms
      watcher.emit('add', join(assetsDir, 'defs/prop/lamp/asset.json'));
      vi.advanceTimersByTime(40);
      watcher.emit('change', join(assetsDir, 'defs/prop/lamp/asset.json'));
      vi.advanceTimersByTime(40);
      watcher.emit('add', join(assetsDir, 'defs/prop/lamp/sprite.png'));

      // Ignored files should not interfere or cause extra events
      watcher.emit('change', join(assetsDir, 'catalog.json'));
      watcher.emit('add', join(assetsDir, 'defs/prop/lamp/.lofi-tmp-1.tmp'));

      // Not yet fired before debounce expires
      expect(sent).toHaveLength(0);
      expect(regenerateCatalog).not.toHaveBeenCalled();

      // Advance past debounce window and flush async regeneration
      await vi.advanceTimersByTimeAsync(100);

      expect(regenerateCatalog).toHaveBeenCalledTimes(1);
      expect(regenerateCatalog).toHaveBeenCalledWith(assetsDir);
      expect(sent).toEqual([
        {
          type: 'custom',
          event: 'lofi:content',
          data: {
            kind: 'asset',
            ids: ['lamp'],
            paths: ['defs/prop/lamp/asset.json', 'defs/prop/lamp/sprite.png'],
          },
        },
      ]);

      // A subsequent map change emits kind: 'map' with the map id
      watcher.emit('change', join(assetsDir, 'maps/starter.tmj'));
      await vi.advanceTimersByTimeAsync(100);

      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual({
        type: 'custom',
        event: 'lofi:content',
        data: {
          kind: 'map',
          ids: ['starter'],
          paths: ['maps/starter.tmj'],
        },
      });

      handle.dispose();
    });
  });
});

describe('LAN saving (allowLan)', () => {
  const post = (remoteAddress: string, origin: string | undefined, allowLan = true) => {
    const dir = mkdtempSync(join(tmpdir(), 'lofi-lan-'));
    const req = Object.assign(Readable.from(['{"path":"maps/a.tmj","text":"{}"}']), {
      url: '/__studio/save',
      method: 'POST',
      socket: { remoteAddress },
      headers: { host: '192.168.1.10:5174', origin },
    }) as unknown as IncomingMessage;

    return new Promise<number>((done) => {
      const res = {
        statusCode: 200,
        setHeader() {},
        end() {
          rmSync(dir, { recursive: true, force: true });
          done(this.statusCode);
        },
      };
      createStudioMiddleware(dir, { allowLan })(req, res as unknown as ServerResponse, () => {});
    });
  };
  const same = 'http://192.168.1.10:5174';

  it('recognises private and Tailscale addresses only', () => {
    for (const a of ['10.0.0.5', '172.16.0.1', '::ffff:192.168.1.42', '100.102.1.1']) {
      expect(isPrivateNetworkAddress(a)).toBe(true);
    }
    for (const a of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '999.1.1.1', undefined]) {
      expect(isPrivateNetworkAddress(a)).toBe(false);
    }
  });

  it('saves from a private address on the same origin', async () => {
    expect(await post('192.168.1.42', same)).toBe(200);
  });

  it('rejects when disabled, from public addresses, or cross-origin', async () => {
    expect(await post('192.168.1.42', same, false)).toBe(403);
    expect(await post('8.8.8.8', same)).toBe(403);
    expect(await post('192.168.1.42', 'http://evil.example')).toBe(403);
    expect(await post('192.168.1.42', undefined)).toBe(403);
  });
});
