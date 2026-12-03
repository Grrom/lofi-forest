# Asset authoring guide for AI agents

You are making an asset (tile, prop, seat, tree, decor) for **lofi-forest**. Deliver **one `asset.json` object per asset**. The picture is stored inside it as pixels. Do not write code and do not create image files.

## Ask first

What the asset is, its category and size, whether players sit on it, whether it animates or makes sound. To change an existing asset, ask for its current JSON (Studio, **Assets**, **Copy JSON**) and start from it. Also ask for the current **asset list** (Studio, **Assets**, **Asset list**). It is not part of this guide because assets change: it says what exists, which `id` and `gid` are taken, and each built-in asset's set names.

## Example

A still picture uses `rows`. Each string is one row of pixels, top to bottom; each character is a key of `colors`; `.` is empty.

```json
{
  "schemaVersion": 1,
  "id": "pebble",
  "name": "Pebble",
  "category": "prop",
  "gid": 18,
  "size": { "w": 6, "h": 4 },
  "baseY": 4,
  "visual": {
    "kind": "pixels",
    "colors": { "o": "outline.character", "a": "stone.highlight", "b": "stone.mid" },
    "rows": [
      ".oooo.",
      "oaabbo",
      "oabbbo",
      ".oooo."
    ]
  }
}
```

An animation replaces `rows` with `frames` (a list of such row lists) and may set `frameMs`.

## Fields

| Field | Required | Meaning |
|---|---|---|
| `schemaVersion` | yes | `1` |
| `id` | yes | Unique lowercase slug |
| `name` | yes | Display name |
| `category` | yes | `terrain_tile`, `prop`, `tree`, `seat`, `decor`, `audio_emitter`, `character`, `icon` |
| `size` | yes | `{w, h}` pixels. Tiles are 32×32; taller things may be bigger. |
| `baseY` | yes | Ground contact line from the top of the picture, for depth sorting |
| `visual` | yes | See below |
| `gid` | for tile layers | Unused positive integer. Never change an existing one. |
| `collision` | no | `{x, y, w, h}`. Descriptive only: players are blocked by the map's collision layer. |
| `interaction` | no | `{sittable?, toggleable?}`. A seat also needs a `seat` object in the map. |
| `emitter` | no | `{kind, radius, falloff, volume, pan, variation:{offset, pitch}, src?}`; kind `loop`, `crackle`, `walla`, `chatter`, `rustle`. Plays for map objects, not painted tiles. |
| `biomeUnlockId` | no | Biome that unlocks it |
| `cabinPlaceable` | no | Players can place it in the cabin |

## `visual`

| Field | Meaning |
|---|---|
| `kind` | `"pixels"` |
| `colors` | One character each, mapped to a palette name |
| `rows` | A still picture |
| `frames` | An animation: 1 to 64 pictures. Use instead of `rows`. |
| `frameMs` | Time per frame, 16 to 5000 (default 200) |
| `behavior`, `sets` | Only on existing built-in assets, see below |

All rows of a picture are the same length. Make pictures the size of the asset's `size`, at most 256×256. Nothing is added for you: draw outlines and shading yourself.

## Built-in behaviour: `behavior` and `sets`

The original assets have `behavior` (for example `proc:water_0`) and `sets`, named pictures the game chooses between. The code decides which to show and when; you change how they look.

- Keep `behavior` and every set name. Do not add or remove names: the game asks for exactly these.
- Keep each picture's width and height.

| Names | Meaning |
|---|---|
| `grass:0`, `floor:1` | Random variants of a tile |
| `water:V:F`, `flower:K:F`, `tuft:V:F`, `campfire:F` | Variant or kind, then animation frame |
| `pier:M`, `rug:M`, `dirtFringe:M:V`, `shore:M:F` | `M` says which sides are edges: add 1 top, 2 right, 4 bottom, 8 left |
| `tree:T:S:trunk`, `tree:T:S:canopy:W:F` | Tree kind, silhouette, wind strength, sway frame |

Timing for these is fixed in code. An asset with no sets of its own shows the pictures of the asset that shares its behaviour.

Some of these files are very large. Ask for only the sets you are changing, answer with those entries, and the person merges them.

## Palette

Colours are these **names**, never hex values (the hex is shown only so you can judge them):

- `grass.highlight` #6a8f63, `grass.mid` #527551, `grass.shadow` #3b5944, `grass.deep` #2a4237
- `dirt.highlight` #a68a6d, `dirt.mid` #876b53, `dirt.shadow` #664e3e, `dirt.deep` #47352c
- `foliage.highlight` #78a164, `foliage.mid` #4c754d, `foliage.shadow` #2e4f42, `foliage.deep` #18221e
- `wood.highlight` #8c664a, `wood.mid` #694936, `wood.shadow` #473026, `wood.deep` #241816
- `water.shimmer` #a8c7cc, `water.shallow` #5a8494, `water.mid` #3e6175, `water.deep` #284154
- `stone.highlight` #9ca3ab, `stone.mid` #737b85, `stone.shadow` #4e5561, `stone.deep` #2b303a
- `pubWood.highlight` #9c6f49, `pubWood.mid` #7a5236, `pubWood.shadow` #573826, `pubWood.deep` #2e1c16
- `brick.highlight` #b36350, `brick.mid` #8f493b, `brick.shadow` #5e2d28, `brick.deep` #2e1818
- `light.core` #fff3a8, `light.inner` #ffc45c, `light.outer` #f07c3e, `light.ember` #c44536, `light.raindrop` #b8d4e3, `light.bloom` #ff9d42
- `outline.character` #14161a, `outline.characterAlt` #1e1824
- `hair.highlight` #2e323d, `hair.base` #1d1f26, `hair.shadow` #14161a
- `shirt.highlight` #2a2d38, `shirt.base` #1a1c23, `shirt.shadow` #14161a
- `pants.highlight` #7b8391, `pants.base` #525864, `pants.shoes` #3b404a
- `skin.highlight` #f2c9a0, `skin.base` #d9a37c, `skin.shadow` #a8705c
- `swatch.rust` #b85344, `swatch.mustard` #d49a4a, `swatch.sage` #6b8e78, `swatch.berry` #7d4e6d, `swatch.cream` #e3dac9

## Art rules

See `docs/art-style.md`. 3/4 top-down view, light from the top left, 3 to 4 flat tones per material, no random noise, no transparency.

- Outline standing things with a 1px dark edge. Ground tiles have none.
- Do not paint a ground shadow into the picture.
- Ground tiles fill every pixel and must tile seamlessly.
- Animate by moving whole pixels. Keep bases still and make the last frame lead into the first.

## For the person

In **Assets**, pick the asset (or **+ New Asset**), click **Edit JSON**, paste, **Apply**, check the preview (a **Picture** list shows each set), then **Save**. Reload the game. A new asset is saved to `public/assets/defs/<category>/<id>/asset.json`. Asset files are tracked by git, so commit before replacing existing art.
