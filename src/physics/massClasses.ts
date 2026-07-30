/** The four mass classes. Every body in the world belongs to exactly one. */
export type MassClass = "DEAD" | "HEAVY" | "STANDARD" | "LIGHT";

export interface MassClassSpec {
  density: number;
  restitution: number;
  friction: number;
}

/** Values are charter law (CLAUDE.md, Physics spec). Do not tune here — tune per-phase with sign-off. */
export const MASS_CLASSES: Record<MassClass, MassClassSpec> = {
  DEAD: { density: 0.12, restitution: 0.0, friction: 1.0 },
  HEAVY: { density: 0.05, restitution: 0.05, friction: 0.8 },
  STANDARD: { density: 0.02, restitution: 0.15, friction: 0.5 },
  LIGHT: { density: 0.006, restitution: 0.35, friction: 0.3 },
};

/** World gravity — heavier than earth, everything lands with intent. */
export const WORLD_GRAVITY_Y = 1.4;

/** Hard cap on awake bodies. A design that needs more is the wrong design. */
export const AWAKE_BODY_CAP = 40;
