// A character drawn from a real skeleton, the way Dead Cells makes its sprites: bones in 3D with fixed lengths, a pose
// that only says where the hands and feet go, an IK solve for every joint, then rendered through one depth buffer into
// a few flat tones per material with one clean ink line.
//
// Adapted from pixelfx's src/core/rig.js (https://github.com/patch-gg/pixelfx), MIT, Copyright (c) 2026 Patch and
// Hugo Duprez. Changes: weapons, effect mapping and caching removed; per-part materials (skin, hair, shirt, pants,
// shoes) with their own tone ramps; hair and eyes; the whole figure drawn at a scale.
//
// Pure module: no Pixi imports.
//
// Coordinates: x right, y up, z towards the viewer, in rig units (about a pixel at scale 1), the feet at the origin.
// Poses are in screen terms (y negative is up). The figure faces +x with its right side towards the viewer.

import { selOutPixels } from '../art/selout';

export interface Pose {
  /** Body leans forward (+) or back (-). */
  lean?: number;
  /** Which way forward is, about the vertical before the figure is turned (radians, 0 is +x): the views turn the figure, so each sets this to lean towards where it's heading. */
  leanDir?: number;
  /** Pelvis drop. */
  crouch?: number;
  /** Whole figure turned about the vertical, radians. */
  yaw?: number;
  /** Chest turn override, radians. */
  turn?: number;
  /** Lateral shoulder roll in chest space (radians, + dips near/right shoulder and lifts far/left). */
  shoulderRoll?: number;
  /** How much each shoulder joint glides toward its swinging hand (0..1). */
  clavicle?: number;
  /** Extra chest twist (-1..1). */
  twist?: number;
  /** Near (fx, fy) and far (bx, by) hand targets; near (ffx, ffy) and far (fbx, fby) ankle targets. */
  fx?: number;
  fy?: number;
  bx?: number;
  by?: number;
  ffx?: number;
  ffy?: number;
  fbx?: number;
  fby?: number;
  /** Depth of the near/far hands and feet. */
  fz?: number;
  bz?: number;
  fzz?: number;
  bzz?: number;
  /**
   * Which way each elbow points (near, far), before the figure is turned. Left out, they hang down and back along x,
   * which bends an arm the wrong way when the pose heads well off x.
   */
  elbows?: [V3, V3];
  /** Which way each knee points (near, far), before the figure is turned. Left out, forward and a little outward. */
  knees?: [V3, V3];
  /** Direction the feet point about the vertical before `yaw` (radians, 0 is +x), outward splay, and toe-down pitch. */
  footYaw?: number;
  footSplay?: number;
  footPitch?: [number, number];
  /** Dim whichever limb of a pair sits further from the viewer in depth instead of always dimming the left side. */
  depthDim?: boolean;
  /** Head nod (+ down) and roll. */
  hy?: number;
  hx?: number;
  /** Eyes shut. */
  eyesClosed?: boolean;
}

export type RGB = number; // 0xRRGGBB
/** Lit to dark. */
export type Ramp = [RGB, RGB, RGB, RGB];

export type HatShape = 'none' | 'beanie' | 'cap' | 'flower';

export interface CharacterLook {
  skin: Ramp;
  hair: Ramp;
  shirt: Ramp;
  pants: Ramp;
  shoes: Ramp;
  /** What's on the head, and its three materials: the main body, an accent (cuff, visor, centre) and a trim (pom-pom, button). */
  hat: HatShape;
  hatMain: Ramp;
  hatAccent: Ramp;
  hatTrim: Ramp;
  ink: RGB;
  eye: RGB;
  /** The glint in each eye. */
  eyeLight?: RGB;
  /** The shoe soles and the glasses' frames (both optional). */
  sole?: Ramp;
  frame?: RGB;
}

export interface RenderedPose {
  /** Pixel count and parallel arrays, in local space with the feet at (0, 0), y down. */
  n: number;
  xs: Int16Array;
  ys: Int16Array;
  color: Uint32Array;
  /** Top of the head and the head's centre, in the same space. */
  crown: [number, number];
  head: [number, number];
}

