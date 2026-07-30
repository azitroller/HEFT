import Matter from "matter-js";
import type { HeftBodyPlugin } from "./createBody";

export interface LandingDisplacementConfig {
  /** LIGHT bodies within this many px of the landing get kicked. */
  radius: number;
  /** Impact speed (px/step) below which a landing is too soft to matter. */
  minImpactSpeed: number;
  /** Velocity kick at zero distance; falls off linearly to the radius edge. */
  strength: number;
}

export const DEFAULT_LANDING: LandingDisplacementConfig = {
  radius: 300,
  minImpactSpeed: 6,
  strength: 7,
};

/**
 * Charter: collision is audible in the visuals — a HEAVY (or DEAD) landing
 * displaces LIGHT bodies near it. Fires once per body, on its first hard
 * contact with the floor or something already settled.
 */
export function installLandingDisplacement(
  engine: Matter.Engine,
  config: LandingDisplacementConfig = DEFAULT_LANDING,
): void {
  Matter.Events.on(engine, "collisionStart", (event) => {
    for (const pair of event.pairs) {
      for (const [body, other] of [
        [pair.bodyA, pair.bodyB],
        [pair.bodyB, pair.bodyA],
      ] as const) {
        const plugin = body.plugin as Partial<HeftBodyPlugin>;
        if (plugin.massClass !== "HEAVY" && plugin.massClass !== "DEAD") continue;
        if (plugin.landed) continue;
        const ontoSettled = other.isStatic || other.isSleeping;
        if (!ontoSettled || body.speed < config.minImpactSpeed) continue;
        plugin.landed = true;
        displaceLight(engine, body.position, config);
      }
    }
  });
}

function displaceLight(
  engine: Matter.Engine,
  point: Matter.Vector,
  config: LandingDisplacementConfig,
): void {
  for (const body of Matter.Composite.allBodies(engine.world)) {
    const plugin = body.plugin as Partial<HeftBodyPlugin>;
    if (plugin.massClass !== "LIGHT" || body.isStatic) continue;
    const dx = body.position.x - point.x;
    const dy = body.position.y - point.y;
    const dist = Math.hypot(dx, dy);
    if (dist === 0 || dist > config.radius) continue;
    const kick = config.strength * (1 - dist / config.radius);
    Matter.Sleeping.set(body, false);
    Matter.Body.setVelocity(body, {
      x: body.velocity.x + (dx / dist) * kick,
      // radial, with an upward bias so the tumble reads
      y: body.velocity.y + (dy / dist) * kick - kick * 0.6,
    });
    Matter.Body.setAngularVelocity(
      body,
      body.angularVelocity + (Math.random() - 0.5) * 0.3,
    );
  }
}
