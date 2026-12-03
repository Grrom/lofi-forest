# Prompt: redraw the existing assets

---

You are redrawing the existing assets of lofi-forest, a cozy top-down game. I am attaching:

1. `ASSET_AUTHORING.md`: the format and art rules. Follow it exactly.
2. The current asset list.

The assets are already stored as `pixels` JSON. Your job is to improve their art, starting from what exists. Do not start from a blank picture.

**Go one asset at a time, in this order, and wait for my approval after each:**

1. `log_seat`, `stool`, `bench`
2. `wall`, `door`
3. `campfire`, `flower`
4. `rug`, `pier_planks`, `wooden_floor`
5. `grass_0`, `grass_1`, `dirt_path`
6. `water_0` (`water_1` has no pictures of its own: skip it)
7. `tree_trunk`, `tree_canopy`

For each asset, first ask me for its JSON. For large ones (water, tree canopy, dirt path), ask for a few sets at a time. Before drawing, tell me in a few lines what you plan to change.

**Rules**

- Keep `id`, `gid`, `category`, `size`, `baseY`, `collision`, `behavior` and every other non-art field unchanged.
- Keep every set name and each picture's width and height. Add or remove none.
- Use only palette names in `colors`.
- Keep a consistent look across assets: light from the top left, 3 to 4 flat tones per material, 1px dark outline on standing things, no outline on ground tiles.
- Ground and water tiles must tile seamlessly, including between variants.
- Edge sets (`rug`, `pier`, `dirtFringe`, `shore`) must stay consistent with their edge numbers.
- Animation frames must loop, with bases and stems held still.

**Output:** the complete `asset.json` in one code block, valid JSON with no comments. If you were given only some sets, return only those entries. Check that all rows in a picture are the same length and every character is in `colors`.
