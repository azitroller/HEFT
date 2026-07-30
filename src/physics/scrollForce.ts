import Matter from "matter-js";
import type Lenis from "lenis";
import type { MassClass } from "./massClasses";
import type { HeftWorld } from "./world";
import type { HeftBodyPlugin } from "./createBody";

/**
 * Charter: scroll maps to a force impulse on non-DEAD bodies, scaled by scroll
 * velocity. Slow scroll: nothing stirs. Fast scroll: LIGHT tumbles (~5x what
 * HEAVY feels), STANDARD shifts, HEAVY barely rocks. Everything resettles and
 * re-sleeps within ~2s of the scroll stopping.
 */
export interface ScrollForceConfig {
  /** |scroll velocity| (px/frame, Lenis units) below which nothing stirs. */
  deadzone: number;
  /** Velocity-excess → velocity-kick multiplier per class. LIGHT ≈ 5× HEAVY. */
  impulseScale: Record<Exclude<MassClass, "DEAD">, number>;
  /** Hard ceiling on any single kick (px/step). */
  maxKick: number;
  /** Minimum ms between impulse rounds — scroll events arrive every frame,
   * and unthrottled kicks accumulate until tags fly across the screen and
   * take many seconds to resettle. */
  throttleMs: number;
  /** Gate by current scroll position — lets the hero stop paying for physics
   * once it is far offscreen. */
  isActive?: (scrollY: number) => boolean;
}

export const DEFAULT_SCROLL_FORCE: ScrollForceConfig = {
  deadzone: 18,
  impulseScale: {
    HEAVY: 0.012,
    STANDARD: 0.03,
    LIGHT: 0.06,
  },
  maxKick: 6,
  throttleMs: 120,
};

export function attachScrollForce(
  world: HeftWorld,
  lenis: Lenis,
  config: ScrollForceConfig = DEFAULT_SCROLL_FORCE,
): () => void {
  let lastKickAt = -Infinity;

  const onScroll = (instance: Lenis) => {
    const velocity = instance.velocity;
    const speed = Math.abs(velocity);
    if (speed < config.deadzone) return;
    if (config.isActive && !config.isActive(instance.scroll)) return;
    const now = performance.now();
    if (now - lastKickAt < config.throttleMs) return;
    lastKickAt = now;

    const excess = speed - config.deadzone;
    const dir = -Math.sign(velocity); // scroll down → content jolts upward

    for (const body of Matter.Composite.allBodies(world.engine.world)) {
      const plugin = body.plugin as Partial<HeftBodyPlugin>;
      const cls = plugin.massClass;
      if (!cls || cls === "DEAD" || body.isStatic) continue;
      const scale = config.impulseScale[cls];
      if (!scale) continue;
      // slight per-body randomness so the page stirs unevenly
      const kick = Math.min(excess * scale * (0.6 + Math.random() * 0.8), config.maxKick);
      if (kick < 0.25) continue;
      Matter.Sleeping.set(body, false);
      Matter.Body.setVelocity(body, {
        x: body.velocity.x + (Math.random() - 0.5) * kick * 0.8,
        y: body.velocity.y + dir * kick,
      });
      if (cls === "LIGHT") {
        Matter.Body.setAngularVelocity(
          body,
          body.angularVelocity + (Math.random() - 0.5) * 0.12,
        );
      }
    }
  };

  lenis.on("scroll", onScroll);
  return () => lenis.off("scroll", onScroll);
}
