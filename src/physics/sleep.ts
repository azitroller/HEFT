import Matter from "matter-js";
import type { HeftBodyPlugin } from "./createBody";

/**
 * Sleeping is mandatory. This installs the charter's sleep rules on an engine:
 * DEAD bodies become static after their first sleep — they land and never move again.
 */
export function installSleepManagement(engine: Matter.Engine): void {
  Matter.Events.on(engine, "afterUpdate", () => {
    for (const body of Matter.Composite.allBodies(engine.world)) {
      const plugin = body.plugin as Partial<HeftBodyPlugin>;
      if (plugin.massClass === "DEAD" && body.isSleeping && !body.isStatic) {
        Matter.Body.setStatic(body, true);
      }
    }
  });
}

/** Bodies currently simulating: not sleeping, not static. Must stay under AWAKE_BODY_CAP. */
export function awakeBodyCount(engine: Matter.Engine): number {
  let count = 0;
  for (const body of Matter.Composite.allBodies(engine.world)) {
    if (!body.isSleeping && !body.isStatic) count++;
  }
  return count;
}
