# Character Animation, Rigging & Pixel-Art Investigation Guide

This guide records the architecture, 3D-to-pixel math, locomotion recipes, and visual debugging workflow for `lofi-forest`'s procedural character system. Read it alongside [`art-style.md`](art-style.md) and [`GENERATED_ART.md`](GENERATED_ART.md) before modifying any character pose, action, limb proportion, or shading rule.

---

## 1. Architecture & Single-Pipeline Rule

All default-character animations render through **one unified 3D skeleton rig** (`RIG_SCALE = 1.3`, `64×64` frame, feet anchored at `(FEET_X = 32, FEET_Y = 58)`):

| File | Responsibility | Purity |
| :--- | :--- | :--- |
| `apps/web/src/engine/character/rig.ts` | Bone lengths (`M`), 2-bone IK solver (`solve`), view rotation (`turnAll`), Z-buffered sphere/ellipsoid rasterizer (`drawBody`), cel-shading + seam/outline pass (`finish`), joint inspector (`jointsOf`) | Pure (no Pixi, no clock, no `Math.random`) |
| `apps/web/src/engine/character/poses.ts` | `CLIPS` timing table, `Facing -> RigView` + `mirrorOf`, `YAW` / `HEADING` / `LEAN_DIR`, and `poseFor(action, view, i)` | Pure |
| `apps/web/src/engine/character/look.ts` | 4-tone material ramps (`skin`, `hair`, `shirt`, `pants`, `shoes`, `sole`, `hat*`) from `ART_PALETTE` | Pure |
| `apps/web/src/engine/character/characterTextures.ts` | Lazy Pixi `Texture` cache keyed by `colorHex\|hatId\|action\|view\|i` + Vite HMR `dispose` cleanup | Pixi boundary |
| `apps/web/src/entities/PlayerAvatar.ts` | Wall-clock `Date.now()` frame stepping, left-facing horizontal mirror (`scale.x = -1`), and multi-variant `runjump` cycling | Pixi entity |
| `apps/web/src/entities/ProceduralAnimator.ts` | Whole-body jump arc (`offsetY`) and non-rigged sprite fallback transforms | Pure |

### Never mix external sprite sheets with the code rig for single actions
Do **not** replace individual actions (such as `run`) with a standalone Pixelbolt or PNG sprite sheet while `idle`, `walk`, and `jump` use `rig.ts`. Even small differences in head-to-body ratio, ramp contrast, hat baking, or outline thickness cause jarring size and color pops on transition. Keep every action on `rig.ts` + `poses.ts` so wardrobe colors, 3D hats, crown anchors, and outlines match 1:1 on every transition.

---

## 2. Coordinate Spaces & Projection Math

The most common source of broken diagonal walks, scissoring legs, or asymmetric arms is confusing **pre-yaw pose space** with **post-yaw screen/depth space**.

### 2.1 Pre-yaw pose space (`Pose` inputs to `rig.ts`)
- Origin `(0, 0, 0)` is between the feet on the ground.
- Internal `rig.ts` axes: `+x` forward, `+y` up, `+z` toward the viewer (anatomical **right** side of the body).
- **Screen-convention `y` flip in `Pose`**: `fy`, `by`, `ffy`, `fby`, and `hy` use **negative = up** (`solve()` negates them: `nearT = [q.fx, -q.fy, nearZ]`, `ankleN = [q.ffx, -q.ffy - 1.8, ...]`).
- Near limbs (`fx/fy/fz`, `ffx/ffy/fzz`, `armN`, `legN`, `sides[0]`) are the character's **anatomical right** side (`s = +1`, `+z` before yaw).
- Far limbs (`bx/by/bz`, `fbx/fby/bzz`, `armF`, `legF`, `sides[1]`) are the character's **anatomical left** side (`s = -1`, `-z` before yaw).
- In `STAND`, the chest is already turned `M.turn = 36°` open toward `+z`.

