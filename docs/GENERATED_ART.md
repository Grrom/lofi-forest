# Generated art: how to make it

Most of lofi-forest's pixel art is **drawn by code**, not by hand or by an image model: the character and its hats, the
trees, every ground tile, the furniture, the campfire, flowers, the emotes and status icons. Each picture is a function
that paints pixels into a small canvas; the game turns the result into a texture once and reuses it.

This works for the rule in `AGENTS.md` ("no AI-generated art"): nothing here is an image file and nothing comes from an
image model. It is procedural art, deterministic, reviewable as code. **Never commit image files made by an image
model.** If you add art, add it the way this guide describes.

Read this whole file before adding or changing art. The workflow section is the part people skip and regret.

---

## 1. The workflow (do this every time)

Pixel art is judged with eyes, not tests. A test can tell you a tile is 32 x 32 and opaque; only looking tells you it
looks like water.

1. **Write the painter** (a pure function returning a `Pix`; see section 3).
2. **Preview it**: `pnpm --filter web art:preview <sheet> <out.png> [zoom]`, then LOOK at the PNG (open it, or read it
   with an image-capable tool). Sheets: `tiles | icons | trees | character | hats`. Add your art to the matching sheet in
   `apps/web/scripts/art-preview.ts` if it isn't there.
3. **Fix what you see.** Expect 2 to 4 rounds. Common first-draft faults: too noisy, repeating "stamp" patterns, things
   merging into blobs at 16 px, missing contrast, animation that is too subtle to read.
4. **Write tests** for the properties code can check (section 8).
5. **Wire it into the game** (section 5), then run `pnpm typecheck`, `pnpm --filter web test` and `pnpm --filter web build`.
6. If you can, run the game (`pnpm --filter web dev`) and look at it in place, next to the character and the other
   tiles. Art that looks fine alone can clash in the world (scale, palette, brightness).

Preview in a **scratchpad / temp directory**, not in the repo.

---

## 2. Where things live

```
apps/web/src/engine/
  art/
    pix.ts            the painting kit: Pix canvas, hash3, mix, rampOf
    tiles.ts          ground + building tiles: grass, dirt, water, shore, floor, wall, door, pier, rug
    props.ts          things on the ground: log seat, stool, bench, campfire, flowers, grass tufts
    icons.ts          emotes, status icons, and the flat hat overlays (for non-rigged bodies)
    artTextures.ts    Pix -> Pixi Texture cache (`art.*`), icon animation helpers
  trees/
    treeArt.ts        oak / pine / willow / birch / cedar: trunk + swaying canopy frames, wind, timing (pure)
    treeTextures.ts   Pixi texture cache for trees
  character/
    rig.ts            the skeleton renderer (3D bones -> shaded pixels), including 3D hats
    poses.ts          actions (walk, idle, sit...) as loops of poses; facing -> view mapping
    look.ts           colours: skin, hair, clothes, hat ramps
    characterTextures.ts   Pixi texture cache + frame size constants
  worldArt.ts         which tile gets which art, neighbour-aware choices, and the tile animation loop
  tiled.ts            map renderer; hosts trees; calls WorldArt
  assets/placeholders.ts  still versions of everything, used wherever the manifest has no sprite
apps/web/scripts/art-preview.ts   contact-sheet renderer (section 1)
```

Layering rule: **painters are pure** (`pix.ts`, `tiles.ts`, `props.ts`, `icons.ts`, `treeArt.ts`, `rig.ts`, `poses.ts`,
`look.ts`: no Pixi imports, no `Math.random`, no clock). Only the `*Textures.ts` files, `worldArt.ts`, `tiled.ts` and
the entities touch Pixi. This keeps art unit-testable in Node and matches `AGENTS.md` rule 3.

---

## 3. The painting kit (`art/pix.ts`)

`Pix` is a straight-alpha RGBA canvas. Colours are `0xRRGGBB` numbers.

