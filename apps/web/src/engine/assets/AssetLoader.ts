import { behaviorOf } from '@lofi/shared';
import { getPixelTexture } from '../art/pixelTextures';
import { setPictureOverrides } from '../art/pixelArt';
import { forgetArtTextures } from '../art/artTextures';
import { forgetTreeTextures } from '../trees/treeTextures';
import { Assets, Texture } from 'pixi.js';
import {
  validateCatalogIndex,
  type AssetDef,
  type AssetManifest,
  type BiomeDef,
  type CatalogIndex,
  type EmoteId,
  type HatId,
} from '@lofi/shared';
import type { IconAnim } from '../art/artTextures';
import {
  getEmoteAnimation,
  getEmotePlaceholder,
  getHatPlaceholder,
  getStatusAnimation,
  getPlaceholderTexture,
  getTilePlaceholder,
} from './placeholders';
import { registerProceduralGenerators } from './proceduralGenerators';

export type TextureGenerator = (def: AssetDef) => Texture;

export class AssetLoader {
  private manifest: AssetManifest | null = null;
  private catalog: CatalogIndex | null = null;
  private assetById = new Map<string, AssetDef>();
  private assetByGid = new Map<number, AssetDef>();
  private biomeById = new Map<string, BiomeDef>();
  private generators = new Map<string, TextureGenerator>();
  private textureCache = new Map<string, Texture>();
  private audioCache = new Map<string, AudioBuffer>();
  private failedAudioKeys = new Set<string>();
  private warnedKeys = new Set<string>();
  private bustSeq = 0;
  private bustTokens = new Map<string, number>();

  constructor() {
    registerProceduralGenerators(this);
  }

  public warnOnce(key: string, message: string): void {
    if (!this.warnedKeys.has(key)) {
      this.warnedKeys.add(key);
      console.warn(message);
    }
  }

  public clearCache(): void {
    this.textureCache.clear();
    this.audioCache.clear();
    this.failedAudioKeys.clear();
    this.warnedKeys.clear();
    this.bustTokens.clear();
    this.manifest = null;
    this.setCatalog(null);
  }

  public invalidate(ids: Iterable<string>): void {
    for (const id of ids) {
      const def = this.assetById.get(id);
      if (def?.visual.kind === 'png' && typeof Assets.unload === 'function') {
        void Promise.resolve(Assets.unload(def.visual.src)).catch(() => {});
      }

      const keys = [id];
      keys.push(id.startsWith('hat_') ? id.slice(4) : `hat_${id}`);
      keys.push(id.startsWith('emote_') ? id.slice(6) : `emote_${id}`);
      keys.push(id.startsWith('tile_') ? id.slice(5) : `tile_${id}`);

      const token = ++this.bustSeq;
      for (const key of keys) {
        this.textureCache.delete(key);
        this.audioCache.delete(key);
        this.failedAudioKeys.delete(key);
        this.warnedKeys.delete(key);
        this.bustTokens.set(key, token);
      }
    }
  }

  public registerGenerator(name: string, fn: TextureGenerator): void {
    this.generators.set(name, fn);
  }

  public hasGenerator(name: string): boolean {
    return this.generators.has(name);
  }

  public setCatalog(catalog: CatalogIndex | null): void {
    this.catalog = catalog;
    this.assetById.clear();
    this.assetByGid.clear();
    this.biomeById.clear();
    // Changed art: drop cached textures so they are redrawn. Not destroyed: sprites may still show them.
    if (setPictureOverrides(catalog?.assets ?? [])) {
      forgetArtTextures();
      forgetTreeTextures();
      this.textureCache.clear();
    }
    if (catalog) {
      for (const asset of catalog.assets) {
        this.assetById.set(asset.id, asset);
        if (asset.gid !== undefined) {
          this.assetByGid.set(asset.gid, asset);
        }
      }
      for (const biome of catalog.biomes) {
        this.biomeById.set(biome.id, biome);
      }
    }
  }

  public getCatalog(): CatalogIndex | null {
    return this.catalog;
  }

  public getAssetDef(id: string): AssetDef | undefined {
    return this.assetById.get(id);
  }

  public getAssetDefByGid(gid: number): AssetDef | undefined {
    return this.assetByGid.get(gid);
  }

  public getBiomeDef(id: string): BiomeDef | undefined {
    return this.biomeById.get(id);
  }

