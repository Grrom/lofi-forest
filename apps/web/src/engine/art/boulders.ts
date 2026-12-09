// Boulders in three sizes: knee high, waist high, and taller than a character.
// Sculpted with a 3D height buffer for true 3/4-oblique volume: lit top plateau, cleaved cliff faces,
// carved fissures, warm earthy mineral base, velvety overhanging moss caps with drop shadows,
// and curved grounded silhouettes tucked into meadow grass. Pure: no Pixi.

import { selOut } from './selout';
import { PAL } from './palette';
import { Pix, hash3, type Rgb } from './pix';

const { stone: ST, grass: GR, foliage: FO, dirt: DT } = PAL;

export const BOULDER_SIZES = {
  small: { w: 32, h: 32 },
  medium: { w: 32, h: 36 },
  large: { w: 64, h: 72 },
} as const;
export type BoulderSize = keyof typeof BOULDER_SIZES;
export const BOULDER_VARIANTS = 3;

/** One 3D rock mass: centre, horizontal/vertical radii, facet count, and depth bias (higher = closer). */
type Lump = {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  facets: number;
  zBias: number;
  moss: number;
};

/** Multi-lump 3D rock compositions per size and variant. Curved bases sit softly on h - 3..h - 2. */
const LUMPS: Record<BoulderSize, Lump[][]> = {
  small: [
    [
      { cx: 14, cy: 23, rx: 9.5, ry: 7.2, facets: 5, zBias: 0.1, moss: 0.65 },
      { cx: 22.5, cy: 25.5, rx: 5.5, ry: 4.4, facets: 3, zBias: 0.45, moss: 0 },
    ],
    [
      { cx: 16.5, cy: 23.2, rx: 10.5, ry: 7.4, facets: 6, zBias: 0.2, moss: 0 },
      { cx: 9.5, cy: 26, rx: 4.5, ry: 3.6, facets: 3, zBias: 0.5, moss: 0 },
    ],
    [
      { cx: 19, cy: 22.5, rx: 8.6, ry: 7.6, facets: 5, zBias: 0.1, moss: 0.55 },
      { cx: 10.5, cy: 25.2, rx: 6.2, ry: 4.8, facets: 4, zBias: 0.45, moss: 0 },
    ],
  ],
  medium: [
    [
      { cx: 16, cy: 20, rx: 12.2, ry: 13.8, facets: 7, zBias: 0.1, moss: 0.65 },
      { cx: 23.5, cy: 26.8, rx: 5.8, ry: 6.2, facets: 4, zBias: 0.55, moss: 0 },
    ],
    [
      { cx: 18.5, cy: 19.2, rx: 10.8, ry: 14.2, facets: 7, zBias: 0.1, moss: 0 },
      { cx: 9.8, cy: 25.6, rx: 7.2, ry: 7.6, facets: 4, zBias: 0.5, moss: 0.55 },
    ],
    [
      { cx: 13.5, cy: 20.5, rx: 10.8, ry: 13.4, facets: 7, zBias: 0.1, moss: 0.5 },
      { cx: 22.8, cy: 25.8, rx: 6.6, ry: 7.4, facets: 4, zBias: 0.52, moss: 0 },
    ],
  ],
  large: [
    [
      { cx: 32, cy: 36, rx: 22, ry: 30, facets: 11, zBias: 0.0, moss: 0.7 },
      { cx: 15, cy: 52, rx: 12, ry: 15, facets: 6, zBias: 0.48, moss: 0.5 },
      { cx: 49, cy: 55, rx: 11.5, ry: 13, facets: 5, zBias: 0.55, moss: 0 },
    ],
    [
      { cx: 38, cy: 35, rx: 20, ry: 31, facets: 10, zBias: 0.0, moss: 0.45 },
      { cx: 20, cy: 46, rx: 16.5, ry: 21, facets: 7, zBias: 0.42, moss: 0 },
      { cx: 47, cy: 58, rx: 12.5, ry: 10.5, facets: 5, zBias: 0.7, moss: 0 },
    ],
    [
      { cx: 27, cy: 37, rx: 21, ry: 29, facets: 10, zBias: 0.0, moss: 0.6 },
      { cx: 46, cy: 46, rx: 14, ry: 20, facets: 6, zBias: 0.45, moss: 0 },
      { cx: 14, cy: 58, rx: 11, ry: 10, facets: 5, zBias: 0.68, moss: 0.45 },
    ],
  ],
};

