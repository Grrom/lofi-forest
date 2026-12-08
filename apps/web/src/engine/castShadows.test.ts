import { resolve } from 'node:path';
import { readCatalogInputFiles } from '../../scripts/gen-catalog';
import { Sprite, Texture } from 'pixi.js';
import { buildCatalog } from './assets/catalogBuilder';
import { casterForSprite } from './tiled';
import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from './dayNight';
import {
  computeSilhouetteTransform,
  projectDominantSilhouettes,
  projectPointLightSilhouettes,
  projectSunSilhouettes,
  type SilhouetteCaster,
} from './castShadows';

const chairNorth: SilhouetteCaster<string> = {
  source: 'bench_north',
  footX: 200,
  footY: 160,
  anchorX: 0.5,
  anchorY: 0.9,
  kind: 'prop',
};
const chairEast: SilhouetteCaster<string> = {
  source: 'bench_east',
  footX: 245,
  footY: 200,
  anchorX: 0.5,
  anchorY: 0.9,
  kind: 'prop',
};
const tree: SilhouetteCaster<string> = {
  source: 'tree_oak',
  footX: 300,
  footY: 200,
  anchorX: 0.5,
  anchorY: 0.92,
  kind: 'tree',
};

/** Helper: where a point `v` pixels above the feet lands under a PixiJS (scaleY, skewX) transform. */
function projectHead(tf: { scaleY: number; skewX: number }, v = 100) {
  const c = Math.sin(tf.skewX) * tf.scaleY;
  const d = Math.cos(tf.skewX) * tf.scaleY;
  return { x: c * -v, y: d * -v };
}

describe('castShadows (sprite silhouette projection)', () => {
  it('maps sprite top pixels accurately in all 4 directions via skewX & scaleY', () => {
    const downRight = projectHead(computeSilhouetteTransform(0.8, 0.4));
    expect(downRight.x).toBeCloseTo(80);
    expect(downRight.y).toBeCloseTo(40);

    const downLeft = projectHead(computeSilhouetteTransform(-0.75, 0.35));
    expect(downLeft.x).toBeCloseTo(-75);
    expect(downLeft.y).toBeCloseTo(35);

    const north = projectHead(computeSilhouetteTransform(0, -0.6));
    expect(north.x).toBeCloseTo(0);
    expect(north.y).toBeCloseTo(-60);

    // Purely horizontal cast keeps a slight vertical thickness so silhouette never collapses to 0px
    const east = projectHead(computeSilhouetteTransform(0.7, 0));
    expect(east.x).toBeCloseTo(70);
    expect(Math.abs(east.y)).toBeCloseTo(14, 5);
  });

  it('projects sun silhouettes rightward at Dawn, shorter at Day, leftward at Golden, and none at Night', () => {
    const dawn = projectSunSilhouettes([tree], evaluateDayNight('dawn').sun, 0, false)[0]!;
    const day = projectSunSilhouettes([tree], evaluateDayNight('day').sun, 0, false)[0]!;
    const golden = projectSunSilhouettes([tree], evaluateDayNight('golden').sun, 0, false)[0]!;
    const night = projectSunSilhouettes([tree], evaluateDayNight('night').sun, 0, false);

    const dawnHead = projectHead(dawn);
    const dayHead = projectHead(day);
    const goldenHead = projectHead(golden);

    expect(dawnHead.x).toBeGreaterThan(20);
    expect(goldenHead.x).toBeLessThan(-20);
    expect(Math.hypot(goldenHead.x, goldenHead.y)).toBeGreaterThan(Math.hypot(dayHead.x, dayHead.y));
    expect(night).toEqual([]);
  });

  it('projects 360-degree chair silhouettes outward from the campfire', () => {
    const campfire = { x: 200, y: 200, radius: 105, strength: 1.2 };
    const shadows = projectPointLightSilhouettes([chairNorth, chairEast], [campfire], 1.0);

    expect(shadows).toHaveLength(2);
    const northHead = projectHead(shadows[0]!);
    const eastHead = projectHead(shadows[1]!);

    // North chair's silhouette stretches northward (negative y)
    expect(northHead.y).toBeLessThan(-30);
    expect(Math.abs(northHead.x)).toBeLessThan(1);

    // East chair's silhouette stretches eastward (positive x)
    expect(eastHead.x).toBeGreaterThan(30);

    // Stronger at night than in bright day
    const dayShadows = projectPointLightSilhouettes([chairNorth], [campfire], 0.0);
    expect(shadows[0]!.alpha).toBeGreaterThan(dayShadows[0]!.alpha);
  });

  it('emits only the closest light shadow when two lights overlap, softened by competing light fill', () => {
    const nightSun = evaluateDayNight('night').sun;
    const caster: SilhouetteCaster<string> = {
      source: 'player',
      footX: 200,
      footY: 200,
      anchorX: 0.5,
      anchorY: 0.9,
      kind: 'character',
    };
    const closeLeftLight = { x: 170, y: 200, radius: 110, strength: 1.0 }; // 30 px left -> casts shadow RIGHT
    const farRightLight = { x: 270, y: 200, radius: 110, strength: 1.0 };  // 70 px right -> would cast LEFT

    const solo = projectDominantSilhouettes([caster], {
      sun: nightSun,
      weatherDarkness: 0,
      isInterior: false,
      lights: [closeLeftLight],
      nightFactor: 1,
    });
    const dual = projectDominantSilhouettes([caster], {
      sun: nightSun,
      weatherDarkness: 0,
      isInterior: false,
      lights: [closeLeftLight, farRightLight],
      nightFactor: 1,
    });

    // Only ONE shadow (no double crossed shadows)
    expect(dual).toHaveLength(1);
    // Casts rightward away from the closest light on the left
    expect(projectHead(dual[0]!).x).toBeGreaterThan(20);
    // Competing light on the opposite side disperses/softens the shadow slightly
    expect(dual[0]!.alpha).toBeLessThan(solo[0]!.alpha);

    // During Golden Hour: close fire wins near the flame, sun wins far from the flame (never both!)
    const goldenSun = evaluateDayNight('golden').sun;
    const farCaster: SilhouetteCaster<string> = { ...caster, source: 'far_tree', footX: 600, footY: 200 };
    const goldenDual = projectDominantSilhouettes([caster, farCaster], {
      sun: goldenSun,
      weatherDarkness: 0,
      isInterior: false,
      lights: [{ x: 175, y: 200, radius: 110, strength: 1.4 }],
      nightFactor: 0.25,
    });
    expect(goldenDual).toHaveLength(2);
    expect(projectHead(goldenDual[0]!).x).toBeGreaterThan(0); // close to left fire -> casts right
    expect(projectHead(goldenDual[1]!).x).toBeLessThan(0);    // far from fire -> golden sun casts left

    // Even during bright Day, standing right in front of a campfire (32 px south) lets the campfire win
    const daySun = evaluateDayNight('day').sun;
    const inFrontOfFire: SilhouetteCaster<string> = { ...caster, footX: 200, footY: 232 };
    const dayNearFire = projectDominantSilhouettes([inFrontOfFire], {
      sun: daySun,
      weatherDarkness: 0,
      isInterior: false,
      lights: [{ x: 200, y: 200, radius: 105, strength: 0.85 }],
      nightFactor: 0,
    });
    expect(dayNearFire).toHaveLength(1);
    expect(Math.abs(projectHead(dayNearFire[0]!).x)).toBeLessThan(1); // cast straight south away from fire, not angled by sun
    expect(projectHead(dayNearFire[0]!).y).toBeGreaterThan(20);

    // With campfire shadowWeight (2.2), seats around the fire stay firmly campfire-dominated while flickering lively
    const seatAroundFire: SilhouetteCaster<string> = { ...chairNorth, footX: 200, footY: 136 }; // 64 px north of fire
    const lowFlicker = projectDominantSilhouettes([seatAroundFire], {
      sun: daySun,
      weatherDarkness: 0,
      isInterior: false,
      lights: [{ x: 200, y: 200, radius: 105, strength: 0.9, shadowWeight: 2.2, flickerScale: 0.9 }],
      nightFactor: 0,
    });
    const highFlicker = projectDominantSilhouettes([seatAroundFire], {
      sun: daySun,
      weatherDarkness: 0,
      isInterior: false,
      lights: [{ x: 200, y: 200, radius: 105, strength: 0.9, shadowWeight: 2.2, flickerScale: 1.12 }],
      nightFactor: 0,
    });
    expect(lowFlicker).toHaveLength(1);
    expect(highFlicker).toHaveLength(1);
    expect(projectHead(lowFlicker[0]!).y).toBeLessThan(0); // stays cast northward by campfire
    expect(projectHead(highFlicker[0]!).y).toBeLessThan(projectHead(lowFlicker[0]!).y); // dances longer on brighter flame!
  });
});