### 2.2 View yaw, orthographic projection, and mirroring
After solving IK in pre-yaw space, `turnAll(S, yaw)` multiplies every joint by `rotY(-yaw)`, and the rasterizer projects orthographically:
- `screenX = round(wx * RIG_SCALE)` (`+` right)
- `screenY = -round(wy * RIG_SCALE)` (`+` down, relative to feet `(0, 0)`)
- `Zb` depth = `wz * RIG_SCALE` (`+` closer to the viewer, winning Z-buffer occlusion)

The 5 rendered views and their left-mirrored counterparts (`mirrorOf(facing)` flips `screenX -> -screenX`):

| `RigView` | Facings | `YAW` | `HEADING` | `LEAN_DIR = HEADING - YAW` | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `front` | `down` (S) | `+54°` | `+90°` | `+36°` | Square-on front (`54° + 36° = 90°`). Right limb (`sides[0]`) is on `screenX < 0`. |
| `frontSide` | `down-right` (SE), mirrored `down-left` (SW) | `+30°` | `+45°` | `+15°` | 3/4 front-diagonal. |
| `side` | `right` (E), mirrored `left` (W) | `0°` | `0°` | `0°` | Profile view with chest slightly open (`24°–36°`). |
| `backSide` | `up-right` (NE), mirrored `up-left` (NW) | `-84°` | `-45°` | `+39°` | 3/4 back-diagonal. `sides[0]` (`armN`) is at `+screenX, +wz` in NE (`-screenX` in NW); `sides[1]` (`armF`) is at `-screenX, -wz` in NE (`+screenX` in NW). |
| `back` | `up` (N) | `-126°` | `-90°` | `+36°` | Square-on back (`-126° - 36° = -162°` / perpendicular shoulders). `sides[0]` is on `screenX > 0`. |

### 2.3 The inverse projection helper `toPose(sx, wz)`
When you place targets along heading vectors (`at(ahead, out)`), diagonal views (`backSide`, `frontSide`) couple forward stride (`ahead`) and hip width (`out`) onto the same `screenX` axis—causing one half of a stride cycle to open wide while the opposite half collapses onto a single vertical line.

To place ankles, hands, or poles directly where the viewer sees them in `(screenX, worldZ)` (rig units before `RIG_SCALE`), invert `rotY(-yaw)` with `rotY(+yaw)`:

```ts
const cy = Math.cos(yaw), sy = Math.sin(yaw);
const toPose = (sx: number, wz: number): [number, number] => [
  sx * cy + wz * sy,
  wz * cy - sx * sy,
];
```

### 2.4 Account for torso lean in `screenX`!
In `solve()`, `lean` tilts the spine along `leanDir`. In diagonal views (`backSide` heading `-45°`), leaning forward shifts `chest.t[0]` laterally in `screenX` by roughly `cx = lean * 0.48` (`+0.6` rig units in `walk`, `+1.2` in `run`), while the feet stay centered near `0`!
- If you place `backSide` hands around `sx = ±4.4` relative to `0` instead of `cx ± ...`, the leaned chest shifts toward `+sx`, pushing the near shoulder/sleeve far outside the body while swallowing the far arm behind the back.
- Always center upper-body `sx` targets around `cx` (and measure spans relative to `jointsOf(pose).chest[0]` in tests).

---

## 3. IK Physics, Bone Budgets & Anatomical Motion

### 3.1 Never exceed the 2-bone arm reach (`8.58` rig units)
- Upper arm `M.upper = 4.4`, forearm `M.fore = 4.2` → **maximum reach = `8.58` units**.
- Standing shoulder height is `shY ≈ 18.0 - bounce` (`~17.5 - bounce` in `run`).
- **Trap**: Setting fixed hand heights like `fy = -8.0` or `-9.5` puts the hand `9.5–10.5` units below the shoulder (`> 8.58`). The IK solver clamps `to` onto a sphere of radius `8.58`, **locking the elbow 180° straight** and shrinking horizontal swing!
- **Rule**: Always compute `fy` / `by` as a drop from `shY` (`-(shY - drop)` where `drop ≤ 7.3` at mid-swing and `4.5–5.5` at forward/back peaks), and assert `hypot(hand - shoulder) < 8.45` in `rig.test.ts`.