type V3 = [number, number, number];
type M3 = number[];
interface Frame3 {
  t: V3;
  R: M3;
}
interface Ik {
  joint: V3;
  end: V3;
  u: V3;
  v: V3;
}

const DEG = Math.PI / 180;

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3) => mul(a, 1 / (len(a) || 1e-6));
const rotY = (t: number): M3 => {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
};
const rotX = (t: number): M3 => {
  const c = Math.cos(t), s = Math.sin(t);
  return [1, 0, 0, 0, c, -s, 0, s, c];
};
const rotZ = (t: number): M3 => {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};
const mm = (A: M3, B: M3): M3 => {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
};
const mv = (M: M3, v: V3): V3 => [
  M[0] * v[0] + M[1] * v[1] + M[2] * v[2],
  M[3] * v[0] + M[4] * v[1] + M[5] * v[2],
  M[6] * v[0] + M[7] * v[1] + M[8] * v[2],
];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---- the body's measurements, in rig units
const M = {
  pelvis: 11, spine1: 1.8, spine2: 3.8, shoulderUp: 2, shoulderOut: 4.6, neckUp: 2.2, headUp: 6.2,
  hipDown: 0.8, hipOut: 2.4, thigh: 4.8, shin: 4.6, upper: 4.4, fore: 4.2, turn: 36 * DEG,
};

/** Standing easy, in screen terms: hands and feet are where they should end up, y negative is up. */
export const STAND: Required<Omit<Pose, 'turn' | 'shoulderRoll' | 'clavicle' | 'twist' | 'leanDir' | 'fz' | 'bz' | 'fzz' | 'bzz' | 'elbows' | 'knees' | 'footYaw' | 'footSplay' | 'footPitch' | 'depthDim' | 'hy' | 'hx' | 'eyesClosed'>> = {
  lean: 0, crouch: 0, yaw: 0, fx: -2, fy: -8.5, bx: 4, by: -8.5, ffx: -2, ffy: -4, fbx: 3, fby: -4,
};

// ---- solving a pose: from where the hands and feet should be, to every joint
function ik(a: V3, target: V3, L1: number, L2: number, pole: V3): Ik {
  let to = sub(target, a), d = len(to);
  const reach = L1 + L2 - 0.02;
  if (d > reach) {
    to = mul(to, reach / d);
    d = reach;
  }
  const u = unit(to), along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - along * along));
  let v = sub(pole, mul(u, dot(pole, u)));
  v = len(v) < 1e-4 ? unit(cross(u, [0, 0, 1])) : unit(v);
  return { joint: add(a, add(mul(u, along), mul(v, h))), end: add(a, to), u, v };
}

interface Solved {
  B: Record<string, Frame3>;
  q: Pose & typeof STAND;
  armN: Ik;
  armF: Ik;
  legN: Ik;
  legF: Ik;
  sN: V3;
  sF: V3;
  hipN: V3;
  hipF: V3;
}