interface RockPixel {
  z: number;
  lumpIdx: number;
  nx: number;
  ny: number;
  nz: number;
  /** Normalized height from base (0 = ground edge, 1 = top crown). */
  hNorm: number;
  /** Facet id for crisp cleaved stone edges. */
  facetId: number;
  /** True if on a cleaved ridge / fissure crease. */
  isCrevice: boolean;
  /** Moss eligibility weight (0..1). */
  mossScore: number;
}

/**
 * Evaluate a single faceted 3D rock mass onto the shared height buffer.
 * Uses angular sculpted contours + rounded grounded bottom so boulders feel heavy & 3D, never flat.
 */
function sculptLump(
  buf: (RockPixel | null)[],
  w: number,
  h: number,
  lump: Lump,
  lumpIdx: number,
  seed: number
): void {
  const { cx, cy, rx, ry, facets, zBias, moss } = lump;
  const maxFloorY = h - 2;

  // Angular rock silhouette harmonics (5 smooth low-order rock ridges so edges feel chiseled, not jagged)
  const hA = hash3(seed, 1, 10) * Math.PI * 2;
  const hB = hash3(seed, 2, 11) * Math.PI * 2;
  const hC = hash3(seed, 3, 12) * Math.PI * 2;

  // Facet plane centres with tilted 3D normal perturbations (gives genuine chiseled stone planes)
  const planes = Array.from({ length: facets }, (_, i) => {
    const a = i * 2.39996 + hash3(seed, i, 21) * 1.1;
    const rad = Math.sqrt((i + 0.45) / facets) * 0.78;
    return {
      x: cx + Math.cos(a) * rad * rx,
      y: cy + Math.sin(a) * rad * ry,
      dnx: (hash3(seed, i, 22) - 0.5) * 0.46,
      dny: (hash3(seed, i, 23) - 0.5) * 0.42,
    };
  });

  // Optional diagonal fissure line cutting across medium/large rocks
  const hasFissure = ry >= 11;
  const fisY = cy + (hash3(seed, 7, 30) - 0.35) * ry * 0.45;
  const fisSlope = (hash3(seed, 8, 31) - 0.5) * 0.65;
  const fisMinX = cx - rx * (0.45 + hash3(seed, 9, 32) * 0.25);
  const fisMaxX = cx + rx * (0.25 + hash3(seed, 10, 33) * 0.35);

  const x0 = Math.max(2, Math.floor(cx - rx * 1.25));
  const x1 = Math.min(w - 3, Math.ceil(cx + rx * 1.25));
  const y0 = Math.max(2, Math.floor(cy - ry * 1.2));
  const y1 = Math.min(maxFloorY, Math.ceil(cy + ry * 1.1));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      // Slightly broader, heavier lower base + gently curved grounded bottom (no flat ruler cut!)
      const bottomSpread = y > cy ? 1 + ((y - cy) / ry) * 0.14 : 1 - ((cy - y) / ry) * 0.1;
      const sx = dx / bottomSpread;
      const sy = (y - cy) / ry;

      const ang = Math.atan2(sy, sx);
      // Chiseled organic radius variation — quieter near the bottom so the base curves smoothly into the earth
      const bottomCalm = sy > 0.45 ? Math.max(0.25, 1 - (sy - 0.45) * 1.3) : 1;
      const rockR =
        1.0 +
        (Math.sin(ang * 3 + hA) * 0.085 +
          Math.sin(ang * 5 + hB) * 0.048 +
          Math.cos(ang * 2 + hC) * 0.055) *
          bottomCalm;

      // Grounded 3/4 oblique bottom curve: gentle convex arc resting on the soil
      const bottomLimit = 0.86 + Math.sqrt(Math.max(0, 1 - sx * sx * 0.82)) * 0.12;
      if (sy > bottomLimit) continue;

      // Super-ellipsoid rock body (squared slightly so rock has heavy shoulders & flat-ish top plateau)
      const q = (Math.abs(sx) ** 2.15 + Math.abs(sy) ** 2.15) ** (1 / 2.15) / rockR;
      if (q > 1) continue;

      // 3D height above ground plane (higher near crown & front belly)
      const dome = Math.sqrt(Math.max(0.001, 1 - q * q));
      // Flatten top crown slightly to create a true 3/4-oblique top shelf & sharp cliff break!
      const topPlateau = sy < -0.22 ? Math.min(1, (-0.22 - sy) * 1.45) : 0;

      // Nearest & second-nearest Voronoi cleavage facet
      let best = 0;
      let d1 = Infinity;
      let d2 = Infinity;
      for (let i = 0; i < planes.length; i++) {
        const pl = planes[i]!;
        const dd = Math.hypot((x - pl.x) * 1.12, (y - pl.y) * 0.92);
        if (dd < d1) {
          d2 = d1;
          d1 = dd;
          best = i;
        } else if (dd < d2) {
          d2 = dd;
        }
      }
      const pl = planes[best]!;

      // Surface normal in 3/4 oblique space:
      // - Top shelf points strongly upward (ny negative, nz positive)
      // - Front wall turns downward & forward
      let nx = sx * 0.82 + pl.dnx * (1 - topPlateau * 0.5);
      let ny = sy * 0.78 - topPlateau * 0.52 + pl.dny * 0.65;
      let nz = dome * 0.95 + 0.15;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      // Cleavage crease right between adjacent facets or along carved fissure
      let isCrevice = false;
      if (hasFissure && x >= fisMinX && x <= fisMaxX) {
        const fy = fisY + (x - cx) * fisSlope + Math.sin(x * 0.35 + seed) * 1.2;
        if (Math.abs(y - fy) < 0.72) isCrevice = true;
      }

      // Depth value for front-to-back lump sorting
      const z = zBias + dome * 0.55 + (sy + 1) * 0.12;
      const idx = y * w + x;
      const prev = buf[idx];
      if (prev && prev.z >= z) continue;

      // Subtle asymmetric moss patch perched high on the top-left shoulder (leaving ~85-90% bare chiseled stone)
      const mossCenterX = -0.22 + (hash3(seed, 5, 41) - 0.5) * 0.3;
      const horizMask = Math.max(0, 1 - ((sx - mossCenterX) / 0.52) ** 2);
      const mossWave =
        Math.sin((x - cx) * 0.42 + seed) * 0.09 +
        Math.cos((x - cx) * 0.75 + seed * 1.7) * 0.05;
      const mossEdgeY = -0.56 + horizMask * 0.24 + mossWave;
      const mossDepth = mossEdgeY - sy;
      const mossScore = moss > 0 && horizMask > 0.12 && mossDepth > 0 ? Math.min(1, mossDepth * 3.5) * moss : 0;

      // Normalized height from rock base (0 at soil contact -> 1 at top crown)
      const hNorm = Math.max(0, Math.min(1, (bottomLimit - sy) / Math.max(0.2, bottomLimit + 1)));

      buf[idx] = {
        z,
        lumpIdx,
        nx,
        ny,
        nz,
        hNorm,
        facetId: lumpIdx * 32 + best,
        isCrevice,
        mossScore,
      };
    }
  }
}

