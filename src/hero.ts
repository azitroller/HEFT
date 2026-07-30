// The hero: wordmark drop, sub-line, annotation layer. Everything visible
// arrives by physics — the only exception is the annotation layer, which
// hard-cuts in per charter.
import Matter from "matter-js";
import { createHeftWorld, type HeftWorld } from "./physics/world";
import { createBody } from "./physics/createBody";
import { installReadableSettling } from "./physics/readable";
import { installLandingDisplacement } from "./physics/landing";
import type { Driver } from "./driver";

// Collision categories.
const CAT_WORLD = 0x0001;
const CAT_STRIP = 0x0002; // per-letter landing strips (desktop / bottom row)
const CAT_STRIP_TOP = 0x0004; // mobile top-row strips
const CAT_SUB = 0x0008; // the sub-line bar
const CAT_LETTER = 0x0020;
// Invisible ledge at the wordmark's middle band. Only the sub-line collides
// with it, so the sub-line comes to rest lying across the crossbars of the
// letters; z-index (not physics) draws it on top of them.
const CAT_SUB_LEDGE = 0x0040;
// Annotations overlap each other instead of colliding — overlapping marginalia
// is the point, and contact jitter between piled tags blocks sleep.
const GROUP_ANNOTATIONS = -1;

const ANNOTATION_TEXTS = [
  "MASS CLASS: DEAD",
  "-- BODIES / -- AWAKE", // live after settle
  "EST. GAINESVILLE FL",
  "LOAD RATED",
  "FPS --", // live after settle
  "GRAV 1.4",
];

export interface HeroApi {
  world: HeftWorld;
  debug: { centers: number[]; widths: number[]; fontSize: number; floorY: number };
  totalBodies: number;
  annAwake: HTMLElement;
  annFps: HTMLElement;
  /** Resolves when all four letters have landed and slept. */
  lettersSettled: Promise<void>;
  run(driver: Driver): Promise<void>;
  settledOnce(): boolean;
}