function solve(pose: Pose): Solved {
  const q = { ...STAND, ...pose };
  const lean = q.lean, leanDir = q.leanDir ?? 0;
  const lx = lean * Math.cos(leanDir), lz = lean * Math.sin(leanDir);
  const nearZ = q.fz ?? 4.5;
  // the chest follows the hands: a hand driving forward brings its shoulder round; one drawn back opens it up
  const fwd = (q.fx - STAND.fx) / 24, farFwd = (q.bx - STAND.bx) / 22;
  let turn = M.turn + (fwd >= 0 ? -44 * DEG * Math.min(1, fwd) : 28 * DEG * Math.min(1, -fwd * 1.8));
  turn += (farFwd > 0 ? 34 * DEG * Math.min(1, farFwd) : 0) + (q.twist ?? 0) * 4 * DEG;
  if (q.turn !== undefined) turn = q.turn;
  const hipTurn = M.turn + (turn - M.turn) * 0.45, tilt = Math.atan2(lx, 13), tiltZ = Math.atan2(lz, 13);
  const Rp = mm(mm(rotX(tiltZ * 0.25), rotZ(-tilt * 0.25)), rotY(-hipTurn));
  const RcBase = mm(mm(rotX(tiltZ), rotZ(-tilt)), rotY(-turn));
  const Rc = q.shoulderRoll ? mm(RcBase, rotX(q.shoulderRoll)) : RcBase;
  // feet first: the pelvis sinks if that's what it takes for both legs to reach them
  const ankleN: V3 = [q.ffx, -q.ffy - 1.8, q.fzz ?? 2.4], ankleF: V3 = [q.fbx, -q.fby - 1.8, q.bzz ?? -2.4];
  let pelvis: V3 = [lx * 0.2, M.pelvis - q.crouch, lz * 0.2];
  const hipAt = (s: number) => add(pelvis, mv(Rp, [0, -M.hipDown, s * M.hipOut]));
  const maxLeg = (M.thigh + M.shin) * 0.995;
  for (const [s, a] of [[1, ankleN], [-1, ankleF]] as [number, V3][]) {
    const h = hipAt(s), dx = h[0] - a[0], dz = h[2] - a[2], flat = dx * dx + dz * dz;
    if (flat < maxLeg * maxLeg) {
      const top = a[1] + Math.sqrt(maxLeg * maxLeg - flat);
      if (h[1] > top) pelvis = [pelvis[0], pelvis[1] - (h[1] - top), pelvis[2]];
    }
  }
  const waist = add(pelvis, [Math.sin(tilt * 0.45) * M.spine1, Math.cos(tilt * 0.45) * M.spine1, Math.sin(tiltZ * 0.45) * M.spine1]);
  const chest = add(waist, [Math.sin(tilt) * M.spine2, Math.cos(tilt) * M.spine2, Math.sin(tiltZ) * M.spine2]);
  const neck = add(chest, mv(Rc, [0, M.neckUp, 0]));
  // the head keeps looking where it's going: it takes only part of the lean and part of the turn
  const headTurn = M.turn * 0.9 + (turn - M.turn) * 0.35, nod = tilt * 0.35 + (q.hy ?? 0) * 7 * DEG, roll = (q.hx ?? 0) * 7 * DEG;
  const Rh = mm(mm(rotX(tiltZ * 0.35), rotZ(-nod - roll)), rotY(-headTurn));
  const head = add(neck, mv(Rh, [0.15, M.headUp, 0]));
  // the arms: shoulders reach towards a far hand, and optionally glide with the arm's swing
  const pick = (s: number, target: V3) => {
    const base = add(chest, mv(Rc, [0, M.shoulderUp, s * M.shoulderOut])), to = sub(target, base), d = len(to);
    const reach = Math.min(1.8, Math.max(0, d - 11) * 0.35);
    if (!q.clavicle) return add(base, mul(unit(to), reach));
    const rest = add(chest, mv(RcBase, [0, -5.5, s * (M.shoulderOut + 0.5)]));
    const delta = sub(target, rest);
    return add(
      add(base, [delta[0] * q.clavicle, delta[1] * q.clavicle * 0.4, delta[2] * q.clavicle]),
      mul(unit(to), reach)
    );
  };
  const nearT: V3 = [q.fx, -q.fy, nearZ];
  const farT: V3 = [q.bx, -q.by, q.bz ?? -4.5];
  const sN = pick(1, nearT), sF = pick(-1, farT);
  // elbows hang down and back; overhead they go out and forward
  const pole = (s: number, T: V3, shoulder: V3): V3 => {
    const up = clamp01((T[1] - shoulder[1] + 2) / 10);
    return [-0.55 + up * 1.1, -1 + up * 0.9, s * (0.45 + up * 0.5)];
  };
  const armN = ik(sN, nearT, M.upper, M.fore, q.elbows?.[0] ?? pole(1, nearT, sN));
  const armF = ik(sF, farT, M.upper, M.fore, q.elbows?.[1] ?? pole(-1, farT, sF));
  // the legs: knees forward, a little out
  const kneePole = (s: number) => mv(Rp, [1, 0, s * 0.35]);
  const hipN = hipAt(1), hipF = hipAt(-1);
  const legN = ik(hipN, ankleN, M.thigh, M.shin, q.knees?.[0] ?? kneePole(1));
  const legF = ik(hipF, ankleF, M.thigh, M.shin, q.knees?.[1] ?? kneePole(-1));
  const footDir = (s: number): V3 => {
    const t = (q.footYaw ?? hipTurn * 0.6) + s * (q.footSplay ?? 8 * DEG);
    return [Math.cos(t), 0, Math.sin(t)];
  };
  const footFrame = (end: V3, dir: V3, pitch = 0): Frame3 => ({
    t: end,
    R: pitch ? mm(rotY(-Math.atan2(dir[2], dir[0])), rotZ(-pitch)) : rotY(-Math.atan2(dir[2], dir[0])),
  });
  const B: Record<string, Frame3> = {
    pelvis: { t: pelvis, R: Rp },
    chest: { t: chest, R: Rc },
    head: { t: head, R: Rh },
    neck: { t: neck, R: Rh },
  };
  B.footN = footFrame(legN.end, footDir(1), q.footPitch?.[0]);
  B.footF = footFrame(legF.end, footDir(-1), q.footPitch?.[1]);
  return { B, q, armN, armF, legN, legF, sN, sF, hipN, hipF };
}

