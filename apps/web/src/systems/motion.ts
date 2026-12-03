// Frame-rate independent easing and springs for movement, camera and body motion. Pure: no Pixi.

/**
 * Ease a velocity towards a target (exponential, `rate` per second). Returns the new velocity and the distance covered
 * during the step, integrated exactly, so the result doesn't depend on the frame rate.
 */
export function approach(velocity: number, target: number, rate: number, dt: number) {
  const k = Math.exp(-rate * dt);
  return {
    velocity: target + (velocity - target) * k,
    moved: target * dt + ((velocity - target) * (1 - k)) / rate,
  };
}

export interface Spring {
  value: number;
  velocity: number;
}

/** A critically damped spring: reaches the target as fast as it can without overshooting. */
export function dampedSpring(spring: Spring, target: number, omega: number, dt: number): void {
  const k = Math.exp(-omega * dt);
  const x = spring.value - target;
  const temp = (spring.velocity + omega * x) * dt;
  spring.velocity = (spring.velocity - omega * temp) * k;
  spring.value = target + (x + temp) * k;
}

/** A bouncy spring, stepped finely enough to stay stable on a slow frame. */
export function bouncySpring(spring: Spring, target: number, stiffness: number, damping: number, dt: number): void {
  const steps = Math.max(1, Math.ceil(dt * 120));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    spring.velocity += (-stiffness * (spring.value - target) - damping * spring.velocity) * h;
    spring.value += spring.velocity * h;
  }
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