  public async loadCatalog(url = '/assets/catalog.json'): Promise<CatalogIndex | null> {
    if (this.catalog) return this.catalog;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        this.warnOnce(
          'catalog',
          `[AssetLoader] Failed to fetch catalog from "${url}" (HTTP ${res.status}).`
        );
        this.setCatalog(null);
        return null;
      }
      const raw: unknown = await res.json();
      const validated = validateCatalogIndex(raw);
      if (!validated.ok) {
        this.warnOnce(
          'catalog',
          `[AssetLoader] Malformed catalog at "${url}": ${validated.error}`
        );
        this.setCatalog(null);
        return null;
      }
      this.setCatalog(validated.value);
      return validated.value;
    } catch (err) {
      this.warnOnce(
        'catalog',
        `[AssetLoader] Error reading catalog from "${url}": ${err}`
      );
      this.setCatalog(null);
      return null;
    }
  }

  /**
   * Re-fetches and validates catalog.json for dev hot-reload.
   * On network error or malformed catalog, logs a warning and keeps the current catalog in place.
   */
  public async reloadCatalog(url = '/assets/catalog.json'): Promise<CatalogIndex | null> {
    const bustUrl = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
    try {
      const res = await fetch(bustUrl, { cache: 'no-store' });
      if (!res.ok) {
        console.warn(
          `[AssetLoader] Failed to reload catalog from "${url}" (HTTP ${res.status}); keeping existing catalog.`
        );
        return null;
      }
      const raw: unknown = await res.json();
      const validated = validateCatalogIndex(raw);
      if (!validated.ok) {
        console.warn(
          `[AssetLoader] Malformed catalog at "${url}": ${validated.error}; keeping existing catalog.`
        );
        return null;
      }
      this.setCatalog(validated.value);
      return validated.value;
    } catch (err) {
      console.warn(
        `[AssetLoader] Error reloading catalog from "${url}": ${err}; keeping existing catalog.`
      );
      return null;
    }
  }

  public setManifest(manifest: AssetManifest | null): void {
    this.manifest = manifest;
  }

  public getManifest(): AssetManifest | null {
    return this.manifest;
  }

  public async loadManifest(url = '/assets/manifest.json'): Promise<AssetManifest | null> {
    if (this.manifest) return this.manifest;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        this.warnOnce(
          'manifest',
          `[AssetLoader] Failed to fetch manifest from "${url}" (HTTP ${res.status}).`
        );
        this.manifest = null;
        return null;
      }
      const data = (await res.json()) as AssetManifest;
      this.manifest = data;
      return data;
    } catch (err) {
      this.warnOnce(
        'manifest',
        `[AssetLoader] Error reading manifest from "${url}": ${err}`
      );
      this.manifest = null;
      return null;
    }
  }

  private async loadPngTexture(
    cacheKey: string,
    src: string,
    fallback: () => Texture,
    label: string
  ): Promise<Texture> {
    const bustToken = this.bustTokens.get(cacheKey);
    const requestSrc =
      bustToken !== undefined
        ? `${src}${src.includes('?') ? '&' : '?'}v=${bustToken}`
        : src;
    try {
      const res = await fetch(requestSrc);
      if (!res.ok) {
        this.warnOnce(
          cacheKey,
          `[AssetLoader] ${label} at "${src}" returned HTTP ${res.status}. Falling back to procedural placeholder.`
        );
        const placeholder = fallback();
        this.textureCache.set(cacheKey, placeholder);
        return placeholder;
      }

      try {
        const loadedTexture = await Assets.load<Texture>(requestSrc);
        if (loadedTexture) {
          this.textureCache.set(cacheKey, loadedTexture);
          return loadedTexture;
        }
        this.warnOnce(
          cacheKey,
          `[AssetLoader] Failed to decode ${label} from "${src}": empty texture. Falling back to placeholder.`
        );
      } catch (decodeErr) {
        this.warnOnce(
          cacheKey,
          `[AssetLoader] Failed to decode ${label} from "${src}": ${decodeErr}. Falling back to placeholder.`
        );
      }

      const placeholder = fallback();
      this.textureCache.set(cacheKey, placeholder);
      return placeholder;
    } catch (fetchErr) {
      this.warnOnce(
        cacheKey,
        `[AssetLoader] Failed to fetch ${label} from "${src}": ${fetchErr}. Falling back to placeholder.`
      );
      const placeholder = fallback();
      this.textureCache.set(cacheKey, placeholder);
      return placeholder;
    }
  }

  private async resolveCatalogAssetTexture(
    def: AssetDef,
    cacheKey: string,
    fallback: () => Texture
  ): Promise<Texture> {
    if (def.visual.kind === 'png') {
      return this.loadPngTexture(
        cacheKey,
        def.visual.src,
        fallback,
        `Catalog asset "${def.id}"`
      );
    }

    if (def.visual.kind === 'pixels' && !def.visual.behavior) {
      const texture = getPixelTexture(def);
      this.textureCache.set(cacheKey, texture);
      return texture;
    }

    const generatorName = behaviorOf(def)!;
    const generator = this.generators.get(generatorName);
    if (!generator) {
      this.warnOnce(
        cacheKey,
        `[AssetLoader] Generator "${generatorName}" for asset "${def.id}" is not registered. Falling back to placeholder.`
      );
      const placeholder = fallback();
      this.textureCache.set(cacheKey, placeholder);
      return placeholder;
    }

    try {
      const texture = generator(def);
      this.textureCache.set(cacheKey, texture);
      return texture;
    } catch (err) {
      this.warnOnce(
        cacheKey,
        `[AssetLoader] Generator "${generatorName}" for asset "${def.id}" failed: ${err}. Falling back to placeholder.`
      );
      const placeholder = fallback();
      this.textureCache.set(cacheKey, placeholder);
      return placeholder;
    }
  }

  public async getHatTexture(id: HatId | string): Promise<Texture> {
    const cacheKey = `hat_${id}`;
    if (this.textureCache.has(cacheKey)) {
      return this.textureCache.get(cacheKey)!;
    }

    const fallback = () => getHatPlaceholder(id) ?? getPlaceholderTexture('none');
    const catalogDef = this.assetById.get(cacheKey) ?? this.assetById.get(id);
    if (catalogDef) {
      return this.resolveCatalogAssetTexture(catalogDef, cacheKey, fallback);
    }

    const hatEntry = this.manifest?.sprites?.hats?.find((h) => h.id === id);
    const src = hatEntry?.src;

    if (!src) {
      this.warnOnce(
        cacheKey,
        `[AssetLoader] Hat asset "${id}" not found in manifest. Falling back to procedural placeholder.`
      );
      const placeholder = fallback();
      this.textureCache.set(cacheKey, placeholder);
      return placeholder;
    }

    return this.loadPngTexture(cacheKey, src, fallback, `Hat asset "${id}"`);
  }

  public async getEmoteTexture(id: EmoteId | string): Promise<Texture> {
    const cacheKey = `emote_${id}`;
    if (this.textureCache.has(cacheKey)) {
      return this.textureCache.get(cacheKey)!;
    }

    const fallback = () => getEmotePlaceholder(id) ?? getPlaceholderTexture('heart');
    const catalogDef = this.assetById.get(cacheKey) ?? this.assetById.get(id);
    if (catalogDef) {
      return this.resolveCatalogAssetTexture(catalogDef, cacheKey, fallback);
    }

    const emoteEntry = this.manifest?.sprites?.emotes?.[id as EmoteId];
    const src = emoteEntry?.src;

    if (!src) {
      this.warnOnce(
        cacheKey,
        `[AssetLoader] Emote asset "${id}" not found in manifest. Falling back to procedural placeholder.`
      );
      const placeholder = fallback();
      this.textureCache.set(cacheKey, placeholder);
      return placeholder;
    }

    return this.loadPngTexture(cacheKey, src, fallback, `Emote asset "${id}"`);
  }

  public async getTileTexture(tileId: string | number): Promise<Texture> {
    const cacheKey = `tile_${tileId}`;
    if (this.textureCache.has(cacheKey)) {
      return this.textureCache.get(cacheKey)!;
    }
    const fallback = () => getTilePlaceholder(tileId);
    if (typeof tileId === 'string') {
      const catalogDef = this.assetById.get(cacheKey) ?? this.assetById.get(tileId);
      if (catalogDef) {
        return this.resolveCatalogAssetTexture(catalogDef, cacheKey, fallback);
      }
    }
    const placeholder = fallback();
    this.textureCache.set(cacheKey, placeholder);
    return placeholder;
  }

  public async getTexture(key: string): Promise<Texture> {
    if (this.textureCache.has(key)) {
      return this.textureCache.get(key)!;
    }

    // 1. Catalog takes precedence over legacy manifest and placeholders
    const catalogDef = this.assetById.get(key);
    if (catalogDef) {
      return this.resolveCatalogAssetTexture(
        catalogDef,
        key,
        () => getPlaceholderTexture(key)
      );
    }

    // 2. Route hats (manifest + placeholders)
    if (key.startsWith('hat_')) {
      const tex = await this.getHatTexture(key.slice(4));
      this.textureCache.set(key, tex);
      return tex;
    }
    if (this.manifest?.sprites?.hats?.some((h) => h.id === key)) {
      const tex = await this.getHatTexture(key);
      this.textureCache.set(key, tex);
      return tex;
    }

    // Route emotes (manifest + placeholders)
    if (key.startsWith('emote_')) {
      const tex = await this.getEmoteTexture(key.slice(6));
      this.textureCache.set(key, tex);
      return tex;
    }
    if (this.manifest?.sprites?.emotes?.[key as EmoteId]) {
      const tex = await this.getEmoteTexture(key);
      this.textureCache.set(key, tex);
      return tex;
    }

    // Route tiles
    if (key.startsWith('tile_')) {
      const tex = await this.getTileTexture(key.slice(5));
      this.textureCache.set(key, tex);
      return tex;
    }

    let src = '';
    if (this.manifest) {
      if (key === 'tileset_forest') {
        src = this.manifest.sprites.tileset_forest?.src;
      } else if (key === 'char_base') {
        src = this.manifest.sprites.char_base?.src;
      } else if ((this.manifest.sprites as Record<string, { src?: string }>)[key]?.src) {
        src = (this.manifest.sprites as Record<string, { src?: string }>)[key].src!;
      }
    }

    // 3. Fallback to procedural placeholder
    if (!src) {
      this.warnOnce(
        key,
        `[AssetLoader] Texture asset "${key}" not found in catalog or manifest. Falling back to procedural placeholder.`
      );
      const placeholder = getPlaceholderTexture(key);
      this.textureCache.set(key, placeholder);
      return placeholder;
    }

    return this.loadPngTexture(
      key,
      src,
      () => getPlaceholderTexture(key),
      `Texture asset "${key}"`
    );
  }

  private isAudioUrlOrPath(key: string): boolean {
    return (
      key.startsWith('/') ||
      key.startsWith('./') ||
      key.startsWith('../') ||
      key.startsWith('http://') ||
      key.startsWith('https://') ||
      key.startsWith('blob:') ||
      key.startsWith('data:') ||
      /\.(?:ogg|wav|mp3|m4a|opus|webm|aac|flac)(?:[?#].*)?$/i.test(key)
    );
  }

  public async loadAudioBuffer(
    ctx: AudioContext,
    key: string
  ): Promise<AudioBuffer | null> {
    if (this.audioCache.has(key)) {
      return this.audioCache.get(key)!;
    }
    if (this.failedAudioKeys.has(key)) {
      return null;
    }

    let src = '';
    const catalogAsset = this.catalog?.assets?.find((a) => a.id === key);
    if (catalogAsset?.emitter?.src) {
      src = catalogAsset.emitter.src;
    }

    if (!src && this.manifest) {
      const ambience = this.manifest.audio?.ambience as
        | Record<string, { src: string }>
        | undefined;
      const sfx = this.manifest.audio?.sfx as
        | Record<string, { src: string }>
        | undefined;
      const bgm = this.manifest.audio?.bgm;

      if (ambience && ambience[key]?.src) {
        src = ambience[key].src;
      } else if (sfx && sfx[key]?.src) {
        src = sfx[key].src;
      } else if (bgm) {
        const match = bgm.find((b) => b.id === key);
        if (match?.src) src = match.src;
      }
    }

    if (!src && this.isAudioUrlOrPath(key)) {
      src = key;
    }

    if (!src) {
      this.warnOnce(
        key,
        `[AssetLoader] Audio asset "${key}" not found in manifest. Falling back to null (synthesize).`
      );
      this.failedAudioKeys.add(key);
      return null;
    }

    try {
      const res = await fetch(src);
      if (!res.ok) {
        this.warnOnce(
          key,
          `[AssetLoader] Audio asset "${key}" at "${src}" returned HTTP ${res.status}. Falling back to null (synthesize).`
        );
        this.failedAudioKeys.add(key);
        return null;
      }
      const arrayBuffer = await res.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      this.audioCache.set(key, audioBuffer);
      return audioBuffer;
    } catch (err) {
      this.warnOnce(
        key,
        `[AssetLoader] Failed to load or decode audio "${key}" at "${src}": ${err}. Falling back to null (synthesize).`
      );
      this.failedAudioKeys.add(key);
      return null;
    }
  }

  // Synchronous convenience getters
  public getHatTextureSync(id: HatId | string): Texture {
    const cacheKey = `hat_${id}`;
    return this.textureCache.get(cacheKey) || getHatPlaceholder(id) || getPlaceholderTexture('none');
  }

  public getEmoteTextureSync(id: EmoteId | string): Texture {
    const cacheKey = `emote_${id}`;
    return this.textureCache.get(cacheKey) || getEmotePlaceholder(id) || getPlaceholderTexture('heart');
  }

  /**
   * How an emote moves, when it's drawn by the generated art. Null when the manifest supplies its own sprite for it:
   * that one is shown as it is.
   */
  public getEmoteAnimationSync(id: EmoteId | string): IconAnim | null {
    const anim = getEmoteAnimation(id);
    return anim && this.getEmoteTextureSync(id) === anim.textures[0] ? anim : null;
  }

  /** The same for a status icon ('book', 'coffee'). */
  public getStatusAnimationSync(id: string): IconAnim | null {
    const anim = getStatusAnimation(id);
    return anim && this.getTextureSync(id) === anim.textures[0] ? anim : null;
  }

  public getTileTextureSync(tileId: string | number): Texture {
    return this.textureCache.get(`tile_${tileId}`) || getTilePlaceholder(tileId);
  }

  public getAssetTextureSync(id: string): Texture {
    if (this.textureCache.has(id)) {
      return this.textureCache.get(id)!;
    }
    const def = this.assetById.get(id);
    if (def && def.visual.kind === 'pixels' && !def.visual.behavior) {
      const texture = getPixelTexture(def);
      this.textureCache.set(id, texture);
      return texture;
    }
    const behavior = def ? behaviorOf(def) : undefined;
    if (def && behavior) {
      const generator = this.generators.get(behavior);
      if (generator) {
        try {
          const texture = generator(def);
          this.textureCache.set(id, texture);
          return texture;
        } catch (err) {
          this.warnOnce(
            id,
            `[AssetLoader] Generator "${behavior}" for asset "${def.id}" failed: ${err}. Falling back to placeholder.`
          );
        }
      } else {
        this.warnOnce(
          id,
          `[AssetLoader] Generator "${behavior}" for asset "${def.id}" is not registered. Falling back to placeholder.`
        );
      }
    }
    return this.getTextureSync(id);
  }

  public getTextureSync(key: string): Texture {
    if (this.textureCache.has(key)) {
      return this.textureCache.get(key)!;
    }
    if (key.startsWith('hat_')) {
      return this.getHatTextureSync(key.slice(4));
    }
    if (this.manifest?.sprites?.hats?.some((h) => h.id === key)) {
      return this.getHatTextureSync(key);
    }
    if (key.startsWith('emote_')) {
      return this.getEmoteTextureSync(key.slice(6));
    }
    if (this.manifest?.sprites?.emotes?.[key as EmoteId]) {
      return this.getEmoteTextureSync(key);
    }
    if (key.startsWith('tile_')) {
      return this.getTileTextureSync(key.slice(5));
    }
    return getPlaceholderTexture(key);
  }
}

export const assetLoader = new AssetLoader();

export const loadManifest = (url?: string) => assetLoader.loadManifest(url);
export const loadCatalog = (url?: string) => assetLoader.loadCatalog(url);
export const getCatalog = () => assetLoader.getCatalog();
export const getAssetDef = (id: string) => assetLoader.getAssetDef(id);
export const getAssetDefByGid = (gid: number) => assetLoader.getAssetDefByGid(gid);
export const getBiomeDef = (id: string) => assetLoader.getBiomeDef(id);
export const registerGenerator = (name: string, fn: TextureGenerator) =>
  assetLoader.registerGenerator(name, fn);
export const invalidate = (ids: Iterable<string>) => assetLoader.invalidate(ids);
export const getTexture = (key: string) => assetLoader.getTexture(key);
export const getHatTexture = (id: HatId | string) => assetLoader.getHatTexture(id);
export const getEmoteTexture = (id: EmoteId | string) =>
  assetLoader.getEmoteTexture(id);
export const getTileTexture = (tileId: string | number) =>
  assetLoader.getTileTexture(tileId);
export const loadAudioBuffer = (ctx: AudioContext, key: string) =>
  assetLoader.loadAudioBuffer(ctx, key);
