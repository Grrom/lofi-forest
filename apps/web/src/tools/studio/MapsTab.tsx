import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AssetDef } from '@lofi/shared';
import type { TiledMapJson } from '../../engine/tiled';
import { studioPanelStyles } from './CatalogPlaceholderShell';
import type { UseCatalogResult } from './useCatalog';
import {
  getProceduralAssetCanvas,
  groupAssetsByCategory,
} from './assetPreview';
import {
  MAP_TILE_LAYERS,
  canRedo,
  canUndo,
  commitMapChange,
  commitMapSnapshot,
  createMap,
  createMapHistory,
  deleteObject,
  eraseTile,
  addBiomeTrigger,
  addDoor,
  addEmitter,
  addLandmark,
  findObjectAt,
  findUnreachableLandmarks,
  setSpawn,
  toggleCollision,
  drawCollisionOverlay,
  parseMapText,
  formatAssetList,
  getTile,
  moveObject,
  paintTile,
  parseMapJson,
  placeObject,
  redoMap,
  resetMapHistory,
  serializeMapString,
  undoMap,
  type MapDocument,
  type MapHistory,
  type MapObject,
  type MapTileLayerId,
} from './mapModel';
import {
  MAP_SLOTS,
  mapFileForSlot,
  withMapSource,
  type MapManifest,
  type MapSlot,
} from '../../engine/mapSlots';

export type MapTool =
  | 'paint'
  | 'erase'
  | 'place'
  | 'collision'
  | 'biome'
  | 'spawn'
  | 'landmark'
  | 'door'
  | 'emitter';

const MAP_TOOLS: readonly { id: MapTool; label: string }[] = [
  { id: 'paint', label: 'Paint' },
  { id: 'erase', label: 'Erase' },
  { id: 'place', label: 'Place' },
  { id: 'collision', label: 'Collision' },
  { id: 'biome', label: 'Biome' },
  { id: 'spawn', label: 'Spawn' },
  { id: 'landmark', label: 'Landmark' },
  { id: 'door', label: 'Door' },
  { id: 'emitter', label: 'Emitter' },
];

export interface MapsTabProps {
  catalogState: UseCatalogResult;
  fetchFn?: typeof fetch;
}

const DEFAULT_MAP_IDS = ['starter', 'cabin'] as const;
const ZOOM_OPTIONS = [0.5, 1, 2] as const;

function sanitizeMapId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

type DragState =
  | {
      mode: 'paint';
      baseHistory: MapHistory;
      startDoc: MapDocument;
      liveDoc: MapDocument;
      gid: number;
    }
  | {
      mode: 'erase';
      baseHistory: MapHistory;
      startDoc: MapDocument;
      liveDoc: MapDocument;
    }
  | {
      mode: 'move';
      baseHistory: MapHistory;
      startDoc: MapDocument;
      liveDoc: MapDocument;
      objectId: number;
      offsetX: number;
      offsetY: number;
    };

