// Things that make the cottage's yard feel lived in: a clustered pair of hooped oak barrels (placed against the left
// wall) and an open-top 3/4-perspective wooden firewood cradle brimming with varied split logs (placed against the
// receding right side wall). Same 3/4 view as the rest of the forest: tops are visible, lit from the top left. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3 } from './pix';

const { wood: WD, pubWood: PW, dirt: DI, stone: ST, grass: GR, foliage: FO, swatch: SW } = PAL;

export type YardKind = 'barrel' | 'firewood';

export const YARD_NAMES: Readonly<Record<YardKind, string>> = {
  barrel: 'Barrel',
  firewood: 'Firewood Stack',
};

export const YARD_SIZES: Readonly<Record<YardKind, { w: number; h: number }>> = {
  barrel: { w: 32, h: 44 },
  firewood: { w: 36, h: 38 },
};

/** Where each piece's collision lies in its own picture: the ground it covers. */
export const YARD_COLLISION: Readonly<Record<YardKind, { x: number; y: number; w: number; h: number }>> = {
  barrel: { x: 3, y: 26, w: 26, h: 16 },
  firewood: { x: 2, y: 22, w: 32, h: 15 },
};

/** Paint a single 3/4-view hooped wooden barrel with a recessed dark oval head inside a raised chime rim. */
function oneBarrel(
  p: Pix,
  cx: number,
  topY: number,
  botY: number,
  rx: number,
  ryLid: number,
  shade: boolean,
  seed: number
) {
  const midY = (topY + ryLid + botY) * 0.5;
  const halfH = (botY - (topY + ryLid)) * 0.5;

  for (let y = Math.round(topY + ryLid * 0.7); y <= botY; y++) {
    const t = (y - midY) / Math.max(1, halfH);
    const hw = Math.max(3, Math.round(rx + 1.2 * (1 - t * t)));
    for (let x = cx - hw; x <= cx + hw; x++) {
      const u = (x - (cx - hw)) / Math.max(1, 2 * hw);
      const seam = Math.floor(u * 5.5 * 4) % 4 === 0 && x > cx - hw && x < cx + hw;
      const grain = hash3(x, y >> 1, seed);
      let c: number;
      if (x === cx - hw || x === cx + hw || y === botY) c = WD.deep;
      else if (seam) c = u < 0.45 ? WD.shadow : WD.deep;
      else if (shade) {
        c = u < 0.24 ? PW.mid : u < 0.58 ? WD.mid : u < 0.84 ? WD.shadow : PW.deep;
      } else {
        c = u < 0.22 ? PW.highlight : u < 0.56 ? PW.mid : u < 0.82 ? WD.shadow : PW.deep;
        if (grain < 0.12 && u < 0.6) c = WD.mid;
      }
      p.set(x, y, c);
    }
  }

  const hoop1 = Math.round(topY + ryLid + halfH * 0.36);
  const hoop2 = Math.round(botY - halfH * 0.36);
  for (const hy of [hoop1, hoop2]) {
    const t = (hy - midY) / Math.max(1, halfH);
    const hw = Math.max(3, Math.round(rx + 1.2 * (1 - t * t)));
    for (let x = cx - hw; x <= cx + hw; x++) {
      const u = (x - (cx - hw)) / Math.max(1, 2 * hw);
      const curve = Math.round((1 - (2 * u - 1) ** 2) * 1.1);
      const yy = hy + curve;
      if (x === cx - hw || x === cx + hw) {
        p.set(x, yy, WD.deep).set(x, yy + 1, WD.deep);
      } else {
        const cTop = u < 0.28 ? ST.mid : u < 0.68 ? ST.shadow : ST.deep;
        p.set(x, yy, cTop).set(x, yy + 1, ST.deep);
      }
    }
  }

  const lidCy = topY + ryLid;
  for (let y = topY; y <= Math.round(topY + ryLid * 2 + 1); y++) {
    for (let x = cx - rx - 1; x <= cx + rx + 1; x++) {
      const dx = (x - cx) / (rx + 0.4);
      const dy = (y - lidCy) / (ryLid + 0.4);
      const d = dx * dx + dy * dy;
      if (d > 1.05) continue;
      let c: number;
      if (d > 0.82) c = WD.deep;
      else if (d > 0.56) {
        c = dx + dy < -0.15 ? (shade ? PW.mid : PW.highlight) : PW.shadow;
      } else {
        const inRimShadow = dy < -0.12 || dx < -0.22;
        const plankSeam = (y - topY) % 3 === 0;
        c = inRimShadow || plankSeam ? WD.deep : shade ? WD.shadow : PW.shadow;
      }
      p.set(x, y, c);
    }
  }
}

/** A cozy pair of overlapping oak barrels (a taller rear barrel and a stouter front-right barrel). */
function barrel(): Pix {
  const { w, h } = YARD_SIZES.barrel;
  const p = new Pix(w, h);
  oneBarrel(p, 11, 3, 35, 8, 4, true, 11);
  oneBarrel(p, 20, 14, 41, 8, 3.6, false, 23);

  for (const [gx, gy, gh] of [[2, 35, 3], [4, 36, 2], [9, 41, 2], [11, 42, 3], [29, 41, 3], [30, 40, 2]] as const) {
    for (let k = 0; k < gh; k++) {
      p.set(gx, gy - k, k === gh - 1 ? GR.highlight : gx & 1 ? GR.mid : FO.shadow);
    }
  }
  return p;
}

