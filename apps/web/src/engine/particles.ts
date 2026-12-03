import { Container, Graphics } from 'pixi.js';
import { ART_PALETTE } from '@lofi/shared';

export interface BurstParticle {
  vx: number;
  vy: number;
  color: string;
  /** Square pixel core: 1×1 or 2×2. */
  size: number;
  lifeMs: number;
  createdAt: number;
}

export class ParticleBurst {
  public container: Container;
  private graphics: Graphics;
  private particles: BurstParticle[] = [];
  private createdAt: number;
  private maxLifeMs = 600;
  private isDestroyed = false;

  constructor(parent: Container, originX: number, originY: number, count = 20) {
    this.createdAt = Date.now();
    this.container = new Container();
    this.container.label = 'teleportBurst';
    this.container.position.set(originX, originY);

    this.graphics = new Graphics();
    // light adds to what's behind it
    this.graphics.blendMode = 'add';
    this.container.addChild(this.graphics);
    parent.addChild(this.container);

    const colors = [
      ART_PALETTE.light.core,
      ART_PALETTE.light.inner,
      ART_PALETTE.foliage.highlight,
      ART_PALETTE.foliage.mid,
      ART_PALETTE.grass.highlight,
    ];

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 80 + Math.random() * 120;
      const lifeMs = 350 + Math.random() * 250;

      this.particles.push({
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: colors[i % colors.length],
        size: i % 2 === 0 ? 2 : 1,
        lifeMs,
        createdAt: Date.now(),
      });
    }
  }

  public update(nowMs = Date.now()): boolean {
    if (this.isDestroyed) return false;

    const elapsed = nowMs - this.createdAt;
    if (elapsed >= this.maxLifeMs) {
      this.destroy();
      return false;
    }

    this.graphics.clear();
    let hasAlive = false;

    for (const p of this.particles) {
      const pElapsed = nowMs - p.createdAt;
      if (pElapsed >= p.lifeMs) continue;
      hasAlive = true;

      const progress = pElapsed / p.lifeMs;
      const alpha = Math.max(0, 1 - progress);
      const dt = pElapsed / 1000;
      const curX = p.vx * dt;
      const curY = p.vy * dt - 24 * dt; // Subtle float upward

      // a faint halo round a crisp core
      this.graphics.rect(curX - p.size, curY - p.size, p.size * 3, p.size * 3).fill({ color: p.color, alpha: alpha * 0.22 });
      this.graphics.rect(curX, curY, p.size, p.size).fill({ color: p.color, alpha });
    }

    if (!hasAlive) {
      this.destroy();
      return false;
    }
    return true;
  }

  public destroy(): void {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    if (this.container.parent) {
      this.container.parent.removeChild(this.container);
    }
    this.container.destroy({ children: true });
  }
}

const activeBursts = new Set<ParticleBurst>();

export function spawnParticleBurst(
  x: number,
  y: number,
  parentLayer: Container
): ParticleBurst {
  const burst = new ParticleBurst(parentLayer, x, y);
  activeBursts.add(burst);
  return burst;
}

export function updateActiveBursts(nowMs = Date.now()): void {
  for (const burst of Array.from(activeBursts)) {
    const alive = burst.update(nowMs);
    if (!alive) {
      activeBursts.delete(burst);
    }
  }
}

export function clearActiveBursts(): void {
  for (const burst of Array.from(activeBursts)) {
    burst.destroy();
  }
  activeBursts.clear();
}