const AssetThumb: React.FC<{ asset: AssetDef; pngRevision: number }> = ({
  asset,
  pngRevision,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (asset.visual.kind === 'png') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const srcCanvas = getProceduralAssetCanvas(asset);
    if (srcCanvas) {
      ctx.drawImage(srcCanvas, 0, 0, canvas.width, canvas.height);
    }
  }, [asset]);

  if (asset.visual.kind === 'png') {
    return (
      <img
        src={`${asset.visual.src}?v=${pngRevision}`}
        alt=""
        width={24}
        height={24}
        style={{
          width: 24,
          height: 24,
          imageRendering: 'pixelated',
          objectFit: 'contain',
          flexShrink: 0,
          background: '#14161a',
          borderRadius: 2,
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={24}
      height={24}
      style={{
        width: 24,
        height: 24,
        imageRendering: 'pixelated',
        flexShrink: 0,
        background: '#14161a',
        borderRadius: 2,
      }}
    />
  );
};

/** Studio Maps tab: catalog-driven palette, 32x32 grid map editor, prop placement, undo/redo, and .tmj open/save. */
export const MapsTab: React.FC<MapsTabProps> = ({ catalogState, fetchFn }) => {
  const { catalog, loading, error, lastEvent, refetch } = catalogState;

  const [history, setHistory] = useState<MapHistory>(() =>
    createMapHistory(createMap({ id: 'untitled', width: 20, height: 12 }))
  );
  const doc = history.present;

  const [mapIdInput, setMapIdInput] = useState<string>('untitled');
  const [newWidth, setNewWidth] = useState<number>(20);
  const [newHeight, setNewHeight] = useState<number>(12);
  const [availableMaps, setAvailableMaps] = useState<string[]>([...DEFAULT_MAP_IDS]);
  const [openTargetId, setOpenTargetId] = useState<string>('starter');
  const [activeTool, setActiveTool] = useState<MapTool>('paint');
  const [activeLayer, setActiveLayer] = useState<MapTileLayerId>('ground');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<number | null>(null);
  const [selectedBiomeId, setSelectedBiomeId] = useState<string>('');
  const [emitterRadius, setEmitterRadius] = useState<string>('');
  const [emitterVolume, setEmitterVolume] = useState<string>('');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showCollisions, setShowCollisions] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [pngRevision, setPngRevision] = useState<number>(0);
  const [imageLoadTick, setImageLoadTick] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const pngCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const doFetch = useCallback(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const fn = fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
      if (!fn) {
        return Promise.reject(new Error('Fetch API is unavailable'));
      }
      return fn(input, init);
    },
    [fetchFn]
  );

  // Invalidate cached PNG images when catalog reloads or lofi:content fires
  useEffect(() => {
    pngCacheRef.current.clear();
    setPngRevision((rev) => rev + 1);
  }, [catalog, lastEvent]);

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetDef>();
    for (const asset of catalog?.assets ?? []) {
      map.set(asset.id, asset);
    }
    return map;
  }, [catalog]);

  const assetsByGid = useMemo(() => {
    const map = new Map<number, AssetDef>();
    for (const asset of catalog?.assets ?? []) {
      if (asset.gid !== undefined) {
        map.set(asset.gid, asset);
      }
    }
    return map;
  }, [catalog]);

  const paletteGroups = useMemo(
    () => groupAssetsByCategory(catalog?.assets ?? []),
    [catalog]
  );

  const effectiveSelectedAssetId = useMemo(() => {
    if (selectedAssetId && assetsById.has(selectedAssetId)) {
      return selectedAssetId;
    }
    return catalog?.assets[0]?.id ?? null;
  }, [selectedAssetId, assetsById, catalog]);

  const selectedAsset = effectiveSelectedAssetId
    ? assetsById.get(effectiveSelectedAssetId)
    : undefined;

  const selectedObject = useMemo(
    () =>
      selectedObjectId !== null
        ? doc.objects.find((o) => o.id === selectedObjectId)
        : undefined,
    [doc.objects, selectedObjectId]
  );

  const propObjects = useMemo(
    () => doc.objects.filter((o) => o.type.toLowerCase() === 'prop' || Boolean(o.assetId)),
    [doc.objects]
  );

  // Which file the game loads for each map, as recorded in manifest.json
  const [manifest, setManifest] = useState<MapManifest | null>(null);

  const fetchManifest = useCallback(async (): Promise<MapManifest | null> => {
    try {
      const res = await doFetch(`/assets/manifest.json?t=${Date.now()}`);
      return res.ok ? ((await res.json()) as MapManifest) : null;
    } catch {
      return null;
    }
  }, [doFetch]);

  useEffect(() => {
    void fetchManifest().then(setManifest);
  }, [fetchManifest]);

  const handleUseInGame = async (slot: MapSlot, fileId: string) => {
    const fail = (why: string) =>
      setStatusMessage({ kind: 'error', text: `Failed to set the ${slot} map: ${why}` });
    // Re-read first so other manifest edits are not overwritten
    const current = await fetchManifest();
    if (!current) {
      fail('could not read manifest.json');
      return;
    }
    const next = withMapSource(current, slot, fileId);
    try {
      const res = await doFetch('/__studio/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: 'manifest.json', text: `${JSON.stringify(next, null, 2)}\n` }),
      });
      if (!res.ok) {
        fail(`HTTP ${res.status}`);
        return;
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
      return;
    }
    setManifest(next);
    setStatusMessage({
      kind: 'success',
      text: `The game now loads ${fileId}.tmj as ${slot}. Reload the game to see it.`,
    });
  };

  const refreshMapList = useCallback(async () => {
    try {
      const res = await doFetch('/__studio/maps');
      if (!res.ok) return;
      const body = (await res.json()) as { ok?: boolean; maps?: unknown };
      if (body.ok && Array.isArray(body.maps)) {
        const list = body.maps.filter((m): m is string => typeof m === 'string');
        const merged = Array.from(new Set([...DEFAULT_MAP_IDS, ...list])).sort();
        setAvailableMaps(merged);
      }
    } catch {
      // Ignore in offline/unit-test environments without dev middleware
    }
  }, [doFetch]);

  useEffect(() => {
    void refreshMapList();
  }, [refreshMapList]);

  const getPngImage = useCallback(
    (def: AssetDef): HTMLImageElement | null => {
      if (def.visual.kind !== 'png' || typeof Image === 'undefined') return null;
      const key = `${def.id}:${def.visual.src}:${pngRevision}`;
      const existing = pngCacheRef.current.get(key);
      if (existing) {
        return existing.complete && existing.naturalWidth > 0 ? existing : null;
      }
      const img = new Image();
      img.onload = () => setImageLoadTick((t) => t + 1);
      img.src = `${def.visual.src}?v=${pngRevision}`;
      pngCacheRef.current.set(key, img);
      return img.complete && img.naturalWidth > 0 ? img : null;
    },
    [pngRevision]
  );

  const drawAssetAt = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      def: AssetDef | undefined,
      dx: number,
      dy: number,
      dw: number,
      dh: number
    ) => {
      if (def?.visual.kind === 'png') {
        const img = getPngImage(def);
        if (img) {
          const sw = def.visual.frameW > 0 ? def.visual.frameW : img.naturalWidth;
          const sh = def.visual.frameH > 0 ? def.visual.frameH : img.naturalHeight;
          ctx.drawImage(img, 0, 0, sw, sh, dx, dy, dw, dh);
          return;
        }
      }
      const procCanvas = getProceduralAssetCanvas(def);
      if (procCanvas) {
        ctx.drawImage(procCanvas, dx, dy, dw, dh);
        return;
      }
      ctx.fillStyle = '#5a7852';
      ctx.fillRect(dx, dy, dw, dh);
    },
    [getPngImage]
  );

  // Render map canvas whenever document, catalog, grid, zoom, or loaded PNGs change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const tw = doc.tileWidth;
    const th = doc.tileHeight;
    const pixelW = Math.max(1, Math.round(doc.width * tw * zoom));
    const pixelH = Math.max(1, Math.round(doc.height * th * zoom));
    if (canvas.width !== pixelW) canvas.width = pixelW;
    if (canvas.height !== pixelH) canvas.height = pixelH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, 0, pixelW, pixelH);

    ctx.save();
    ctx.scale(zoom, zoom);

    const drawTileLayer = (data: number[], dimmed: boolean) => {
      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.65;
      for (let y = 0; y < doc.height; y++) {
        for (let x = 0; x < doc.width; x++) {
          const gid = data[y * doc.width + x];
          if (gid <= 0) continue;
          const def = assetsByGid.get(gid);
          const w = def?.size.w ?? tw;
          const h = def?.size.h ?? th;
          const dx = x * tw;
          const dy = (y + 1) * th - h;
          drawAssetAt(ctx, def, dx, dy, w, h);
        }
      }
      ctx.restore();
    };

    drawTileLayer(doc.layers.ground, false);
    drawTileLayer(doc.layers.decor, false);
    drawTileLayer(doc.layers.entities, false);

    // Placed prop objects Y-sorted by baseY
    const sortedProps = propObjects
      .map((obj) => {
        const def = obj.assetId ? assetsById.get(obj.assetId) : undefined;
        const propW = obj.width > 0 ? obj.width : tw;
        const propH = obj.height > 0 ? obj.height : th;
        const w = def?.size.w ?? propW;
        const h = def?.size.h ?? propH;
        const baseY = def?.baseY ?? h;
        const spriteY = obj.y + propH - h;
        const footY = spriteY + baseY;
        return { obj, def, w, h, spriteY, footY };
      })
      .sort((a, b) => a.footY - b.footY);

    for (const item of sortedProps) {
      drawAssetAt(ctx, item.def, item.obj.x, item.spriteY, item.w, item.h);
      if (item.obj.id === selectedObjectId) {
        ctx.strokeStyle = '#ffc45c';
        ctx.lineWidth = 2;
        ctx.strokeRect(item.obj.x + 1, item.spriteY + 1, item.w - 2, item.h - 2);
      }
    }

    drawTileLayer(doc.layers.canopy, activeLayer !== 'canopy');

    // Subtle outlines for non-prop markers (spawn, doors, etc.)
    for (const obj of doc.objects) {
      if (obj.type.toLowerCase() === 'prop' || obj.assetId) continue;
      if (obj.type.toLowerCase() === 'biome_trigger') continue;
      ctx.strokeStyle = 'rgba(130, 198, 224, 0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        obj.x + 0.5,
        obj.y + 0.5,
        Math.max(8, obj.width || tw) - 1,
        Math.max(8, obj.height || th) - 1
      );
    }

    if (showGrid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1 / zoom;
      for (let x = 0; x <= doc.width; x++) {
        ctx.beginPath();
        ctx.moveTo(x * tw + 0.5 / zoom, 0);
        ctx.lineTo(x * tw + 0.5 / zoom, doc.height * th);
        ctx.stroke();
      }
      for (let y = 0; y <= doc.height; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * th + 0.5 / zoom);
        ctx.lineTo(doc.width * tw, y * th + 0.5 / zoom);
        ctx.stroke();
      }
    }

    // The Collision tool always shows the overlay, even with the checkbox off
    if (showCollisions || activeTool === 'collision') {
      drawCollisionOverlay(ctx, doc);
    }

    ctx.restore();
  }, [
    showCollisions,
    activeTool,
    doc,
    catalog,
    assetsById,
    assetsByGid,
    propObjects,
    activeLayer,
    showGrid,
    zoom,
    selectedObjectId,
    pngRevision,
    imageLoadTick,
    drawAssetAt,
  ]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => undoMap(prev));
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => redoMap(prev));
  }, []);

  // Keyboard shortcuts for Undo/Redo and deleting selected prop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjectId !== null) {
        e.preventDefault();
        setHistory((prev) => commitMapChange(prev, deleteObject(prev.present, selectedObjectId)));
        setSelectedObjectId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, selectedObjectId]);

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { px: 0, py: 0, tileX: 0, tileY: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX =
      typeof e.clientX === 'number' && Number.isFinite(e.clientX) ? e.clientX : 0;
    const clientY =
      typeof e.clientY === 'number' && Number.isFinite(e.clientY) ? e.clientY : 0;
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const px = ((clientX - rect.left) * scaleX) / zoom;
    const py = ((clientY - rect.top) * scaleY) / zoom;
    const tileX = Math.floor(px / doc.tileWidth);
    const tileY = Math.floor(py / doc.tileHeight);
    return { px, py, tileX, tileY };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { px, py, tileX, tileY } = getPointerCoords(e);

    if (activeTool === 'paint') {
      if (!selectedAsset || selectedAsset.gid === undefined) {
        setStatusMessage({
          kind: 'info',
          text: 'Select a tile asset with a GID to paint on tile layers, or switch to Place.',
        });
        return;
      }
      const next = paintTile(doc, activeLayer, tileX, tileY, selectedAsset.gid);
      const baseHistory = history;
      if (next !== doc) {
        setHistory(commitMapChange(baseHistory, next));
      }
      dragRef.current = {
        mode: 'paint',
        baseHistory,
        startDoc: doc,
        liveDoc: next,
        gid: selectedAsset.gid,
      };
      return;
    }

    const snapX = tileX * doc.tileWidth;
    const snapY = tileY * doc.tileHeight;
    const inBounds = tileX >= 0 && tileY >= 0 && tileX < doc.width && tileY < doc.height;
    if (activeTool === 'collision') {
      const next = toggleCollision(doc, tileX, tileY);
      if (next !== doc) setHistory(commitMapChange(history, next));
      return;
    }
    if (activeTool === 'biome') {
      if (!inBounds) return;
      const biomeId = selectedBiomeId || catalog?.biomes[0]?.id;
      if (!biomeId) {
        setStatusMessage({ kind: 'info', text: 'No biomes in catalog to place.' });
        return;
      }
      // Click adds a 2x2 tile biome rectangle; an existing one is selected and
      // can be removed with Erase.
      const next = addBiomeTrigger(doc, biomeId, snapX, snapY, doc.tileWidth * 2, doc.tileHeight * 2);
      setHistory(commitMapChange(history, next));
      setSelectedObjectId(next.objects[next.objects.length - 1].id);
      return;
    }
    if (activeTool === 'spawn' || activeTool === 'landmark' || activeTool === 'door' || activeTool === 'emitter') {
      if (!inBounds) return;
      let next = doc;
      if (activeTool === 'spawn') next = setSpawn(doc, snapX, snapY);
      else if (activeTool === 'landmark') {
        const n = doc.objects.filter((o) => o.type === 'landmark').length + 1;
        next = addLandmark(doc, `landmark_${n}`, snapX, snapY);
      } else if (activeTool === 'door') {
        const n = doc.objects.filter((o) => o.type === 'door').length + 1;
        next = addDoor(doc, `door_${n}`, '', snapX, snapY);
      } else {
        if (!selectedAsset) {
          setStatusMessage({ kind: 'info', text: 'Select an emitter asset first.' });
          return;
        }
        next = addEmitter(doc, selectedAsset.id, snapX, snapY, {
          ...(emitterRadius ? { radius: Number(emitterRadius) } : {}),
          ...(emitterVolume ? { volume: Number(emitterVolume) } : {}),
        });
      }
      setHistory(commitMapChange(history, next));
      setSelectedObjectId(next.objects[next.objects.length - 1].id);
      return;
    }

    if (activeTool === 'erase') {
      const existingTile = getTile(doc, activeLayer, tileX, tileY);
      if (existingTile > 0) {
        const next = eraseTile(doc, activeLayer, tileX, tileY);
        const baseHistory = history;
        setHistory(commitMapChange(baseHistory, next));
        dragRef.current = {
          mode: 'erase',
          baseHistory,
          startDoc: doc,
          liveDoc: next,
        };
        return;
      }

      const hit = findObjectAt(doc, px, py, null);
      if (hit) {
        setHistory((prev) => commitMapChange(prev, deleteObject(prev.present, hit.id)));
        if (selectedObjectId === hit.id) {
          setSelectedObjectId(null);
        }
        return;
      }

      dragRef.current = {
        mode: 'erase',
        baseHistory: history,
        startDoc: doc,
        liveDoc: doc,
      };
      return;
    }

    // Place / select / move props
    const hit = findObjectAt(doc, px, py);
    if (hit) {
      setSelectedObjectId(hit.id);
      dragRef.current = {
        mode: 'move',
        baseHistory: history,
        startDoc: doc,
        liveDoc: doc,
        objectId: hit.id,
        offsetX: px - hit.x,
        offsetY: py - hit.y,
      };
      return;
    }

    if (!selectedAsset) return;
    if (tileX < 0 || tileY < 0 || tileX >= doc.width || tileY >= doc.height) return;

    const placeX = snapToGrid
      ? tileX * doc.tileWidth
      : Math.max(0, Math.round(px - selectedAsset.size.w / 2));
    const placeY = snapToGrid
      ? tileY * doc.tileHeight
      : Math.max(0, Math.round(py - selectedAsset.size.h / 2));

    const next = placeObject(doc, {
      assetId: selectedAsset.id,
      x: placeX,
      y: placeY,
      width: selectedAsset.size.w,
      height: selectedAsset.size.h,
    });
    const added = next.objects[next.objects.length - 1];
    setHistory((prev) => commitMapChange(prev, next));
    setSelectedObjectId(added.id);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { px, py, tileX, tileY } = getPointerCoords(e);

    let next = drag.liveDoc;
    if (drag.mode === 'paint') {
      next = paintTile(drag.liveDoc, activeLayer, tileX, tileY, drag.gid);
    } else if (drag.mode === 'erase') {
      next = eraseTile(drag.liveDoc, activeLayer, tileX, tileY);
    } else if (drag.mode === 'move') {
      const rawX = px - drag.offsetX;
      const rawY = py - drag.offsetY;
      const nx = snapToGrid
        ? Math.round(rawX / drag.startDoc.tileWidth) * drag.startDoc.tileWidth
        : Math.round(rawX);
      const ny = snapToGrid
        ? Math.round(rawY / drag.startDoc.tileHeight) * drag.startDoc.tileHeight
        : Math.round(rawY);
      next = moveObject(drag.liveDoc, drag.objectId, nx, ny);
    }

    if (next !== drag.liveDoc) {
      drag.liveDoc = next;
      setHistory(commitMapSnapshot(drag.baseHistory, drag.startDoc, next));
    }
  };

  const handleCanvasPointerUp = () => {
    dragRef.current = null;
  };

  const handleSelectPaletteAsset = (asset: AssetDef) => {
    setSelectedAssetId(asset.id);
    if (activeTool === 'erase') {
      setActiveTool(
        asset.category === 'terrain_tile' && asset.gid !== undefined ? 'paint' : 'place'
      );
    } else if (activeTool === 'paint' && asset.gid === undefined) {
      setActiveTool('place');
    } else if (activeTool === 'place' && asset.category === 'terrain_tile' && asset.gid !== undefined) {
      setActiveTool('paint');
    }
  };

  const handleNewMap = () => {
    const cleanId = sanitizeMapId(mapIdInput) || 'untitled';
    const w = Math.max(1, Math.min(256, Math.floor(newWidth || 20)));
    const h = Math.max(1, Math.min(256, Math.floor(newHeight || 12)));
    const fresh = createMap({ id: cleanId, width: w, height: h });
    setMapIdInput(cleanId);
    setSelectedObjectId(null);
    setTmjText(null);
    setHistory(resetMapHistory(fresh));
    setStatusMessage({ kind: 'info', text: `Created new ${w}x${h} map "${cleanId}".` });
  };

  const handleOpenMap = async (targetId: string) => {
    const cleanId = sanitizeMapId(targetId);
    if (!cleanId) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await doFetch(`/assets/maps/${cleanId}.tmj`);
      if (!res.ok) {
        setStatusMessage({
          kind: 'error',
          text: `Failed to open maps/${cleanId}.tmj (HTTP ${res.status}).`,
        });
        return;
      }
      const raw = (await res.json()) as TiledMapJson;
      const parsed = parseMapJson(raw, cleanId);
      setMapIdInput(cleanId);
      setOpenTargetId(cleanId);
      setSelectedObjectId(null);
      setTmjText(null);
      setHistory(resetMapHistory(parsed));
      setStatusMessage({
        kind: 'success',
        text: `Opened maps/${cleanId}.tmj (${parsed.width}x${parsed.height}).`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: `Failed to open maps/${cleanId}.tmj: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const unreachableLandmarks = useMemo(() => findUnreachableLandmarks(doc), [doc]);

  const handleSaveMap = async () => {
    const cleanId = sanitizeMapId(mapIdInput);
    if (!cleanId) {
      setStatusMessage({
        kind: 'error',
        text: 'Enter a valid map ID (letters, numbers, - or _) before saving.',
      });
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const relPath = `maps/${cleanId}.tmj`;
      const docToSave: MapDocument = doc.id === cleanId ? doc : { ...doc, id: cleanId };
      const text = serializeMapString(docToSave);
      const res = await doFetch('/__studio/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: relPath, text }),
      });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const payload = (await res.json()) as { error?: string };
          if (payload.error) msg = payload.error;
        } catch {}
        setStatusMessage({ kind: 'error', text: `Failed to save ${relPath}: ${msg}` });
        return;
      }
      setMapIdInput(cleanId);
      setAvailableMaps((prev) =>
        Array.from(new Set([...prev, cleanId])).sort()
      );
      setStatusMessage({
        kind: 'success',
        text:
          unreachableLandmarks.length > 0
            ? `Saved ${relPath} (warning: unreachable landmarks: ${unreachableLandmarks.join(', ')})`
            : `Saved ${relPath}`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: `Failed to save map: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  // Raw TMJ editor: `null` while closed
  const [tmjText, setTmjText] = useState<string | null>(null);
  const tmjRef = useRef<HTMLTextAreaElement>(null);

  const [assetListText, setAssetListText] = useState<string | null>(null);
  const assetListRef = useRef<HTMLTextAreaElement>(null);

  const copyText = async (text: string, area: HTMLTextAreaElement | null, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // The Clipboard API is unavailable over plain http on a LAN address
      area?.select();
      if (!area || !document.execCommand?.('copy')) {
        setStatusMessage({ kind: 'error', text: 'Copy failed. Select the text and copy it.' });
        return;
      }
    }
    setStatusMessage({ kind: 'success', text: `Copied ${label}.` });
  };

  const handleApplyTmj = () => {
    if (tmjText === null) return;
    const result = parseMapText(tmjText, doc.id);
    if (!result.ok) {
      setStatusMessage({ kind: 'error', text: result.error });
      return;
    }
    setHistory((prev) => commitMapChange(prev, result.doc));
    setSelectedObjectId(null);
    setTmjText(null);
    setStatusMessage({ kind: 'info', text: 'Applied TMJ. Save .tmj to write the file.' });
  };

  const handleDeleteSelectedProp = () => {
    if (selectedObjectId === null) return;
    setHistory((prev) => commitMapChange(prev, deleteObject(prev.present, selectedObjectId)));
    setSelectedObjectId(null);
  };

  const handleSelectedPropCoordChange = (field: 'x' | 'y', value: number) => {
    if (!selectedObject || !Number.isFinite(value)) return;
    const nx = field === 'x' ? value : selectedObject.x;
    const ny = field === 'y' ? value : selectedObject.y;
    setHistory((prev) => commitMapChange(prev, moveObject(prev.present, selectedObject.id, nx, ny)));
  };

  const renderPropRowLabel = (obj: MapObject) => {
    const def = obj.assetId ? assetsById.get(obj.assetId) : undefined;
    return def ? `${def.name} (${obj.assetId})` : obj.assetId || obj.name;
  };

  return (
    <div style={styles.shell}>
      {/* Left Sidebar: Map File & Catalog Palette */}
      <aside style={styles.sidebar}>
        <div style={styles.headerRow}>
          <h2 style={{ ...studioPanelStyles.title, margin: 0 }}>Maps</h2>
          <button
            type="button"
            style={styles.btn}
            onClick={() => void refetch()}
            disabled={loading}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {/* Map Open / New / Save */}
        <section style={styles.sideCard}>
          <div style={styles.subhead}>Map File</div>
          <label style={styles.fieldLabel}>
            Map ID
            <input
              type="text"
              aria-label="Map ID"
              value={mapIdInput}
              onChange={(e) => setMapIdInput(e.target.value)}
              style={styles.input}
            />
          </label>
          <div style={styles.btnRow}>
            <button
              type="button"
              style={styles.btnPrimary}
              onClick={() => void handleSaveMap()}
              disabled={busy}
            >
              Save .tmj
            </button>
            <button
              type="button"
              style={styles.btn}
              onClick={() => setTmjText(tmjText === null ? serializeMapString(doc) : null)}
            >
              {tmjText === null ? 'Edit TMJ' : 'Close TMJ'}
            </button>
          </div>
          <div style={{ ...styles.subhead, marginTop: 8 }}>Loaded in game</div>
          {MAP_SLOTS.map((slot) => (
            <label key={slot} style={styles.fieldLabel}>
              {slot === 'starter' ? 'World (starter)' : 'Cabin'}
              <select
                aria-label={`Game ${slot} map`}
                value={mapFileForSlot(manifest, slot)}
                disabled={!manifest}
                onChange={(e) => void handleUseInGame(slot, e.target.value)}
                style={styles.input}
              >
                {Array.from(new Set([...availableMaps, mapFileForSlot(manifest, slot)])).map((id) => (
                  <option key={id} value={id}>
                    {id}.tmj
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div style={styles.btnRow}>
            <button
              type="button"
              style={styles.btn}
              disabled={!catalog}
              onClick={() =>
                setAssetListText(
                  assetListText === null && catalog ? formatAssetList(catalog.assets) : null
                )
              }
            >
              {assetListText === null ? 'Asset list' : 'Close asset list'}
            </button>
          </div>
          {assetListText !== null && (
            <>
              <textarea
                ref={assetListRef}
                aria-label="Asset list"
                value={assetListText}
                readOnly
                wrap="off"
                style={{ ...styles.input, height: 240, marginTop: 8, fontFamily: 'monospace' }}
              />
              <div style={styles.btnRow}>
                <button
                  type="button"
                  style={styles.btn}
                  onClick={() => void copyText(assetListText, assetListRef.current, 'asset list')}
                >
                  Copy list
                </button>
              </div>
            </>
          )}
          {tmjText !== null && (
            <>
              <textarea
                ref={tmjRef}
                aria-label="TMJ source"
                value={tmjText}
                onChange={(e) => setTmjText(e.target.value)}
                spellCheck={false}
                wrap="off"
                style={{ ...styles.input, height: 320, marginTop: 8, fontFamily: 'monospace' }}
              />
              <div style={styles.btnRow}>
                <button type="button" style={styles.btn} onClick={() => void copyText(tmjText, tmjRef.current, 'TMJ')}>
                  Copy
                </button>
                <button type="button" style={styles.btnPrimary} onClick={handleApplyTmj}>
                  Apply
                </button>
              </div>
            </>
          )}

          <div style={{ ...styles.row, marginTop: 8 }}>
            <select
              aria-label="Open existing map"
              value={openTargetId}
              onChange={(e) => setOpenTargetId(e.target.value)}
              style={{ ...styles.input, flex: 1 }}
            >
              {availableMaps.map((id) => (
                <option key={id} value={id}>
                  {id}.tmj
                </option>
              ))}
            </select>
            <button
              type="button"
              style={styles.btn}
              onClick={() => void handleOpenMap(openTargetId)}
              disabled={busy}
            >
              Open
            </button>
          </div>

          <div style={{ ...styles.row, marginTop: 8 }}>
            <input
              type="number"
              aria-label="New map width"
              min={1}
              max={256}
              value={newWidth}
              onChange={(e) => setNewWidth(Number(e.target.value))}
              style={{ ...styles.input, width: 52 }}
            />
            <span style={studioPanelStyles.muted}>×</span>
            <input
              type="number"
              aria-label="New map height"
              min={1}
              max={256}
              value={newHeight}
              onChange={(e) => setNewHeight(Number(e.target.value))}
              style={{ ...styles.input, width: 52 }}
            />
            <button type="button" style={styles.btn} onClick={handleNewMap}>
              New
            </button>
          </div>
        </section>

        {/* Catalog Palette grouped by category */}
        <section style={styles.sideCard} aria-label="Asset Palette">
          <div style={styles.subhead}>
            Palette ({catalog?.assets.length ?? 0})
          </div>
          {!catalog && loading ? (
            <p style={studioPanelStyles.muted}>Loading catalog…</p>
          ) : paletteGroups.length === 0 ? (
            <p style={studioPanelStyles.muted}>No assets in catalog.</p>
          ) : (
            paletteGroups.map((group) => (
              <div
                key={group.category}
                role="group"
                aria-label={group.label}
                style={{ marginBottom: 10 }}
              >
                <div style={styles.groupHeading}>
                  {group.label} ({group.assets.length})
                </div>
                <div style={styles.paletteList}>
                  {group.assets.map((asset) => {
                    const selected = effectiveSelectedAssetId === asset.id;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        data-asset-id={asset.id}
                        aria-pressed={selected}
                        onClick={() => handleSelectPaletteAsset(asset)}
                        style={paletteItemStyle(selected)}
                      >
                        <AssetThumb asset={asset} pngRevision={pngRevision} />
                        <div style={styles.paletteMeta}>
                          <span style={styles.paletteName}>{asset.name}</span>
                          <span style={studioPanelStyles.muted}>
                            {asset.id}
                            {asset.gid !== undefined ? ` · gid ${asset.gid}` : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </section>

        {/* Catalog Biomes reference */}
        <section style={styles.sideCard} aria-label="Catalog Biomes">
          <div style={styles.subhead}>Biomes ({catalog?.biomes.length ?? 0})</div>
          {!catalog || catalog.biomes.length === 0 ? (
            <p style={studioPanelStyles.muted}>No biomes in catalog.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
              {catalog.biomes.map((biome) => (
                <li key={biome.id} style={{ fontSize: 11 }}>
                  <strong>{biome.name}</strong>{' '}
                  <span style={studioPanelStyles.muted}>({biome.id})</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>

      {/* Main Editor Area */}
      <main style={styles.main}>
        {/* Toolbar */}
        <div style={styles.toolbar}>
          <div style={styles.row} role="group" aria-label="Map Tools">
            {MAP_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                aria-pressed={activeTool === tool.id}
                onClick={() => setActiveTool(tool.id)}
                style={chipStyle(activeTool === tool.id)}
              >
                {tool.label}
              </button>
            ))}
          </div>

          {activeTool === 'biome' && (
            <select
              aria-label="Biome"
              value={selectedBiomeId}
              onChange={(e) => setSelectedBiomeId(e.target.value)}
              style={styles.input}
            >
              {(catalog?.biomes ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          {activeTool === 'emitter' && (
            <div style={styles.row}>
              <input
                aria-label="Emitter radius"
                placeholder="radius"
                value={emitterRadius}
                onChange={(e) => setEmitterRadius(e.target.value)}
                style={styles.input}
              />
              <input
                aria-label="Emitter volume"
                placeholder="volume 0-1"
                value={emitterVolume}
                onChange={(e) => setEmitterVolume(e.target.value)}
                style={styles.input}
              />
            </div>
          )}
          {unreachableLandmarks.length > 0 && (
            <div role="alert" style={{ color: '#e8c170', fontSize: 11 }}>
              Warning: unreachable landmarks: {unreachableLandmarks.join(', ')}
            </div>
          )}

          <div style={styles.row} role="group" aria-label="Tile Layer">
            <span style={studioPanelStyles.muted}>Layer:</span>
            {MAP_TILE_LAYERS.map((layer) => (
              <button
                key={layer}
                type="button"
                aria-pressed={activeLayer === layer}
                onClick={() => setActiveLayer(layer)}
                style={chipStyle(activeLayer === layer)}
              >
                {layer}
              </button>
            ))}
          </div>

          <div style={styles.row}>
            <button
              type="button"
              style={styles.btn}
              onClick={handleUndo}
              disabled={!canUndo(history)}
            >
              Undo
            </button>
            <button
              type="button"
              style={styles.btn}
              onClick={handleRedo}
              disabled={!canRedo(history)}
            >
              Redo
            </button>
          </div>

          <div style={styles.row}>
            <label style={styles.checkLabel}>
              <input
                type="checkbox"
                checked={showGrid}
                onChange={(e) => setShowGrid(e.target.checked)}
              />
              Grid 32×32
            </label>
            <label style={styles.checkLabel}>
              <input
                type="checkbox"
                checked={showCollisions}
                onChange={(e) => setShowCollisions(e.target.checked)}
              />
              Collisions
            </label>
            <label style={styles.checkLabel}>
              <input
                type="checkbox"
                checked={snapToGrid}
                onChange={(e) => setSnapToGrid(e.target.checked)}
              />
              Snap
            </label>
            <select
              aria-label="Zoom"
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              style={styles.input}
            >
              {ZOOM_OPTIONS.map((z) => (
                <option key={z} value={z}>
                  {z}x
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status / Reload / Error strip */}
        <div style={styles.statusStrip}>
          <span>
            Map: <strong>{doc.id}</strong> ({doc.width}×{doc.height} · {doc.tileWidth}×
            {doc.tileHeight}px) · Props: {propObjects.length}
          </span>
          <span>Catalog: {loading ? 'Loading…' : error ? 'Error' : 'Live'}</span>
          {lastEvent && (
            <span>
              Last reload: {lastEvent.kind}
              {lastEvent.ids.length > 0 ? ` (${lastEvent.ids.join(', ')})` : ''}
            </span>
          )}
        </div>

        {error && (
          <div role="alert" style={studioPanelStyles.errorBox}>
            {error}
          </div>
        )}
        {statusMessage && (
          <div
            role="status"
            style={
              statusMessage.kind === 'error'
                ? studioPanelStyles.errorBox
                : styles.statusOkBox
            }
          >
            {statusMessage.text}
          </div>
        )}

        {/* Canvas Viewport + Placed Props Inspector */}
        <div style={styles.workspace}>
          <div style={styles.canvasScroll}>
            <canvas
              ref={canvasRef}
              data-testid="map-builder-canvas"
              aria-label="Map canvas"
              width={doc.width * doc.tileWidth * zoom}
              height={doc.height * doc.tileHeight * zoom}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              style={{
                display: 'block',
                imageRendering: 'pixelated',
                cursor:
                  activeTool === 'erase'
                    ? 'not-allowed'
                    : activeTool === 'place'
                      ? 'grab'
                      : 'crosshair',
              }}
            />
          </div>

          {/* Right Inspector: Selected Prop & Placed Objects */}
          <aside style={styles.inspector} aria-label="Props Inspector">
            <div style={styles.subhead}>Placed Props ({propObjects.length})</div>
            {selectedObject ? (
              <div style={styles.selectedCard}>
                <div style={{ fontSize: 12, color: '#fff3a8', marginBottom: 6 }}>
                  {renderPropRowLabel(selectedObject)}
                </div>
                <div style={styles.row}>
                  <label style={styles.coordLabel}>
                    X
                    <input
                      type="number"
                      aria-label="Selected prop X"
                      value={selectedObject.x}
                      onChange={(e) =>
                        handleSelectedPropCoordChange('x', Number(e.target.value))
                      }
                      style={{ ...styles.input, width: 64 }}
                    />
                  </label>
                  <label style={styles.coordLabel}>
                    Y
                    <input
                      type="number"
                      aria-label="Selected prop Y"
                      value={selectedObject.y}
                      onChange={(e) =>
                        handleSelectedPropCoordChange('y', Number(e.target.value))
                      }
                      style={{ ...styles.input, width: 64 }}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  style={{ ...styles.btnDanger, marginTop: 8, width: '100%' }}
                  onClick={handleDeleteSelectedProp}
                >
                  Delete Prop
                </button>
              </div>
            ) : (
              <p style={studioPanelStyles.muted}>
                Use Place tool to add or select a prop on the canvas.
              </p>
            )}

            {propObjects.length > 0 && (
              <ul style={styles.propList}>
                {propObjects.map((obj) => {
                  const selected = obj.id === selectedObjectId;
                  return (
                    <li key={obj.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedObjectId(obj.id);
                          setActiveTool('place');
                        }}
                        style={propListButtonStyle(selected)}
                      >
                        <span>{renderPropRowLabel(obj)}</span>
                        <span style={studioPanelStyles.muted}>
                          ({obj.x}, {obj.y})
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
};

function chipStyle(active: boolean): React.CSSProperties {
  return {
    padding: '4px 8px',
    fontSize: 11,
    borderRadius: 4,
    border: active ? '1px solid #ffc45c' : '1px solid #3b404a',
    background: active ? '#573826' : '#2a2d38',
    color: active ? '#fff3a8' : '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
  };
}

function paletteItemStyle(selected: boolean): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    padding: '5px 7px',
    textAlign: 'left',
    borderRadius: 4,
    border: selected ? '1px solid #ffc45c' : '1px solid #2b303a',
    background: selected ? '#573826' : '#14161a',
    color: selected ? '#fff3a8' : '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
    fontSize: 11,
  };
}

function propListButtonStyle(selected: boolean): React.CSSProperties {
  return {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    padding: '4px 6px',
    borderRadius: 4,
    border: selected ? '1px solid #ffc45c' : '1px solid #2b303a',
    background: selected ? '#573826' : '#14161a',
    color: selected ? '#fff3a8' : '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
    fontSize: 11,
    textAlign: 'left',
  };
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'grid',
    gridTemplateColumns: '270px 1fr',
    height: '100%',
    minHeight: 0,
    background: '#14161a',
    color: '#e3dac9',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  sidebar: {
    padding: 12,
    borderRight: '1px solid #2b303a',
    background: '#1a1c23',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sideCard: {
    background: '#14161a',
    border: '1px solid #2b303a',
    borderRadius: 6,
    padding: 10,
  },
  subhead: {
    fontSize: 11,
    color: '#ffc45c',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  groupHeading: {
    fontSize: 11,
    color: '#9ca3ab',
    marginBottom: 4,
  },
  paletteList: {
    display: 'grid',
    gap: 4,
  },
  paletteMeta: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
  paletteName: {
    fontSize: 12,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  fieldLabel: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    fontSize: 11,
    color: '#9ca3ab',
  },
  coordLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    color: '#9ca3ab',
  },
  input: {
    padding: '4px 6px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #3b404a',
    background: '#1a1c23',
    color: '#e3dac9',
    fontFamily: 'inherit',
  },
  btnRow: {
    display: 'flex',
    gap: 6,
    marginTop: 8,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  btn: {
    padding: '4px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #4e5561',
    background: '#2a2d38',
    color: '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  btnPrimary: {
    padding: '4px 12px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #ffc45c',
    background: '#8f493b',
    color: '#fff3a8',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  btnDanger: {
    padding: '4px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #b85344',
    background: 'rgba(184, 83, 68, 0.25)',
    color: '#ffd0c7',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  main: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    minHeight: 0,
    padding: 12,
    gap: 8,
  },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    padding: '8px 10px',
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 6,
  },
  checkLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    color: '#e3dac9',
    cursor: 'pointer',
  },
  statusStrip: {
    display: 'flex',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    fontSize: 11,
    color: '#9ca3ab',
    padding: '6px 10px',
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 6,
  },
  statusOkBox: {
    padding: '8px 10px',
    borderRadius: 6,
    border: '1px solid #527551',
    background: 'rgba(82, 117, 81, 0.18)',
    color: '#d9f0d8',
    fontSize: 12,
  },
  workspace: {
    display: 'grid',
    gridTemplateColumns: '1fr 220px',
    gap: 10,
    flex: 1,
    minHeight: 0,
  },
  canvasScroll: {
    overflow: 'auto',
    border: '1px solid #2b303a',
    borderRadius: 6,
    background: '#101216',
    padding: 8,
  },
  inspector: {
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 6,
    padding: 10,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  selectedCard: {
    padding: 8,
    borderRadius: 4,
    border: '1px solid #3b404a',
    background: '#14161a',
  },
  propList: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'grid',
    gap: 4,
  },
};