describe('which assets cast shadows', () => {
  it('every asset explicitly declares castsShadow, true for standing objects and false for flat/fire tiles', () => {
    const assets = buildCatalog(readCatalogInputFiles(resolve(__dirname, '../../public/assets'))).assets;
    expect(assets.every((a) => typeof a.castsShadow === 'boolean')).toBe(true);
    const byId = new Map(assets.map((a) => [a.id, a.castsShadow]));
    expect(byId.get('tree_canopy')).toBe(true);
    expect(byId.get('tree_trunk')).toBe(true);
    expect(byId.get('cottage')).toBe(true);
    expect(byId.get('bench')).toBe(true);
    expect(byId.get('log_seat')).toBe(true);
    expect(byId.get('stool')).toBe(true);
    expect(byId.get('campfire')).toBe(false);
    expect(byId.get('grass_0')).toBe(false);
    expect(byId.get('tall_grass')).toBe(false);
  });
});

describe('seat silhouette leg anchoring', () => {
  it('anchors bench, log_seat, and stool shadows at leg bottom instead of mid-cushion baseY', () => {
    const assets = buildCatalog(readCatalogInputFiles(resolve(__dirname, '../../public/assets'))).assets;
    for (const id of ['bench', 'log_seat', 'stool']) {
      const def = assets.find((a) => a.id === id)!;
      const sp = new Sprite(Texture.WHITE);
      sp.x = 100;
      sp.y = 200;
      sp.width = 32;
      sp.height = 32;
      (sp as any).footY = 200 + def.baseY; // 222 (seat cushion)
      const caster = casterForSprite(sp, def)!;
      expect(caster).not.toBeNull();
      expect(caster.footY).toBe(229); // bottom of legs, not cushion
      expect(caster.anchorY).toBeCloseTo(29 / 32);
    }
  });
});
