import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  validateAssetDef,
  ASSET_CATEGORIES,
  EMITTER_KINDS,
  LIGHT_KINDS,
  type AssetCategory,
  type AssetDef,
  type AssetLightKind,
  type CollisionPoint,
  type EmitterKind,
} from '@lofi/shared';
import { picturesOf, pixelFrameAt, renderRows } from '../../engine/art/pixelArt';
import { readPixelHex } from '../spriteStudio/spriteSheetModel';
import {
  ASSET_PALETTE_SWATCHES,
  type AssetFormState,
  type PixelBuffer,
  assetPngRelPath,
  bytesToBase64,
  createDefaultLightRow,
  createEmptyAssetForm,
  defaultPngSrc,
  type AssetLightFormRow,
  defToForm,
  deleteAssetFromStudio,
  duplicateAssetForm,
  encodeRgbaToPngBase64,
  formToDef,
  formatAssetInventory,
  groupAssetsByCategory,
  hasAssetIdConflict,
  isAllowedPaletteColor,
  paintAssetPixel,
  parsePngDimensions,
  renderProceduralPreview,
  resizeRgbaBuffer,
  saveAssetToStudio,
  validateAssetForm,
  BLANK_SHAPE,
  lookOfPicture,
  type ShapeFields,
} from './assetFormModel';
import { BulkPanel } from './BulkPanel';
import { PixelEditor } from './PixelEditor';
import { pictureNames, pictureRows, replacePicture } from './pixelEditorModel';
import { ImagePixelator } from './ImagePixelator';
import type { PixelGrid, SourceImage } from './pixelateImage';
import { CollisionBox } from './CollisionBox';
import { CollisionShape, boundsOf } from './CollisionShape';
import { LightOverlay, type EditableLight } from './LightOverlay';
import { studioPanelStyles } from './CatalogPlaceholderShell';
import type { UseCatalogResult } from './useCatalog';

type BgMode = 'forest' | 'dark' | 'light' | 'checker';
type PaintTool = 'pencil' | 'eraser' | 'eyedropper';

const BG_COLORS: Record<BgMode, string> = {
  forest: '#527551',
  dark: '#14161a',
  light: '#e3dac9',
  checker: '#3b404a',
};

const ZOOM_LEVELS = [1, 2, 4, 6, 8] as const;

export interface AssetsTabProps {
  catalogState: UseCatalogResult;
  fetchFn?: typeof fetch;
  /** How an uploaded image is read; tests swap in their own. */
  decodeImageFn?: (file: File) => Promise<SourceImage>;
}

function drawRgbaToCanvas(
  canvas: HTMLCanvasElement | null,
  buffer: PixelBuffer | null,
  zoom: number,
  options?: { showGrid?: boolean }
): void {
  if (!canvas || !buffer) return;
  const w = buffer.width * zoom;
  const h = buffer.height * zoom;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;

  const off = document.createElement('canvas');
  off.width = buffer.width;
  off.height = buffer.height;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;

  offCtx.putImageData(
    new ImageData(new Uint8ClampedArray(buffer.rgba), buffer.width, buffer.height),
    0,
    0
  );
  ctx.drawImage(off, 0, 0, w, h);

  if (options?.showGrid && zoom >= 4) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= buffer.width; x++) {
      ctx.beginPath();
      ctx.moveTo(x * zoom + 0.5, 0);
      ctx.lineTo(x * zoom + 0.5, h);
      ctx.stroke();
    }
    for (let y = 0; y <= buffer.height; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * zoom + 0.5);
      ctx.lineTo(w, y * zoom + 0.5);
      ctx.stroke();
    }
  }
}

