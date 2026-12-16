import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Facing, PlayerAction } from '@lofi/shared';
import { lookFor } from '../../engine/character/look';
import { CLIPS, poseFor, viewOf } from '../../engine/character/poses';
import type { HatShape, Pose } from '../../engine/character/rig';
import {
  ALL_ACTIONS,
  ALL_FACINGS,
  ALL_HATS,
  OUTFIT_SWATCHES,
  STUDIO_FEET_X,
  STUDIO_FEET_Y,
  STUDIO_FRAME_H,
  STUDIO_FRAME_W,
  STUDIO_RIG_SCALE,
  NPC_POSES,
  NPC_SPECIES,
  applyPixelEdit,
  formatAllFramesPoseSnippet,
  formatPoseSnippet,
  npcFrameKey,
  paletteSwatchesOf,
  parseAllFramesPoseJson,
  parsePoseJson,
  readPixelHex,
  computePlayerFeetAnchor,
  renderFrameBuffer,
  renderNpcFrameBuffer,
  resizeRgbaCanvas,
  screenDeltaToPoseDelta,
  formatPixelsJson,
  parsePixelsJson,
  parseSizedPixelsJson,
  isValidRgbaLength,
  type NpcKind,
  type RenderedFrameBuffer,
  type RenderedNpcFrameBuffer,
} from './spriteSheetModel';
import { npcAssetId, saveNpcPixels } from './npcAssetSave';

type BgMode = 'forest' | 'dark' | 'light' | 'checker';
type EditTab = 'pixel' | 'pose';
type PixelTool = 'pencil' | 'eraser' | 'eyedropper';
type JointHandleId = 'nearHand' | 'farHand' | 'nearElbow' | 'farElbow';
type PlayerMode = 'animate' | 'sideBySide';
type Subject = 'player' | NpcKind;

const DEG = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const BG_COLORS: Record<BgMode, string> = {
  forest: '#527551',
  dark: '#14161a',
  light: '#e3dac9',
  checker: '#3b404a',
};

function drawBufferToCanvas(
  canvas: HTMLCanvasElement | null,
  rgba: Uint8ClampedArray,
  zoom: number,
  frameW: number,
  frameH: number,
  options?: {
    showGround?: boolean;
    showGrid?: boolean;
    joints?: RenderedFrameBuffer['joints'];
    mirrored?: boolean;
    activeJoint?: JointHandleId | null;
    onionRgba?: Uint8ClampedArray;
  }
) {
  if (!canvas) return;
  const w = frameW * zoom;
  const h = frameH * zoom;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);

  const off = document.createElement('canvas');
  off.width = frameW;
  off.height = frameH;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;

  ctx.imageSmoothingEnabled = false;
  if (options?.onionRgba) {
    if (!isValidRgbaLength(options.onionRgba, frameW, frameH)) {
      console.error(`drawBufferToCanvas: onionRgba length mismatch (got ${options.onionRgba.length}, expected ${frameW * frameH * 4} for ${frameW}x${frameH})`);
    } else {
      offCtx.putImageData(new ImageData(new Uint8ClampedArray(options.onionRgba), frameW, frameH), 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(off, 0, 0, w, h);
      ctx.restore();
    }
  }

  if (!isValidRgbaLength(rgba, frameW, frameH)) {
    console.error(`drawBufferToCanvas: rgba length mismatch (got ${rgba.length}, expected ${frameW * frameH * 4} for ${frameW}x${frameH})`);
    return;
  }
  const img = new ImageData(new Uint8ClampedArray(rgba), frameW, frameH);
  offCtx.putImageData(img, 0, 0);
  ctx.drawImage(off, 0, 0, w, h);

  if (options?.showGrid && zoom >= 4) {
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= frameW; x++) {
      ctx.beginPath();
      ctx.moveTo(x * zoom + 0.5, 0);
      ctx.lineTo(x * zoom + 0.5, h);
      ctx.stroke();
    }
    for (let y = 0; y <= frameH; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * zoom + 0.5);
      ctx.lineTo(w, y * zoom + 0.5);
      ctx.stroke();
    }
  }

  if (options?.showGround && frameW === STUDIO_FRAME_W && frameH === STUDIO_FRAME_H) {
    ctx.fillStyle = 'rgba(255, 196, 92, 0.55)';
    ctx.fillRect(0, STUDIO_FEET_Y * zoom, w, Math.max(1, Math.floor(zoom / 3)));
  }

  if (options?.joints) {
    const m = options.mirrored ? -1 : 1;
    const toPx = (v: readonly [number, number, number]) => [
      (STUDIO_FEET_X + m * v[0] * STUDIO_RIG_SCALE) * zoom,
      (STUDIO_FEET_Y - v[1] * STUDIO_RIG_SCALE) * zoom,
    ] as const;

    const { chest, sides } = options.joints;
    const drawBone = (a: readonly [number, number, number], b: readonly [number, number, number], color: string) => {
      const [ax, ay] = toPx(a);
      const [bx, by] = toPx(b);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.5, zoom * 0.35);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    };
    const drawDot = (v: readonly [number, number, number], color: string, id?: JointHandleId) => {
      const [px, py] = toPx(v);
      const isHot = id && options.activeJoint === id;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2, zoom * (isHot ? 0.85 : 0.55)), 0, Math.PI * 2);
      ctx.fill();
      if (isHot) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    };

    // Near side (gold) & far side (cyan)
    const [near, far] = sides;
    drawBone(far.shoulder, far.elbow, '#5ad2f4');
    drawBone(far.elbow, far.hand, '#5ad2f4');
    drawBone(far.hip, far.knee, '#5ad2f4');
    drawBone(far.knee, far.ankle, '#5ad2f4');

    drawBone(near.shoulder, near.elbow, '#ffc45c');
    drawBone(near.elbow, near.hand, '#ffc45c');
    drawBone(near.hip, near.knee, '#ffc45c');
    drawBone(near.knee, near.ankle, '#ffc45c');

    drawDot(chest, '#ffffff');
    drawDot(far.shoulder, '#5ad2f4');
    drawDot(far.elbow, '#5ad2f4', 'farElbow');
    drawDot(far.hand, '#5ad2f4', 'farHand');
    drawDot(near.shoulder, '#ffc45c');
    drawDot(near.elbow, '#ffc45c', 'nearElbow');
    drawDot(near.hand, '#ffc45c', 'nearHand');
  }
}

function downloadRgbaPng(filename: string, width: number, height: number, rgba: Uint8ClampedArray) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback (e.g. non-HTTPS LAN origin)
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ── Error boundary ───────────────────────────────────────────────────────────
interface SpriteStudioErrorBoundaryState {
  error: Error | null;
}

