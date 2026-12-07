# Art Style Guideline

**Visual North Star:** Modern, cozy high-density indie pixel art (inspired by *Eastward*, *Hyper Light Drifter*, and *Children of Morta*)—crisp, hand-pixeled silhouettes paired with warm atmospheric lighting and fluid 60 FPS code-driven motion.

> **Status:** Applied. The code that draws the art is described in [`GENERATED_ART.md`](GENERATED_ART.md). Known differences:
>
> - Emote and status icons are `16×16` (allowed by Section 1). The character stands within `32×48` but is drawn in a `64×64` frame so jumps, raised arms, hats and long strides never clip.
> - Character poses come from the code rig, not Pixelbolt `poses` recipes.
> - Trees sway as pre-drawn canopy frames over a static trunk, not as 12–18 separate clump layers.
> - Windows that are not `16:9` show more of the world around the `640×360` viewport instead of letterboxing.

---

## 1. Pixel Density, Grid & Scale (Zero Mixels)

Every asset in the game must share the exact same 1:1 pixel scale. Never mix 16×16 and 32×32 densities or scale sprites fractionally. The one exception is momentary body motion: spring-driven squash, stretch and lean on characters.

- **Base Tile Size:** `32×32` art pixels.
- **Virtual Viewport:** `640×360` (16:9), integer-scaled to the display (`2×` 720p, `3×` 1080p, `4×` 1440p, `6×` 4K).
- **Entity Proportions:**
  - **Characters:** `32×48` bounding box (modular hats/outfits aligned to the same `32×48` grid).
  - **Emote Bubbles & World Icons:** `16×16` or `32×32` at 1:1 pixel scale.
  - **Trees, Buildings & Props:** Multiples of `32×32` (e.g., `64×96` or `96×96` trees).
- **Renderer Rules:** `scaleMode = 'nearest'`, `antialias: false`, `roundPixels: true`, and `Math.round()` on all integer-snapped world/clump coordinates. Moving things (characters, camera, particles) may sit between art pixels: they snap to screen pixels, so motion is smooth and texels stay sharp.

---

## 2. Perspective & Depth

- **Camera Angle:** High-angle **3/4 oblique perspective (~50° downward tilt)**.
- **Object Framing:** Always show the top surfaces of objects—broad rounded tree canopies, visible tabletops/benches, and the crown of characters' heads/hats—with slightly foreshortened vertical faces and trunks.
- **Depth Sorting:** Dynamic Y-sorting every frame by each entity's ground-contact point (`baseY` / `footY`).
- **Contact Shadows:** Every character, tree, and prop casts a soft, translucent horizontal elliptical shadow (`rgba(15, 18, 30, 0.35)`) anchored directly at `baseY` so nothing looks like it is floating. It is soft: three stacked ellipses, faint at the rim, reaching that strength in the middle (`engine/shadow.ts`).

---

## 3. Pixel-Art Discipline (Strict Rules for Pixelbolt & Code)

- **100% Opaque Sprite Pixels:** Every pixel inside a sprite or tile buffer must be 100% opaque on an integer grid.
- **Strictly Forbidden on Sprites:** No `createRadialGradient` / `createLinearGradient`, no `ctx.filter = 'blur(...)'`, no semi-transparent brush strokes, and no random per-pixel noise (`Math.random()`).
- **Cel-Shaded Pixel Clusters:** Use clean, deliberate **3-to-4 tone ramps** per material (highlight, mid-tone, shadow, outline) with sharp, solid boundaries between color bands.
- **Global Light Direction:** Consistent **top-left key light** across all assets (highlights on top-left edges, shadows tucked into bottom-right crescents).
- **Selective Outlines ("Sel-Out"):** Use crisp, 1-pixel opaque outlines in a deep, hue-shifted dark tone matching the material—never pure `#000000`. Characters, trees and bushes tone each edge pixel from the fill beside it (`art/selout.ts`: cool indigo in shadow, warmer on top-left edges, snapped to the palette) and soften stair steps on canopies, hats, hair and shoulders with one inner mid-tone pixel. Other props use one ink per material:
  - Characters & outfits: `#14161a` (universal) / `#1e1824`
  - Foliage & trees: `#18221e`
  - Wood & interiors: `#241816` (pub plank seams use `#2e1c16`)

---

## 4. Color Palette & Starter Hex Ramps

- **Figure-Ground Separation:** Ground tiles (grass, dirt, water, wood floors) stay low-contrast and desaturated so characters, seats, and interactive props stand out immediately.
- **Hue-Shifting Rule:** Shadows shift toward cool indigo/teal/slate; highlights shift toward warm cream/gold. Never shade by just adding pure black or white.
- **Warm vs. Cool Contrast:** Anchor outdoor scenes in muted forest greens and cool slate/twilight shadows, contrasted with warm amber/gold focal points (campfires, lanterns, pub windows, fireflies).
- **Single Source of Truth:** [`packages/shared/src/palette.ts`](../packages/shared/src/palette.ts) for code and [`art/palette.json`](../art/palette.json) for Pixelbolt recipes. Every procedural tile, tree, and character pulls from these. A test keeps the two files and this guide's colors in step.

