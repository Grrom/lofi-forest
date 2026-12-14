# Director mode

Stages scenes in the real game and records them as videos for social media. Dev server only: it is not part of the
production build. It runs offline (no player, no network) and never changes your saved game settings.

```bash
pnpm --filter web director      # opens /director.html
```

## Making a video

1. **Scene** tab: pick the shape (9:16, 4:5, 1:1, 16:9), length, time of day and weather.
2. **Map** tab: use the forest or cabin map, paint over a copy of one, or start blank. The game's files are never
   changed; an edited map is stored inside the scene.
3. **Cast** tab: add actors, pick shirts and hats. Move the playhead, then walk, run, sit, act or emote.
4. **Camera** tab: drag and scroll to frame the picture, then add a key. Keys can follow an actor.
5. **● Record** plays the scene once and downloads it (MP4 where the browser supports it, otherwise WebM).

Recording is real time: keep the tab visible, or the take is cancelled. Critters and particles are not identical
from take to take. The game ships no music; a track loaded in the Scene tab is mixed in but not saved in the scene
file. Sound follows your game's volume settings.

## Scene files and scripting

**Save** writes a `.director.json` (see `src/director/scene.ts`); **Open** loads one. The last scene is kept in
localStorage. `window.director` is the same controller the UI uses:

```js
await director.load({ version: 1, name: 'teaser', aspect: '9:16', durationMs: 8000 });
const id = director.addActor({ x: 400, y: 400 });
director.walk(id, { x: 560, y: 400 }, 'walk', 500);
director.emote(id, 'wave', 2500);
director.addEvent({ type: 'caption', text: 'Your cozy focus spot', durationMs: 3000, position: 'bottom' }, 3000);
director.seek(0);
director.keyCamera('smooth', id);
await director.record();
```

## What it does not control

The pomodoro timer, the HUD and menus, achievements, and multiplayer are not part of a director scene.
