import type { HeftWorld } from "./physics/world";

/**
 * One timeline, two clocks. Live mode waits on real time and real settling;
 * reduced-motion mode burns the same waits as headless engine steps, so the
 * exact same choreography code produces the pre-settled, art-directed state
 * synchronously — nothing removed except motion.
 */
export interface Driver {
  reduced: boolean;
  wait(ms: number): Promise<void>;
  /** Resolves when every body in the world is asleep. */
  settle(): Promise<void>;
}

export function makeDriver(world: HeftWorld, reduced: boolean): Driver {
  if (!reduced) {
    return {
      reduced,
      wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      settle: () =>
        new Promise((resolve) => {
          const id = setInterval(() => {
            if (world.awakeCount() === 0) {
              clearInterval(id);
              resolve();
            }
          }, 90);
        }),
    };
  }
  return {
    reduced,
    wait: (ms) => {
      const steps = Math.ceil(ms / (1000 / 60));
      for (let i = 0; i < steps; i++) world.step(1000 / 60);
      return Promise.resolve();
    },
    settle: () => {
      world.stepUntilSettled();
      return Promise.resolve();
    },
  };
}
