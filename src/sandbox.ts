// Phase 1 workspace: one dummy body per mass class dropped onto a floor,
// with a live awake-count / FPS readout. Exists to tune feel, not to design.
import Matter from "matter-js";
import { createHeftWorld } from "./physics/world";
import { createBody } from "./physics/createBody";
import { AWAKE_BODY_CAP, type MassClass } from "./physics/massClasses";

const stage = document.getElementById("stage")!;
const readout = document.getElementById("readout")!;

const world = createHeftWorld();

// Floor and side walls, just outside/at the viewport edges.
const W = window.innerWidth;
const H = window.innerHeight;
const WALL = 200;
for (const wall of [
  Matter.Bodies.rectangle(W / 2, H + WALL / 2, W * 2, WALL, { isStatic: true }),
  Matter.Bodies.rectangle(-WALL / 2, H / 2, WALL, H * 4, { isStatic: true }),
  Matter.Bodies.rectangle(W + WALL / 2, H / 2, WALL, H * 4, { isStatic: true }),
]) {
  world.addStatic(wall);
}

// One dummy slab per class, staggered across and above the viewport.
const dummies: { massClass: MassClass; w: number; h: number; x: number; y: number; angle: number }[] = [
  { massClass: "DEAD", w: 280, h: 150, x: W * 0.22, y: -180, angle: 0.06 },
  { massClass: "HEAVY", w: 230, h: 120, x: W * 0.45, y: -420, angle: -0.1 },
  { massClass: "STANDARD", w: 180, h: 90, x: W * 0.65, y: -650, angle: 0.18 },
  { massClass: "LIGHT", w: 110, h: 48, x: W * 0.8, y: -850, angle: -0.3 },
];

for (const d of dummies) {
  const el = document.createElement("div");
  el.className = "slab";
  el.textContent = d.massClass;
  el.style.width = `${d.w}px`;
  el.style.height = `${d.h}px`;
  stage.appendChild(el);

  const { body, width, height } = createBody(el, d.massClass, {
    x: d.x,
    y: d.y,
    angle: d.angle,
  });
  world.track({ body, el, width, height });
}

// Readout: FPS averaged over a half-second window.
let frames = 0;
let elapsed = 0;
let fps = 0;
world.start((delta) => {
  frames++;
  elapsed += delta;
  if (elapsed >= 500) {
    fps = Math.round((frames * 1000) / elapsed);
    frames = 0;
    elapsed = 0;
  }
  readout.textContent = `AWAKE ${world.awakeCount()}/${AWAKE_BODY_CAP}  FPS ${fps || "--"}`;
});

// Dev-only handle for headless QA (the embedded preview pane freezes rAF,
// so the sim gets stepped manually there).
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__heft = world;
}