// the whole figure turned about the vertical through the feet
function turnAll(S: Solved, a: number) {
  const R = rotY(-a), P = (v: V3) => mv(R, v);
  for (const f of Object.values(S.B)) {
    f.t = P(f.t);
    f.R = mm(R, f.R);
  }
  for (const A of [S.armN, S.armF, S.legN, S.legF]) {
    A.joint = P(A.joint);
    A.end = P(A.end);
  }
  S.sN = P(S.sN);
  S.sF = P(S.sF);
  S.hipN = P(S.hipN);
  S.hipF = P(S.hipF);
}

// ---- drawing: every part goes through one depth buffer
const BW = 160, BH = 140, OX = 80, OY = 110; // scratch grid; feet at (OX, OY)
const Zb = new Float32Array(BW * BH), Tone = new Float32Array(BW * BH), Part = new Int8Array(BW * BH), Mat = new Int8Array(BW * BH);
const Col = new Uint32Array(BW * BH);
const touched: number[] = [];
/** Chibi head: hats are drawn at this multiple of their base size so they sit on the big head. */
const HS = 1.4;
const LIGHT = unit([-0.55, 0.72, 0.5]);

const PART = {
  pelvis: 1, waist: 2, chest: 3, neck: 4, head: 5, face: 6, upperN: 7, elbowN: 8, foreN: 9, handN: 10,
  upperF: 11, elbowF: 12, foreF: 13, handF: 14, thighN: 15, kneeN: 16, shinN: 17, footN: 18,
  thighF: 19, kneeF: 20, shinF: 21, footF: 22, hair: 23,
  sole: 35,
  hat: 24, hatBrim: 25, hatTrim: 26, petal0: 27, petal1: 28, petal2: 29, petal3: 30, petal4: 31, petalMid: 32,
} as const;
const MAT = { skin: 0, hair: 1, shirt: 2, pants: 3, shoes: 4, hat: 5, accent: 6, trim: 7, sole: 8 } as const;
type MatId = (typeof MAT)[keyof typeof MAT];

let K = 1; // drawing scale
let clipBody = false;