### 3.2 Pole vectors (`elbows` and `knees`) are mandatory off `+x`
`rig.ts`'s default poles assume the character faces `+x`. Whenever `view !== 'side'`, supply `elbows` and `knees`:
- **Elbows must bend backward (`ahead < 0`)**:
  - In `side`, `frontSide`, `front`, and `back`, `at(-1.2..-1.4, ±sideOut)` with `y ≈ -0.9` keeps elbows pointing behind the ribcage.
  - **Diagonal chicken-wing trap (`backSide`)**: An elbow pole with large `-sx` or `+sx` projects the bent elbow sideways outside the shirt like a triangle wing. On `backSide`, point elbow poles **into depth (`+wz`) and down (`-y`)** via `toPose(-0.15, 1.4)` so the runner's bend projects cleanly along the depth axis without widening the torso silhouette.
- **Knees on rear heel-kicks (`run` & `runjump`)**:
  - In `walk`, knees stay mostly ahead (`at(8, kneeBias)`).
  - In `run` and `runjump`, when a foot kicks up behind the body (`ahead < 0`), a forward knee pole folds the thigh *forward* into a high-knee march instead of kicking the heel behind! Point the knee pole **downward under the hip** (`ky = -5.5 + Math.max(0, ahead) * 5.5`) when `ahead < 0` so the shin sweeps cleanly behind the glutes.

### 3.3 Loose shoulders without "pigeon-chest" pulsing
- Real locomotion rotates the ribcage (`turn`), dips the forward-reaching shoulder (`shoulderRoll`), and glides the shoulder socket slightly toward the swinging hand (`clavicle`).
- **Phase lag**: Drive shoulders in counter-rotation with the legs (`shPhase`), and lag the hands by `~35°` (`handPhase`) so forearms whip through with follow-through rather than moving like a rigid mannequin.
- **Chest ellipsoid pulsing trap**: The chest ellipsoid has radii `[3.2, 3.9, 4.6]` (`4.6` across the shoulders vs `3.2` thick). In `side` and `frontSide`, keep `baseTurn ≈ 24°` (`turn` swing `≤ ±18°`). If `turn` approaches `45°–60°`, the wide `4.6` axis rotates into profile and makes the chest visibly balloon twice per cycle.

---

## 4. Direction-by-Direction Locomotion Recipes

### 4.1 North (`back`)
- **Why naive waves fail**: Sinusoidal foot vertical motion with zero depth separation looks like tiptoeing or scissoring in place from behind.
- **What makes North read immediately**:
  1. **Separate parallel hip lanes**: `sxR = +2.15 + sway`, `sxL = -2.15 + sway` — ankles and knees never cross `x = 0`.
  2. **Asymmetric 8-step vertical/pitch curve**: Planted stance steps stay flat on `up = 0`, while the push-off Beat (`i = 5` right, `i = 1` left) lifts high (`up = 4.9` walk, `5.5` run) with steep toe-down `footPitch` (`56°–64°`), flashing the dark `PART.sole` bottom of the shoe toward the camera.
  3. **Depth shading (`depthDim: true`)**: Shades whichever leg sits deeper into `-z` one tone darker so the viewer's eye tracks forward/back alternation even when legs overlap vertically.

