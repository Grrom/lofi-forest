# Repository Guidelines & Architecture

## Repository Layout
This repository is a pnpm monorepo organized into apps and shared packages:
- `packages/shared` (`@lofi/shared`): Pure shared domain types, constants, protocol messages, and validators. No runtime UI or networking dependencies.
- `apps/web`: Vite + React + TypeScript + PixiJS v8 web client. Includes Trystero WebRTC peer-to-peer transport, Web Audio sound system, and Cloudflare static deployment configuration.
- `apps/public-server`: Node 22 + `ws` server providing the `/health` endpoint and persistent WebSocket lobby server.
- `art`: Pixelbolt source recipes and the shared palette preset (`art/palette.json`).

## Common Commands
From repository root:
- `pnpm install`: Install dependencies across all packages.
- `pnpm typecheck`: Run TypeScript typechecks across all workspaces.
- `pnpm test`: Run Vitest unit tests across all workspaces.
- `pnpm build`: Build all packages and applications.

Workspace-specific commands:
- `pnpm --filter web dev`: Start Vite development server for the web app.
- `pnpm --filter public-server dev`: Start public server in development mode with `tsx`.

## Core Rules for Contributors & Agents

1. **Wall-clock `Date.now()` timing only**:
   Always compute time and durations using wall-clock `Date.now()`. Do not rely on frame counts or accumulator math that drifts when framerate drops or tabs are backgrounded.

2. **Network and timer work on `setInterval`, never the Pixi ticker**:
   `requestAnimationFrame` (and therefore the Pixi ticker) pauses when browser tabs are hidden or inactive. Heartbeats, network packet flushes, and time checks must run on `setInterval` or `setTimeout` to ensure tab resilience.

3. **Game logic in pure modules without Pixi imports**:
   Keep simulation logic, collision detection, pathfinding, Pomodoro state machines, interpolation, biome mixing, rate limiting, and protocol validators in pure modules free of Pixi imports so that they are fully unit-testable in Node/Vitest environments.

4. **Asset paths only via `catalog.json` and `manifest.json`**:
   Per-asset visual and content definitions must be resolved through `public/assets/catalog.json` (with `public/assets/manifest.json` retained for legacy audio/bgm and fallback sprites). Never hardcode asset paths in source code. Fall back gracefully to procedural pixels or silence if an asset is missing.

5. **No AI-generated art or music**:
   Only human-created or procedural placeholder pixel art and audio are allowed in this repository. No AI-generated art, music, or speech files may ever be committed.
   Art drawn by code is procedural and allowed: see `docs/GENERATED_ART.md` for how it's made (and how to preview and test it). Never commit image or audio files produced by an image/audio model.

6. **Speech bubbles only, no chat history**:
   Players can type a short line (`MAX_CHAT_LEN`) that shows only as a text bubble over their character, for everyone nearby, for `CHAT_BUBBLE_MS`. There is no chat log, list, scrollback or storage of messages anywhere: not in the client, not on the server. Messages are cleaned with `sanitizeChat` on every hop (server, P2P, client) and rate limited (`CHAT_COOLDOWN_MS`). Do not add a message history UI or persist messages.

7. **Every behavior change needs a Vitest test**:
   Any new behavior, bug fix, or logic change must be accompanied by a Vitest unit or component test covering the acceptance criteria.

## Git Workflow

- **Work only on `main`.** Do not create feature branches, topic branches or worktree branches.
- **Commit directly to `main` and push to `origin main`.** No pull requests. If you find yourself on another branch, merge it into `main` and continue there.
- Run `pnpm typecheck` and `pnpm test` before pushing. Never force-push.

## Art Style

Read [`docs/art-style.md`](docs/art-style.md) before creating or changing any sprite, tile, animation, particle, lighting effect or renderer setting. It is the full specification; these rules apply to all such work:

- **One pixel density:** `32×32` tiles, `32×48` characters, `640×360` virtual viewport, a whole number of device pixels per art pixel. How the art is drawn: `docs/GENERATED_ART.md`.
- **View and depth:** 3/4 oblique (~50°), Y-sorted by ground contact point, with a contact shadow under every character, tree and prop.
- **Sprites:** fully opaque pixels, 3-4 tone cel-shaded ramps, top-left light, 1px hue-shifted outlines. No gradients, blur, translucency or random noise; glows, tints and vignettes go on the atmosphere overlay layer.
- **Colors:** take them from `ART_PALETTE` / `ATMOSPHERE_COLORS` in `@lofi/shared`, or `art/palette.json` in Pixelbolt recipes. Don't invent new hex values; if one is needed, add it to both files and the guide.
- **Motion:** sprite poses at 6-12 FPS; movement and camera at 60 FPS. For character rigging, pose math, locomotion, and pixel-art debugging, read [`docs/CHARACTER_ANIMATION_GUIDE.md`](docs/CHARACTER_ANIMATION_GUIDE.md).