function plot(i: number, z: number, tone: number, part: number, mat: MatId) {
  if (i < 0 || i >= BW * BH) return;
  if (Part[i] === 0) touched.push(i);
  else if (z <= Zb[i]) return;
  Zb[i] = z;
  Tone[i] = tone;
  Part[i] = part;
  Mat[i] = mat;
}
function sphere(c0: V3, r0: number, part: number, mat: MatId) {
  const c = mul(c0, K), r = r0 * K;
  const x0 = Math.floor(c[0] - r), x1 = Math.ceil(c[0] + r), y0 = Math.floor(c[1] - r), y1 = Math.ceil(c[1] + r);
  for (let wy = y0; wy <= y1; wy++)
    for (let wx = x0; wx <= x1; wx++) {
      const dx = wx - c[0], dy = wy - c[1], d2 = dx * dx + dy * dy;
      if (d2 > r * r || (clipBody && wy < 0.5)) continue;
      const dz = Math.sqrt(r * r - d2), n: V3 = [dx / r, dy / r, dz / r];
      plot((OY - wy) * BW + (OX + wx), c[2] + dz, dot(n, LIGHT), part, mat);
    }
}
function sweep(a: V3, b: V3, ra: number, rb: number, part: number, mat: MatId, bulge = 0) {
  const n = Math.max(2, Math.ceil((len(sub(b, a)) * K) / 0.4));
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    sphere(add(a, mul(sub(b, a), u)), ra + (rb - ra) * u + bulge * Math.sin(u * Math.PI), part, mat);
  }
}
// an ellipsoid with radii r along the axes of frame R, seen along z
function ellipsoid(c0: V3, R: M3, r0: V3, part: number, mat: MatId) {
  const c = mul(c0, K), r = mul(r0, K);
  const big = Math.max(r[0], r[1], r[2]);
  const x0 = Math.floor(c[0] - big), x1 = Math.ceil(c[0] + big), y0 = Math.floor(c[1] - big), y1 = Math.ceil(c[1] + big);
  const D = [1 / (r[0] * r[0]), 1 / (r[1] * r[1]), 1 / (r[2] * r[2])];
  const A = new Array<number>(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      A[i * 3 + j] = R[i * 3] * D[0] * R[j * 3] + R[i * 3 + 1] * D[1] * R[j * 3 + 1] + R[i * 3 + 2] * D[2] * R[j * 3 + 2];
  for (let wy = y0; wy <= y1; wy++)
    for (let wx = x0; wx <= x1; wx++) {
      if (clipBody && wy < 0.5) continue;
      const dx = wx - c[0], dy = wy - c[1];
      const qa = A[8], qb = 2 * (A[2] * dx + A[5] * dy), qc = A[0] * dx * dx + 2 * A[1] * dx * dy + A[4] * dy * dy - 1;
      const disc = qb * qb - 4 * qa * qc;
      if (disc < 0) continue;
      const dz = (-qb + Math.sqrt(disc)) / (2 * qa);
      const n = unit([A[0] * dx + A[1] * dy + A[2] * dz, A[3] * dx + A[4] * dy + A[5] * dz, A[6] * dx + A[7] * dy + A[8] * dz]);
      plot((OY - wy) * BW + (OX + wx), c[2] + dz, dot(n, LIGHT), part, mat);
    }
}

// a hat is built on the head's own frame (x forward, y up, z to the near side), so it turns and bobs with it
function drawHat(head: Frame3, hat: HatShape) {
  const at = (x: number, y: number, z: number) => add(head.t, mv(head.R, [x * HS, y * HS, z * HS]));
  // at the larger size the hair shows through a snug hat, so the crown is drawn a little roomier
  const fit = K >= 1 ? 1.12 : 1;
  const crown = (c: V3, r: V3, part: number, mat: MatId) => ellipsoid(c, head.R, mul(r, fit), part, mat);
  if (hat === 'beanie') {
    crown(at(-0.4, 2.5, 0), [7.00, 5.46, 6.86], PART.hat, MAT.hat);
    // the folded cuff round the brow
    crown(at(-0.3, 1.5, 0), [7.28, 2.24, 7.14], PART.hatBrim, MAT.accent);
    sphere(at(-0.5, 7.4, 0), 2.38, PART.hatTrim, MAT.trim);
  } else if (hat === 'cap') {
    // pulled forward and up at the larger size, so the fringe stays under it
    crown(K >= 1 ? at(0.2, 2.9, 0) : at(-0.5, 2.3, 0), [6.86, 4.90, 6.72], PART.hat, MAT.hat);
    // the visor sticks out the front
    ellipsoid(at(4.7, 1.3, 0), head.R, [5.04, 1.05, 4.34], PART.hatBrim, MAT.accent);
    sphere(at(-0.5, 5.7, 0), 1.26, PART.hatTrim, MAT.trim);
  } else if (hat === 'flower') {
    // a blossom tucked above the near ear
    const cx = 1.0, cy = 3.4, cz = 4.6;
    const petals = [PART.petal0, PART.petal1, PART.petal2, PART.petal3, PART.petal4];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.4;
      sphere(at(cx + Math.cos(a) * 1.5, cy + Math.sin(a) * 1.5, cz + 0.5), 1.54, petals[k], MAT.hat);
    }
    sphere(at(cx, cy, cz + 1.1), 1.40, PART.petalMid, MAT.accent);
  }
}