### 4.2 Northeast & Northwest (`backSide` & mirrored `backSide`)
- **Stride lanes**: Anchor the right ankle to the near hip (`+1.35`) and the left ankle to the far hip (`-1.15`) in `toPose(sx, wz)` so **both** forward contacts (`i = 0` and `i = 4`) open a clear diagonal gap (`> 3–6` units) and passing ankles stay separated by `> 2.5` units in `z`.
- **Slope lift guard**: Raising the far foot (`upL += 1.2 * L[0]`) seats it into the 3/4 ground plane during grounded strides, **but** in `run` only apply it when the other foot is planted (`upR === 0`), otherwise airborne frames lift `b.y1` above `0` and fail the ground-contact invariant.
- **Equalizing left and right arms (Visual + Naming Trap)**:
  - **Naming ambiguity**: Players frequently name character arms using **front-facing stage convention** (`screen-left = right arm`, `screen-right = left arm`), which is the *opposite* of anatomical back-view naming (`in NE, screen-left = armF = anatomical left arm; in NW, screen-right = armF mirrored = anatomical right arm`). If **either** arm looks bigger than the other, one of the two conventions will report it—the only right answer is **true visual parity between both arms** (matching `idle`).
  - **Z-buffer & seam physics in `rig.ts`**:
    1. `armN` (`z > chest.z`) sits *in front* of the shirt: 100% of its pixels survive Z-buffering, it receives un-dimmed top-left key light (`#f2c9a0` / `#d9a37c`), and if `dz > 2.2` over the shirt, `finish()` draws an inner `look.ink` seam line that outlines the whole cylinder.
    2. `armF` (`z < chest.z`) sits *behind* the shirt and is dimmed `+1` ramp step (`#a8705c`): if `bx` drifts inward past `cx - 4.6`, the waist/chest clips most of `armF` down to a 1 px sliver.
  - **Solution**: Keep `armF` flanking outside the far ribcage (`cx - 5.0 + uF * 0.15`), keep `armN` compact against the near ribcage (`cx + 4.3 + uN * 0.25`, `dz` modest, slightly tighter `dropN`), bend both elbows in `+wz` depth, and verify `skinLeft ≈ skinRight` within ~10%.

### 4.3 South (`front`)
- **Why naive waves look like marching on a line**: Keeping both shoes on the same baseline without depth foreshortening flattens 3/4 perspective.
- **What makes South feel like walking toward you**:
  1. **Perspective foreshortening**: Widen `sx` slightly as a foot steps south (`+wz`) and tuck the trailing north (`-wz`) foot higher (`up = 2.5..3.8`) so the back shoe sits visually behind/above the planted front shoe.
  2. **Heel-strike dorsiflexion**: On the forward reach frames (`i = 6, 7`), pitch the toe **upward** (`footPitch = -42°, -36°`) so the lit top of the shoe tilts up before slapping flat (`0°`) on contact (`i = 0`), paired with `footSplay: 18°` and `depthDim: true`.

### 4.4 Non-repetitive, dynamic `runjump`
- `LocalPlayer.tryJump` restarts the jump action (`tMs = 0`) on every leap, so a 6-frame `CLIPS.runjump` would replay the exact same right-leg-lead pose forever.
- `CLIPS.runjump` packs `RUNJUMP_VARIANTS = 3` × `RUNJUMP_STEPS = 6` (`18` frames):
  - **Variant 0 (`0..5`)**: Right-leg-lead athletic running bound.
  - **Variant 1 (`6..11`)**: Left-leg-lead mirrored running bound.
  - **Variant 2 (`12..17`)**: Joyful open-chest leap with both arms sweeping high & wide at the apex.
- `PlayerAvatar` advances `runJumpVariant` on both `setAction('runjump')` and `restartAction()` (for held-`Space` continuous bounding), offsetting `frameAt` into the active 6-step slice. Every step (`0..5`) evolves `lean`, `crouch`, `sh`, arm lift, and ankle scissor so no two consecutive airborne frames hold a frozen pose.

---

## 5. Visual Investigation & Debugging Playbook

Tests catch bounding-box and math regressions, **never** visual stiffness or optical weight illusions. Always follow this loop when touching character art:

