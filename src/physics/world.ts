import Matter from "matter-js";
import { WORLD_GRAVITY_Y } from "./massClasses";
import { installSleepManagement, awakeBodyCount } from "./sleep";

/** A body paired with the DOM element it renders. The body is an invisible
 * physics proxy; the element is real, selectable, crawlable HTML driven to
 * match it each frame via translate3d + rotate. */
export interface TrackedBody {
  body: Matter.Body;
  el: HTMLElement;
  width: number;
  height: number;
  /** Hover-lift offset in px, subtracted from the rendered Y each frame. A
   * spring animates this (charter hover motion) without disturbing the sim. */
  liftY?: number;
}

export interface HeftWorld {
  engine: Matter.Engine;
  /** Add a physics-only body (floors, walls). */
  addStatic(body: Matter.Body): void;
  /** Add a body that drives a DOM element's transform. */
  track(tracked: TrackedBody): void;
  /** Bodies currently awake and non-static. */
  awakeCount(): number;
  /** Count of tracked (DOM-bound) bodies added to this world. */
  trackedCount(): number;
  /** Advance the sim one fixed step and sync the DOM. Used by the rAF loop,
   * headless QA, and reduced-motion pre-settling. */
  step(deltaMs: number): void;
  /** Step headlessly until every body sleeps (or maxSteps). Reduced-motion
   * mode uses this to render the landed state with zero visible motion. */
  stepUntilSettled(maxSteps?: number): void;
  /** Start the rAF loop. onFrame fires after each engine step. */
  start(onFrame?: (deltaMs: number) => void): void;
  destroy(): void;
}

/**
 * Builds the world: gravity y = 1.4, sleeping enabled (mandatory),
 * DEAD bodies frozen static after their first sleep.
 */
export function createHeftWorld(): HeftWorld {
  const engine = Matter.Engine.create({ enableSleeping: true });
  engine.gravity.y = WORLD_GRAVITY_Y;

  installSleepManagement(engine);

  const tracked: TrackedBody[] = [];
  let rafId = 0;
  let running = false;

  const sync = () => {
    for (const t of tracked) {
      const { x, y } = t.body.position;
      const lift = t.liftY ?? 0;
      t.el.style.transform = `translate3d(${x - t.width / 2}px, ${y - t.height / 2 - lift}px, 0) rotate(${t.body.angle}rad)`;
    }
  };

  return {
    engine,

    addStatic(body) {
      Matter.Composite.add(engine.world, body);
    },

    track(t) {
      tracked.push(t);
      Matter.Composite.add(engine.world, t.body);
      sync();
    },

    awakeCount() {
      return awakeBodyCount(engine);
    },

    trackedCount() {
      return tracked.length;
    },

    step(deltaMs) {
      Matter.Engine.update(engine, deltaMs);
      sync();
    },

    stepUntilSettled(maxSteps = 1800) {
      for (let i = 0; i < maxSteps; i++) {
        Matter.Engine.update(engine, 1000 / 60);
        if (awakeBodyCount(engine) === 0) break;
      }
      sync();
    },

    start(onFrame) {
      if (running) return;
      running = true;
      let last = performance.now();
      const loop = (now: number) => {
        if (!running) return;
        // Clamp delta so a background tab doesn't explode the sim on return.
        const delta = Math.min(now - last, 33.33);
        last = now;
        Matter.Engine.update(engine, delta);
        sync();
        onFrame?.(delta);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    },

    destroy() {
      running = false;
      cancelAnimationFrame(rafId);
      Matter.Engine.clear(engine);
    },
  };
}