function drawBody(S: Solved, hat: HatShape) {
  const { B, armN, armF, legN, legF, sN, sF, hipN, hipF } = S;
  ellipsoid(add(B.pelvis.t, mv(B.pelvis.R, [0, -0.2, 0])), B.pelvis.R, [3.0, 2.4, 4.0], PART.pelvis, MAT.pants);
  sweep(B.pelvis.t, B.chest.t, 3, 3.3, PART.waist, MAT.shirt);
  // the shirt hangs over the top of the hips, so leaning never shows the trousers through it
  ellipsoid(add(B.pelvis.t, mv(B.pelvis.R, [0, 1.0, 0])), B.pelvis.R, [3.4, 1.6, 4.6], PART.waist, MAT.shirt);
  ellipsoid(add(B.chest.t, mv(B.chest.R, [0.2, 0.9, 0])), B.chest.R, [3.2, 3.9, 4.6], PART.chest, MAT.shirt);
  sweep(B.neck.t, add(B.neck.t, mv(B.head.R, [0, 1.2, 0])), 1.4, 1.3, PART.neck, MAT.skin);
  // a big head reads better at small sizes: the face in front, hair over the top and back
  ellipsoid(B.head.t, B.head.R, [7.4, 7.0, 6.9], PART.face, MAT.skin);
  ellipsoid(add(B.head.t, mv(B.head.R, [-1.4, 1.9, 0])), B.head.R, [7.5, 6.6, 7.2], PART.hair, MAT.hair);
  // short hair with a fringe across the brow
  const hh = (x: number, y: number, z: number) => add(B.head.t, mv(B.head.R, [x, y, z]));
  ellipsoid(hh(-1.8, 0.2, 0), B.head.R, [4.2, 4.9, 5.9], PART.hair, MAT.hair);
  ellipsoid(hh(3.2, 4.4, 0), B.head.R, [4.0, 2.3, 5.6], PART.hair, MAT.hair);
  drawHat(B.head, hat);
  const arm = (A: Ik, sh: V3, up: number, el: number, fo: number, ha: number) => {
    sphere(sh, 2.3, up, MAT.shirt);
    sweep(sh, A.joint, 1.8, 1.5, up, MAT.shirt);
    sphere(A.joint, 1.5, el, MAT.shirt);
    sweep(A.joint, A.end, 1.4, 1.2, fo, MAT.skin, 0.15);
    sphere(A.end, 1.7, ha, MAT.skin);
  };
  arm(armN, sN, PART.upperN, PART.elbowN, PART.foreN, PART.handN);
  arm(armF, sF, PART.upperF, PART.elbowF, PART.foreF, PART.handF);
  const leg = (L: Ik, hip: V3, th: number, kn: number, sh: number, fo: number, foot: Frame3) => {
    sweep(hip, L.joint, 3.0, 2.5, th, MAT.pants);
    sphere(L.joint, 2.1, kn, MAT.pants);
    sweep(L.joint, L.end, 2.3, 2.0, sh, MAT.pants, 0.3);
    sweep(add(foot.t, mv(foot.R, [-1.5, 0.4, 0])), add(foot.t, mv(foot.R, [3.6, 0, 0])), 1.7, 1.3, fo, MAT.shoes);
    sweep(add(foot.t, mv(foot.R, [-1.6, -1.0, 0])), add(foot.t, mv(foot.R, [4.4, -1.1, 0])), 1.0, 1.0, PART.sole, MAT.sole);
  };
  leg(legN, hipN, PART.thighN, PART.kneeN, PART.shinN, PART.footN, B.footN);
  leg(legF, hipF, PART.thighF, PART.kneeF, PART.shinF, PART.footF, B.footF);
}

