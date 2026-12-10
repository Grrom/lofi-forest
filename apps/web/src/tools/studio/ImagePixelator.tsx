import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ART_PALETTE, MAX_PICTURE_SIDE } from '@lofi/shared';
import { pixelate, type PixelGrid, type SourceImage } from './pixelateImage';

/** Bigger uploads are shrunk to this before converting, so the controls stay quick. */
const MAX_SOURCE_SIDE = 1024;
const MAX_COLOR_CHOICES = [0, 4, 6, 8, 12, 16, 24];

/** Read an image file's pixels in the browser. Nothing is uploaded anywhere. */
export async function decodeImage(file: File): Promise<SourceImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export interface ImagePixelatorProps {
  /** The size to start from. */
  width: number;
  height: number;
  /** The picture being replaced has to keep its size. */
  lockSize: boolean;
  onApply: (grid: PixelGrid) => void;
  decode?: (file: File) => Promise<SourceImage>;
}

const clampSide = (value: string) => Math.max(1, Math.min(MAX_PICTURE_SIDE, Math.round(Number(value)) || 1));

const hexOf = (name: string) => {
  const [group, tone] = name.split('.');
  return (ART_PALETTE as Record<string, Record<string, string>>)[group!]![tone!]!;
};

/** Upload a picture and turn it into pixel art in palette colours. */
export const ImagePixelator: React.FC<ImagePixelatorProps> = ({
  width,
  height,
  lockSize,
  onApply,
  decode = decodeImage,
}) => {
  const [source, setSource] = useState<SourceImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ w: String(width), h: String(height) });
  const [removeBackground, setRemoveBackground] = useState(true);
  const [trim, setTrim] = useState(true);
  const [outline, setOutline] = useState(false);
  const [maxColors, setMaxColors] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const w = lockSize ? width : clampSide(size.w);
  const h = lockSize ? height : clampSide(size.h);

  const grid = useMemo(
    () => source && pixelate(source, { width: w, height: h, removeBackground, trim, outline, maxColors }),
    [source, w, h, removeBackground, trim, outline, maxColors]
  );
  const empty = grid ? grid.every((row) => row.every((name) => !name)) : false;
  const zoom = Math.max(1, Math.floor(192 / Math.max(w, h)));

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !grid) return;
    ctx.clearRect(0, 0, w * zoom, h * zoom);
    grid.forEach((row, y) =>
      row.forEach((name, x) => {
        if (!name) return;
        ctx.fillStyle = hexOf(name);
        ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
      })
    );
  }, [grid, w, h, zoom]);

  const choose = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // so that choosing the same file again reads it again
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      setSource(await decode(file));
    } catch {
      setSource(null);
      setError('Could not read that image.');
    }
  };

  const toggle = (label: string, checked: boolean, set: (value: boolean) => void) => (
    <label>
      <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} /> {label}
    </label>
  );

  return (
    <div style={styles.box}>
      <label>
        Image to pixels:{' '}
        <input type="file" accept="image/*" aria-label="Upload image to pixelate" onChange={(e) => void choose(e)} />
      </label>
      <div style={styles.muted}>Only upload art or photos made by a person, never AI-generated.</div>
      {error && <div role="alert">{error}</div>}
      {source && (
        <>
          <div style={styles.row}>
            {(['w', 'h'] as const).map((side) => (
              <label key={side}>
                {side === 'w' ? 'Width' : 'Height'}{' '}
                <input
                  type="number"
                  aria-label={`Pixelated ${side === 'w' ? 'width' : 'height'}`}
                  min={1}
                  max={MAX_PICTURE_SIDE}
                  disabled={lockSize}
                  value={lockSize ? (side === 'w' ? width : height) : size[side]}
                  onChange={(e) => setSize((s) => ({ ...s, [side]: e.target.value }))}
                  style={{ width: 56 }}
                />
              </label>
            ))}
            <label>
              Colours{' '}
              <select value={maxColors} onChange={(e) => setMaxColors(Number(e.target.value))}>
                {MAX_COLOR_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n || 'no limit'}
                  </option>
                ))}
              </select>
            </label>
            {toggle('Remove background', removeBackground, setRemoveBackground)}
            {toggle('Trim margins', trim, setTrim)}
            {toggle('Outline', outline, setOutline)}
          </div>
          <canvas
            ref={canvasRef}
            aria-label="Pixelated preview"
            width={w * zoom}
            height={h * zoom}
            style={{ imageRendering: 'pixelated', background: '#527551', alignSelf: 'flex-start' }}
          />
          {empty && <div role="alert">Nothing is left of the image. Turn off “Remove background”.</div>}
          <button type="button" disabled={empty} style={styles.button} onClick={() => grid && onApply(grid)}>
            Use these pixels
          </button>
        </>
      )}
    </div>
  );
};

const styles: Record<string, React.CSSProperties> = {
  box: { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11, border: '1px solid #3b404a', padding: 8 },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  muted: { color: '#9ca3ab' },
  button: {
    alignSelf: 'flex-start',
    padding: '3px 8px',
    fontSize: 11,
    cursor: 'pointer',
    background: '#ffc45c',
    color: '#14161a',
    border: '1px solid #3b404a',
    borderRadius: 4,
  },
};