| call | does |
|---|---|
| `new Pix(w, h)` | empty canvas; `.data` is the `Uint8Array` RGBA |
| `set(x, y, colour, alpha = 255)` | plot one pixel (rounds x, y; ignores out of range) |
| `blend(x, y, colour, alpha)` | lay a translucent colour over what's there (not for game sprites: they are fully opaque) |
| `get(x, y)` / `alphaAt(x, y)` | read back (`-1` where empty) |
| `rect`, `hline`, `vline`, `line` | runs, rectangles, Bresenham lines |
| `ball(cx, cy, rx, ry, ramp, pick?)` | a shaded ellipse lit from the top left; `pick` can override colours for texture |
| `outline(colour)` | dark ring on every empty pixel touching a filled one. Call it AFTER the shape is complete |
| `stamp(other, x, y)`, `crop`, `erase`, `clone` | composing |
| `hash3(a, b, c)` | stable pseudo-random in [0, 1). The ONLY randomness allowed |
| `mix(a, b, t)`, `rampOf(base)` | colour mixing; a 4-tone ramp (light, base, shade, dark) from one colour |

A **ramp** is four tones, lit to dark. Flat shading with 3 to 4 tones per material is the house style.

### Conventions that make it all look like one game

- **Light comes from the top left.** Highlights top-left, shade bottom-right. `ball` and the rig already do this.
- **Tones, not gradients.** 3 to 4 flat tones per material. Shade colours lean warm-dark (`rampOf` mixes toward
  `0x1e1028`), never grey.
- **A dark outline** on things that stand on the ground (props, characters, trees, icons). Ground tiles have none.
  Characters, trees and bushes use `selOut` / `selOutPixels` (`art/selout.ts`) instead of a single ink.
- **Tiles are 32 x 32**, the map's `TILE_SIZE`. Things taller than a tile (trees, campfire) are separate sprites.
- **Palette**: only the shared palette (`art/palette.ts`, which mirrors `ART_PALETTE`; see `art-style.md` Section 4).
  No new hex values and no `mix()` in painters; `artPalette.test.ts` enforces it.
- **Deterministic**: variation comes from `hash3(x, y, seed)`. Same inputs, same pixels, always.
- **Never scale pixel art by a non-integer** (a 16 px icon shown at 12 px is blurry and drops pixels). Draw at the size
  it will be shown, or scale by 0.5 / 1 / 2.
- **Texture, don't noise**: clumps (`hash3(x >> 1, y >> 1, seed)`) read as texture; per-pixel noise alone reads as static.
  Mix both, with low contrast.

---

## 4. Recipes

### 4.1 A new static tile

1. Add `export function mossyRock(variant = 0): Pix` to `tiles.ts` (or `props.ts` if it stands on the ground). Fill all
   1024 pixels for a ground tile; leave transparent pixels for props and give them a contact shadow in `SHADOWS` (`tiled.ts`), never in the sprite.
2. Give variants a `*_VARIANTS` constant if neighbours shouldn't look identical, and use `hash3(x, y, seed)` to choose.
3. Add `mossyRock: () => textureOf('mossyRock', () => tiles.mossyRock())` to `art` in `artTextures.ts`.
4. Add a GID in `starterMapData.ts` (`GID`) and the id in `placeholders.ts` (`TILE_FACTORIES` and the `tileKeys` array,
   same order as the GIDs), so the still fallback exists.
5. Handle it in `WorldArt.tile` (`worldArt.ts`): a `case GID.MOSSY_ROCK:` returning `this.place(art.mossyRock(...), x, y, into)`.
   For layer `entities`, set `footY` and `zIndex` (the code at the bottom of `tile()` does it for you).

### 4.2 An animated tile (water-style)

- Painter signature `(variant, frame)`. Pick `FRAMES` and `FRAME_MS` constants in the art file (water: 8 frames x 220 ms).
- **Make motion continuous across tiles.** If the pattern is a function of tile-local coordinates, make it **periodic**
  over the tile (`sin(2π(x/32 + ...))`) and over the frame loop (`frame / FRAMES`), so tiles join up and the loop closes.
  See `waterBand`. Test both properties.