// ---- flat tones, seams, and one clean ink line
function finish(S: Solved, look: CharacterLook): RenderedPose {
  const ramps: Ramp[] = [
    look.skin, look.hair, look.shirt, look.pants, look.shoes, look.hatMain, look.hatAccent, look.hatTrim,
    look.sole ?? look.shoes,
  ];
  const isFar = (part: number) =>
    (part >= PART.upperF && part <= PART.handF) || (part >= PART.thighF && part <= PART.footF);
  const armZ = (A: Ik, sh: V3) => (sh[2] + A.joint[2] + A.end[2]) / 3;
  const legZ = (L: Ik, hip: V3) => (hip[2] + L.joint[2] + L.end[2]) / 3;
  const dArm = armZ(S.armN, S.sN) - armZ(S.armF, S.sF);
  const dLeg = legZ(S.legN, S.hipN) - legZ(S.legF, S.hipF);
  const isDim = (part: number) =>
    S.q.depthDim
      ? (dArm > 1.0 && part >= PART.upperF && part <= PART.handF) ||
        (dArm < -1.0 && part >= PART.upperN && part <= PART.handN) ||
        (dLeg > 1.0 && part >= PART.thighF && part <= PART.footF) ||
        (dLeg < -1.0 && part >= PART.thighN && part <= PART.footN)
      : isFar(part);
  const toneOf = (v: number, part: number) => {
    const t = v > 0.8 ? 0 : v > 0.42 ? 1 : v > 0.08 ? 2 : 3;
    return Math.min(3, t + (isDim(part) ? 1 : 0));
  };
  const tones = new Map<number, number>();
  for (const i of touched) tones.set(i, toneOf(Tone[i], Part[i]));
  // a lone pixel of a tone, with no neighbour like it on the same part, takes its neighbours' tone
  for (const i of touched) {
    const t = tones.get(i)!, votes = [0, 0, 0, 0];
    let same = false;
    for (const d of [-1, 1, -BW, BW]) {
      const j = i + d;
      if (Part[j] !== Part[i] || !tones.has(j)) continue;
      const u = tones.get(j)!;
      votes[u]++;
      if (u === t) same = true;
    }
    if (!same && votes.some((v) => v > 0)) tones.set(i, votes.indexOf(Math.max(...votes)));
  }
  for (const i of touched) Col[i] = ramps[Mat[i]][tones.get(i)!];
  // where two parts meet: ink if one stands well in front of the other and they're different materials or limbs,
  // otherwise a soft step down the ramp
  const marks = new Map<number, number>();
  for (const i of touched) {
    for (const d of [1, BW]) {
      const j = i + d;
      if (Part[j] === 0 || Part[j] === Part[i]) continue;
      const far = Zb[i] < Zb[j] ? i : j, dz = Math.abs(Zb[i] - Zb[j]) / K;
      if (Mat[i] === Mat[j] && dz < 2.2) {
        if (!marks.has(far)) marks.set(far, ramps[Mat[far]][Math.min(3, tones.get(far)! + 1)]);
      } else if (dz > 2.2) marks.set(far, look.ink);
    }
  }
  for (const [i, c] of marks) Col[i] = c;

  // eyes: on the face, wherever it's turned to the viewer
  const { B, q } = S, head = B.head;
  // a bigger drawing (the 32×48 character) gets a taller eye so the face keeps its proportions
  const eyeRows = K >= 1 ? [0, 1, 2] : [0, 1];
  for (const side of [1, -1]) {
    const local: V3 = [6.6, -1.2, side * 2.9];
    const n = unit(mv(head.R, [0.9, 0.05, side * 0.55]));
    if (n[2] < 0.12) continue;
    const p = mul(add(head.t, mv(head.R, local)), K);
    const px = Math.round(p[0]), py = Math.round(p[1]);
    for (const dy of q.eyesClosed ? [1] : eyeRows)
      for (const dx of [0, side > 0 ? -1 : 1]) {
        const i = (OY - (py - dy)) * BW + (OX + px + dx);
        if (Part[i] !== PART.face) continue;
        const lash = q.eyesClosed, glint = !q.eyesClosed && dy === 0 && dx === 0 && look.eyeLight !== undefined;
        Col[i] = lash ? look.ink : glint ? look.eyeLight! : look.eye;
      }
  }

  // round glasses: a frame round each eye and a bridge between them, wherever the eyes show
  if (look.frame !== undefined && !q.eyesClosed) {
    const lenses: [number, number, number][] = [];
    for (const side of [1, -1]) {
      const n = unit(mv(head.R, [0.9, 0.05, side * 0.55]));
      if (n[2] < 0.12) continue;
      const p = mul(add(head.t, mv(head.R, [6.6, -1.2, side * 2.9])), K);
      lenses.push([Math.round(p[0]), Math.round(p[1]), side]);
    }
    const put = (px: number, py: number) => {
      const i = (OY - py) * BW + (OX + px);
      if (Part[i] === PART.face || Part[i] === PART.hair) Col[i] = look.frame!;
    };
    for (const [px, py, side] of lenses) {
      const xs = [px, px - side].sort((a, b) => a - b);
      for (let x = xs[0] - 1; x <= xs[1] + 1; x++) {
        put(x, py + 1);
        put(x, py - eyeRows.length);
      }
      // at the larger size the lenses need sides to read as glasses
      if (K >= 1)
        for (let y = py; y > py - eyeRows.length; y--) {
          put(xs[0] - 1, y);
          put(xs[1] + 1, y);
        }
    }
    if (lenses.length === 2) put(Math.round((lenses[0][0] + lenses[1][0]) / 2), lenses[0][1]);
  }

  // the outline, each edge toned from the fill beside it, with hats, hair and shoulders softened at their stair steps;
  // then everything into a small list of pixels
  const fill = new Int32Array(Part.length).fill(-1);
  for (const i of touched) fill[i] = Col[i];
  const soft: number[] = [MAT.hair, MAT.shirt, MAT.hat, MAT.accent, MAT.trim];
  const edges = selOutPixels(fill, BW, (i) => soft.includes(Mat[i]));
  const ring: [number, number][] = [];
  for (const [i, c] of edges) {
    if (fill[i] < 0) ring.push([i, c]);
    else Col[i] = c;
  }
  const n = touched.length + ring.length;
  const out: RenderedPose = {
    n, xs: new Int16Array(n), ys: new Int16Array(n), color: new Uint32Array(n), crown: [0, 0], head: [0, 0],
  };
  let k = 0;
  const push = (i: number, c: number) => {
    out.xs[k] = (i % BW) - OX;
    out.ys[k] = ((i / BW) | 0) - OY;
    out.color[k] = c;
    k++;
  };
  for (const i of touched) push(i, Col[i]);
  for (const [i, c] of ring) push(i, c);
  const hc = mul(head.t, K), cr = mul(add(head.t, mv(head.R, [-0.4, 8.6, 0])), K);
  out.head = [hc[0], -hc[1]];
  out.crown = [cr[0], -cr[1]];
  for (const i of touched) Part[i] = 0;
  touched.length = 0;
  return out;
}