### 5.1 Render multi-outfit, multi-scale comparison sheets in `<artifactDir>/scratch/`
Never write preview PNGs or scratch scripts into the workspace repo. In your scratch directory:
1. **Put `idle` (`Col 0`) beside the 8 action frames (`Cols 1..8`)** with a 1 px ground line at `FY` and vertical column dividers so crown height, foot contact, and arm width can be compared at a glance.
2. **Always render BOTH outfits**:
   - **Default dark (`#1a1c23`)**: Dark sleeves merge into dark hair/pants, exposing **bright skin forearm pixels (`#f2c9a0` / `#d9a37c`)** and irradiation contrast illusions. This is what new players see first!
   - **Bright rust (`#b85344`)**: Contrasts sleeves against skin and pants, exposing **shoulder/elbow bulges and `dz > 2.2` interior `look.ink` seam lines**.
3. **Inspect at BOTH `5×` zoom AND `2×` zoom**:
   - `5×` reveals stray 1 px seams, outline gaps, and ramp banding.
   - `2×` matches actual in-game `640×360 -> 720p` perceptual size—if a motion or limb disappears at `2×`, exaggerate the silhouette, not sub-pixel bone tweaks.

### 5.2 Measure pixel telemetry alongside `jointsOf(pose)`
3D joint symmetry does **not** guarantee 2D pixel symmetry after Z-buffer occlusion and `isDim` shading. When balancing limbs (such as `NE`/`NW` arms or `N`/`S` pant legs), write a quick scratch script using `renderPose(pose, look, RIG_SCALE)` and `jointsOf(pose)` to print per-frame:
- Left vs. right visible `look.skin` pixel counts in the torso band (`ys ∈ [-21, -10]`, split at `Math.round(chest[0] * RIG_SCALE)`).
- Outer `look.shirt` sleeve pixels beyond the ribcage (`|x - midX| >= 5`).
- Elbow backward bend (`dot(perpBend, heading) < 0`) and shoulder-to-hand distance (`< 8.45`).

---

## 6. Guardrails, HMR & Test Checklist

Before finishing any character change, verify every item below:

- **Pure modules stay pure**: `rig.ts`, `poses.ts`, `look.ts`, and `ProceduralAnimator.ts` must have zero Pixi imports, zero `Math.random()`, and zero `requestAnimationFrame` / ticker state (`AGENTS.md` rules 1–3).
- **Palette lock (`artPalette.test.ts` & `palette.test.ts`)**:
  - Every pixel rendered by `rig.ts` across all shirts, hats, and actions must be `alpha = 255` and belong to `ART_PALETTE`.
  - **Warning**: `packages/shared/src/palette.test.ts` regex-parses every `#rrggbb` literal inside `docs/art-style.md` and asserts exact equality with `ART_PALETTE`. Never add arbitrary example hex codes to `docs/art-style.md`!
- **64×64 frame & ground invariants (`rig.test.ts`)**:
  - Every grounded action/view/frame must satisfy `0 <= b.y1 <= 2` (`-6 <= b.y1 <= 2` for `jump` and `runjump`).
  - Test all 4 hats (`none`, `beanie`, `cap`, `flower`) so tall pom-poms or visors never clip `FRAME_W` / `FRAME_H`.
- **Vite HMR cache invalidation**:
  - `characterTextures.ts` caches `Texture` objects in a module `Map` and clears/destroys them in `import.meta.hot.dispose(clearCharacterFrames)`. Keep `characterTextures.ts` non-self-accepting so edits to `poses.ts` / `rig.ts` propagate cleanly.
- **Commands to run**:
  - `pnpm typecheck`
  - `pnpm --filter @lofi/shared test`
  - `pnpm --filter web test`
  - `pnpm build`
  *(Note: `apps/public-server` tests open local TCP sockets and require running outside a network-restricted sandbox if `public-server` was touched.)*