export function buildHero(): HeroApi {
  const wordmark = document.getElementById("wordmark")!;
  const sublineEl = document.getElementById("subline") as HTMLElement;
  const annLayer = document.getElementById("annotations")!;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const stacked = vw < 640;

  const world = createHeftWorld();
  installReadableSettling(world.engine);
  installLandingDisplacement(world.engine);

  // --- size the wordmark: the widest row spans ~90vw ---
  const letterEls = [...wordmark.querySelectorAll<HTMLElement>(".hero-letter")];
  const gap = Math.max(4, vw * 0.006);
  const rows = stacked ? [[0, 1], [2, 3]] : [[0, 1, 2, 3]];
  let fontSize = stacked ? vw * 0.4 : vw * 0.22;
  const applySize = () => letterEls.forEach((el) => (el.style.fontSize = `${fontSize}px`));
  const measure = () => letterEls.map((el) => el.getBoundingClientRect());
  applySize();
  let rects = measure();
  const rowWidth = (row: number[]) =>
    row.reduce((sum, i) => sum + rects[i].width, 0) + gap * (row.length - 1);
  fontSize *= (vw * 0.9) / Math.max(...rows.map(rowWidth));
  // Height clamp: the stack must stay inside the hero even on narrow, tall
  // viewports (letter box ≈ 0.74em; two rows when stacked).
  const maxLetterHeight = stacked ? vh * 0.31 : vh * 0.55;
  fontSize = Math.min(fontSize, maxLetterHeight / 0.74);
  applySize();
  rects = measure();

  // --- landing geometry ---
  // Letters land flat on one wide floor per row — no narrow strip to slide off,
  // so no letter is ever ejected sideways into the void. A subtle, deterministic
  // lean is applied on settle (plantLetters), each base kept on the floor line.
  const floorY = vh * (stacked ? 0.6 : 0.68);
  // Static surfaces are thick: letters arrive at ~20-40 px/step and would
  // tunnel straight through a thin floor between solver steps.
  const stripH = 80;
  // Resting tilt per letter (degrees, ≤5°). The word sits flat; one or two
  // letters lean just slightly off-true — imperfection, not toppling.
  const restTiltDeg = stacked ? [-1.5, 2, -1, 2.5] : [-1.2, 2, -1, 2.8];

  const centers: number[] = [];
  if (stacked) {
    // bottom row F T positions; H E land directly above them (2×2)
    const bottom = [2, 3];
    let x = (vw - rowWidth(bottom)) / 2;
    for (const i of bottom) {
      centers[i] = x + rects[i].width / 2;
      x += rects[i].width + gap;
    }
    centers[0] = centers[2];
    centers[1] = centers[3];
  } else {
    const row = [0, 1, 2, 3];
    let x = (vw - rowWidth(row)) / 2;
    for (const i of row) {
      centers[i] = x + rects[i].width / 2;
      x += rects[i].width + gap;
    }
  }

  // One flat, wide floor for the row. Matter pairs friction as min(a, b), so the
  // floor needs friction 1 explicitly or the default makes it slippery.
  const bottomFloorY = floorY;
  world.addStatic(
    Matter.Bodies.rectangle(vw / 2, bottomFloorY + stripH / 2, vw * 1.6, stripH, {
      isStatic: true,
      friction: 1,
      collisionFilter: { category: CAT_STRIP, mask: CAT_LETTER },
    }),
  );
  // Stacked (mobile): a second flat floor at the bottom row's top edge, so the
  // top row (H, E) lands resting on F and T.
  const topFloorY = floorY - rects[0].height;
  if (stacked) {
    world.addStatic(
      Matter.Bodies.rectangle(vw / 2, topFloorY + stripH / 2, vw * 1.6, stripH, {
        isStatic: true,
        friction: 1,
        collisionFilter: { category: CAT_STRIP_TOP, mask: CAT_LETTER },
      }),
    );
  }
  const rowBaseY = (i: number) => (stacked && i < 2 ? topFloorY : bottomFloorY);

  // Main floor for annotations, a hair below the letter baselines, plus side
  // walls so scroll-stirred tags stay in the shaft.
  const annFloorY = floorY + 26;
  world.addStatic(
    Matter.Bodies.rectangle(vw / 2, annFloorY + stripH / 2, vw * 1.4, stripH, {
      isStatic: true,
      friction: 1,
      collisionFilter: { category: CAT_WORLD },
    }),
  );
  for (const wx of [-30, vw + 30]) {
    world.addStatic(
      Matter.Bodies.rectangle(wx, vh / 2, 60, vh * 3, {
        isStatic: true,
        friction: 1,
        collisionFilter: { category: CAT_WORLD },
      }),
    );
  }

  // The sub-line drops onto an invisible ledge positioned at the wordmark's
  // middle band (around the E/F crossbars). It comes to rest lying horizontally
  // across the middle of the letters; z-index (CSS) draws it on top of them, so
  // it is legible there regardless of physics.
  const subRect = sublineEl.getBoundingClientRect();
  const wordmarkMidY = stacked
    ? floorY - rects[0].height // seam between the two stacked rows
    : floorY - rects[0].height / 2; // crossbar band of the single row
  const subLedgeTopY = wordmarkMidY + subRect.height / 2;
  // Full-width ledge so a scroll-force kick can nudge the sub-line but never
  // slide it off — it always resettles back onto the crossbar band.
  world.addStatic(
    Matter.Bodies.rectangle(vw / 2, subLedgeTopY + stripH / 2, vw * 1.4, stripH, {
      isStatic: true,
      friction: 1,
      collisionFilter: { category: CAT_SUB_LEDGE, mask: CAT_SUB },
    }),
  );

  // --- spawners ---
  const letterBodies: Matter.Body[] = [];
  const dropLetter = (i: number) => {
    const topRow = stacked && i < 2;
    const { body, width, height } = createBody(letterEls[i], "DEAD", {
      x: centers[i],
      y: -rects[i].height / 2 - 60,
      angle: 0, // falls flat onto the flat floor
      width: rects[i].width,
      height: rects[i].height,
      // Safety clamp only — the subtle lean is set on settle by plantLetters.
      clampAngle: (5 * Math.PI) / 180,
      // Collides only with its row's floor. Not other letters; the sub-line
      // lands on its own ledge, not the letters.
      collisionFilter: {
        category: CAT_LETTER,
        mask: topRow ? CAT_STRIP_TOP : CAT_STRIP,
      },
    });
    letterBodies[i] = body;
    world.track({ body, el: letterEls[i], width, height });
  };

  // After the letters land flat, tip each one to its small resting angle and
  // re-seat its base on the floor line — a planted letter leaning slightly, its
  // base never off the baseline, reading order untouched.
  const plantLetters = () => {
    letterBodies.forEach((b, i) => {
      if (!b) return;
      Matter.Body.setAngle(b, (restTiltDeg[i] * Math.PI) / 180);
      Matter.Body.setAngularVelocity(b, 0);
      Matter.Body.translate(b, { x: 0, y: rowBaseY(i) - b.bounds.max.y });
    });
  };

  const dropSubline = () => {
    // Drops from above, passes in front of the letters (no collision with them),
    // and lands on the invisible middle-band ledge — coming to rest lying across
    // the crossbars of the wordmark. Readable keeps it level; its solid ink bar
    // (CSS) plus a higher z-index keep every word legible over the letterforms.
    const { body, width, height } = createBody(sublineEl, "STANDARD", {
      x: vw * 0.5,
      y: -40,
      angle: 0,
      width: subRect.width,
      height: subRect.height,
      readable: true,
      collisionFilter: { category: CAT_SUB, mask: CAT_SUB_LEDGE },
    });
    world.track({ body, el: sublineEl, width, height });
  };

  const annEls: HTMLElement[] = [];
  const cutInAnnotations = () => {
    const xs = [0.09, 0.21, 0.38, 0.55, 0.72, 0.88];
    ANNOTATION_TEXTS.forEach((text, i) => {
      const el = document.createElement("span");
      el.className = "annotation";
      el.textContent = text;
      annLayer.appendChild(el);
      annEls.push(el);
      const rect = el.getBoundingClientRect();
      // hard cut in (charter-sanctioned), then a short physical drop to the
      // floor; the wordmark landings scatter them from there
      const { body, width, height } = createBody(el, "LIGHT", {
        x: xs[i] * vw + (Math.random() - 0.5) * vw * 0.04,
        y: annFloorY - rect.height / 2 - 24 - Math.random() * 30,
        angle: (Math.random() - 0.5) * 0.9,
        width: rect.width,
        height: rect.height,
        collisionFilter: { category: CAT_WORLD, mask: CAT_WORLD, group: GROUP_ANNOTATIONS },
      });
      world.track({ body, el, width, height });
    });
  };

  // --- timeline ---
  let resolveLetters!: () => void;
  const lettersSettled = new Promise<void>((r) => (resolveLetters = r));
  let settled = false;

  const run = async (driver: Driver) => {
    await driver.wait(400); // a beat of bare concrete
    cutInAnnotations();
    for (const i of stacked ? [2, 3] : [0, 1, 2, 3]) {
      dropLetter(i);
      await driver.wait(120);
    }
    await driver.settle();
    if (stacked) {
      for (const i of [0, 1]) {
        dropLetter(i);
        await driver.wait(120);
      }
      await driver.settle();
    }
    plantLetters();
    resolveLetters();
    dropSubline();
    await driver.settle();
    settled = true;
  };

  return {
    world,
    // dev-only QA visibility into the computed layout
    debug: { centers, widths: rects.map((r) => r.width), fontSize, floorY },
    totalBodies: 4 + 1 + ANNOTATION_TEXTS.length,
    get annAwake() {
      return annEls[1];
    },
    get annFps() {
      return annEls[4];
    },
    lettersSettled,
    run,
    settledOnce: () => settled,
  };
}