function makeBlankBuffer(w: number, h: number): PixelBuffer {
  const width = Math.max(1, Math.floor(w));
  const height = Math.max(1, Math.floor(h));
  return {
    width,
    height,
    rgba: new Uint8ClampedArray(width * height * 4),
  };
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Studio Assets tab: category-grouped catalog palette, metadata editor,
 * draggable `baseY` anchor preview, PNG import, palette-locked pixel painter,
 * and disk save/delete via `/__studio/save` and `/__studio/delete`.
 */
export const AssetsTab: React.FC<AssetsTabProps> = ({ catalogState, fetchFn, decodeImageFn }) => {
  const { catalog, loading, error: catalogError, lastEvent, refetch } = catalogState;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [originalDef, setOriginalDef] = useState<AssetDef | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [form, setForm] = useState<AssetFormState>(() => createEmptyAssetForm('new_asset', 'prop'));

  const [pixelBuffer, setPixelBuffer] = useState<PixelBuffer>(() => makeBlankBuffer(32, 32));
  const [pixelUndo, setPixelUndo] = useState<PixelBuffer[]>([]);
  const [pngDirty, setPngDirty] = useState(false);
  const [importedPngBase64, setImportedPngBase64] = useState<string | null>(null);

  const [bgMode, setBgMode] = useState<BgMode>('forest');
  const [showLights, setShowLights] = useState<boolean>(true);
  const [selectedLightIdx, setSelectedLightIdx] = useState<number>(0);
  const [previewZoom, setPreviewZoom] = useState<number>(4);
  const [paintZoom, setPaintZoom] = useState<number>(8);
  const [paintTool, setPaintTool] = useState<PaintTool>('pencil');
  const [activeColor, setActiveColor] = useState<string>(ASSET_PALETTE_SWATCHES[0]?.hex ?? '#6a8f63');
  const [mirrorPaint, setMirrorPaint] = useState(false);
  const [showPaintGrid, setShowPaintGrid] = useState(true);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  const baseYDragRef = useRef<{ startClientY: number; startBaseY: number } | null>(null);

  const groupedAssets = useMemo(
    () => groupAssetsByCategory(catalog?.assets ?? []),
    [catalog]
  );

  const existingIds = useMemo(
    () => new Set((catalog?.assets ?? []).map((asset) => asset.id)),
    [catalog]
  );

  const loadAssetIntoEditor = useCallback((asset: AssetDef) => {
    setSelectedId(asset.id);
    setOriginalDef(asset);
    setIsNewDraft(false);
    setForm(defToForm(asset));
    setValidationError(null);
    setPngDirty(false);
    setImportedPngBase64(null);
    setPixelUndo([]);

    if (asset.visual.kind === 'png') {
      const w = asset.visual.frameW;
      const h = asset.visual.frameH;
      setPixelBuffer(makeBlankBuffer(w, h));
    } else {
      setPixelBuffer(makeBlankBuffer(asset.size.w, asset.size.h));
    }
  }, []);

  // Load existing PNG pixels in browser via <img> without calling fetchFn.
  useEffect(() => {
    if (isNewDraft || !originalDef || originalDef.visual.kind !== 'png') return;
    if (typeof Image === 'undefined') return;

    let cancelled = false;
    const { src, frameW, frameH } = originalDef.visual;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth || frameW;
      const h = img.naturalHeight || frameH;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, w, h);
      setPixelBuffer({ width: w, height: h, rgba: new Uint8ClampedArray(imgData.data) });
    };
    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [isNewDraft, originalDef]);

  // Select first catalog asset on initial load or keep current selection fresh.
  useEffect(() => {
    const assets = catalog?.assets ?? [];
    if (isNewDraft) return;
    if (assets.length === 0) return;

    if (selectedId) {
      const match = assets.find((a) => a.id === selectedId);
      if (match) {
        setOriginalDef(match);
        return;
      }
    }
    loadAssetIntoEditor(assets[0]);
  }, [catalog, isNewDraft, selectedId, loadAssetIntoEditor]);

  const proceduralPreview = useMemo(() => {
    if (form.visualKind !== 'procedural') return null;
    return renderProceduralPreview(form.generator);
  }, [form.visualKind, form.generator]);

  // Animated pixel assets play in the preview on wall-clock time; named sets are picked from a list
  const [previewNow, setPreviewNow] = useState(() => Date.now());
  const [previewSet, setPreviewSet] = useState(0);
  useEffect(() => setPreviewSet(0), [selectedId]);
  // bumped by an image import, so the pixel editor starts afresh on the new picture
  const [importCount, setImportCount] = useState(0);
  useEffect(() => {
    if (!form.pixels?.frames || form.visualKind !== 'pixels') return;
    const timer = window.setInterval(() => setPreviewNow(Date.now()), 50);
    return () => window.clearInterval(timer);
  }, [form.visualKind, form.pixels]);

  const pixelPicture = form.pixels?.sets
    ? previewSet
    : form.pixels
      ? pixelFrameAt(form.pixels, previewNow)
      : 0;

  const activePreviewBuffer = useMemo<PixelBuffer | null>(() => {
    if (form.visualKind === 'pixels' && form.pixels) {
      const rows = picturesOf(form.pixels)[pixelPicture];
      if (!rows) return renderProceduralPreview(form.pixels.behavior ?? '');
      const pix = renderRows(rows, form.pixels.colors);
      return { width: pix.w, height: pix.h, rgba: new Uint8ClampedArray(pix.data) };
    }
    if (form.visualKind === 'procedural') {
      return proceduralPreview;
    }
    return pixelBuffer;
  }, [form.visualKind, form.pixels, pixelPicture, proceduralPreview, pixelBuffer]);

  // Whole asset.json editor: `null` while closed
  const [jsonText, setJsonText] = useState<string | null>(null);
  const jsonRef = useRef<HTMLTextAreaElement>(null);
  const currentJson = () => JSON.stringify(formToDef(form), null, 2);

  useEffect(() => setJsonText(null), [selectedId]);

  const handleCopyJson = async () => {
    const text = jsonText ?? currentJson();
    try {
      await navigator.clipboard.writeText(text);
      setStatusMessage('Copied asset JSON');
    } catch {
      // The Clipboard API is unavailable over plain http on a LAN address
      setJsonText(text);
      window.setTimeout(() => jsonRef.current?.select(), 0);
      setStatusMessage('Select the JSON and copy it');
    }
  };

  const [inventory, setInventory] = useState<string | null>(null);
  const inventoryRef = useRef<HTMLTextAreaElement>(null);

  const handleCopyInventory = async () => {
    try {
      await navigator.clipboard.writeText(inventory ?? '');
      setStatusMessage('Copied asset list');
    } catch {
      // The Clipboard API is unavailable over plain http on a LAN address
      inventoryRef.current?.select();
      setStatusMessage(document.execCommand?.('copy') ? 'Copied asset list' : 'Select the list and copy it');
    }
  };

  const [bulkOpen, setBulkOpen] = useState(false);

  const handleBulkSaved = async (saved: AssetDef[]) => {
    // The open form would otherwise keep the old values and overwrite the import on its next save
    const open = saved.find((def) => !isNewDraft && def.id === selectedId);
    if (open) loadAssetIntoEditor(open);
    await refetch();
  };

  const handleApplyJson = () => {
    let result;
    try {
      result = validateAssetDef(JSON.parse(jsonText ?? ''));
    } catch (err) {
      setValidationError(`Invalid JSON: ${(err as Error).message}`);
      return;
    }
    if (!result.ok) {
      setValidationError(result.error);
      return;
    }
    const def = result.value;
    // Pasting another asset must edit that one, never rename (and delete) the selected one
    if (def.id !== originalDef?.id) {
      const existing = catalog?.assets.find((a) => a.id === def.id);
      if (existing) {
        loadAssetIntoEditor(existing);
      } else {
        setSelectedId(null);
        setOriginalDef(null);
        setIsNewDraft(true);
      }
    }
    setForm(defToForm(def));
    setValidationError(null);
    setStatusMessage('Applied JSON. Save to write the file.');
  };

  // named sets and animation frames are drawn to a fixed size
  const lockPixelSize =
    form.visualKind === 'pixels' && Boolean(form.pixels?.behavior || (form.pixels?.frames?.length ?? 0) > 1);
  const pictureBeingEdited = form.visualKind === 'pixels' && form.pixels ? pictureRows(form.pixels, previewSet) : undefined;

  const handlePixelated = (grid: PixelGrid) => {
    setValidationError(null);
    setForm((prev) => {
      const base = prev.visualKind === 'pixels' && prev.pixels
        ? prev.pixels
        : { kind: 'pixels' as const, colors: {}, rows: ['.'] };
      const pixels = replacePicture(base, base === prev.pixels ? previewSet : 0, grid);
      const w = String(grid[0]!.length);
      const h = String(grid.length);
      const resized = w !== prev.sizeW || h !== prev.sizeH;
      return {
        ...prev,
        visualKind: 'pixels',
        pixels,
        ...(lockPixelSize ? {} : { sizeW: w, sizeH: h, ...(resized ? { baseY: h } : {}) }),
      };
    });
    setImportCount((n) => n + 1);
    setStatusMessage('Turned the image into pixels. Touch it up, then Save.');
  };

  useEffect(() => {
    drawRgbaToCanvas(previewCanvasRef.current, activePreviewBuffer, previewZoom);
  }, [activePreviewBuffer, previewZoom]);

  useEffect(() => {
    if (form.visualKind !== 'png') return;
    drawRgbaToCanvas(paintCanvasRef.current, pixelBuffer, paintZoom, {
      showGrid: showPaintGrid,
    });
  }, [form.visualKind, pixelBuffer, paintZoom, showPaintGrid]);

  const updateFormField = useCallback(
    <K extends keyof AssetFormState>(key: K, value: AssetFormState[K]) => {
      setValidationError(null);
      setStatusMessage(null);
      setForm((prev) => {
        const next = { ...prev, [key]: value };
        if (
          prev.visualKind === 'png' &&
          (key === 'id' || key === 'category') &&
          (prev.pngSrc === '' || prev.pngSrc === defaultPngSrc(prev.category, prev.id))
        ) {
          next.pngSrc = defaultPngSrc(next.category, next.id);
        }
        return next;
      });
    },
    []
  );

  const handleFrameDimensionChange = useCallback(
    (axis: 'pngFrameW' | 'pngFrameH', rawValue: string) => {
      updateFormField(axis, rawValue);
      const num = Number(rawValue);
      if (!Number.isInteger(num) || num <= 0 || num > 512) return;
      setPixelBuffer((prev) => {
        const nextW = axis === 'pngFrameW' ? num : prev.width;
        const nextH = axis === 'pngFrameH' ? num : prev.height;
        if (nextW === prev.width && nextH === prev.height) return prev;
        return {
          width: nextW,
          height: nextH,
          rgba: resizeRgbaBuffer(prev.rgba, prev.width, prev.height, nextW, nextH),
        };
      });
      setImportedPngBase64(null);
      setPngDirty(true);
    },
    [updateFormField]
  );

  const handleNewAsset = () => {
    const fresh = createEmptyAssetForm('', 'prop');
    setSelectedId(null);
    setOriginalDef(null);
    setIsNewDraft(true);
    setForm(fresh);
    setPixelBuffer(makeBlankBuffer(32, 32));
    setPixelUndo([]);
    setPngDirty(true);
    setImportedPngBase64(null);
    setValidationError(null);
    setStatusMessage(null);
  };

  const handleDuplicateAsset = () => {
    const currentCandidate = formToDef(form);
    const sourceDef: AssetDef = originalDef ?? currentCandidate;
    const dupForm = duplicateAssetForm(sourceDef, existingIds);

    setSelectedId(null);
    setOriginalDef(null);
    setIsNewDraft(true);
    setForm(dupForm);
    setPixelUndo([]);
    setValidationError(null);
    setStatusMessage(null);

    if (dupForm.visualKind === 'png') {
      setPngDirty(true);
      setImportedPngBase64(null);
    }
  };

  const handleReset = () => {
    setValidationError(null);
    setStatusMessage(null);
    if (originalDef) {
      loadAssetIntoEditor(originalDef);
    } else {
      handleNewAsset();
    }
  };

  const handleSave = async () => {
    setValidationError(null);
    setStatusMessage(null);

    const validated = validateAssetForm(form);
    if (!validated.ok) {
      setValidationError(validated.error);
      return;
    }

    const def = validated.value;
    const editingOriginalId = !isNewDraft && originalDef ? originalDef.id : null;
    if (hasAssetIdConflict(def.id, existingIds, editingOriginalId)) {
      setValidationError(`Asset id "${def.id}" already exists in the catalog.`);
      return;
    }

    const originalPngPath =
      !isNewDraft && originalDef?.visual.kind === 'png'
        ? assetPngRelPath(originalDef.category, originalDef.id, originalDef.visual.src)
        : null;
    const nextPngPath =
      def.visual.kind === 'png'
        ? assetPngRelPath(def.category, def.id, def.visual.src)
        : null;
    const pngPathChanged = nextPngPath !== null && nextPngPath !== originalPngPath;

    let pngBase64: string | null = null;
    if (def.visual.kind === 'png') {
      if (importedPngBase64) {
        pngBase64 = importedPngBase64;
      } else if (isNewDraft || pngDirty || pngPathChanged) {
        pngBase64 = encodeRgbaToPngBase64(
          pixelBuffer.width,
          pixelBuffer.height,
          pixelBuffer.rgba
        );
      }
    }

    setBusy(true);
    try {
      const result = await saveAssetToStudio({
        def,
        originalDef: isNewDraft ? null : originalDef,
        pngBase64,
        fetchFn,
      });
      if (!result.ok) {
        setValidationError(result.error);
        return;
      }

      setOriginalDef(result.def);
      setSelectedId(result.def.id);
      setIsNewDraft(false);
      setPngDirty(false);
      setImportedPngBase64(null);
      setStatusMessage(
        result.warnings.length > 0
          ? `Saved ${result.savedPaths.join(', ')} (Cleanup warning: ${result.warnings.join('; ')})`
          : `Saved ${result.savedPaths.join(', ')}`
      );
      await refetch();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setValidationError(null);
    setStatusMessage(null);

    if (isNewDraft || !originalDef) {
      const fallback = catalog?.assets[0];
      if (fallback) {
        loadAssetIntoEditor(fallback);
      } else {
        handleNewAsset();
      }
      setStatusMessage('Discarded unsaved draft');
      return;
    }

    setBusy(true);
    try {
      const result = await deleteAssetFromStudio(originalDef, fetchFn);
      if (!result.ok) {
        setValidationError(result.error);
        return;
      }
      setSelectedId(null);
      setOriginalDef(null);
      setIsNewDraft(false);
      setStatusMessage(`Deleted ${result.deletedPaths.join(', ')}`);
      await refetch();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportPng = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setValidationError(null);
    setStatusMessage(null);

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const dims = parsePngDimensions(bytes);
      if (!dims) {
        setValidationError('Selected file is not a valid PNG image.');
        return;
      }

      const b64 = bytesToBase64(bytes);
      setImportedPngBase64(b64);
      setPngDirty(true);
      setPixelUndo([]);

      setForm((prev) => ({
        ...prev,
        visualKind: 'png',
        pngFrameW: String(dims.width),
        pngFrameH: String(dims.height),
        sizeW: String(dims.width),
        sizeH: String(dims.height),
        baseY: String(dims.height),
      }));

      // Decode PNG pixels onto paint/preview buffer when running in a browser.
      const fallbackBuffer = makeBlankBuffer(dims.width, dims.height);
      setPixelBuffer(fallbackBuffer);

      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Image !== 'undefined') {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          const off = document.createElement('canvas');
          off.width = dims.width;
          off.height = dims.height;
          const ctx = off.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, dims.width, dims.height);
            const data = ctx.getImageData(0, 0, dims.width, dims.height);
            setPixelBuffer({
              width: dims.width,
              height: dims.height,
              rgba: new Uint8ClampedArray(data.data),
            });
          }
          URL.revokeObjectURL(objectUrl);
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
        };
        img.src = objectUrl;
      }

      setStatusMessage(`Imported PNG (${dims.width}×${dims.height})`);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePaintPointer = (e: React.PointerEvent<HTMLCanvasElement>, isStart: boolean) => {
    const canvas = paintCanvasRef.current;
    if (!canvas) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const rect = canvas.getBoundingClientRect();
    let x: number;
    let y: number;
    if (rect.width > 0 && rect.height > 0) {
      x = Math.floor(((e.clientX - rect.left) / rect.width) * pixelBuffer.width);
      y = Math.floor(((e.clientY - rect.top) / rect.height) * pixelBuffer.height);
    } else {
      x = Math.floor(e.clientX / paintZoom);
      y = Math.floor(e.clientY / paintZoom);
    }
    if (x < 0 || y < 0 || x >= pixelBuffer.width || y >= pixelBuffer.height) return;

    if (paintTool === 'eyedropper') {
      const picked = readPixelHex(
        pixelBuffer.rgba,
        x,
        y,
        pixelBuffer.width,
        pixelBuffer.height
      );
      if (picked) {
        if (isAllowedPaletteColor(picked)) {
          setActiveColor(picked.toLowerCase());
          setPaintTool('pencil');
        } else {
          setValidationError(`Color ${picked} is outside the allowed ART_PALETTE.`);
        }
      }
      return;
    }

    if (isStart) {
      setPixelUndo((prev) => [...prev.slice(-29), pixelBuffer]);
    }

    const res = paintAssetPixel(
      pixelBuffer.rgba,
      pixelBuffer.width,
      pixelBuffer.height,
      x,
      y,
      paintTool === 'eraser' ? null : activeColor,
      mirrorPaint
    );
    if (!res.ok) {
      setValidationError(res.error);
      return;
    }

    setPixelBuffer((prev) => ({ ...prev, rgba: res.rgba }));
    setImportedPngBase64(null);
    setPngDirty(true);
    setValidationError(null);
  };

  const handleUndoPaint = () => {
    if (pixelUndo.length === 0) return;
    const previous = pixelUndo[pixelUndo.length - 1];
    setPixelUndo((prev) => prev.slice(0, -1));
    setPixelBuffer(previous);
    setImportedPngBase64(null);
    setPngDirty(true);
  };

  // Trees keep a collision box and sort row per type: the picture on show picks which one is edited
  const look = lookOfPicture(Object.keys(form.pixels?.sets ?? {})[previewSet]);
  const shape: ShapeFields = look ? (form.variants?.[look] ?? BLANK_SHAPE) : form;
  const setShape = (patch: Partial<ShapeFields>) => {
    setValidationError(null);
    setStatusMessage(null);
    setForm((prev) =>
      look
        ? { ...prev, variants: { ...prev.variants, [look]: { ...BLANK_SHAPE, ...prev.variants?.[look], ...patch } } }
        : { ...prev, ...patch }
    );
  };

  /** A new outline, with the box fields kept as its bounds. */
  const setPoints = (points: CollisionPoint[]) => {
    const b = boundsOf(points);
    setShape({
      collisionPoints: points,
      collisionX: String(b.x),
      collisionY: String(b.y),
      collisionW: String(b.w),
      collisionH: String(b.h),
    });
  };

  const previewW = Math.max(1, activePreviewBuffer?.width ?? (Number(form.sizeW) || 32));
  const previewH = Math.max(1, activePreviewBuffer?.height ?? (Number(form.sizeH) || 32));
  const numericSizeH = Math.max(1, Number(form.sizeH) || previewH);
  const maxBaseY = Math.max(previewH, numericSizeH);
  const numericBaseY = clampInt(shape.baseY === '' && look ? previewH : Number(shape.baseY) || 0, 0, maxBaseY);

  const collisionOverlay = useMemo(() => {
    if (!shape.hasCollision) return null;
    const x = Number(shape.collisionX);
    const y = Number(shape.collisionY);
    const w = Number(shape.collisionW);
    const h = Number(shape.collisionH);
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    return { x, y, w, h };
  }, [
    shape.hasCollision,
    shape.collisionX,
    shape.collisionY,
    shape.collisionW,
    shape.collisionH,
  ]);

  return (
    <div style={styles.page}>
      <div style={styles.headerRow}>
        <div style={styles.titleGroup}>
          <h2 style={studioPanelStyles.title}>Assets</h2>
          <button type="button" style={studioPanelStyles.button} onClick={handleNewAsset}>
            + New Asset
          </button>
          <button
            type="button"
            style={styles.secondaryBtn}
            onClick={handleDuplicateAsset}
            disabled={!originalDef && !isNewDraft}
          >
            Duplicate
          </button>
          <button
            type="button"
            style={styles.secondaryBtn}
            disabled={!catalog}
            onClick={() =>
              setInventory(inventory === null && catalog ? formatAssetInventory(catalog.assets) : null)
            }
          >
            {inventory === null ? 'Asset list' : 'Close list'}
          </button>
          <button type="button" style={styles.secondaryBtn} onClick={() => void handleCopyJson()}>
            Copy JSON
          </button>
          <button
            type="button"
            style={styles.secondaryBtn}
            onClick={() => setJsonText(jsonText === null ? currentJson() : null)}
          >
            {jsonText === null ? 'Edit JSON' : 'Close JSON'}
          </button>
          <button
            type="button"
            style={styles.secondaryBtn}
            disabled={!catalog}
            onClick={() => setBulkOpen(!bulkOpen)}
          >
            {bulkOpen ? 'Close bulk' : 'Bulk edit'}
          </button>
          <button
            type="button"
            style={styles.dangerBtn}
            onClick={() => void handleDelete()}
            disabled={busy || (!originalDef && !isNewDraft)}
          >
            Delete
          </button>
        </div>

        <div style={styles.statusInline}>
          <span>Status: {loading ? 'Loading…' : catalogError ? 'Error' : 'Live'}</span>
          {catalog && (
            <span>
              {catalog.assets.length} assets · {catalog.diagnostics.length} diagnostics
            </span>
          )}
          {lastEvent && (
            <span>
              Last reload: {lastEvent.kind}
              {lastEvent.ids.length > 0 ? ` (${lastEvent.ids.join(', ')})` : ''}
            </span>
          )}
          <button
            type="button"
            style={styles.secondaryBtn}
            onClick={() => void refetch()}
            disabled={loading}
          >
            Refresh
          </button>
        </div>
      </div>

      {catalogError && (
        <div role="alert" style={studioPanelStyles.errorBox}>
          {catalogError}
        </div>
      )}

      <div style={styles.workspace}>
        {/* Left Sidebar: Palette grouped by category */}
        <aside style={styles.sidebar} aria-label="Asset catalog">
          {!catalog && loading ? (
            <p style={studioPanelStyles.muted}>Loading catalog…</p>
          ) : groupedAssets.length === 0 ? (
            <p style={studioPanelStyles.muted}>No assets in catalog.</p>
          ) : (
            groupedAssets.map((group) => (
              <div key={group.category} style={styles.catGroup}>
                <div style={styles.catHeader}>
                  {group.category} ({group.assets.length})
                </div>
                <div style={styles.catList}>
                  {group.assets.map((asset) => {
                    const selected = !isNewDraft && selectedId === asset.id;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => loadAssetIntoEditor(asset)}
                        style={assetItemStyle(selected)}
                      >
                        <div style={styles.assetItemName}>{asset.name}</div>
                        <div style={studioPanelStyles.muted}>
                          {asset.id} · {asset.visual.kind}
                          {asset.gid !== undefined ? ` · gid ${asset.gid}` : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </aside>

        {/* Center Pane: Preview with baseY drag marker + Visual editor */}
        <main style={styles.center}>
          <section style={studioPanelStyles.card}>
            <div style={styles.toolbar}>
              <strong style={{ fontSize: 13 }}>
                Preview ({previewW}×{previewH})
              </strong>
              <div style={styles.row}>
                <span style={studioPanelStyles.muted}>Zoom:</span>
                {ZOOM_LEVELS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    style={chipStyle(previewZoom === z)}
                    onClick={() => setPreviewZoom(z)}
                  >
                    {z}x
                  </button>
                ))}
                <span style={{ ...studioPanelStyles.muted, marginLeft: 6 }}>Bg:</span>
                {(['forest', 'dark', 'light', 'checker'] as BgMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    style={chipStyle(bgMode === mode)}
                    onClick={() => setBgMode(mode)}
                  >
                    {mode}
                  </button>
                ))}
                {form.lights.length > 0 && (
                  <button
                    type="button"
                    style={{ ...chipStyle(showLights), marginLeft: 6 }}
                    onClick={() => setShowLights((v) => !v)}
                  >
                    Lights: {showLights ? 'ON' : 'OFF'}
                  </button>
                )}
              </div>
            </div>

            <div style={{ ...styles.previewStage, background: BG_COLORS[bgMode] }}>
              <div
                style={{
                  position: 'relative',
                  width: previewW * previewZoom,
                  height: previewH * previewZoom,
                  margin:
                    showLights && form.lights.length > 0
                      ? Math.min(180, Math.max(32, Math.max(...form.lights.map((l) => Number(l.radius) || 32)) * previewZoom * 0.6))
                      : 0,
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  width={previewW * previewZoom}
                  height={previewH * previewZoom}
                  style={{
                    display: 'block',
                    width: previewW * previewZoom,
                    height: previewH * previewZoom,
                    imageRendering: 'pixelated',
                    border: '1px solid rgba(255,255,255,0.18)',
                  }}
                />
                {shape.hasCollision && shape.collisionPoints && (
                  <CollisionShape
                    points={shape.collisionPoints}
                    zoom={previewZoom}
                    width={previewW}
                    height={previewH}
                    onChange={setPoints}
                  />
                )}
                {collisionOverlay && !shape.collisionPoints && (
                  <CollisionBox
                    box={collisionOverlay}
                    zoom={previewZoom}
                    width={previewW}
                    height={previewH}
                    onChange={(box) => {
                      setShape({ collisionX: String(box.x) });
                      setShape({ collisionY: String(box.y) });
                      setShape({ collisionW: String(box.w) });
                      setShape({ collisionH: String(box.h) });
                    }}
                  />
                )}
                {showLights && form.lights.length > 0 && (
                  <LightOverlay
                    lights={form.lights.map((row): EditableLight => ({
                      kind: row.kind,
                      x: Number.isFinite(Number(row.x)) ? Number(row.x) : 0,
                      y: Number.isFinite(Number(row.y)) ? Number(row.y) : 0,
                      radius: Number.isFinite(Number(row.radius)) && Number(row.radius) > 0 ? Number(row.radius) : 32,
                      color: row.color || '#ff9d42',
                      intensity: Number.isFinite(Number(row.intensity)) && row.intensity.trim() !== '' ? Number(row.intensity) : 1,
                      spillDx: row.spillDx.trim() !== '' && Number.isFinite(Number(row.spillDx)) ? Number(row.spillDx) : undefined,
                      spillDy: row.spillDy.trim() !== '' && Number.isFinite(Number(row.spillDy)) ? Number(row.spillDy) : undefined,
                    }))}
                    selectedIndex={Math.min(selectedLightIdx, Math.max(0, form.lights.length - 1))}
                    zoom={previewZoom}
                    onSelect={(idx) => setSelectedLightIdx(idx)}
                    onChange={(idx, updated) => {
                      updateFormField(
                        'lights',
                        form.lights.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                x: String(updated.x),
                                y: String(updated.y),
                                radius: String(updated.radius),
                                spillDx: updated.spillDx !== undefined ? String(updated.spillDx) : row.spillDx,
                                spillDy: updated.spillDy !== undefined ? String(updated.spillDy) : row.spillDy,
                              }
                            : row
                        )
                      );
                    }}
                  />
                )}
                {/* Draggable baseY anchor line */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="baseY anchor"
                  aria-valuemin={0}
                  aria-valuemax={maxBaseY}
                  aria-valuenow={numericBaseY}
                  data-testid="basey-marker"
                  onPointerDown={(e) => {
                    if (!Number.isFinite(e.clientY)) return;
                    baseYDragRef.current = {
                      startClientY: e.clientY,
                      startBaseY: numericBaseY,
                    };
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const drag = baseYDragRef.current;
                    if (!drag || !Number.isFinite(e.clientY)) return;
                    const deltaPx = e.clientY - drag.startClientY;
                    const nextY = clampInt(
                      drag.startBaseY + deltaPx / previewZoom,
                      0,
                      maxBaseY
                    );
                    setShape({ baseY: String(nextY) });
                  }}
                  onPointerUp={() => {
                    baseYDragRef.current = null;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setShape({ baseY: String(clampInt(numericBaseY - 1, 0, maxBaseY)) });
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setShape({ baseY: String(clampInt(numericBaseY + 1, 0, maxBaseY)) });
                    }
                  }}
                  style={{
                    position: 'absolute',
                    left: -6,
                    right: -6,
                    top: numericBaseY * previewZoom - 6,
                    height: 12,
                    cursor: 'ns-resize',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: 2,
                      background: '#ffc45c',
                      boxShadow: '0 0 2px #14161a',
                    }}
                  />
                  <span style={styles.baseYBadge}>baseY: {numericBaseY}</span>
                </div>
              </div>
            </div>
          </section>

          {inventory !== null && (
            <section style={studioPanelStyles.card}>
              <h3 style={studioPanelStyles.sectionTitle}>Asset list</h3>
              <textarea
                ref={inventoryRef}
                aria-label="Asset list"
                value={inventory}
                readOnly
                wrap="off"
                style={{ ...styles.input, width: '100%', height: 280, fontFamily: 'monospace' }}
              />
              <button type="button" style={styles.secondaryBtn} onClick={() => void handleCopyInventory()}>
                Copy list
              </button>
            </section>
          )}

          {bulkOpen && catalog && (
            <BulkPanel assets={catalog.assets} fetchFn={fetchFn} onSaved={handleBulkSaved} />
          )}

          {jsonText !== null && (
            <section style={studioPanelStyles.card}>
              <h3 style={studioPanelStyles.sectionTitle}>asset.json</h3>
              <textarea
                ref={jsonRef}
                aria-label="Asset JSON"
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                spellCheck={false}
                wrap="off"
                style={{ ...styles.input, width: '100%', height: 280, fontFamily: 'monospace' }}
              />
              <button type="button" style={styles.secondaryBtn} onClick={handleApplyJson}>
                Apply
              </button>
            </section>
          )}

          {/* Visual section: Procedural read-only OR PNG import & pixel paint */}
          <section style={studioPanelStyles.card}>
            <h3 style={studioPanelStyles.sectionTitle}>
              Visual ({form.visualKind})
            </h3>

            {form.visualKind !== 'procedural' && (
              <div style={{ marginBottom: 8 }}>
                <ImagePixelator
                  key={`${selectedId}:${previewSet}`}
                  width={pictureBeingEdited?.[0]?.length ?? clampInt(Number(form.sizeW) || 32, 1, 256)}
                  height={pictureBeingEdited?.length ?? clampInt(Number(form.sizeH) || 32, 1, 256)}
                  lockSize={lockPixelSize}
                  onApply={handlePixelated}
                  decode={decodeImageFn}
                />
              </div>
            )}

            {form.visualKind === 'pixels' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                <p style={{ ...studioPanelStyles.muted, margin: 0 }}>
                  Pixel art. Draw below, then Save Asset to write it.
                </p>
                {form.pixels && pictureNames(form.pixels).length > 1 && (
                  <label style={styles.label}>
                    Picture
                    <select
                      aria-label="Preview picture"
                      value={previewSet}
                      onChange={(e) => setPreviewSet(Number(e.target.value))}
                      style={styles.input}
                    >
                      {pictureNames(form.pixels).map((name, i) => (
                        <option key={name} value={i}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {form.pixels && (
                  // a fresh editor (and undo history) for each asset and picture
                  <PixelEditor
                    key={`${selectedId}:${previewSet}:${importCount}`}
                    visual={form.pixels}
                    picture={previewSet}
                    background={BG_COLORS[bgMode]}
                    onChange={(pixels) => updateFormField('pixels', pixels)}
                  />
                )}
              </div>
            ) : form.visualKind === 'procedural' ? (
              <div style={styles.fieldGrid}>
                <div style={styles.field}>
                  <label htmlFor="asset-generator" style={styles.label}>
                    Generator (read-only)
                  </label>
                  <input
                    id="asset-generator"
                    type="text"
                    readOnly
                    value={form.generator}
                    style={{ ...styles.input, color: '#9ca3ab', cursor: 'not-allowed' }}
                  />
                </div>
                <p style={{ ...studioPanelStyles.muted, margin: 0 }}>
                  Procedural assets are drawn by engine code. Duplicate or create a new asset to author PNG art.
                </p>
              </div>
            ) : (
              <div>
                <div style={styles.fieldRow}>
                  <div style={{ ...styles.field, flex: 2 }}>
                    <label htmlFor="asset-png-src" style={styles.label}>
                      PNG Src
                    </label>
                    <input
                      id="asset-png-src"
                      type="text"
                      value={form.pngSrc}
                      onChange={(e) => updateFormField('pngSrc', e.target.value)}
                      style={styles.input}
                    />
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-frame-w" style={styles.label}>
                      Frame W
                    </label>
                    <input
                      id="asset-frame-w"
                      type="number"
                      min={1}
                      value={form.pngFrameW}
                      onChange={(e) => handleFrameDimensionChange('pngFrameW', e.target.value)}
                      style={styles.input}
                    />
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-frame-h" style={styles.label}>
                      Frame H
                    </label>
                    <input
                      id="asset-frame-h"
                      type="number"
                      min={1}
                      value={form.pngFrameH}
                      onChange={(e) => handleFrameDimensionChange('pngFrameH', e.target.value)}
                      style={styles.input}
                    />
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-frames" style={styles.label}>
                      Frames
                    </label>
                    <input
                      id="asset-frames"
                      type="number"
                      min={1}
                      placeholder="1"
                      value={form.pngFrames}
                      onChange={(e) => updateFormField('pngFrames', e.target.value)}
                      style={styles.input}
                    />
                  </div>
                </div>

                <div style={{ ...styles.toolbar, marginTop: 10 }}>
                  <label style={styles.fileLabel}>
                    <span>Import PNG:</span>
                    <input
                      type="file"
                      accept="image/png"
                      aria-label="Import PNG"
                      onChange={(e) => void handleImportPng(e)}
                      style={{ fontSize: 11, color: '#e3dac9' }}
                    />
                  </label>
                </div>

                <div style={{ ...styles.toolbar, marginTop: 8 }}>
                  <div style={styles.row}>
                    {(['pencil', 'eraser', 'eyedropper'] as PaintTool[]).map((tool) => (
                      <button
                        key={tool}
                        type="button"
                        style={chipStyle(paintTool === tool)}
                        onClick={() => setPaintTool(tool)}
                      >
                        {tool}
                      </button>
                    ))}
                    <label style={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={mirrorPaint}
                        onChange={(e) => setMirrorPaint(e.target.checked)}
                      />
                      Mirror X
                    </label>
                    <label style={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={showPaintGrid}
                        onChange={(e) => setShowPaintGrid(e.target.checked)}
                      />
                      Grid
                    </label>
                  </div>
                  <div style={styles.row}>
                    <button
                      type="button"
                      style={styles.secondaryBtn}
                      onClick={handleUndoPaint}
                      disabled={pixelUndo.length === 0}
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      style={styles.secondaryBtn}
                      onClick={() => {
                        setPixelUndo((prev) => [...prev.slice(-29), pixelBuffer]);
                        setPixelBuffer(makeBlankBuffer(pixelBuffer.width, pixelBuffer.height));
                        setImportedPngBase64(null);
                        setPngDirty(true);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div style={{ ...styles.paintWrap, background: BG_COLORS[bgMode] }}>
                  <canvas
                    ref={paintCanvasRef}
                    aria-label="Asset pixel paint canvas"
                    width={pixelBuffer.width * paintZoom}
                    height={pixelBuffer.height * paintZoom}
                    onPointerDown={(e) => {
                      paintingRef.current = true;
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      handlePaintPointer(e, true);
                    }}
                    onPointerMove={(e) => {
                      if (paintingRef.current) handlePaintPointer(e, false);
                    }}
                    onPointerUp={() => {
                      paintingRef.current = false;
                    }}
                    style={{
                      display: 'block',
                      width: pixelBuffer.width * paintZoom,
                      height: pixelBuffer.height * paintZoom,
                      imageRendering: 'pixelated',
                      cursor: 'crosshair',
                      border: '1px solid #3b404a',
                    }}
                  />
                </div>

                <div style={{ marginTop: 10 }}>
                  <div style={{ ...studioPanelStyles.muted, marginBottom: 6 }}>
                    Palette (@lofi/shared ART_PALETTE only) — Active:{' '}
                    <code>{activeColor}</code>
                  </div>
                  <div style={styles.swatchGrid} role="group" aria-label="Asset paint palette">
                    {ASSET_PALETTE_SWATCHES.map((swatch) => (
                      <button
                        key={`${swatch.group}.${swatch.name}`}
                        type="button"
                        title={`${swatch.group}.${swatch.name} (${swatch.hex})`}
                        aria-label={`Color ${swatch.group}.${swatch.name} ${swatch.hex}`}
                        data-color={swatch.hex}
                        onClick={() => {
                          setActiveColor(swatch.hex);
                          setPaintTool('pencil');
                        }}
                        style={{
                          ...styles.swatchBtn,
                          background: swatch.hex,
                          outline:
                            activeColor === swatch.hex && paintTool !== 'eraser'
                              ? '2px solid #ffc45c'
                              : '1px solid #3b404a',
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </main>

        {/* Right Pane: Asset metadata form */}
        <aside style={styles.formPane}>
          <div style={styles.toolbar}>
            <strong style={{ fontSize: 13 }}>
              {isNewDraft ? 'New Asset' : `Edit: ${originalDef?.id ?? form.id}`}
            </strong>
            <div style={styles.row}>
              <button
                type="button"
                style={styles.secondaryBtn}
                onClick={handleReset}
                disabled={busy}
              >
                Reset
              </button>
              <button
                type="button"
                style={studioPanelStyles.button}
                onClick={() => void handleSave()}
                disabled={busy}
              >
                {busy ? 'Saving…' : 'Save Asset'}
              </button>
            </div>
          </div>

          {validationError && (
            <div role="alert" style={studioPanelStyles.errorBox}>
              {validationError}
            </div>
          )}

          {statusMessage && (
            <div role="status" style={styles.successBox}>
              {statusMessage}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSave();
            }}
            style={styles.formScroll}
          >
            {/* Identity */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Identity</legend>
              <div style={styles.fieldGrid}>
                <div style={styles.field}>
                  <label htmlFor="asset-id" style={styles.label}>
                    ID
                  </label>
                  <input
                    id="asset-id"
                    type="text"
                    value={form.id}
                    onChange={(e) => updateFormField('id', e.target.value)}
                    placeholder="e.g. cozy_lantern"
                    style={styles.input}
                  />
                </div>
                <div style={styles.field}>
                  <label htmlFor="asset-name" style={styles.label}>
                    Name
                  </label>
                  <input
                    id="asset-name"
                    type="text"
                    value={form.name}
                    onChange={(e) => updateFormField('name', e.target.value)}
                    placeholder="e.g. Cozy Lantern"
                    style={styles.input}
                  />
                </div>
                <div style={styles.fieldRow}>
                  <div style={styles.field}>
                    <label htmlFor="asset-category" style={styles.label}>
                      Category
                    </label>
                    <select
                      id="asset-category"
                      value={form.category}
                      onChange={(e) =>
                        updateFormField('category', e.target.value as AssetCategory)
                      }
                      style={styles.input}
                    >
                      {ASSET_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-gid" style={styles.label}>
                      GID
                    </label>
                    <input
                      id="asset-gid"
                      type="number"
                      min={1}
                      placeholder="none"
                      value={form.gid}
                      onChange={(e) => updateFormField('gid', e.target.value)}
                      style={styles.input}
                    />
                  </div>
                </div>
              </div>
            </fieldset>

            {/* Spatial */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Spatial & Anchor</legend>
              <div style={styles.fieldRow}>
                <div style={styles.field}>
                  <label htmlFor="asset-size-w" style={styles.label}>
                    Width
                  </label>
                  <input
                    id="asset-size-w"
                    type="number"
                    min={1}
                    value={form.sizeW}
                    onChange={(e) => updateFormField('sizeW', e.target.value)}
                    style={styles.input}
                  />
                </div>
                <div style={styles.field}>
                  <label htmlFor="asset-size-h" style={styles.label}>
                    Height
                  </label>
                  <input
                    id="asset-size-h"
                    type="number"
                    min={1}
                    value={form.sizeH}
                    onChange={(e) => updateFormField('sizeH', e.target.value)}
                    style={styles.input}
                  />
                </div>
                <div style={styles.field}>
                  <label htmlFor="asset-base-y" style={styles.label}>
                    baseY
                  </label>
                  <input
                    id="asset-base-y"
                    type="number"
                    min={0}
                    value={shape.baseY}
                    onChange={(e) => setShape({ baseY: e.target.value })}
                    style={styles.input}
                  />
                </div>
              </div>
            </fieldset>

            {/* Collision */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Collision Box{look ? ` (${look})` : ''}</legend>
              {look && (
                <p style={{ ...studioPanelStyles.muted, margin: '0 0 6px' }}>
                  Each tree type has its own box and baseY. Choose the type in Picture, under Visual.
                </p>
              )}
              <label style={styles.checkLabel}>
                <input
                  type="checkbox"
                  checked={shape.hasCollision}
                  onChange={(e) => setShape({ hasCollision: e.target.checked })}
                />
                Enable collision box
              </label>
              {shape.hasCollision && (
                <p style={{ ...studioPanelStyles.muted, margin: '6px 0 0' }}>
                  {shape.collisionPoints
                    ? 'Drag squares to move corners and round dots to add them. Double-click a corner to remove it.'
                    : 'Drag the box on the preview to move it, or its handles to resize.'}
                </p>
              )}
              {collisionOverlay && (
                <button
                  type="button"
                  style={{ ...styles.secondaryBtn, marginTop: 8 }}
                  onClick={() => {
                    if (shape.collisionPoints) {
                      setShape({ collisionPoints: undefined });
                      return;
                    }
                    const { x, y, w, h } = collisionOverlay;
                    setPoints([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
                  }}
                >
                  {shape.collisionPoints ? 'Back to box' : 'Make free shape'}
                </button>
              )}
              {shape.hasCollision && (
                <div style={{ ...styles.fieldRow, marginTop: 8 }}>
                  <div style={styles.field}>
                    <label htmlFor="asset-col-x" style={styles.label}>
                      Col X
                    </label>
                    <input
                      id="asset-col-x"
                      type="number"
                      value={shape.collisionX}
                      disabled={!!shape.collisionPoints}
                      onChange={(e) => setShape({ collisionX: e.target.value })}
                      style={styles.input}
                    />
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-col-y" style={styles.label}>
                      Col Y
                    </label>
                    <input
                      id="asset-col-y"
                      type="number"
                      value={shape.collisionY}
                      disabled={!!shape.collisionPoints}
                      onChange={(e) => setShape({ collisionY: e.target.value })}
                      style={styles.input}
                    />
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-col-w" style={styles.label}>
                      Col W
                    </label>
                    <input
                      id="asset-col-w"
                      type="number"
                      min={1}
                      value={shape.collisionW}
                      disabled={!!shape.collisionPoints}
                      onChange={(e) => setShape({ collisionW: e.target.value })}
                      style={styles.input}
                    />
                  </div>
                  <div style={styles.field}>
                    <label htmlFor="asset-col-h" style={styles.label}>
                      Col H
                    </label>
                    <input
                      id="asset-col-h"
                      type="number"
                      min={1}
                      value={shape.collisionH}
                      disabled={!!shape.collisionPoints}
                      onChange={(e) => setShape({ collisionH: e.target.value })}
                      style={styles.input}
                    />
                  </div>
                </div>
              )}
            </fieldset>

            {/* Interaction */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Interaction</legend>
              <div style={styles.row}>
                <label style={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={form.sittable}
                    onChange={(e) => updateFormField('sittable', e.target.checked)}
                  />
                  Sittable
                </label>
                <label style={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={form.toggleable}
                    onChange={(e) => updateFormField('toggleable', e.target.checked)}
                  />
                  Toggleable
                </label>
              </div>
            </fieldset>

            {/* Spatial Audio Emitter */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Emitter Defaults</legend>
              <label style={styles.checkLabel}>
                <input
                  type="checkbox"
                  checked={form.hasEmitter}
                  onChange={(e) => updateFormField('hasEmitter', e.target.checked)}
                />
                Enable spatial audio emitter
              </label>
              {form.hasEmitter && (
                <div style={{ ...styles.fieldGrid, marginTop: 8 }}>
                  <div style={styles.fieldRow}>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-kind" style={styles.label}>
                        Kind
                      </label>
                      <select
                        id="asset-em-kind"
                        value={form.emitterKind}
                        onChange={(e) =>
                          updateFormField('emitterKind', e.target.value as EmitterKind)
                        }
                        style={styles.input}
                      >
                        {EMITTER_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {kind}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-radius" style={styles.label}>
                        Radius
                      </label>
                      <input
                        id="asset-em-radius"
                        type="number"
                        min={1}
                        value={form.emitterRadius}
                        onChange={(e) => updateFormField('emitterRadius', e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-falloff" style={styles.label}>
                        Falloff
                      </label>
                      <input
                        id="asset-em-falloff"
                        type="number"
                        min={0}
                        step={0.1}
                        value={form.emitterFalloff}
                        onChange={(e) => updateFormField('emitterFalloff', e.target.value)}
                        style={styles.input}
                      />
                    </div>
                  </div>

                  <div style={styles.fieldRow}>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-vol" style={styles.label}>
                        Volume (0–1)
                      </label>
                      <input
                        id="asset-em-vol"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={form.emitterVolume}
                        onChange={(e) => updateFormField('emitterVolume', e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-pan" style={styles.label}>
                        Pan (0–1)
                      </label>
                      <input
                        id="asset-em-pan"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={form.emitterPan}
                        onChange={(e) => updateFormField('emitterPan', e.target.value)}
                        style={styles.input}
                      />
                    </div>
                  </div>

                  <div style={styles.fieldRow}>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-offset" style={styles.label}>
                        Var Offset
                      </label>
                      <input
                        id="asset-em-offset"
                        type="number"
                        min={0}
                        step={0.05}
                        value={form.emitterVariationOffset}
                        onChange={(e) =>
                          updateFormField('emitterVariationOffset', e.target.value)
                        }
                        style={styles.input}
                      />
                    </div>
                    <div style={styles.field}>
                      <label htmlFor="asset-em-pitch" style={styles.label}>
                        Var Pitch
                      </label>
                      <input
                        id="asset-em-pitch"
                        type="number"
                        min={0}
                        step={0.05}
                        value={form.emitterVariationPitch}
                        onChange={(e) =>
                          updateFormField('emitterVariationPitch', e.target.value)
                        }
                        style={styles.input}
                      />
                    </div>
                  </div>

                  <div style={styles.field}>
                    <label htmlFor="asset-em-src" style={styles.label}>
                      Audio Src (optional)
                    </label>
                    <input
                      id="asset-em-src"
                      type="text"
                      placeholder="/assets/audio/..."
                      value={form.emitterSrc}
                      onChange={(e) => updateFormField('emitterSrc', e.target.value)}
                      style={styles.input}
                    />
                  </div>
                </div>
              )}
            </fieldset>

            {/* Light Emitters */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Lights ({form.lights.length})</legend>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {form.lights.map((light, idx) => {
                  const updateLight = <K extends keyof AssetLightFormRow>(
                    field: K,
                    value: AssetLightFormRow[K]
                  ) => {
                    const next = form.lights.map((row, i) =>
                      i === idx ? { ...row, [field]: value } : row
                    );
                    updateFormField('lights', next);
                  };
                  return (
                    <div
                      key={idx}
                      onClick={() => setSelectedLightIdx(idx)}
                      style={{
                        border: idx === selectedLightIdx ? '1px solid #ffc45c' : '1px solid #354035',
                        borderRadius: 6,
                        padding: 8,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 11, fontWeight: 600, color: '#c8d8c8' }}>
                          Light #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateFormField(
                              'lights',
                              form.lights.filter((_, i) => i !== idx)
                            )
                          }
                          style={styles.smallBtn}
                        >
                          Remove
                        </button>
                      </div>
                      <div style={styles.fieldRow}>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-kind-${idx}`} style={styles.label}>
                            Kind
                          </label>
                          <select
                            id={`asset-light-kind-${idx}`}
                            value={light.kind}
                            onChange={(e) => updateLight('kind', e.target.value as AssetLightKind)}
                            style={styles.input}
                          >
                            {LIGHT_KINDS.map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-x-${idx}`} style={styles.label}>
                            X (px)
                          </label>
                          <input
                            id={`asset-light-x-${idx}`}
                            type="number"
                            value={light.x}
                            onChange={(e) => updateLight('x', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-y-${idx}`} style={styles.label}>
                            Y (px)
                          </label>
                          <input
                            id={`asset-light-y-${idx}`}
                            type="number"
                            value={light.y}
                            onChange={(e) => updateLight('y', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                      </div>
                      <div style={styles.fieldRow}>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-radius-${idx}`} style={styles.label}>
                            Radius
                          </label>
                          <input
                            id={`asset-light-radius-${idx}`}
                            type="number"
                            min={1}
                            value={light.radius}
                            onChange={(e) => updateLight('radius', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-color-${idx}`} style={styles.label}>
                            Color
                          </label>
                          <input
                            id={`asset-light-color-${idx}`}
                            type="text"
                            placeholder="#ff9d42"
                            value={light.color}
                            onChange={(e) => updateLight('color', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-intensity-${idx}`} style={styles.label}>
                            Intensity
                          </label>
                          <input
                            id={`asset-light-intensity-${idx}`}
                            type="number"
                            min={0}
                            max={2}
                            step={0.1}
                            value={light.intensity}
                            onChange={(e) => updateLight('intensity', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                      </div>
                      <div style={styles.fieldRow}>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-spilldx-${idx}`} style={styles.label}>
                            Spill dX
                          </label>
                          <input
                            id={`asset-light-spilldx-${idx}`}
                            type="number"
                            placeholder="opt"
                            value={light.spillDx}
                            onChange={(e) => updateLight('spillDx', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-spilldy-${idx}`} style={styles.label}>
                            Spill dY
                          </label>
                          <input
                            id={`asset-light-spilldy-${idx}`}
                            type="number"
                            placeholder="opt"
                            value={light.spillDy}
                            onChange={(e) => updateLight('spillDy', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-flicker-${idx}`} style={styles.label}>
                            Flicker
                          </label>
                          <input
                            id={`asset-light-flicker-${idx}`}
                            type="number"
                            min={0}
                            max={1}
                            step={0.05}
                            placeholder="0..1"
                            value={light.flicker}
                            onChange={(e) => updateLight('flicker', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                        <div style={styles.field}>
                          <label htmlFor={`asset-light-sw-${idx}`} style={styles.label}>
                            Shadow Wt
                          </label>
                          <input
                            id={`asset-light-sw-${idx}`}
                            type="number"
                            min={0}
                            max={5}
                            step={0.1}
                            placeholder="1"
                            value={light.shadowWeight}
                            onChange={(e) => updateLight('shadowWeight', e.target.value)}
                            style={styles.input}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    const w = Number(form.sizeW) || 32;
                    const h = Number(form.sizeH) || 32;
                    const nextIdx = form.lights.length;
                    updateFormField('lights', [...form.lights, createDefaultLightRow(w, h)]);
                    setSelectedLightIdx(nextIdx);
                    setShowLights(true);
                  }}
                  style={styles.smallBtn}
                >
                  + Add light
                </button>
              </div>
            </fieldset>

            {/* Biome & Cabin Tags */}
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>Discovery & Cabin</legend>
              <div style={styles.fieldGrid}>
                <div style={styles.field}>
                  <label htmlFor="asset-biome-unlock" style={styles.label}>
                    Biome Unlock ID
                  </label>
                  <input
                    id="asset-biome-unlock"
                    type="text"
                    list="studio-biome-ids"
                    placeholder="optional biome slug"
                    value={form.biomeUnlockId}
                    onChange={(e) => updateFormField('biomeUnlockId', e.target.value)}
                    style={styles.input}
                  />
                  <datalist id="studio-biome-ids">
                    {(catalog?.biomes ?? []).map((biome) => (
                      <option key={biome.id} value={biome.id} />
                    ))}
                  </datalist>
                </div>
                <label style={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={form.cabinPlaceable}
                    onChange={(e) => updateFormField('cabinPlaceable', e.target.checked)}
                  />
                  Cabin placeable
                </label>
                <label style={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={Boolean(form.translucent)}
                    onChange={(e) => updateFormField('translucent', e.target.checked)}
                  />
                  Translucent when you are behind it
                </label>
                <label style={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={Boolean(form.castsShadow)}
                    onChange={(e) => updateFormField('castsShadow', e.target.checked)}
                  />
                  Casts shadow
                </label>
              </div>
            </fieldset>
          </form>
        </aside>
      </div>
    </div>
  );
};

function chipStyle(active: boolean): React.CSSProperties {
  return {
    padding: '3px 8px',
    fontSize: 11,
    borderRadius: 4,
    border: active ? '1px solid #ffc45c' : '1px solid #3b404a',
    background: active ? '#573826' : '#2a2d38',
    color: active ? '#fff3a8' : '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
  };
}

function assetItemStyle(selected: boolean): React.CSSProperties {
  return {
    textAlign: 'left',
    padding: '6px 8px',
    borderRadius: 4,
    border: selected ? '1px solid #ffc45c' : '1px solid #2b303a',
    background: selected ? 'rgba(87, 56, 38, 0.7)' : '#14161a',
    color: '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
    width: '100%',
  };
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    padding: 14,
    boxSizing: 'border-box',
    gap: 12,
    color: '#e3dac9',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  statusInline: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    fontSize: 11,
    color: '#9ca3ab',
  },
  workspace: {
    display: 'grid',
    gridTemplateColumns: '250px minmax(300px, 1fr) 340px',
    gap: 12,
    flex: 1,
    minHeight: 0,
  },
  sidebar: {
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 8,
    padding: 10,
    overflowY: 'auto',
    minHeight: 0,
  },
  catGroup: {
    marginBottom: 12,
  },
  catHeader: {
    fontSize: 11,
    textTransform: 'uppercase',
    color: '#ffc45c',
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  catList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  assetItemName: {
    fontSize: 12,
    fontWeight: 600,
    color: '#fff3a8',
  },
  center: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    overflowY: 'auto',
    minHeight: 0,
  },
  formPane: {
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 8,
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    minHeight: 0,
    overflowY: 'auto',
  },
  formScroll: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  previewStage: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    borderRadius: 6,
    border: '1px solid #2b303a',
    minHeight: 160,
    overflow: 'auto',
  },
  baseYBadge: {
    marginLeft: 6,
    fontSize: 10,
    padding: '1px 5px',
    borderRadius: 3,
    background: '#14161a',
    border: '1px solid #ffc45c',
    color: '#fff3a8',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
  },
  paintWrap: {
    display: 'inline-flex',
    padding: 8,
    borderRadius: 6,
    border: '1px solid #2b303a',
    maxWidth: '100%',
    overflow: 'auto',
  },
  swatchGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 4,
  },
  swatchBtn: {
    width: 20,
    height: 20,
    borderRadius: 3,
    border: 'none',
    cursor: 'pointer',
    padding: 0,
  },
  secondaryBtn: {
    padding: '4px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #3b404a',
    background: '#2a2d38',
    color: '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  dangerBtn: {
    padding: '4px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #b85344',
    background: 'rgba(184, 83, 68, 0.2)',
    color: '#ffd0c7',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  successBox: {
    padding: '8px 10px',
    borderRadius: 6,
    border: '1px solid #6a8f63',
    background: 'rgba(106, 143, 99, 0.18)',
    color: '#e3dac9',
    fontSize: 12,
  },
  fieldset: {
    border: '1px solid #2b303a',
    borderRadius: 6,
    padding: '8px 10px',
    margin: 0,
  },
  legend: {
    fontSize: 11,
    color: '#ffc45c',
    textTransform: 'uppercase',
    padding: '0 4px',
  },
  fieldGrid: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  fieldRow: {
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
    flex: 1,
    minWidth: 70,
  },
  label: {
    fontSize: 11,
    color: '#9ca3ab',
  },
  input: {
    padding: '4px 7px',
    fontSize: 12,
    borderRadius: 4,
    border: '1px solid #3b404a',
    background: '#14161a',
    color: '#e3dac9',
    fontFamily: 'inherit',
    width: '100%',
    boxSizing: 'border-box',
  },
  checkLabel: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: '#e3dac9',
    cursor: 'pointer',
  },
  fileLabel: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 12,
    color: '#e3dac9',
  },
};