export class SpriteStudioErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset?: () => void },
  SpriteStudioErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; onReset?: () => void }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): SpriteStudioErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[SpriteStudioErrorBoundary] Uncaught render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100vh',
            background: '#14161a',
            color: '#e3dac9',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            gap: 16,
            padding: 32,
            boxSizing: 'border-box',
          }}
        >
          <div style={{ fontSize: 16, color: '#e07a7a', fontWeight: 'bold' }}>
            Sprite Studio encountered an error
          </div>
          <pre
            style={{
              fontSize: 11,
              color: '#c95656',
              background: '#1a1c23',
              border: '1px solid #3b404a',
              borderRadius: 6,
              padding: 12,
              maxWidth: 600,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {this.state.error.message}
          </pre>
          <button
            style={{
              padding: '6px 16px',
              fontSize: 12,
              borderRadius: 4,
              border: '1px solid #c95656',
              background: '#2a2d38',
              color: '#e07a7a',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset?.();
            }}
          >
            Reset
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const SpriteStudioApp: React.FC = () => {
  // ── Subject selector ──────────────────────────────────────────────────────
  const [subject, setSubject] = useState<Subject>('player');

  // NPC state
  const [npcKind, setNpcKind] = useState<NpcKind>('duck');
  const [npcSpecies, setNpcSpecies] = useState<string | null>('drake');
  const [npcPoseIndex, setNpcPoseIndex] = useState(0);

  const isNpc = subject !== 'player';
  const activeNpcKind: NpcKind = subject === 'player' ? 'duck' : (subject as NpcKind);
  const npcPoseList = isNpc ? NPC_POSES[activeNpcKind] : NPC_POSES.duck;
  const npcPose = npcPoseList[npcPoseIndex % npcPoseList.length] ?? npcPoseList[0];

  // ── Player state ──────────────────────────────────────────────────────────
  const [action, setAction] = useState<PlayerAction>('run');
  const [facing, setFacing] = useState<Facing>('up-right');
  const [frameIndex, setFrameIndex] = useState(0);
  const [selectedFrame, setSelectedFrame] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [zoom, setZoom] = useState(4);
  const [outfit, setOutfit] = useState<string>(OUTFIT_SWATCHES[1]);
  const [hat, setHat] = useState<HatShape>('none');
  const [bgMode, setBgMode] = useState<BgMode>('forest');
  const [showGround, setShowGround] = useState(true);
  const [showJoints, setShowJoints] = useState(false);
  const [showAllFacingsPlayer, setShowAllFacingsPlayer] = useState(false);
  const [playerMode, setPlayerMode] = useState<PlayerMode>('animate');
  const [showOnionNext, setShowOnionNext] = useState(true);
  const [sheetAllFacings, setSheetAllFacings] = useState(true);
  const [sheetSideBySide, setSheetSideBySide] = useState(false);
  const [activeJoint, setActiveJoint] = useState<JointHandleId | null>(null);

  const [editTab, setEditTab] = useState<EditTab>('pose');
  const [pixelTool, setPixelTool] = useState<PixelTool>('pencil');
  const [activeColor, setActiveColor] = useState<string>('#f2c9a0');
  const [mirrorPaint, setMirrorPaint] = useState(false);
  const [showPixelGrid, setShowPixelGrid] = useState(true);
  const [copiedNotice, setCopiedNotice] = useState<'idle' | 'copied' | 'show'>('idle');
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const saveNoticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [showPoseJson, setShowPoseJson] = useState(false);
  const [poseJsonDraft, setPoseJsonDraft] = useState('');
  const [poseJsonError, setPoseJsonError] = useState<string | null>(null);
  const jsonEditingRef = useRef(false);

  const [showPixelJson, setShowPixelJson] = useState(false);
  const [pixelJsonDraft, setPixelJsonDraft] = useState('');
  const [pixelJsonError, setPixelJsonError] = useState<string | null>(null);
  const pixelJsonEditingRef = useRef(false);

  // Per-frame overrides keyed by `${action}|${facing}|${frameIndex}` for player,
  // or `npc:${kind}:${species}:${pose}` for NPCs.
  const [poseOverrides, setPoseOverrides] = useState<Record<string, Partial<Pose>>>({});
  const [pixelOverrides, setPixelOverrides] = useState<Record<string, Uint8ClampedArray>>({});
  const [pixelUndo, setPixelUndo] = useState<Record<string, Uint8ClampedArray[]>>({});

  // Canvas size overrides, per subject (and per NPC species): no entry means "use native size".
  const [canvasSizes, setCanvasSizes] = useState<Record<string, { w: number; h: number }>>({});
  const sizeKey = isNpc ? npcAssetId(activeNpcKind, npcSpecies) : 'player';
  const canvasWidthOverride = canvasSizes[sizeKey]?.w ?? null;
  const canvasHeightOverride = canvasSizes[sizeKey]?.h ?? null;

  const totalFrames = CLIPS[action].frames;
  const safeFrame = selectedFrame !== null ? ((selectedFrame % totalFrames) + totalFrames) % totalFrames : ((frameIndex % totalFrames) + totalFrames) % totalFrames;
  const frameKey = isNpc
    ? npcFrameKey(activeNpcKind, npcSpecies, npcPose as string)
    : `${action}|${facing}|${safeFrame}`;

  // ── Subject change handlers ───────────────────────────────────────────────
  const handleSubjectChange = (s: Subject) => {
    setSubject(s);
    setNpcPoseIndex(0);
    setPlaying(false);
    if (s !== 'player') {
      setEditTab('pixel');
      const kind = s as NpcKind;
      const speciesList = NPC_SPECIES[kind];
      setNpcSpecies(speciesList ? speciesList[0] : null);
      setNpcKind(kind);
    } else {
      setEditTab('pose');
    }
  };

  // ── NPC render data ───────────────────────────────────────────────────────
  const npcFrameData = useMemo((): RenderedNpcFrameBuffer & { finalRgba: Uint8ClampedArray } | null => {
    if (!isNpc) return null;
    const w = canvasWidthOverride ?? undefined;
    const h = canvasHeightOverride ?? undefined;
    const rendered = renderNpcFrameBuffer(activeNpcKind, npcSpecies, npcPose as string, w, h);
    const key = npcFrameKey(activeNpcKind, npcSpecies, npcPose as string);
    const ov = pixelOverrides[key];
    return { ...rendered, finalRgba: (ov && isValidRgbaLength(ov, rendered.width, rendered.height)) ? ov : rendered.rgba };
  }, [isNpc, activeNpcKind, npcSpecies, npcPose, pixelOverrides, canvasWidthOverride, canvasHeightOverride]);

  // Current frame width/height: respects canvasWidthOverride/canvasHeightOverride when set;
  // otherwise falls back to native NPC size or STUDIO_FRAME_W/H for player (unchanged behavior).
  const activeFrameW = canvasWidthOverride ?? (isNpc ? (npcFrameData?.width ?? STUDIO_FRAME_W) : STUDIO_FRAME_W);
  const activeFrameH = canvasHeightOverride ?? (isNpc ? (npcFrameData?.height ?? STUDIO_FRAME_H) : STUDIO_FRAME_H);

  // Pixel-editor zoom: for small NPC sprites (< 32px), boost to 16x so they're not tiny
  const pixelEditorZoom = Math.min(activeFrameW, activeFrameH) <= 16 ? 16 : 8;

  // ── Player playback timer (wall-clock, per AGENTS.md) ────────────────────
  const lastStepAtRef = useRef<number>(Date.now());
  useEffect(() => {
    setFrameIndex(0);
    setSelectedFrame(null);
    lastStepAtRef.current = Date.now();
  }, [action]);

  useEffect(() => {
    if (!playing || isNpc) return;
    lastStepAtRef.current = Date.now();
    const intervalMs = Math.max(16, Math.round(CLIPS[action].frameMs / speed));
    const timer = window.setInterval(() => {
      const now = Date.now();
      const stepMs = CLIPS[action].frameMs / speed;
      const elapsed = now - lastStepAtRef.current;
      if (elapsed >= stepMs) {
        const steps = Math.max(1, Math.floor(elapsed / stepMs));
        lastStepAtRef.current += steps * stepMs;
        setFrameIndex((prev) => (prev + steps) % CLIPS[action].frames);
      }
    }, Math.min(30, intervalMs));
    return () => window.clearInterval(timer);
  }, [playing, action, speed, isNpc]);

  // ── NPC pose navigation ───────────────────────────────────────────────────
  const npcPrev = () => setNpcPoseIndex((i) => (i - 1 + npcPoseList.length) % npcPoseList.length);
  const npcNext = () => setNpcPoseIndex((i) => (i + 1) % npcPoseList.length);

  // ── Player look/frame data ────────────────────────────────────────────────
  const look = useMemo(() => lookFor(outfit, hat), [outfit, hat]);
  const swatches = useMemo(() => paletteSwatchesOf(look), [look]);

  const getFrameData = useCallback(
    (f: Facing, idx: number): RenderedFrameBuffer & { finalRgba: Uint8ClampedArray } => {
      const k = `${action}|${f}|${idx}`;
      const hasOverride = canvasWidthOverride !== null || canvasHeightOverride !== null;
      const fw = canvasWidthOverride ?? STUDIO_FRAME_W;
      const fh = canvasHeightOverride ?? STUDIO_FRAME_H;
      const { feetX: fX, feetY: fY } = hasOverride
        ? computePlayerFeetAnchor(fw, fh)
        : { feetX: STUDIO_FEET_X, feetY: STUDIO_FEET_Y };
      const rendered = renderFrameBuffer(action, f, idx, outfit, hat, poseOverrides[k], fw, fh, fX, fY);
      return {
        ...rendered,
        finalRgba: pixelOverrides[k] ?? rendered.rgba,
      };
    },
    [action, outfit, hat, poseOverrides, pixelOverrides, canvasWidthOverride, canvasHeightOverride]
  );

  const activeData = useMemo(() => getFrameData(facing, safeFrame), [getFrameData, facing, safeFrame]);
  const nextFrameData = useMemo(
    () => getFrameData(facing, (safeFrame + 1) % totalFrames),
    [getFrameData, facing, safeFrame, totalFrames]
  );
  const basePose = useMemo(() => poseFor(action, viewOf(facing), safeFrame), [action, facing, safeFrame]);
  const allFramesPoses = useMemo(
    () => Array.from({ length: totalFrames }, (_, idx) => getFrameData(facing, idx).pose),
    [totalFrames, getFrameData, facing]
  );
  const currentPoseJson = useMemo(
    () =>
      selectedFrame === null
        ? formatAllFramesPoseSnippet(allFramesPoses)
        : formatPoseSnippet(activeData.pose),
    [selectedFrame, allFramesPoses, activeData.pose]
  );

  useEffect(() => {
    if (!showPoseJson || jsonEditingRef.current || isNpc) return;
    setPoseJsonDraft(currentPoseJson);
    setPoseJsonError(null);
  }, [showPoseJson, action, facing, selectedFrame, currentPoseJson, isNpc]);

  const currentPixelsJson = useMemo(() => {
    const rgba = isNpc
      ? (npcFrameData?.finalRgba ?? new Uint8ClampedArray(activeFrameW * activeFrameH * 4))
      : activeData.finalRgba;
    return formatPixelsJson(rgba, activeFrameW, activeFrameH);
  }, [isNpc, npcFrameData, activeData, activeFrameW, activeFrameH]);

  useEffect(() => {
    if (!showPixelJson || pixelJsonEditingRef.current) return;
    setPixelJsonDraft(currentPixelsJson);
    setPixelJsonError(null);
  }, [showPixelJson, frameKey, currentPixelsJson]);

  // ── Player canvas ─────────────────────────────────────────────────────────
  const playerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingJointRef = useRef<{ id: JointHandleId; targetFrame: number; lastX: number; lastY: number } | null>(null);
  const suppressNextSelectRef = useRef(false);
  useEffect(() => {
    if (isNpc || playerMode !== 'animate') return;
    drawBufferToCanvas(playerCanvasRef.current, activeData.finalRgba, zoom, activeFrameW, activeFrameH, {
      showGround,
      joints: showJoints ? activeData.joints : undefined,
      mirrored: activeData.mirrored,
      activeJoint,
      onionRgba: showOnionNext ? nextFrameData.finalRgba : undefined,
    });
  }, [isNpc, playerMode, activeData, nextFrameData, zoom, activeFrameW, activeFrameH, showGround, showJoints, activeJoint, showOnionNext]);

  // NPC main canvas
  const npcCanvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!isNpc || !npcFrameData) return;
    drawBufferToCanvas(npcCanvasRef.current, npcFrameData.finalRgba, zoom, npcFrameData.width, npcFrameData.height, {
      showGround: false,
    });
  }, [isNpc, npcFrameData, zoom]);

  const hitTestJointOn = (
    canvas: HTMLCanvasElement | null,
    data: RenderedFrameBuffer,
    clientX: number,
    clientY: number
  ): JointHandleId | null => {
    if (!canvas || !showJoints || showAllFacingsPlayer) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const m = data.mirrored ? -1 : 1;
    const [near, far] = data.joints.sides;
    const handles: Array<{ id: JointHandleId; v: readonly [number, number, number] }> = [
      { id: 'nearHand', v: near.hand },
      { id: 'farHand', v: far.hand },
      { id: 'nearElbow', v: near.elbow },
      { id: 'farElbow', v: far.elbow },
    ];
    let best: JointHandleId | null = null;
    let bestDist = Math.max(10, zoom * 2.5);
    for (const h of handles) {
      const hx = (STUDIO_FEET_X + m * h.v[0] * STUDIO_RIG_SCALE) * zoom;
      const hy = (STUDIO_FEET_Y - h.v[1] * STUDIO_RIG_SCALE) * zoom;
      const d = Math.hypot(px - hx, py - hy);
      if (d < bestDist) {
        bestDist = d;
        best = h.id;
      }
    }
    return best;
  };

  const applyJointDrag = (targetFrame: number, id: JointHandleId, dxPx: number, dyPx: number) => {
    const targetKey = `${action}|${facing}|${targetFrame}`;
    const targetData = getFrameData(facing, targetFrame);
    const yaw = targetData.pose.yaw ?? 0;
    const { dx, dy, dz } = screenDeltaToPoseDelta(dxPx, dyPx, zoom, yaw, targetData.mirrored);
    const round2 = (n: number) => Math.round(n * 100) / 100;
    if (id === 'nearHand') {
      setPoseOverrides((prev) => ({
        ...prev,
        [targetKey]: {
          ...(prev[targetKey] ?? {}),
          fx: round2((targetData.pose.fx ?? 0) + dx),
          fy: round2((targetData.pose.fy ?? -8.5) + dy),
          fz: round2((targetData.pose.fz ?? 4.5) + dz),
        },
      }));
    } else if (id === 'farHand') {
      setPoseOverrides((prev) => ({
        ...prev,
        [targetKey]: {
          ...(prev[targetKey] ?? {}),
          bx: round2((targetData.pose.bx ?? 0) + dx),
          by: round2((targetData.pose.by ?? -8.5) + dy),
          bz: round2((targetData.pose.bz ?? -4.5) + dz),
        },
      }));
    } else {
      const sideIdx: 0 | 1 = id === 'nearElbow' ? 0 : 1;
      const baseElbows: [[number, number, number], [number, number, number]] = targetData.pose.elbows
        ? [
            [...targetData.pose.elbows[0]] as [number, number, number],
            [...targetData.pose.elbows[1]] as [number, number, number],
          ]
        : [
            [-0.55, -1, 0.45],
            [-0.55, -1, -0.45],
          ];
      baseElbows[sideIdx][0] = round2(baseElbows[sideIdx][0] + dx);
      baseElbows[sideIdx][1] = round2(baseElbows[sideIdx][1] - dy);
      baseElbows[sideIdx][2] = round2(baseElbows[sideIdx][2] + dz);
      setPoseOverrides((prev) => ({
        ...prev,
        [targetKey]: { ...(prev[targetKey] ?? {}), elbows: baseElbows },
      }));
    }
  };

  // ── Pixel editor ──────────────────────────────────────────────────────────
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  useEffect(() => {
    if (editTab !== 'pixel') return;
    const rgba = isNpc ? (npcFrameData?.finalRgba ?? new Uint8ClampedArray(activeFrameW * activeFrameH * 4)) : activeData.finalRgba;
    drawBufferToCanvas(editorCanvasRef.current, rgba, pixelEditorZoom, activeFrameW, activeFrameH, {
      showGround: !isNpc && showGround,
      showGrid: showPixelGrid,
    });
  }, [editTab, isNpc, npcFrameData, activeData, showGround, showPixelGrid, activeFrameW, activeFrameH, pixelEditorZoom]);

  const handlePixelPointer = (e: React.PointerEvent<HTMLCanvasElement>, isStart: boolean) => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * activeFrameW);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * activeFrameH);
    if (x < 0 || y < 0 || x >= activeFrameW || y >= activeFrameH) return;

    const currentRgba = isNpc
      ? (npcFrameData?.finalRgba ?? new Uint8ClampedArray(activeFrameW * activeFrameH * 4))
      : activeData.finalRgba;

    if (pixelTool === 'eyedropper') {
      const picked = readPixelHex(currentRgba, x, y, activeFrameW, activeFrameH);
      if (picked) {
        setActiveColor(picked);
        setPixelTool('pencil');
      }
      return;
    }

    if (isStart) {
      setPixelUndo((prev) => ({
        ...prev,
        [frameKey]: [...(prev[frameKey] ?? []).slice(-29), currentRgba],
      }));
    }

    const next = applyPixelEdit(
      currentRgba,
      x,
      y,
      pixelTool === 'eraser' ? null : activeColor,
      mirrorPaint,
      activeFrameW,
      activeFrameH
    );
    setPixelOverrides((prev) => ({ ...prev, [frameKey]: next }));
  };

  const handleUndoPixel = () => {
    const stack = pixelUndo[frameKey];
    if (!stack || stack.length === 0) return;
    const prevBuf = stack[stack.length - 1];
    setPixelUndo((prev) => ({ ...prev, [frameKey]: stack.slice(0, -1) }));
    setPixelOverrides((prev) => ({ ...prev, [frameKey]: prevBuf }));
  };

  /** An NPC's poses share one size (they are saved together), so a resize remaps all of them. */
  const remapToSize = (newW: number, newH: number) => {
    const keys = isNpc ? npcPoseList.map((p) => npcFrameKey(activeNpcKind, npcSpecies, p as string)) : [frameKey];
    const resize = (buf: Uint8ClampedArray) => resizeRgbaCanvas(buf, activeFrameW, activeFrameH, newW, newH);
    setPixelOverrides((prev) => {
      const next = { ...prev };
      for (const k of keys) if (prev[k]) next[k] = resize(prev[k]);
      return next;
    });
    setPixelUndo((prev) => {
      const next = { ...prev };
      for (const k of keys) if (prev[k]) next[k] = prev[k].map(resize);
      return next;
    });
  };

  /** Applied on blur, not per keystroke: deleting a row mid-edit is valid JSON and would crop the other poses. */
  const applyResizedPixelsJson = () => {
    const parsed = parseSizedPixelsJson(pixelJsonDraft);
    if (!parsed.ok || (parsed.width === activeFrameW && parsed.height === activeFrameH)) return false;
    remapToSize(parsed.width, parsed.height);
    setPixelOverrides((prev) => ({ ...prev, [frameKey]: parsed.rgba }));
    setCanvasSizes((prev) => ({ ...prev, [sizeKey]: { w: parsed.width, h: parsed.height } }));
    setPixelJsonError(null);
    return true;
  };

  const handleResetToNative = () => {
    let nativeW = STUDIO_FRAME_W;
    let nativeH = STUDIO_FRAME_H;
    if (isNpc) {
      const native = renderNpcFrameBuffer(activeNpcKind, npcSpecies, npcPose as string);
      nativeW = native.width;
      nativeH = native.height;
    }
    remapToSize(nativeW, nativeH);
    setCanvasSizes((prev) => {
      const next = { ...prev };
      delete next[sizeKey];
      return next;
    });
  };

  const handleSaveNpc = async () => {
    clearTimeout(saveNoticeTimer.current);
    setSaving(true);
    setSaveNotice(null);
    const res = await saveNpcPixels({
      kind: activeNpcKind,
      species: npcSpecies,
      pixelOverrides,
      canvasSize: canvasSizes[sizeKey] ?? null,
    });
    setSaving(false);
    setSaveNotice(res.ok ? { ok: true, text: `Saved ${res.path}` } : { ok: false, text: `Save failed: ${res.error}` });
    // Failures stay up until the next attempt; they usually say what to do.
    if (res.ok) saveNoticeTimer.current = setTimeout(() => setSaveNotice(null), 2500);
  };

  const updatePoseField = <K extends keyof Pose>(field: K, value: Pose[K]) => {
    setPoseOverrides((prev) => ({
      ...prev,
      [frameKey]: { ...(prev[frameKey] ?? {}), [field]: value },
    }));
  };

  const resetPoseField = <K extends keyof Pose>(field: K) => {
    setPoseOverrides((prev) => {
      const cur = prev[frameKey];
      if (!cur) return prev;
      const nextFrame = { ...cur };
      delete nextFrame[field];
      const next = { ...prev };
      if (Object.keys(nextFrame).length === 0) delete next[frameKey];
      else next[frameKey] = nextFrame;
      return next;
    });
  };

  const resetElbowAxis = (sideIdx: 0 | 1, axisIdx: 0 | 1 | 2) => {
    const baseVal = basePose.elbows?.[sideIdx]?.[axisIdx] ?? (axisIdx === 1 ? -1 : axisIdx === 0 ? -0.55 : sideIdx === 0 ? 0.45 : -0.45);
    updateElbow(sideIdx, axisIdx, baseVal);
  };

  const updateElbow = (sideIdx: 0 | 1, axisIdx: 0 | 1 | 2, val: number) => {
    const baseElbows: [[number, number, number], [number, number, number]] = activeData.pose.elbows
      ? [
          [...activeData.pose.elbows[0]] as [number, number, number],
          [...activeData.pose.elbows[1]] as [number, number, number],
        ]
      : [
          [-0.55, -1, 0.45],
          [-0.55, -1, -0.45],
        ];
    baseElbows[sideIdx][axisIdx] = val;
    updatePoseField('elbows', baseElbows);
  };

  // ── Export handlers ───────────────────────────────────────────────────────
  const handleExportSheet = () => {
    if (isNpc) {
      // NPC export: one row per species (or one row if no species), all poses as columns
      const poses = npcPoseList;
      const speciesList = NPC_SPECIES[activeNpcKind];
      const rows = speciesList ? [...speciesList] : [null];

      // Render one sample frame to get dimensions
      const sample = renderNpcFrameBuffer(activeNpcKind, rows[0], poses[0] as string);
      const sizeOf = (sp: string | null) => canvasSizes[npcAssetId(activeNpcKind, sp)] ?? { w: sample.width, h: sample.height };
      const fw = Math.max(...rows.map((sp) => sizeOf(sp).w));
      const fh = Math.max(...rows.map((sp) => sizeOf(sp).h));

      const sheetW = poses.length * fw;
      const sheetH = rows.length * fh;
      const out = new Uint8ClampedArray(sheetW * sheetH * 4);

      rows.forEach((sp, r) => {
        poses.forEach((p, c) => {
          const key = npcFrameKey(activeNpcKind, sp, p as string);
          const { w, h } = sizeOf(sp);
          const rendered = renderNpcFrameBuffer(activeNpcKind, sp, p as string, w, h);
          const override = pixelOverrides[key];
          const frame = (override && isValidRgbaLength(override, w, h)) ? override : rendered.rgba;
          const buf = resizeRgbaCanvas(frame, w, h, fw, fh);
          for (let y = 0; y < fh; y++) {
            const srcStart = y * fw * 4;
            const dstStart = ((r * fh + y) * sheetW + c * fw) * 4;
            out.set(buf.subarray(srcStart, srcStart + fw * 4), dstStart);
          }
        });
      });

      downloadRgbaPng(`lofi-forest-npc-${activeNpcKind}-${rows.length}x${poses.length}.png`, sheetW, sheetH, out);
    } else {
      const rows = sheetAllFacings ? ALL_FACINGS : [facing];
      const sheetW = totalFrames * STUDIO_FRAME_W;
      const sheetH = rows.length * STUDIO_FRAME_H;
      const out = new Uint8ClampedArray(sheetW * sheetH * 4);
      rows.forEach((f, r) => {
        for (let c = 0; c < totalFrames; c++) {
          const buf = getFrameData(f, c).finalRgba;
          for (let y = 0; y < STUDIO_FRAME_H; y++) {
            const srcStart = y * STUDIO_FRAME_W * 4;
            const dstStart = ((r * STUDIO_FRAME_H + y) * sheetW + c * STUDIO_FRAME_W) * 4;
            out.set(buf.subarray(srcStart, srcStart + STUDIO_FRAME_W * 4), dstStart);
          }
        }
      });
      downloadRgbaPng(`lofi-forest-${action}-${rows.length}x${totalFrames}.png`, sheetW, sheetH, out);
    }
  };

  const sheetFacings = sheetAllFacings ? ALL_FACINGS : [facing];

  // ── Pixel palette for NPC ─────────────────────────────────────────────────
  // Collect unique colors from NPC frame; shown below the pixel editor
  const npcSwatches = useMemo<string[]>(() => {
    if (!isNpc || !npcFrameData) return [];
    const seen = new Set<string>();
    const rgba = npcFrameData.finalRgba;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] === 0) continue;
      const hex = `#${((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]).toString(16).padStart(6, '0')}`;
      seen.add(hex);
    }
    return Array.from(seen);
  }, [isNpc, npcFrameData]);

  return (
    <div style={styles.shell}>
      {/* Left Sidebar: Controls */}
      <aside style={styles.sidebar}>
        <div style={styles.brand}>
          <strong>lofi-forest</strong> <span style={{ color: '#9ca3ab' }}>Sprite Studio</span>
        </div>

        {/* Subject selector — always at top */}
        <Section title="Subject">
          <div style={styles.chipGrid}>
            {(['player', 'duck', 'frog', 'bird', 'owl'] as Subject[]).map((s) => (
              <button
                key={s}
                style={chipStyle(subject === s)}
                onClick={() => handleSubjectChange(s)}
              >
                {s}
              </button>
            ))}
          </div>
          {isNpc && NPC_SPECIES[activeNpcKind] !== null && (
            <div style={{ ...styles.chipGrid, marginTop: 6 }}>
              {NPC_SPECIES[activeNpcKind]!.map((sp) => (
                <button
                  key={sp}
                  style={chipStyle(npcSpecies === sp)}
                  onClick={() => setNpcSpecies(sp)}
                >
                  {sp}
                </button>
              ))}
            </div>
          )}
        </Section>

        {isNpc ? (
          /* ── NPC controls ─────────────────────────────────────────────── */
          <Section title="Pose">
            <div style={styles.chipGrid}>
              {npcPoseList.map((p, idx) => (
                <button
                  key={p as string}
                  style={chipStyle(npcPoseIndex % npcPoseList.length === idx)}
                  onClick={() => setNpcPoseIndex(idx)}
                >
                  {p as string}
                </button>
              ))}
            </div>
          </Section>
        ) : (
          /* ── Player controls ──────────────────────────────────────────── */
          <>
            <Section title="Action">
              <div style={styles.chipGrid}>
                {ALL_ACTIONS.map((a) => (
                  <button
                    key={a}
                    style={chipStyle(action === a)}
                    onClick={() => setAction(a)}
                  >
                    {a} ({CLIPS[a].frames})
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Facing">
              <div style={styles.chipGrid}>
                {ALL_FACINGS.map((f) => (
                  <button key={f} style={chipStyle(facing === f)} onClick={() => setFacing(f)}>
                    {f}
                  </button>
                ))}
              </div>
              <label style={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={showAllFacingsPlayer}
                  onChange={(e) => setShowAllFacingsPlayer(e.target.checked)}
                />
                Play all 8 facings simultaneously
              </label>
            </Section>

            <Section title="Look & Viewport">
              <div style={styles.row}>
                {OUTFIT_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    title={hex}
                    onClick={() => setOutfit(hex)}
                    style={{
                      ...styles.swatchBtn,
                      background: hex,
                      outline: outfit === hex ? '2px solid #ffc45c' : '1px solid #3b404a',
                    }}
                  />
                ))}
                <input
                  type="color"
                  value={outfit}
                  onChange={(e) => setOutfit(e.target.value)}
                  style={{ width: 28, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
              </div>
              <div style={styles.row}>
                {ALL_HATS.map((h) => (
                  <button key={h} style={chipStyle(hat === h)} onClick={() => setHat(h)}>
                    {h}
                  </button>
                ))}
              </div>
              <div style={styles.row}>
                {(['forest', 'dark', 'light', 'checker'] as BgMode[]).map((b) => (
                  <button key={b} style={chipStyle(bgMode === b)} onClick={() => setBgMode(b)}>
                    {b}
                  </button>
                ))}
              </div>
              <label style={styles.checkRow}>
                <input type="checkbox" checked={showGround} onChange={(e) => setShowGround(e.target.checked)} />
                Ground line (FEET_Y = {STUDIO_FEET_Y})
              </label>
              <label style={styles.checkRow}>
                <input type="checkbox" checked={showJoints} onChange={(e) => setShowJoints(e.target.checked)} />
                Skeleton / joint overlay
              </label>
            </Section>
          </>
        )}

        {/* Background mode is useful for NPCs too */}
        {isNpc && (
          <Section title="Background">
            <div style={styles.row}>
              {(['forest', 'dark', 'light', 'checker'] as BgMode[]).map((b) => (
                <button key={b} style={chipStyle(bgMode === b)} onClick={() => setBgMode(b)}>
                  {b}
                </button>
              ))}
            </div>
          </Section>
        )}
      </aside>

      {/* Center: Player/NPC canvas + Sprite Sheet */}
      <main style={styles.center}>
        <section style={styles.card}>
          <div style={styles.toolbar}>
            <div style={styles.row}>
              {!isNpc && (
                <>
                  <button
                    style={chipStyle(playerMode === 'animate')}
                    onClick={() => setPlayerMode('animate')}
                  >
                    Play Animation
                  </button>
                  <button
                    style={chipStyle(playerMode === 'sideBySide')}
                    onClick={() => {
                      setPlaying(false);
                      setPlayerMode('sideBySide');
                    }}
                  >
                    Side-by-Side
                  </button>
                </>
              )}
              {(!isNpc && playerMode === 'animate') || isNpc ? (
                <>
                  <button
                    style={styles.btnPrimary}
                    onClick={() => {
                      if (isNpc) {
                        // NPC: toggle simple looping playback
                        setPlaying((p) => !p);
                      } else {
                        setPlaying((p) => {
                          const next = !p;
                          if (next) setSelectedFrame(null);
                          return next;
                        });
                      }
                    }}
                  >
                    {playing ? 'Pause' : 'Play'}
                  </button>
                  <button
                    style={styles.btn}
                    onClick={() => {
                      if (isNpc) {
                        npcPrev();
                      } else {
                        setPlaying(false);
                        const nextIdx = (safeFrame - 1 + totalFrames) % totalFrames;
                        setFrameIndex(nextIdx);
                        setSelectedFrame(nextIdx);
                      }
                    }}
                  >
                    Prev
                  </button>
                  <button
                    style={styles.btn}
                    onClick={() => {
                      if (isNpc) {
                        npcNext();
                      } else {
                        setPlaying(false);
                        const nextIdx = (safeFrame + 1) % totalFrames;
                        setFrameIndex(nextIdx);
                        setSelectedFrame(nextIdx);
                      }
                    }}
                  >
                    Next
                  </button>
                  {!isNpc && (
                    <label style={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={showOnionNext}
                        onChange={(e) => setShowOnionNext(e.target.checked)}
                      />
                      Next frame ghost
                    </label>
                  )}
                </>
              ) : null}
              <span style={{ fontSize: 12, color: '#9ca3ab', marginLeft: 4 }}>
                {isNpc
                  ? `Pose ${(npcPoseIndex % npcPoseList.length) + 1}/${npcPoseList.length}`
                  : `Frame ${safeFrame + 1}/${totalFrames} (${CLIPS[action].frameMs} ms)`}
              </span>
            </div>
            <div style={styles.row}>
              {!isNpc && playerMode === 'animate' && (
                <>
                  <span style={styles.label}>Speed</span>
                  {[0.25, 0.5, 1, 1.5, 2].map((s) => (
                    <button key={s} style={chipStyle(speed === s)} onClick={() => setSpeed(s)}>
                      {s}x
                    </button>
                  ))}
                </>
              )}
              <span style={styles.label}>Zoom</span>
              {[2, 4, 6, 8].map((z) => (
                <button key={z} style={chipStyle(zoom === z)} onClick={() => setZoom(z)}>
                  {z}x
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              ...styles.stage,
              background: BG_COLORS[bgMode],
              justifyContent: !isNpc && playerMode === 'sideBySide' ? 'flex-start' : 'center',
            }}
          >
            {isNpc ? (
              <canvas
                ref={npcCanvasRef}
                style={{ imageRendering: 'pixelated' }}
              />
            ) : playerMode === 'sideBySide' ? (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 0 }}>
                {Array.from({ length: totalFrames }, (_, idx) => {
                  const frameData = getFrameData(facing, idx);
                  return (
                    <SideBySidePlayerCell
                      key={idx}
                      index={idx}
                      data={frameData}
                      zoom={zoom}
                      selected={selectedFrame === idx}
                      showGround={showGround}
                      showJoints={showJoints}
                      activeJoint={selectedFrame === idx ? activeJoint : null}
                      onSelect={() => {
                        if (suppressNextSelectRef.current) {
                          suppressNextSelectRef.current = false;
                          return;
                        }
                        setPlaying(false);
                        setFrameIndex(idx);
                        setSelectedFrame((prev) => (prev === idx ? null : idx));
                      }}
                      onPointerDown={(canvas, e) => {
                        const hit = hitTestJointOn(canvas, frameData, e.clientX, e.clientY);
                        if (!hit) return;
                        suppressNextSelectRef.current = true;
                        setPlaying(false);
                        setFrameIndex(idx);
                        setSelectedFrame(idx);
                        setEditTab('pose');
                        setActiveJoint(hit);
                        draggingJointRef.current = { id: hit, targetFrame: idx, lastX: e.clientX, lastY: e.clientY };
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(canvas, e) => {
                        const drag = draggingJointRef.current;
                        if (drag && drag.targetFrame === idx) {
                          const dx = e.clientX - drag.lastX;
                          const dy = e.clientY - drag.lastY;
                          drag.lastX = e.clientX;
                          drag.lastY = e.clientY;
                          if (dx !== 0 || dy !== 0) applyJointDrag(drag.targetFrame, drag.id, dx, dy);
                        } else if (showJoints) {
                          setActiveJoint(hitTestJointOn(canvas, frameData, e.clientX, e.clientY));
                        }
                      }}
                      onPointerUp={() => {
                        draggingJointRef.current = null;
                      }}
                    />
                  );
                })}
              </div>
            ) : showAllFacingsPlayer ? (
              <div style={styles.eightGrid}>
                {ALL_FACINGS.map((f) => (
                  <MiniPlayerCell
                    key={f}
                    facing={f}
                    selected={f === facing}
                    data={getFrameData(f, safeFrame)}
                    zoom={Math.min(zoom, 3)}
                    showGround={showGround}
                    showJoints={showJoints}
                    onClick={() => setFacing(f)}
                  />
                ))}
              </div>
            ) : (
              <canvas
                ref={playerCanvasRef}
                style={{
                  imageRendering: 'pixelated',
                  cursor: showJoints ? (draggingJointRef.current ? 'grabbing' : activeJoint ? 'grab' : 'default') : 'default',
                }}
                onPointerDown={(e) => {
                  const hit = hitTestJointOn(playerCanvasRef.current, activeData, e.clientX, e.clientY);
                  if (!hit) return;
                  setPlaying(false);
                  setEditTab('pose');
                  setActiveJoint(hit);
                  draggingJointRef.current = { id: hit, targetFrame: safeFrame, lastX: e.clientX, lastY: e.clientY };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const drag = draggingJointRef.current;
                  if (drag) {
                    const dx = e.clientX - drag.lastX;
                    const dy = e.clientY - drag.lastY;
                    drag.lastX = e.clientX;
                    drag.lastY = e.clientY;
                    if (dx !== 0 || dy !== 0) applyJointDrag(drag.targetFrame, drag.id, dx, dy);
                  } else if (showJoints) {
                    setActiveJoint(hitTestJointOn(playerCanvasRef.current, activeData, e.clientX, e.clientY));
                  }
                }}
                onPointerUp={() => {
                  draggingJointRef.current = null;
                }}
                onPointerLeave={() => {
                  if (!draggingJointRef.current) setActiveJoint(null);
                }}
              />
            )}
          </div>
        </section>

        <section style={{ ...styles.card, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={styles.toolbar}>
            <div style={styles.row}>
              <strong style={{ fontSize: 13 }}>
                {isNpc ? `Sprite Sheet — ${activeNpcKind}` : `Sprite Sheet — ${action}`}
              </strong>
              {!isNpc && (
                <>
                  <label style={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={sheetAllFacings}
                      onChange={(e) => setSheetAllFacings(e.target.checked)}
                    />
                    All 8 facings
                  </label>
                  <label style={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={sheetSideBySide}
                      onChange={(e) => setSheetSideBySide(e.target.checked)}
                    />
                    Side-by-side
                  </label>
                </>
              )}
            </div>
            <button style={styles.btn} onClick={handleExportSheet}>
              Export Sheet PNG
            </button>
          </div>

          <div style={{ ...styles.sheetScroll, background: BG_COLORS[bgMode] }}>
            {isNpc ? (
              /* NPC sheet: one row per species, columns per pose */
              (() => {
                const poses = npcPoseList;
                const speciesList = NPC_SPECIES[activeNpcKind];
                const rows = speciesList ? [...speciesList] : [null];
                return rows.map((sp) => (
                  <div key={sp ?? 'default'} style={{ ...styles.sheetRow, gap: 6 }}>
                    <div style={styles.sheetFacingLabel}>{sp ?? activeNpcKind}</div>
                    {poses.map((p, idx) => {
                      const isSelected = sp === npcSpecies && npcPoseIndex % npcPoseList.length === idx;
                      return (
                        <NpcSheetCell
                          key={p as string}
                          kind={activeNpcKind}
                          species={sp}
                          pose={p as string}
                          selected={isSelected}
                          size={canvasSizes[npcAssetId(activeNpcKind, sp)]}
                          pixelOverride={pixelOverrides[npcFrameKey(activeNpcKind, sp, p as string)]}
                          bgColor={BG_COLORS[bgMode]}
                          onClick={() => {
                            setNpcSpecies(sp);
                            setNpcPoseIndex(idx);
                          }}
                        />
                      );
                    })}
                  </div>
                ));
              })()
            ) : (
              sheetFacings.map((f) => (
                <div key={f} style={{ ...styles.sheetRow, gap: sheetSideBySide ? 0 : 6 }}>
                  <div style={styles.sheetFacingLabel}>{f}</div>
                  {Array.from({ length: totalFrames }, (_, idx) => {
                    const isSelected = f === facing && selectedFrame === idx;
                    const cellData = getFrameData(f, idx);
                    return (
                      <SheetCell
                        key={idx}
                        data={cellData}
                        selected={isSelected}
                        sideBySide={sheetSideBySide}
                        showGround={showGround}
                        showJoints={showJoints}
                        onClick={() => {
                          setPlaying(false);
                          if (f === facing && selectedFrame === idx) {
                            setSelectedFrame(null);
                          } else {
                            setFacing(f);
                            setFrameIndex(idx);
                            setSelectedFrame(idx);
                          }
                        }}
                      />
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </section>
      </main>

      {/* Right Sidebar: Editing Tools */}
      <aside style={styles.editorPanel}>
        <div style={styles.tabBar}>
          {!isNpc && (
            <button style={chipStyle(editTab === 'pose')} onClick={() => setEditTab('pose')}>
              Rig / Pose Editor
            </button>
          )}
          <button style={chipStyle(editTab === 'pixel')} onClick={() => setEditTab('pixel')}>
            Pixel Editor
          </button>
        </div>

        {!isNpc && (
          <div style={{ fontSize: 12, color: '#9ca3ab', marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>
              Editing <code>{action}</code> · <code>{facing}</code> ·{' '}
              {selectedFrame === null ? <code>all frames (0–{totalFrames - 1})</code> : <>frame <code>{selectedFrame}</code></>}
            </span>
            {selectedFrame !== null && (
              <button style={styles.btn} onClick={() => setSelectedFrame(null)}>
                All frames
              </button>
            )}
          </div>
        )}
        {isNpc && (
          <div style={{ fontSize: 12, color: '#9ca3ab', marginBottom: 8 }}>
            Editing <code>{activeNpcKind}</code>{npcSpecies ? <> · <code>{npcSpecies}</code></> : null} · <code>{npcPose as string}</code>
          </div>
        )}

        {!isNpc && editTab === 'pose' ? (
          <div style={styles.editorScroll}>
            <div style={styles.row}>
              <button
                style={styles.btn}
                onClick={async () => {
                  const ok = await copyTextToClipboard(currentPoseJson);
                  setCopiedNotice(ok ? 'copied' : 'show');
                  if (!ok) setShowPoseJson(true);
                  setTimeout(() => setCopiedNotice('idle'), 1500);
                }}
              >
                {copiedNotice === 'copied'
                  ? 'Copied!'
                  : selectedFrame === null
                    ? 'Copy All Frames JSON'
                    : 'Copy Pose JSON'}
              </button>
              <button style={styles.btn} onClick={() => setShowPoseJson((v) => !v)}>
                {showPoseJson ? 'Hide JSON' : 'Edit JSON'}
              </button>
              <button
                style={styles.btn}
                onClick={() => {
                  setPoseOverrides((prev) => {
                    const next = { ...prev };
                    if (selectedFrame === null) {
                      for (let i = 0; i < totalFrames; i++) {
                        delete next[`${action}|${facing}|${i}`];
                      }
                    } else {
                      delete next[frameKey];
                    }
                    return next;
                  });
                  setPoseJsonError(null);
                }}
              >
                {selectedFrame === null ? 'Reset All Poses' : 'Reset Frame Pose'}
              </button>
            </div>
            {showPoseJson && (
              <div style={{ marginBottom: 8 }}>
                <textarea
                  value={poseJsonDraft}
                  spellCheck={false}
                  onFocus={() => {
                    jsonEditingRef.current = true;
                  }}
                  onBlur={() => {
                    jsonEditingRef.current = false;
                    if (!poseJsonError) {
                      setPoseJsonDraft(currentPoseJson);
                    }
                  }}
                  onChange={(e) => {
                    const text = e.currentTarget.value;
                    setPoseJsonDraft(text);
                    if (selectedFrame === null) {
                      const parsed = parseAllFramesPoseJson(text, totalFrames);
                      if (parsed.ok) {
                        setPoseJsonError(null);
                        setPoseOverrides((prev) => {
                          const next = { ...prev };
                          for (let i = 0; i < totalFrames; i++) {
                            next[`${action}|${facing}|${i}`] = parsed.poses[i];
                          }
                          return next;
                        });
                      } else {
                        setPoseJsonError(parsed.error);
                      }
                    } else {
                      const parsed = parsePoseJson(text);
                      if (parsed.ok) {
                        setPoseJsonError(null);
                        setPoseOverrides((prev) => ({
                          ...prev,
                          [frameKey]: parsed.pose,
                        }));
                      } else {
                        setPoseJsonError(parsed.error);
                      }
                    }
                  }}
                  style={{
                    width: '100%',
                    height: 160,
                    padding: 6,
                    boxSizing: 'border-box',
                    fontFamily: 'inherit',
                    fontSize: 11,
                    background: '#14161a',
                    color: '#e3dac9',
                    border: `1px solid ${poseJsonError ? '#c95656' : '#3b404a'}`,
                    borderRadius: 4,
                    resize: 'vertical',
                  }}
                />
                {poseJsonError && (
                  <div style={{ fontSize: 11, color: '#e07a7a', marginTop: 3 }}>
                    {poseJsonError}
                  </div>
                )}
              </div>
            )}

            <SliderField label="lean" min={-4} max={8} step={0.1} value={activeData.pose.lean ?? 0} onChange={(v) => updatePoseField('lean', v)} onReset={() => resetPoseField('lean')} />
            <SliderField label="crouch" min={-3} max={6} step={0.1} value={activeData.pose.crouch ?? 0} onChange={(v) => updatePoseField('crouch', v)} onReset={() => resetPoseField('crouch')} />
            <SliderField
              label="turn (deg)"
              min={-180}
              max={180}
              step={1}
              value={Math.round((activeData.pose.turn ?? 36 * DEG) * RAD_TO_DEG)}
              onChange={(v) => updatePoseField('turn', v * DEG)}
              onReset={() => resetPoseField('turn')}
            />
            <SliderField
              label="shoulderRoll (deg)"
              min={-25}
              max={25}
              step={0.5}
              value={Math.round((activeData.pose.shoulderRoll ?? 0) * RAD_TO_DEG * 10) / 10}
              onChange={(v) => updatePoseField('shoulderRoll', v * DEG)}
              onReset={() => resetPoseField('shoulderRoll')}
            />
            <SliderField label="clavicle" min={0} max={0.8} step={0.02} value={activeData.pose.clavicle ?? 0} onChange={(v) => updatePoseField('clavicle', v)} onReset={() => resetPoseField('clavicle')} />

            <div style={styles.subhead}>Near Hand (fx, fy, fz)</div>
            <SliderField label="fx" min={-10} max={10} step={0.1} value={activeData.pose.fx ?? 0} onChange={(v) => updatePoseField('fx', v)} onReset={() => resetPoseField('fx')} />
            <SliderField label="fy" min={-22} max={0} step={0.1} value={activeData.pose.fy ?? -8.5} onChange={(v) => updatePoseField('fy', v)} onReset={() => resetPoseField('fy')} />
            <SliderField label="fz" min={-10} max={10} step={0.1} value={activeData.pose.fz ?? 4.5} onChange={(v) => updatePoseField('fz', v)} onReset={() => resetPoseField('fz')} />

            <div style={styles.subhead}>Far Hand (bx, by, bz)</div>
            <SliderField label="bx" min={-10} max={10} step={0.1} value={activeData.pose.bx ?? 0} onChange={(v) => updatePoseField('bx', v)} onReset={() => resetPoseField('bx')} />
            <SliderField label="by" min={-22} max={0} step={0.1} value={activeData.pose.by ?? -8.5} onChange={(v) => updatePoseField('by', v)} onReset={() => resetPoseField('by')} />
            <SliderField label="bz" min={-10} max={10} step={0.1} value={activeData.pose.bz ?? -4.5} onChange={(v) => updatePoseField('bz', v)} onReset={() => resetPoseField('bz')} />

            <div style={styles.subhead}>Near Elbow Pole (elbows[0])</div>
            <SliderField label="elN.x" min={-4} max={4} step={0.1} value={activeData.pose.elbows?.[0]?.[0] ?? -0.55} onChange={(v) => updateElbow(0, 0, v)} onReset={() => resetElbowAxis(0, 0)} />
            <SliderField label="elN.y" min={-4} max={4} step={0.1} value={activeData.pose.elbows?.[0]?.[1] ?? -1} onChange={(v) => updateElbow(0, 1, v)} onReset={() => resetElbowAxis(0, 1)} />
            <SliderField label="elN.z" min={-4} max={4} step={0.1} value={activeData.pose.elbows?.[0]?.[2] ?? 0.45} onChange={(v) => updateElbow(0, 2, v)} onReset={() => resetElbowAxis(0, 2)} />

            <div style={styles.subhead}>Far Elbow Pole (elbows[1])</div>
            <SliderField label="elF.x" min={-4} max={4} step={0.1} value={activeData.pose.elbows?.[1]?.[0] ?? -0.55} onChange={(v) => updateElbow(1, 0, v)} onReset={() => resetElbowAxis(1, 0)} />
            <SliderField label="elF.y" min={-4} max={4} step={0.1} value={activeData.pose.elbows?.[1]?.[1] ?? -1} onChange={(v) => updateElbow(1, 1, v)} onReset={() => resetElbowAxis(1, 1)} />
            <SliderField label="elF.z" min={-4} max={4} step={0.1} value={activeData.pose.elbows?.[1]?.[2] ?? -0.45} onChange={(v) => updateElbow(1, 2, v)} onReset={() => resetElbowAxis(1, 2)} />
          </div>
        ) : (
          <div style={styles.editorScroll}>
            <div style={styles.row}>
              {(['pencil', 'eraser', 'eyedropper'] as PixelTool[]).map((t) => (
                <button key={t} style={chipStyle(pixelTool === t)} onClick={() => setPixelTool(t)}>
                  {t}
                </button>
              ))}
            </div>
            <div style={styles.row}>
              <label style={styles.checkRow}>
                <input type="checkbox" checked={mirrorPaint} onChange={(e) => setMirrorPaint(e.target.checked)} />
                Mirror X
              </label>
              <label style={styles.checkRow}>
                <input type="checkbox" checked={showPixelGrid} onChange={(e) => setShowPixelGrid(e.target.checked)} />
                Grid
              </label>
            </div>
            <div style={styles.row}>
              <span style={styles.label}>Canvas Size</span>
              <span style={{ fontSize: 11, color: '#e3dac9', minWidth: 44 }}>{activeFrameW} × {activeFrameH}</span>
              {(canvasWidthOverride !== null || canvasHeightOverride !== null) && (
                <button
                  style={styles.btn}
                  onClick={handleResetToNative}
                >
                  Reset to native
                </button>
              )}
            </div>
            <div style={styles.row}>
              <button style={styles.btn} onClick={handleUndoPixel} disabled={!pixelUndo[frameKey]?.length}>
                Undo
              </button>
              <button
                style={styles.btn}
                onClick={() =>
                  setPixelOverrides((prev) => {
                    const next = { ...prev };
                    delete next[frameKey];
                    return next;
                  })
                }
              >
                Reset Pixels
              </button>
              <button
                style={styles.btn}
                onClick={() => {
                  const fname = isNpc
                    ? `lofi-forest-npc-${activeNpcKind}${npcSpecies ? `-${npcSpecies}` : ''}-${npcPose as string}.png`
                    : `lofi-forest-${action}-${facing}-f${safeFrame}.png`;
                  const rgba = isNpc
                    ? (npcFrameData?.finalRgba ?? new Uint8ClampedArray(activeFrameW * activeFrameH * 4))
                    : activeData.finalRgba;
                  downloadRgbaPng(fname, activeFrameW, activeFrameH, rgba);
                }}
              >
                Export PNG
              </button>
            </div>

            <div style={styles.row}>
              <button
                style={styles.btn}
                onClick={async () => {
                  const ok = await copyTextToClipboard(currentPixelsJson);
                  setCopiedNotice(ok ? 'copied' : 'show');
                  setTimeout(() => setCopiedNotice('idle'), 1500);
                }}
              >
                {copiedNotice === 'copied' ? 'Copied!' : 'Copy Pixels JSON'}
              </button>
              <button style={styles.btn} onClick={() => setShowPixelJson((v) => !v)}>
                {showPixelJson ? 'Hide JSON' : 'Edit JSON'}
              </button>
              <button
                style={styles.btn}
                onClick={() => {
                  setPixelOverrides((prev) => {
                    const next = { ...prev };
                    delete next[frameKey];
                    return next;
                  });
                  setPixelJsonError(null);
                }}
              >
                Reset Pixels JSON
              </button>
            </div>
            {isNpc && (
              <div style={{ marginBottom: 8 }}>
                <button style={styles.btnPrimary} onClick={handleSaveNpc} disabled={saving}>
                  {saving ? 'Saving…' : 'Save to Disk'}
                </button>
                {saveNotice && (
                  <div role="status" style={{ fontSize: 11, color: saveNotice.ok ? '#fff3a8' : '#e07a7a', marginTop: 3 }}>
                    {saveNotice.text}
                  </div>
                )}
                <div style={{ fontSize: 10, color: '#9ca3ab', marginTop: 3 }}>
                  Writes every pose to <code>defs/character/{npcAssetId(activeNpcKind, npcSpecies)}/asset.json</code>.
                  The dev server hot-reloads it; an NPC already on screen changes at its next pose change.
                </div>
              </div>
            )}
            {showPixelJson && (
              <div style={{ marginBottom: 8 }}>
                <textarea
                  value={pixelJsonDraft}
                  spellCheck={false}
                  onFocus={() => {
                    pixelJsonEditingRef.current = true;
                  }}
                  onBlur={() => {
                    pixelJsonEditingRef.current = false;
                    if (applyResizedPixelsJson()) return;
                    if (!pixelJsonError) {
                      setPixelJsonDraft(currentPixelsJson);
                    }
                  }}
                  onChange={(e) => {
                    const text = e.currentTarget.value;
                    setPixelJsonDraft(text);
                    const parsed = parsePixelsJson(text, activeFrameW, activeFrameH);
                    if (parsed.ok) {
                      setPixelJsonError(null);
                      setPixelOverrides((prev) => ({ ...prev, [frameKey]: parsed.rgba }));
                    } else {
                      const sized = parseSizedPixelsJson(text);
                      setPixelJsonError(
                        sized.ok ? `New size ${sized.width} × ${sized.height}: click outside the box to apply` : parsed.error
                      );
                    }
                  }}
                  style={{
                    width: '100%',
                    height: 160,
                    padding: 6,
                    boxSizing: 'border-box',
                    fontFamily: 'inherit',
                    fontSize: 11,
                    background: '#14161a',
                    color: '#e3dac9',
                    border: `1px solid ${pixelJsonError ? '#c95656' : '#3b404a'}`,
                    borderRadius: 4,
                    resize: 'vertical',
                  }}
                />
                {pixelJsonError && (
                  <div style={{ fontSize: 11, color: '#e07a7a', marginTop: 3 }}>
                    {pixelJsonError}
                  </div>
                )}
              </div>
            )}
            <div style={{ ...styles.pixelCanvasWrap, background: BG_COLORS[bgMode] }}>
              <canvas
                ref={editorCanvasRef}
                style={{
                  width: activeFrameW * pixelEditorZoom,
                  height: activeFrameH * pixelEditorZoom,
                  imageRendering: 'pixelated',
                  cursor: 'crosshair',
                }}
                onPointerDown={(e) => {
                  paintingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handlePixelPointer(e, true);
                }}
                onPointerMove={(e) => {
                  if (paintingRef.current) handlePixelPointer(e, false);
                }}
                onPointerUp={() => {
                  paintingRef.current = false;
                }}
              />
            </div>

            <div style={styles.subhead}>Palette Swatches</div>
            <div style={styles.swatchWrap}>
              {(isNpc ? npcSwatches : swatches).map((hex) => (
                <button
                  key={hex}
                  title={hex}
                  onClick={() => {
                    setActiveColor(hex);
                    setPixelTool('pencil');
                  }}
                  style={{
                    ...styles.swatchBtn,
                    background: hex,
                    outline: activeColor === hex ? '2px solid #ffc45c' : '1px solid #3b404a',
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={{ marginBottom: 14 }}>
    <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#9ca3ab', marginBottom: 6 }}>
      {title}
    </div>
    {children}
  </div>
);

const SliderField: React.FC<{
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onReset: () => void;
}> = ({ label, min, max, step, value, onChange, onReset }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontSize: 12 }}>
    <span style={{ width: 88, color: '#e3dac9' }}>{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ flex: 1, minWidth: 0 }}
    />
    <span style={{ width: 38, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#9ca3ab' }}>
      {Math.round(value * 100) / 100}
    </span>
    <button
      type="button"
      title={`Reset ${label}`}
      onClick={onReset}
      style={{
        padding: '2px 5px',
        fontSize: 10,
        borderRadius: 3,
        border: '1px solid #3b404a',
        background: '#2a2d38',
        color: '#9ca3ab',
        cursor: 'pointer',
      }}
    >
      Reset
    </button>
  </div>
);

const SheetCell: React.FC<{
  data: RenderedFrameBuffer & { finalRgba: Uint8ClampedArray };
  selected: boolean;
  sideBySide: boolean;
  showGround: boolean;
  showJoints: boolean;
  onClick: () => void;
}> = ({ data, selected, sideBySide, showGround, showJoints, onClick }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    drawBufferToCanvas(ref.current, data.finalRgba, 1, STUDIO_FRAME_W, STUDIO_FRAME_H, {
      showGround,
      joints: showJoints ? data.joints : undefined,
      mirrored: data.mirrored,
    });
  }, [data, showGround, showJoints]);
  return (
    <button
      onClick={onClick}
      style={{
        padding: sideBySide ? 0 : 2,
        background: selected ? 'rgba(255, 196, 92, 0.22)' : 'transparent',
        border: sideBySide
          ? selected
            ? 'none'
            : 'none'
          : selected
            ? '2px solid #ffc45c'
            : '1px solid rgba(255,255,255,0.12)',
        borderBottom: sideBySide ? (selected ? '2px solid #ffc45c' : '2px solid transparent') : undefined,
        borderRadius: sideBySide ? 0 : 4,
        cursor: 'pointer',
      }}
    >
      <canvas ref={ref} style={{ width: 64, height: 64, imageRendering: 'pixelated', display: 'block' }} />
    </button>
  );
};

const NpcSheetCell: React.FC<{
  kind: NpcKind;
  species: string | null;
  pose: string;
  selected: boolean;
  size: { w: number; h: number } | undefined;
  pixelOverride: Uint8ClampedArray | undefined;
  bgColor: string;
  onClick: () => void;
}> = ({ kind, species, pose, selected, size, pixelOverride, bgColor, onClick }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const data = useMemo(() => renderNpcFrameBuffer(kind, species, pose, size?.w, size?.h), [kind, species, pose, size]);
  const finalRgba = pixelOverride ?? data.rgba;
  useEffect(() => {
    drawBufferToCanvas(ref.current, finalRgba, 2, data.width, data.height, {});
  }, [finalRgba, data.width, data.height]);
  return (
    <button
      onClick={onClick}
      title={`${species ?? kind} ${pose}`}
      style={{
        padding: 2,
        background: selected ? 'rgba(255, 196, 92, 0.22)' : bgColor,
        border: selected ? '2px solid #ffc45c' : '1px solid rgba(255,255,255,0.12)',
        borderRadius: 4,
        cursor: 'pointer',
      }}
    >
      <canvas
        ref={ref}
        style={{ width: data.width * 2, height: data.height * 2, imageRendering: 'pixelated', display: 'block' }}
      />
    </button>
  );
};

const SideBySidePlayerCell: React.FC<{
  index: number;
  data: RenderedFrameBuffer & { finalRgba: Uint8ClampedArray };
  zoom: number;
  selected: boolean;
  showGround: boolean;
  showJoints: boolean;
  activeJoint: JointHandleId | null;
  onSelect: () => void;
  onPointerDown: (canvas: HTMLCanvasElement | null, e: React.PointerEvent<HTMLCanvasElement>) => void;
  onPointerMove: (canvas: HTMLCanvasElement | null, e: React.PointerEvent<HTMLCanvasElement>) => void;
  onPointerUp: () => void;
}> = ({ index, data, zoom, selected, showGround, showJoints, activeJoint, onSelect, onPointerDown, onPointerMove, onPointerUp }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    drawBufferToCanvas(ref.current, data.finalRgba, zoom, STUDIO_FRAME_W, STUDIO_FRAME_H, {
      showGround,
      joints: showJoints ? data.joints : undefined,
      mirrored: data.mirrored,
      activeJoint,
    });
  }, [data, zoom, showGround, showJoints, activeJoint]);
  return (
    <div
      onClick={onSelect}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        borderBottom: selected ? '2px solid #ffc45c' : '2px solid transparent',
        background: selected ? 'rgba(255, 196, 92, 0.14)' : 'transparent',
        cursor: showJoints ? 'grab' : 'pointer',
      }}
    >
      <canvas
        ref={ref}
        style={{ imageRendering: 'pixelated', display: 'block' }}
        onPointerDown={(e) => onPointerDown(ref.current, e)}
        onPointerMove={(e) => onPointerMove(ref.current, e)}
        onPointerUp={onPointerUp}
      />
      <span style={{ fontSize: 10, color: selected ? '#fff3a8' : '#9ca3ab', paddingBottom: 2 }}>f{index}</span>
    </div>
  );
};

const MiniPlayerCell: React.FC<{
  facing: Facing;
  selected: boolean;
  data: RenderedFrameBuffer & { finalRgba: Uint8ClampedArray };
  zoom: number;
  showGround: boolean;
  showJoints: boolean;
  onClick: () => void;
}> = ({ facing, selected, data, zoom, showGround, showJoints, onClick }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    drawBufferToCanvas(ref.current, data.finalRgba, zoom, STUDIO_FRAME_W, STUDIO_FRAME_H, {
      showGround,
      joints: showJoints ? data.joints : undefined,
      mirrored: data.mirrored,
    });
  }, [data, zoom, showGround, showJoints]);
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: 4,
        background: selected ? 'rgba(255,196,92,0.18)' : 'rgba(0,0,0,0.2)',
        border: selected ? '1px solid #ffc45c' : '1px solid rgba(255,255,255,0.12)',
        borderRadius: 6,
        cursor: 'pointer',
        color: '#e3dac9',
        fontSize: 10,
      }}
    >
      <canvas ref={ref} style={{ imageRendering: 'pixelated' }} />
      <span>{facing}</span>
    </button>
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
  };
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'grid',
    gridTemplateColumns: '250px 1fr 310px',
    height: '100vh',
    background: '#14161a',
    color: '#e3dac9',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  sidebar: {
    padding: 14,
    borderRight: '1px solid #2b303a',
    overflowY: 'auto',
    background: '#1a1c23',
  },
  brand: { fontSize: 14, marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid #2b303a' },
  center: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    padding: 12,
    minWidth: 0,
    minHeight: 0,
  },
  editorPanel: {
    padding: 14,
    borderLeft: '1px solid #2b303a',
    background: '#1a1c23',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
  },
  editorScroll: { overflowY: 'auto', flex: 1, paddingRight: 4 },
  card: {
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 8,
    padding: 10,
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  stage: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 220,
    borderRadius: 6,
    padding: 10,
    overflow: 'auto',
  },
  eightGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, auto)',
    gap: 6,
  },
  sheetScroll: {
    flex: 1,
    overflow: 'auto',
    borderRadius: 6,
    padding: 8,
  },
  sheetRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  sheetFacingLabel: {
    width: 78,
    fontSize: 11,
    color: '#fff3a8',
    flexShrink: 0,
  },
  chipGrid: { display: 'flex', flexWrap: 'wrap', gap: 5 },
  row: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  checkRow: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 4 },
  label: { fontSize: 11, color: '#9ca3ab', marginLeft: 4 },
  subhead: { fontSize: 11, color: '#ffc45c', marginTop: 10, marginBottom: 4, textTransform: 'uppercase' },
  tabBar: { display: 'flex', gap: 6, marginBottom: 10 },
  btn: {
    padding: '4px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #4e5561',
    background: '#2a2d38',
    color: '#e3dac9',
    cursor: 'pointer',
  },
  btnPrimary: {
    padding: '4px 12px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #ffc45c',
    background: '#8f493b',
    color: '#fff3a8',
    cursor: 'pointer',
  },
  swatchBtn: { width: 22, height: 22, borderRadius: 4, border: 'none', cursor: 'pointer' },
  swatchWrap: { display: 'flex', flexWrap: 'wrap', gap: 5 },
  pixelCanvasWrap: {
    display: 'flex',
    justifyContent: 'center',
    padding: 8,
    borderRadius: 6,
    border: '1px solid #2b303a',
    marginTop: 6,
  },
};
