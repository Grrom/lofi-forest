# Animation authoring guide for AI agents

You are making a character animation for **lofi-forest**. Deliver **pose JSON** that the person pastes into the Studio's pose editor. Do not write code and do not create images.

## What you need from the person

1. The **action** and **facing** being animated.
2. **The current JSON for them**: Studio, **Characters** tab, pick the action and facing, **Copy All Frames JSON**. Always start from it; ask for it if you do not have it.
3. What should change and how it should feel.

## Format

A bare JSON **array of poses, one per frame**, for **one action seen from one facing**:

```json
[
  { "yaw": -1.47, "lean": 2.8, "fx": -2.37, "fy": -12.11, "elbows": [[-1.22, 0.35, -0.35], [-1.3, -0.55, -1.15]] },
  { "yaw": -1.47, "lean": 2.8, "fx": -2.95, "fy": -11.75, "elbows": [[-1.2, 0.5, -0.25], [-1.32, -0.65, -1.25]] }
]
```

(Shortened: a real answer keeps every field and every frame.)

- No wrapper object, no action name, no timing, no comments.
- The array length must equal the action's frame count, which you cannot change:

| Action | Frames | ms per frame |
|---|---|---|
| `idle` | 4 | 400 |
| `walk` | 8 | 90 |
| `run` | 8 | 80 |
| `jump` | 6 | 87 |
| `runjump` | 18 (three jumps of 6) | 87 |
| `vibe` | 8 | 110 |
| `sit` | 4 | 500 |
| `sleep` | 4 | 600 |
| `celebrate` | 4 | 150 |

- To change a single frame, deliver one pose object instead (the person selects that frame first).
- Each facing is separate. The rig has five views: `down`, `down-right`, `right`, `up-right`, `up`. Left facings mirror the right ones. Deliver one array per view, each clearly labelled outside the JSON.

## Pose fields

No other fields are accepted. Units are small rig units; the figure is about 35 tall. The origin is on the ground between the feet. **Negative y is up** for hands, feet and head nod. `x` is forward before the figure is turned. "Near" is the character's right side, "far" the left.

| Field | Meaning |
|---|---|
| `fx`, `fy`, `fz` | Near hand target (x, y, depth) |
| `bx`, `by`, `bz` | Far hand target |
| `ffx`, `ffy`, `fzz` | Near ankle target |
| `fbx`, `fby`, `bzz` | Far ankle target |
| `elbows`, `knees` | `[[x, y, z], [x, y, z]]`: direction the joint points (near, far) |
| `lean`, `leanDir` | Body lean and its direction (radians) |
| `crouch` | Pelvis drop |
| `yaw`, `turn`, `shoulderRoll`, `twist` | Rotations (radians; `twist` -1 to 1) |
| `clavicle` | Shoulder glide toward the hand, 0 to 1 |
| `footYaw`, `footSplay` | Foot direction and spread (radians) |
| `footPitch` | `[near, far]` toe-down angle (radians) |
| `hx`, `hy` | Head roll and nod |
| `eyesClosed`, `depthDim` | true or false |

**Height and naming, read this:**

- `y = 0` is the ground, and **more negative is higher** (`-14` is higher than `-12`).
- `fx`/`fy`/`fz` are the near **hand**. `ffx`/`ffy`/`fzz` are the near **ankle**. Do not confuse them. In the same way, `bx`/`by`/`bz` are the far hand and `fbx`/`fby`/`bzz` the far ankle.
- A standing, planted ankle is at about `y = -4`, not `0`. In the built-in actions ankles range from about `-2` to `-10`.
- Hand height depends on the action: about `-5` when idle or sitting, `-11` to `-14` when walking or running, up to about `-21` when jumping. Judge from the JSON you were given.

## Making it look right

- Change the copied values in small steps. Keep `yaw`, `leanDir` and `footYaw` unless the facing itself should change.
- Hands reach at most about 8.5 from the shoulder; beyond that the elbow locks straight.
- Keep planted feet still and on the ground. The last frame must lead back into the first.
- Hold poses on steps: a few clear poses beat many small ones.
- `docs/CHARACTER_ANIMATION_GUIDE.md` explains the rig in depth.

## For the person

Pick the action and facing, make sure no single frame is selected, click **Edit JSON** and paste. The preview updates at once; a red message means the JSON was rejected. **Reset All Poses** undoes it.

**Pasting does not save or change the game.** Keep the JSON; to ship it, a coding agent has to add it to `apps/web/src/engine/character/poses.ts`.