/** Where every joint of a pose ends up, in rig units (x right, y up, z towards the viewer). */
export function jointsOf(pose: Pose) {
  const S = solve(pose);
  if (S.q.yaw) turnAll(S, S.q.yaw);
  const limb = (arm: Ik, shoulder: V3, leg: Ik, hip: V3, foot: Frame3) => ({
    shoulder, elbow: arm.joint, hand: arm.end, hip, knee: leg.joint, ankle: leg.end,
    /** A point `ahead` of the ankle along the foot and `up` from it. */
    foot: (ahead: number, up: number): V3 => add(foot.t, mv(foot.R, [ahead, up, 0])),
  });
  return {
    pelvis: S.B.pelvis.t,
    chest: S.B.chest.t,
    /** Right, then left. */
    sides: [limb(S.armN, S.sN, S.legN, S.hipN, S.B.footN), limb(S.armF, S.sF, S.legF, S.hipF, S.B.footF)] as const,
  };
}

/** Render a pose at `scale` (1 is about 24 x 38 px). */
export function renderPose(pose: Pose, look: CharacterLook, scale = 1): RenderedPose {
  const S = solve(pose);
  if (S.q.yaw) turnAll(S, S.q.yaw);
  K = scale;
  clipBody = true;
  drawBody(S, look.hat);
  clipBody = false;
  const out = finish(S, look);
  K = 1;
  return out;
}
