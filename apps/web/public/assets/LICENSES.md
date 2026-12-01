# Asset Licenses and Provenance

## No-AI Policy
No AI-generated art, music, sound effects, or speech files from image or audio models may ever be committed to this repository. All assets must be created by human artists or generated procedurally from code. Pixel art rendered by Pixelbolt from JSON recipes is allowed, including recipes designed by an AI agent (this counts as designed, not AI-generated); commit the source recipe with the asset and name its designer as the author in the table below. Every purchased or open-source asset must be documented in the table below with its origin, human author, and license.

## License Registry Template

| Asset | File | Author | Source URL | License | Purchase Date |
| --- | --- | --- | --- | --- | --- |
| *example_asset* | */assets/example.png* | *Example Artist* | *https://example.com* | *CC-BY-4.0* | *YYYY-MM-DD* |

## Character rig (code)

`src/engine/character/rig.ts` adapts the skeleton rig from pixelfx (`src/core/rig.js`,
https://github.com/patch-gg/pixelfx), MIT License, Copyright (c) 2026 Patch and Copyright (c) 2026 Hugo Duprez.
The character frames it draws are generated at runtime; no image files are committed.
