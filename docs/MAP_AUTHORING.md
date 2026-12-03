# Map authoring guide for AI agents

You are making a map for **lofi-forest**, a cozy top-down hangout and Pomodoro game. Deliver **one `.tmj` file** (Tiled map format, plain JSON). Do not create images or audio: all art and sound is drawn or synthesized by code.

## Before you start

Ask the person which map you are making and what it should contain. The game has two map slots:

- `starter`: the outdoor world (normally 128×64 tiles).
- `cabin`: the player's cabin (keep it 16×12 tiles).

A file can have any name. The person chooses which file fills each slot under **Loaded in game** in the Studio's Maps tab.

## File shape

```json
{
  "width": 128, "height": 64, "tilewidth": 32, "tileheight": 32,
  "orientation": "orthogonal", "renderorder": "right-down", "infinite": false,
  "type": "map", "version": "1.10", "tilesets": [],
  "layers": [
    { "id": 1, "name": "ground",    "type": "tilelayer", "width": 128, "height": 64, "data": [] },
    { "id": 2, "name": "decor",     "type": "tilelayer", "width": 128, "height": 64, "data": [] },
    { "id": 3, "name": "entities",  "type": "tilelayer", "width": 128, "height": 64, "data": [] },
    { "id": 4, "name": "canopy",    "type": "tilelayer", "width": 128, "height": 64, "data": [] },
    { "id": 5, "name": "collision", "type": "tilelayer", "width": 128, "height": 64, "data": [], "visible": false },
    { "id": 6, "name": "objects",   "type": "objectgroup", "objects": [] }
  ]
}
```

- Layer names must match exactly.
- Every `data` array has exactly `width * height` integers, row by row. Tile `(x, y)` is at index `y * width + x`. `0` is empty. (`[]` above is only a placeholder.)
- Arrays this long are easy to get wrong by hand. **Write a script that builds them** and outputs the JSON.

## Tile ids (GIDs)

The numbers in tile layers are asset ids (GIDs). The available assets are **not listed here**: the person gives you a current list, from **Asset list** in the Studio's Maps tab. If you do not have it, ask for it. Use no numbers that are not on it. `0` is empty.

## Collision

`collision` is separate from the pictures: `1` blocks the player, `0` is walkable. Nothing is blocked automatically.

- Block: water, walls, tree trunks, campfires, the map's outer edge.
- Leave open: paths, floors, pier planks, door tiles, **seat tiles**.
- A tree is a trunk (`entities`) at `(x, y)` plus a canopy (`canopy`) at `(x, y - 1)`.

## Objects

Positions are in **pixels** (tile × 32), top-left corner. Each object needs a unique `id`, a `name`, `type`, `x`, `y`, `width`, `height`. Properties use the form `{"name": "...", "type": "string" | "float", "value": ...}`.

| type | Properties | Notes |
|---|---|---|
| `spawn` | none | Exactly one, on a walkable tile. |
| `seat` | `seatKind`: `log`, `stool` or `bench` | Put it on the same tile as the seat picture. |
| `landmark` | `id`, `label`, `radius` (float, px) | Fast-travel point. Must be reachable on foot or through doors. |
| `biome_trigger` | `biome`: `forest`, `lake` or `pub` | A rectangle. Sets ambience for that area. |
| `camera_focus` | `biome` | At least one per biome used. |
| `door` | `doorId`, `targetDoorId`, optional `targetMap` | Entering moves the player to the target door. |
| `campfire` | optional `radius`, `volume` (0-1) | Gives the sound and glow. Put it on the same tile as the campfire picture. |
| `emitter` | `kind`: `loop`, `crackle`, `walla`, `chatter`, `rustle`; optional `radius`, `volume` | Extra sound area. `loop` is silent without an audio file. |

Trees make their own rustling sound. Do not add emitters for them.

Example:

```json
{ "id": 20, "name": "landmark_forest_clearing", "type": "landmark",
  "x": 1920, "y": 1024, "width": 32, "height": 32,
  "properties": [
    { "name": "id", "type": "string", "value": "forest_clearing" },
    { "name": "label", "type": "string", "value": "Forest Clearing" },
    { "name": "radius", "type": "float", "value": 128 }
  ] }
```

## Links the game depends on

- `starter` should keep the landmark ids `forest_clearing`, `lakeside_dock` and `cozy_pub` (saved player progress refers to them).
- Doors work in pairs. Inside one map, two doors name each other in `targetDoorId`.
- `starter` needs a door with `doorId` `cabin_entrance` and `targetMap` `cabin`; its `targetDoorId` is `cabin_exit`.
- `cabin` needs a door with `doorId` `cabin_exit`, `targetMap` `starter`, `targetDoorId` `cabin_entrance`.
- In `cabin`, leave the 12×8 area starting at tile `(2, 2)` clear: players decorate it.

Open the existing `apps/web/public/assets/maps/starter.tmj` or `cabin.tmj` for a working example.

## Check before delivering

1. Valid JSON, no comments.
2. All five tile layers have `width * height` values.
3. One `spawn`; unique object ids.
4. A path of walkable tiles (and doors) from spawn reaches every landmark, seat and door.

## Art direction

3/4 top-down view, cozy and calm. Mix the two grass variants, group trees into groves, use paths to connect places, and leave open space to walk. See `docs/art-style.md`.

## Importing (for the person)

In the Studio, open **Maps**, open a similar map, click **Edit TMJ**, paste the file, click **Apply**, check the preview, enter a new **Map ID**, then **Save .tmj**. Pick that file under **Loaded in game** and reload the game. Apply changes only the editor; Save writes the file.