### Environment Ramps (Highlight → Mid → Shadow → Outline/Deep)

| Material | Highlight | Mid (Base) | Shadow | Outline / Deep | Usage Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Grass (Ground)** | `#6a8f63` | `#527551` | `#3b5944` | `#2a4237` | Keep tiles mostly Mid + subtle Highlight tufts; avoid harsh dark outlines on ground. |
| **Dirt Path** | `#a68a6d` | `#876b53` | `#664e3e` | `#47352c` | Soften path edges into grass with 1–2px clusters. |
| **Foliage & Trees** | `#78a164` | `#4c754d` | `#2e4f42` | `#18221e` | Use across all Traveling-Wave leaf clumps and bushes. |
| **Bark & Outdoor Wood** | `#8c664a` | `#694936` | `#473026` | `#241816` | Tree trunks, sitting logs, lakeside dock planks, signposts. |
| **Lakeside Water** | `#a8c7cc` *(shimmer)* | `#5a8494` *(shallow)* | `#3e6175` *(mid)* | `#284154` *(deep)* | Animate 1–2px `#a8c7cc` horizontal ripples at low frequency. |
| **Stone & Rocks** | `#9ca3ab` | `#737b85` | `#4e5561` | `#2b303a` | Boulders, campfire ring stones, stepping stones. |
| **Pub Wood Floor/Walls** | `#9c6f49` | `#7a5236` | `#573826` | `#2e1c16` | Warmer, richer interior wood; reserve `#2e1c16` for plank seams. |
| **Pub Hearth Brick** | `#b36350` | `#8f493b` | `#5e2d28` | `#2e1818` | Indoor fireplace and pub exterior trim. |

### Warm Light, Particles & FX

| Element | Hex / RGBA | Usage |
| :--- | :--- | :--- |
| **Firefly / Flame Core** | `#fff3a8` | Crisp `2×2` firefly cores, brightest center of campfire/lanterns. |
| **Inner Flame / Glow** | `#ffc45c` | Mid-inner campfire flames, lit pub window glass. |
| **Outer Flame / Amber** | `#f07c3e` | Outer flame tongues, warm lantern accents. |
| **Ember / Spark** | `#c44536` | Rising `1×1` campfire embers. |
| **Raindrop Pixel** | `#b8d4e3` | Crisp `1×3` falling rain streaks (at ~55% alpha on atmosphere layer). |
| **Ground Contact Shadow** | `rgba(15, 18, 30, 0.35)` | Elliptical shadow anchored at `baseY` under all characters, trees, props. |
| **Campfire Light Bloom** | `#ff9d42` *(additive)* | Atmospheric overlay layer only (`blendMode: 'add'`, low alpha). |
| **Rain / Twilight Tint** | `rgba(24, 34, 58, 0.28)` | Atmospheric overlay layer only; smoothly fades with weather/focus. |

### Character & Starter Wardrobe Anchors

| Slot | Highlight | Base | Shadow / Outline |
| :--- | :--- | :--- | :--- |
| **Character Outline** | — | — | `#14161a` *(universal crisp 1px sel-out)* |
| **Default Hair** | `#2e323d` | `#1d1f26` | `#14161a` |
| **Default Shirt** | `#2a2d38` | `#1a1c23` | `#14161a` |
| **Default Pants** | `#7b8391` | `#525864` | `#3b404a` *(shoes)* |
| **Skin** | `#f2c9a0` | `#d9a37c` | `#a8705c` |
| **Cozy Hat / Scarf Swatches** | Rust `#b85344` | Mustard `#d49a4a` | Sage `#6b8e78` · Berry `#7d4e6d` · Cream `#e3dac9` |

---

## 5. Animation & Environmental Motion

- **Decoupled Framerates:** Keep sprite pose animations crisp and readable at **6–12 FPS** (authored via Pixelbolt's bone-and-joint `poses` format: `IDLE`, `WALK`, `RUN`, `JUMP`, `VIBE`, `SIT`, `SLEEP`, `CELEBRATE`), while movement, camera damping, and squash-and-stretch run at **60 FPS**.
- **Foliage ("Traveling Waves"):** Never bake trees/bushes as static flat blocks. Export a static `trunk` plus **12–18 overlapping leaf clump layers** driven by a global downwind phase wave on a 1-pixel integer 2×2 orbit, with periodic wind gusts and `2×2` falling leaf particles.
- **Crisp Pixel Particles:** Raindrops, dust puffs, `Zzz` sleep icons, and fireflies must be sharp `1×1` or `2×2` pixel cores—never oversized blurry orbs (raindrops are the `1×3` streaks listed in Section 4).
- **Atmospheric Post-Processing (Overlay Only):** Smooth radial light blooms (campfires, lanterns), subtle rain/weather tints, and Pomodoro focus vignettes live strictly on a separate atmospheric overlay layer—never blurred into the pixel sprites themselves.