export function boulder(size: BoulderSize, variant = 0): Pix {
  const { w, h } = BOULDER_SIZES[size];
  const p = new Pix(w, h);
  const lumps = LUMPS[size][variant % BOULDER_VARIANTS]!;
  const buf = new Array<RockPixel | null>(w * h).fill(null);

  lumps.forEach((l, i) => sculptLump(buf, w, h, l, i, variant * 29 + i * 11 + w));

  // Top-left + overhead sun vector (matches docs/art-style.md 3/4 oblique lighting)
  const lx = -0.54;
  const ly = -0.68;
  const lz = 0.49;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const px = buf[y * w + x];
      if (!px) continue;

      const above = buf[(y - 1) * w + x];
      const below = buf[(y + 1) * w + x];
      const left = buf[y * w + (x - 1)];
      const right = buf[y * w + (x + 1)];

      // True 3D Lambertian shading
      let lit = px.nx * lx + px.ny * ly + px.nz * lz;

      // Bevel catch-light along upper rim & facet transitions (gives unmistakable chiseled 3D planes!)
      const facetBreakBelow = below && below.lumpIdx === px.lumpIdx && below.facetId !== px.facetId;
      const facetBreakAbove = above && above.lumpIdx === px.lumpIdx && above.facetId !== px.facetId;
      if (!above || (above.lumpIdx !== px.lumpIdx && above.z < px.z)) {
        lit += 0.24; // sunlit top silhouette ridge
      } else if (facetBreakBelow) {
        lit += 0.14; // bright upper bevel of a cleaved ridge
      } else if (facetBreakAbove) {
        lit -= 0.14; // shaded lip right under a ridge
      }

      // Ambient occlusion where a closer lump meets a rear lump
      const lumpSeam =
        (left && left.lumpIdx !== px.lumpIdx && left.z > px.z) ||
        (right && right.lumpIdx !== px.lumpIdx && right.z > px.z) ||
        (above && above.lumpIdx !== px.lumpIdx && above.z > px.z);

      // Grounded base occlusion (curved underside turning into the earth)
      if (px.hNorm < 0.16) {
        lit -= (0.16 - px.hNorm) * 2.2;
      }

      // Subtle mineral surface grain (tiny organic stone speckle, no noisy grids)
      const grain = hash3(x, y, variant * 13 + w);
      if (grain < 0.045) lit -= 0.16;
      else if (grain > 0.965 && px.hNorm > 0.28) lit += 0.12;

      // Determine stone color (cool slate body + subtle warm earth mineral grounding near base)
      let c: Rgb;
      if (px.isCrevice || lumpSeam) {
        c = ST.deep;
      } else if (above?.isCrevice) {
        c = lit > 0.05 ? ST.highlight : ST.mid; // crisp lit upper lip of a fissure
      } else if (lit > 0.42) {
        c = ST.highlight;
      } else if (lit > 0.06) {
        c = ST.mid;
      } else if (lit > -0.24) {
        // Blend warm earthy stone shadow near soil contact so rocks harmonize with warm forest ground
        c = px.hNorm < 0.2 && grain < 0.55 ? DT.shadow : ST.shadow;
      } else {
        c = px.hNorm < 0.14 && grain < 0.5 ? DT.deep : ST.deep;
      }

      // Overhanging velvety moss cap on upward-facing crown + 1px cast shadow right under the moss lip!
      const isMoss = px.mossScore > 0.18 && (!left || !right || px.ny < 0.15);
      const underMossLip =
        !isMoss &&
        above !== null &&
        above.lumpIdx === px.lumpIdx &&
        above.mossScore > 0.18;

      if (isMoss) {
        const topRim = !above || above.lumpIdx !== px.lumpIdx;
        const bottomRim = !below || below.lumpIdx !== px.lumpIdx || below.mossScore <= 0.18;
        if (topRim && px.nx < 0.15) {
          c = grain < 0.45 ? FO.highlight : GR.highlight;
        } else if (bottomRim) {
          c = GR.shadow;
        } else if (lit > 0.28 || px.mossScore > 0.68) {
          c = grain > 0.82 && px.nx < 0 ? FO.highlight : GR.highlight;
        } else if (lit > -0.05) {
          c = GR.mid;
        } else {
          c = GR.shadow;
        }
      } else if (underMossLip) {
        // Soft 1px ambient-occlusion lip directly underneath the moss overhang -> huge 3D depth cue!
        c = ST.deep;
      }

      p.set(x, y, c);
    }
  }

  selOut(p, true);

  // Grounded meadow grass blades & mossy root tuck hugging the curved front-bottom edge of the stone
  for (let x = 2; x < w - 2; x++) {
    // Find the lowest painted pixel in column x
    let footY = -1;
    for (let y = h - 1; y >= 1; y--) {
      if (p.alphaAt(x, y) > 0) {
        footY = y;
        break;
      }
    }
    if (footY < h - 7 || footY < 0) continue;

    // Subtle earthy/mossy ground tuck right along the front-bottom contact pixels
    if (hash3(x, variant, 71) < 0.28) {
      p.set(x, footY, hash3(x, variant, 72) < 0.55 ? GR.deep : DT.deep);
    }

    // Small organic grass sprigs curving up around the embedded base
    if (x % 3 === 0 && hash3(x, variant, 67) < 0.28) {
      const tall = 2 + Math.floor(hash3(x, variant, 68) * (size === 'large' ? 5 : 3));
      const lean = x < w / 2 ? -1 : 1;
      for (let i = 0; i < tall; i++) {
        const gy = footY - i;
        if (gy <= 1) break;
        const gx = x + (i === tall - 1 ? lean : 0);
        if (gx <= 0 || gx >= w - 1) continue;
        p.set(gx, gy, i === 0 ? GR.deep : i === tall - 1 ? GR.highlight : GR.mid);
      }
      if (x + 1 < w - 1) p.set(x + 1, footY, GR.shadow);
    }
  }

  return p;
}