/** Paint a 3/4-view split log cylinder (receding bark body up-right + warm cut end-grain face in front). */
function logCylinder(p: Pix, cx: number, cy: number, rx: number, ry: number, len: number, seed: number) {
  // Receding 3/4 bark cylinder body going up-right
  for (let s = len; s >= 1; s--) {
    const ox = cx + s;
    const oy = cy - Math.round(s * 0.55);
    for (let j = -ry - 1; j <= ry + 1; j++) {
      for (let i = -rx - 1; i <= rx + 1; i++) {
        const d = Math.hypot(i / (rx + 0.35), j / (ry + 0.35));
        if (d > 1.05) continue;
        const c =
          d > 0.78 || s === len
            ? WD.deep
            : j < -ry * 0.25
              ? PW.mid
              : j < ry * 0.35
                ? WD.mid
                : WD.shadow;
        p.set(ox + i, oy + j, c);
      }
    }
  }

  // Front cut wood face
  const tone = hash3(cx, cy, seed);
  const faceHi = tone > 0.6 ? DI.highlight : tone > 0.25 ? PW.highlight : SW.mustard;
  const faceMid = tone > 0.5 ? PW.mid : WD.highlight;
  for (let j = -ry - 1; j <= ry + 1; j++) {
    for (let i = -rx - 1; i <= rx + 1; i++) {
      const d = Math.hypot(i / (rx + 0.35), j / (ry + 0.35));
      if (d > 1.06) continue;
      let c: number;
      if (d > 0.76) c = WD.deep;
      else if (d < 0.24) c = WD.shadow;
      else c = i * 0.4 + j * 0.7 < 0.12 ? faceHi : faceMid;
      p.set(cx + i, cy + j, c);
    }
  }
}

/** An open-top 3/4-perspective wooden firewood cradle heaped organically with varied split logs. */
function firewood(): Pix {
  const { w, h } = YARD_SIZES.firewood;
  const p = new Pix(w, h);

  // Back-left wooden cradle side & dark interior trough shadow
  for (let dx = 0; dx <= 5; dx++) {
    const x = 3 + dx;
    const topY = 17 - Math.round(dx * 0.6);
    const botY = 33 - Math.round(dx * 0.5);
    for (let y = topY; y <= botY; y++) {
      p.set(x, y, y === topY ? PW.highlight : x === 3 || y === botY ? WD.deep : PW.mid);
    }
  }
  p.rect(5, 17, 21, 17, WD.deep);

  // Heaped logs inside the open cradle (drawn bottom-to-top, left-to-right so front logs overlap cleanly)
  const logs: readonly (readonly [number, number, number, number, number])[] = [
    [8, 30, 3, 3, 5],
    [15, 30, 4, 3, 5],
    [22, 30, 3, 3, 4],
    [7, 24, 3, 2, 5],
    [13, 25, 3, 3, 5],
    [19, 25, 3, 3, 5],
    [24, 25, 2, 2, 3],
    [9, 19, 3, 2, 6],
    [16, 20, 4, 3, 6],
    [22, 20, 3, 2, 4],
    [13, 15, 3, 2, 6],
    [19, 16, 3, 2, 5],
  ];
  logs.forEach(([lx, ly, rx, ry, len], idx) => logCylinder(p, lx, ly, rx, ry, len, idx + 31));

  // Slanted 3/4 right wooden end-wall retaining the firewood pile (matches the reference image's angled side rack!)
  for (let dx = 0; dx <= 8; dx++) {
    const x = 25 + dx;
    const topY = 20 - Math.round(dx * 1.15);
    const botY = 34 - Math.round(dx * 0.75);
    for (let y = topY; y <= botY; y++) {
      const plankSeam = (y - topY) % 5 === 0 && y > topY;
      let c: number;
      if (dx === 0 || dx === 8 || y === botY || y === topY - 1) c = WD.deep;
      else if (y === topY || dx === 1) c = PW.highlight;
      else if (plankSeam) c = WD.deep;
      else c = dx < 5 ? PW.mid : WD.shadow;
      p.set(x, y, c);
    }
  }

  // Front-left low post & sturdy bottom retaining rail
  for (let y = 17; y <= 35; y++) {
    p.set(2, y, WD.deep).set(3, y, PW.highlight).set(4, y, PW.mid).set(5, y, WD.deep);
  }
  p.hline(2, 16, 4, WD.deep).hline(3, 17, 2, PW.highlight);
  p.rect(3, 33, 23, 3, PW.mid)
    .hline(3, 33, 23, PW.highlight)
    .hline(3, 35, 23, WD.deep);

  // Short wooden feet & meadow grass tufts at the base
  p.rect(4, 36, 3, 1, WD.deep).rect(23, 36, 3, 1, WD.deep);
  for (const [gx, gy, gh] of [[1, 36, 2], [2, 37, 3], [9, 36, 2], [27, 36, 3], [33, 30, 2]] as const) {
    for (let k = 0; k < gh; k++) {
      p.set(gx, gy - k, k === gh - 1 ? GR.highlight : GR.mid);
    }
  }

  return p;
}

export const yardProp = (kind: YardKind): Pix => (kind === 'barrel' ? barrel() : firewood());
