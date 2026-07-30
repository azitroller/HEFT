import Matter from "matter-js";
import { MASS_CLASSES, type MassClass } from "./massClasses";

export interface BodyOptions {
  /** World-space center to spawn at. Defaults to the element's current layout position. */
  x?: number;
  y?: number;
  angle?: number;
  /** Element box override — pass pre-measured dims when the element already
   * carries a transform (getBoundingClientRect would return transformed bounds). */
  width?: number;
  height?: number;
  /** Carries copy meant to be read. Angular velocity is damped on descent and
   * the resting angle clamps to ±4° (steered level). Non-readable bodies rotate
   * freely unless clampAngle is set. */
  readable?: boolean;
  /** Loose safety clamp in radians for bodies that should keep whatever tilt the
   * sim gives them (no steering, no re-levelling) but never flip or over-rotate.
   * Ignored when `readable` is set. */
  clampAngle?: number;
  collisionFilter?: Matter.ICollisionFilter;
}

/** Stored on body.plugin so sleep, landing, and scroll systems know the body. */
export interface HeftBodyPlugin {
  massClass: MassClass;
  readable: boolean;
  /** loose ±clamp in radians; the body keeps its landed angle within this */
  clampAngle?: number;
  /** set once the body's first hard landing has fired its displacement */
  landed?: boolean;
  /** set once the resting angle has been clamped after sleep */
  angleClamped?: boolean;
}

/** Frames of stillness before sleep — low enough that stirred bodies re-sleep within ~2s. */
const SLEEP_THRESHOLD = 40;

/**
 * Wraps a DOM element in a rigid rectangle of the given mass class.
 * The element must be absolutely positioned at 0,0; the world loop
 * drives it via transform. The body is invisible — the DOM node is
 * the only visible thing, and its text stays real, selectable HTML.
 */
export function createBody(
  el: HTMLElement,
  massClass: MassClass,
  opts: BodyOptions = {},
): { body: Matter.Body; width: number; height: number } {
  let { width, height } = opts;
  let rect: DOMRect | undefined;
  if (width === undefined || height === undefined || opts.x === undefined || opts.y === undefined) {
    rect = el.getBoundingClientRect();
    width ??= rect.width;
    height ??= rect.height;
  }
  const spec = MASS_CLASSES[massClass];

  const definition: Matter.IChamferableBodyDefinition = {
    density: spec.density,
    restitution: spec.restitution,
    friction: spec.friction,
    angle: opts.angle ?? 0,
    label: massClass,
    sleepThreshold: SLEEP_THRESHOLD,
  };
  // Only set the key when provided — an explicit `collisionFilter: undefined`
  // would overwrite Matter's default filter and crash the collision detector.
  if (opts.collisionFilter) definition.collisionFilter = opts.collisionFilter;

  const body = Matter.Bodies.rectangle(
    opts.x ?? rect!.left + width / 2,
    opts.y ?? rect!.top + height / 2,
    width,
    height,
    definition,
  );
  const plugin = body.plugin as HeftBodyPlugin;
  plugin.massClass = massClass;
  plugin.readable = opts.readable ?? false;
  if (opts.clampAngle !== undefined) plugin.clampAngle = opts.clampAngle;

  return { body, width, height };
}