- Randomness (sparkles) goes in a separate pass keyed by `variant`, so a lake isn't a repeating stamp.
- Register the sprites in `WorldArt` (see `water` / `shores`) and advance them in `WorldArt.update(nowMs)` using
  **wall-clock time** (`Math.floor(nowMs / FRAME_MS) % FRAMES`). Never count frames or use the Pixi ticker (`AGENTS.md`
  rules 1 and 2).
- Honour reduced motion: `WorldArt` takes a `still` flag; animations hold frame 0.

### 4.3 A tile that knows its neighbours (autotile)

Use a 4-bit mask: `SIDE.N=1, E=2, S=4, W=8`. `WorldArt.sides(layer, x, y, test)` builds it from the neighbours.
Two patterns:

- **Replace the tile** with a masked version: `pier(mask)` (beams on water-facing sides), `rug(mask)` (border only on the
  rug's edge). 16 variants at most; cache by mask.
- **Overlay a transparent sprite** on top: `shore(mask, frame)` (foam), `dirtFringe(mask)` (grass lip over a path).
  Overlays go in `groundDecorLayer` (the `overlay` container passed to `WorldArt`).

Paint each side with a small helper `put(side, i, depth, colour)` so one loop serves all four directions.

### 4.4 A prop taller than its tile (campfire-style)

Make the canvas taller (`CAMPFIRE_H = 60`), keep the base in the bottom 32 rows, and place the sprite at
`y + 1 - H / tileHeight` with `footY = (y + 1) * tileHeight`. Entities sort by `footY`, so players pass in front of and
behind it correctly. For a placeholder that must stay 32 x 32 use `.crop(...)` (see `art.campfireTile`).

### 4.5 Swaying plants (flowers, tufts)

Move the TOP, pin the BOTTOM: displacement scales with `t²` where `t` is height above the base. Offset each plant's phase
by `hash3` (see `phase` in `worldArt.ts`) so a meadow doesn't pulse in unison. 4 frames x 260 ms is plenty.

### 4.6 An emote or status icon (`icons.ts`)

Return an `IconSet { frames, seq, frameMs }`. `seq` is the order frames play in, so a book can sit still for six steps
then turn a page (`[0,0,0,0,0,1,2,0]`). Keep it 16 x 16 (existing tests and the bubble expect it), a dark outline, and
make the motion visible at 1x (a steam wisp, a note bobbing, a heart beat). Register it in `EMOTE_ICONS` or
`STATUS_ICONS`. The bubble and avatar play it automatically through `assetLoader.getEmoteAnimationSync` /
`getStatusAnimationSync` (null when the manifest supplies a real sprite, which is then shown as is).

### 4.7 A tree (`trees/treeArt.ts`)

A canopy is a list of **leaf shapes** (ellipses for clumps and pads, tapered spikes for pine boughs and willow strands)
in a depth buffer, flattened to 4 tones with an outline. Shapes of one group nudge by whole pixels per sway frame: higher
ones move more, with a phase lag, so it steps like hand-drawn frames. The trunk, limbs and roots are tapered strokes
(`LIMBS`) in the static trunk sprite; the canopy is drawn over it in the same frame (`canopyMetrics().ground` is the row
that sits on the ground line). Shapes are written in design units (`DESIGN`) and drawn `TREE_SCALE` times larger at the
same pixel density; a picture can be at most 256 rows. To add a variant: add it to `TREE_VARIANTS`, `DESIGN`, `PALETTES`, `layoutFor`, `LIMBS` and
`TREE_SHADOWS` (`tiled.ts`). Choose canvas sizes so **nothing touches the border in any frame or wind level** (a test
enforces this). Wind is `windAt(nowMs, tileX)` (gusts roll west to east); timing is `swayFrameAt`. `treeLook(x, y)` picks
the variant by tile, deterministically. The tree assets hold exported copies of these pictures, which override the
painters: re-export them after changing a painter.

### 4.8 The character (`character/`)

The character is a **skeleton** (`rig.ts`): bones with fixed lengths, solved by IK from where the hands and feet should
be, rendered through a depth buffer into flat tones with an outline. For deep-dive coordinate math (`toPose`), IK reach
budgets, direction-by-direction locomotion recipes, and pixel-telemetry debugging, read
[`CHARACTER_ANIMATION_GUIDE.md`](CHARACTER_ANIMATION_GUIDE.md).

- **A pose** says only where the hands (`fx, fy` near, `bx, by` far) and feet (`ffx, ffy`, `fbx, fby`) go, plus
  `lean`, `crouch`, head nod `hy`, `eyesClosed`. The solver works out every joint. Coordinates: x right, y up is NEGATIVE
  in pose terms (screen space), feet at the origin.
- **An action** is a loop in `poses.ts`: add it to `CLIPS` (frames, ms per frame) and a `case` in `poseFor`. Hold poses
  on steps; don't tween.
- **Views**: the rig renders `side`, `front`, `back`, `frontSide`, `backSide`. The 8 facings map onto them and the left-
  hand facings are the right-hand views mirrored (`viewOf`, `mirrorOf`). The rig's chest is already turned about 36°
  toward the viewer, so the `YAW` table in `poses.ts` is **offset to make front and back truly square-on**; if you
  change body proportions, re-tune it by looking at the `character` sheet.
- **Hats are 3D** (`drawHat` in `rig.ts`): built from ellipsoids on the head's own frame (x forward, y up, z near side),
  so they turn and bob with the head in every direction. Add a hat by adding it to `HatShape`, a draw branch in
  `drawHat`, and colours in `look.ts` (`HATS`). The hat is baked into the frame; the `hatLayer` overlay sprite is only for
  non-rigged bodies.
- **Colours**: `look.ts` `lookFor(colourHex, hatId)`. The shirt follows the outfit colour.
- Frames are cached by `colour | hat | action | view | frame` in `characterTextures.ts`. Rendering one frame costs about
  0.1 ms.
- Size is `RIG_SCALE` (about 45 px tall). All frames share one box with the feet at `(FEET_X, FEET_Y)` so frames swap
  without jitter.

---

## 5. Wiring checklist

- [ ] Painter is pure and exported.
- [ ] Texture cache entry (`art.*` in `artTextures.ts`, or the tree/character cache).
- [ ] Still fallback in `placeholders.ts` where an id exists (sizes are pinned by `AssetLoader.test.ts`: tiles are 32 x 32;
      hat overlays, emotes and status icons are 16 x 16).
- [ ] The renderer chooses it (`WorldArt.tile`, `tiled.ts`, `PlayerAvatar`, `EmoteBubble`).
- [ ] Animation advances from wall-clock time passed in (`update(nowMs)`), only reassigning a texture when the frame
      actually changed.
- [ ] Reduced motion respected for ambient animation.
- [ ] Tests (section 8), including a **wiring** test that finds the sprite in the right layer with the right texture.
- [ ] Previewed and looked at.

---

## 6. Animation principles used here

- **Step, don't tween.** Pixel art moves in whole pixels on held frames. Round displacements; accept 3 or 4 distinct
  positions.
- **Anchor the base.** Roots, trunks and feet don't move; the top does.
- **Offset phases** per instance so nothing pulses in sync (trees, flowers, fire).
- **Layer timescales**: fast flicker (fire 120 ms), gentle sway (trees 380 ms, flowers 260 ms), slow swell (water
  220 ms), occasional events (a gust, a page turn).
- **Make loops close**: use integer multiples of `frame / FRAMES` inside `sin`, and test `frame FRAMES == frame 0`.
- **Readability at 1x**: an animation you can only see zoomed in doesn't exist. Compare frames in the preview at the size
  the game shows them.

---

## 7. Performance

- Nothing is drawn per frame. Painting happens once per texture, lazily, then the texture is cached by key. Measured:
  about 260 world textures in ~11 ms total, 144 tree textures in ~27 ms, one character outfit (160 frames) in ~34 ms,
  one character frame ~0.1 ms; all textures together ~1.5 MB.
- Per frame the game only compares frame numbers and swaps `sprite.texture` when a frame changed (water: ~4.5 times per
  second over ~700 sprites).
- **Keep animated sprite counts modest.** Tufts are ~4.5% of open meadow for this reason.
- The thing to watch is **GPU batching**: Pixi batches roughly 16 distinct textures per draw call, and generated art
  uses many small textures. If a profile shows a problem, pack frames into one atlas texture. Don't guess; profile.
- Don't regenerate textures during a frame. Use `art.*` / the caches.

---

## 8. Tests to write

Put pure-art tests next to the art (`art/art.test.ts`, `trees/treeArt.test.ts`, `character/rig.test.ts`) and wiring tests
next to the renderer (`worldArt.test.ts`, `tiled.test.ts`, `entities/*.test.ts`). Existing ones show the pattern.

Pure art: size and opacity; **determinism** (same call, same pixels); variants differ; animation frames differ and the
loop closes; **periodicity** for tiling motion; masks only touch their sides; **nothing touches the canvas border** in any
frame; static parts (feet, trunks, bases) don't move between frames; every id in a registry has distinct art.

Wiring: the right sprite is in the right layer with the right texture; entities have `footY` and `zIndex`; the animation
advances with the injected clock and holds within a frame step; reduced motion holds still; manifest-supplied sprites
aren't overridden.

---

## 9. Pitfalls we already hit

- **Preview scripts can lie.** One preview seated the tree crowns 16 px too low, so the trunks vanished; the game code
  was right. If the preview and the game disagree, check which one is wrong before "fixing" the art.
- **Canvas too small for the sway.** Frames clipped at the border only in gust frames. A border-clearance test over every
  frame and wind level catches this.
- **Water that looks like stars.** Two sine waves at different frequencies produce a repeating diamond lattice. Use long
  ripple lines broken into dashes, and keep contrast low.
- **Thin things vanish.** One-pixel grass blades and 1-pixel fingers merge or disappear; leave a gap pixel and let
  `outline()` fill it, or widen the base.
- **Overlay vs baked.** The default body bakes its hat into the frame; custom bases use the overlay sprite. Tests that
  assumed the overlay was always visible had to change.
- **Fractional scaling.** Particles scaled 0.6 to 1.0 looked mushy; use 0.5 or 1.
- **Pinned contracts.** `EmoteBubble.test.ts` pins the bubble's height; `AssetLoader.test.ts` pins 16 x 16 for
  placeholders. Change art, not these, unless the behaviour genuinely changes (then change the test deliberately).
- **Node 22.** The repo expects Node 22. Under Node 25, 32 tests (`StorageManager`, `FastTravelSystem`, `camera`, `App`)
  fail on a `localStorage` clash with jsdom, with or without art changes.
- **Don't draw outlines before the shape is finished**; `outline()` reads what's already there.

---

## 10. Ideas not done yet

Falling leaves and drifting fireflies; a dappled, moving canopy shadow on the ground; lantern and torch props; water
reflections; more hats and clothing (a rig material per garment is the pattern); seasonal tree palettes; an atlas if
batching ever shows up in a profile.

## Wardrobe

Clothes, hair styles, hats and glasses are part of the character rig: geometry in `apps/web/src/engine/character/rig.ts`, colours in `look.ts`, and the list of choices in `packages/shared/src/wardrobe.ts`.

To add an item:

1. Add its id to the list in `wardrobe.ts` (hats: `HAT_IDS` in `packages/shared/src/index.ts`). Append it: the first id of each list is the default.
2. Draw it in `rig.ts` and give it default colours in `look.ts`. Colours are four-tone ramps made only of `ART_PALETTE` colours.
3. Add its label to `ITEM_LABELS` in `outfitChoices.ts`. The wardrobe and the Studio's Wardrobe tab pick it up from the list.
4. Look at it: the Studio's Wardrobe tab, or `pnpm --filter web art:preview wardrobe-<tops|bottoms|shoes|hair|glasses|hats|actions> out.png`. Check the back views, sitting and sleeping.

An outfit is saved and sent as `Outfit.wear`, a short string holding only the non-default choices. Unknown ids decode to the default, so clients on different versions can share a room.
