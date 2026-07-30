import Matter from "matter-js";
import type { HeftBodyPlugin } from "./createBody";

/** Readable copy may rest at most this far off true. */
export const READABLE_MAX_ANGLE = (4 * Math.PI) / 180;

/** Per-step angular velocity retention while a readable body is awake. */
const SPIN_DAMPING = 0.86;
/** How hard a drifting readable body steers back into the ±4° band per step. */
const STEER = 0.12;

/**
 * Two rotation disciplines, applied per-body:
 *
 * - `readable`: copy meant to be read level. Spin is damped on descent and the
 *   angle is steered toward — and snaps to — ±4°.
 * - `clampAngle`: keep whatever tilt the sim produced (headline letters that
 *   should land imperfect), but never let it exceed ±clamp, so a letter can't
 *   flip or over-rotate off-screen. No steering, no re-levelling.
 *
 * Bodies with neither are untouched — free rotation, upside down is fine (tags).
 */
export function installReadableSettling(engine: Matter.Engine): void {
  Matter.Events.on(engine, "afterUpdate", () => {
    for (const body of Matter.Composite.allBodies(engine.world)) {
      const plugin = body.plugin as Partial<HeftBodyPlugin>;
      if (body.isStatic) continue;

      if (plugin.readable) {
        if (!body.isSleeping) {
          Matter.Body.setAngularVelocity(body, body.angularVelocity * SPIN_DAMPING);
          if (Math.abs(body.angle) > READABLE_MAX_ANGLE) {
            const target = Math.sign(body.angle) * READABLE_MAX_ANGLE;
            Matter.Body.setAngle(body, body.angle + (target - body.angle) * STEER);
          }
          plugin.angleClamped = false;
        } else if (!plugin.angleClamped) {
          // Settle constraint: snap any residual drift the steering missed.
          if (Math.abs(body.angle) > READABLE_MAX_ANGLE) {
            Matter.Body.setAngle(body, Math.sign(body.angle) * READABLE_MAX_ANGLE);
            Matter.Sleeping.set(body, true);
          }
          plugin.angleClamped = true;
        }
      } else if (plugin.clampAngle !== undefined) {
        // Loose clamp only: correct the angle solely when it exceeds the limit,
        // otherwise leave the landed tilt exactly as the sim left it.
        if (Math.abs(body.angle) > plugin.clampAngle) {
          Matter.Body.setAngle(body, Math.sign(body.angle) * plugin.clampAngle);
          Matter.Body.setAngularVelocity(body, 0);
        }
      }
    }
  });
}
