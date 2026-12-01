# Art sources

Pixelbolt JSON recipes live here. Follow [`docs/art-style.md`](../docs/art-style.md).

There are no recipes yet: the game currently paints its art in code (see [`docs/GENERATED_ART.md`](../docs/GENERATED_ART.md)).

Use the shared palette in every recipe (path relative to the recipe file):

```json
"palette": { "$ref": "palette.json" }
```

| Keys (dark → light) | Material |
| --- | --- |
| `a b c d` | Grass |
| `e f g h` | Dirt path |
| `i j k l` | Foliage and trees |
| `m n o p` | Bark and outdoor wood |
| `q r s t` | Water (`t` is the shimmer) |
| `u v w x` | Stone |
| `A B C D` | Pub wood |
| `E F G H` | Hearth brick |
| `I J K L` | Ember and flame, up to the firefly core |
| `M N O` | Default hair |
| `P Q R` | Default shirt |
| `S T U` | Default pants (`S` is the shoes) |
| `V W X` | Skin |
| `0` / `1` | Character outline / alternate |
| `2` / `3` | Raindrop / light bloom (atmosphere layer only) |
| `4 5 6 7 8` | Hat and scarf swatches: rust, mustard, sage, berry, cream |
