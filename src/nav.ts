// Slab navigation: a pile of HEAVY slabs in the lower-left corner, living in
// their own fixed-position micro-world so page scroll force can never launch
// the nav. Throw a slab toward screen center to navigate; the INDEX control is
// the keyboard path and the primary nav under reduced motion.
import Matter from "matter-js";
import type Lenis from "lenis";
import { createHeftWorld, type HeftWorld } from "./physics/world";
import { createBody } from "./physics/createBody";
import type { Driver } from "./driver";

const DESTINATIONS = ["WORK", "STYLES", "RATES", "CONTACT"] as const;

/** Release speed (px/step) a slab needs to count as a throw. Touch flicks read
 * faster on glass and quick taps must never navigate, so the bar is higher. */
const ESCAPE_SPEED_MOUSE = 14;
const ESCAPE_SPEED_TOUCH = 22;
/** How centerward the release velocity must aim (normalized dot product). */
const AIM_TOLERANCE = 0.25;

const IS_TOUCH =
  typeof matchMedia !== "undefined" &&
  matchMedia("(hover: none) and (pointer: coarse)").matches;

interface Slab {
  body: Matter.Body;
  el: HTMLElement;
  label: (typeof DESTINATIONS)[number];
}

export interface NavApi {
  world: HeftWorld;
  run(driver: Driver): Promise<void>;
}

export function buildNav(reduced: boolean, lenis: Lenis | null): NavApi {
  const pile = document.getElementById("nav-pile")!;
  const w = pile.clientWidth;
  const h = pile.clientHeight;

  const world = createHeftWorld();

  // Bounds: full floor, tall left wall, and a short right wall — high enough
  // to keep the resting pile in the corner, low enough that a real throw
  // clears it on the way to screen center.
  world.addStatic(
    Matter.Bodies.rectangle(w / 2, h + 40, w + 500, 80, { isStatic: true, friction: 1 }),
  );
  world.addStatic(
    Matter.Bodies.rectangle(-30, h / 2, 60, h * 3, { isStatic: true, friction: 1 }),
  );
  world.addStatic(
    Matter.Bodies.rectangle(w + 30, h * 0.78, 60, h * 0.45, { isStatic: true, friction: 1 }),
  );

  const slabs: Slab[] = [];
  const spawnSlab = (label: Slab["label"], i: number) => {
    const el = document.createElement("div");
    el.className = "nav-slab";
    el.textContent = label;
    pile.appendChild(el);
    const rect = el.getBoundingClientRect();
    // Four slabs, so they are dealt across the width of the micro-world rather
    // than dropped down one chute — the pile lands wide and two deep instead of
    // building a tower tall enough to spill over the short right wall.
    const { body, width, height } = createBody(el, "HEAVY", {
      x: w * 0.22 + i * w * 0.155 + (Math.random() - 0.5) * 18,
      y: -70 - i * 34,
      angle: (Math.random() - 0.5) * 0.3,
      width: rect.width,
      height: rect.height,
    });
    world.track({ body, el, width, height });
    slabs.push({ body, el, label });
  };

  const respawn = (slab: Slab) => {
    Matter.Body.setPosition(slab.body, {
      x: w * 0.35 + (Math.random() - 0.5) * w * 0.2,
      y: -80,
    });
    Matter.Body.setVelocity(slab.body, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(slab.body, (Math.random() - 0.5) * 0.2);
    Matter.Sleeping.set(slab.body, false);
  };

  // Safety net: anything that leaves the micro-world falls back in from the top.
  Matter.Events.on(world.engine, "afterUpdate", () => {
    for (const slab of slabs) {
      const { x, y } = slab.body.position;
      if (y > h + 400 || x > w + 700 || x < -300) respawn(slab);
    }
  });

  const navigate = (label: Slab["label"]) => {
    const hash = `#${label.toLowerCase()}`;
    if (lenis) {
      lenis.scrollTo(hash);
      history.pushState(null, "", hash);
    } else {
      location.hash = hash;
    }
  };

  if (!reduced) {
    // printed instruction on the machine — static label by the pile
    const cue = document.getElementById("nav-cue");
    if (cue) {
      cue.textContent = IS_TOUCH ? "↖ FLICK" : "↖ GRAB / THROW";
      cue.classList.add("show");
    }

    const escapeSpeed = IS_TOUCH ? ESCAPE_SPEED_TOUCH : ESCAPE_SPEED_MOUSE;
    const mouse = Matter.Mouse.create(pile);
    // Drags must survive the pointer leaving the pile region, so the move/up
    // listeners live on the window. Touch handlers stay on the pile — Matter
    // preventDefaults touchmove, which would kill page scrolling if global.
    const handlers = mouse as unknown as Record<
      "mousemove" | "mouseup",
      EventListener
    >;
    pile.removeEventListener("mousemove", handlers.mousemove);
    pile.removeEventListener("mouseup", handlers.mouseup);
    window.addEventListener("mousemove", handlers.mousemove);
    window.addEventListener("mouseup", handlers.mouseup);

    const mc = Matter.MouseConstraint.create(world.engine, {
      mouse,
      constraint: { stiffness: 0.18, damping: 0.12 },
    });
    Matter.Composite.add(world.engine.world, mc);

    const slabOf = (body: Matter.Body) => slabs.find((s) => s.body === body);

    let dragStart: { x: number; y: number; time: number } | null = null;

    Matter.Events.on(mc, "startdrag", (e) => {
      const slab = slabOf((e as unknown as { body: Matter.Body }).body);
      if (!slab) return;
      slab.el.classList.add("grabbed");
      pile.style.cursor = "grabbing";
      dragStart = {
        x: slab.body.position.x,
        y: slab.body.position.y,
        time: performance.now(),
      };
    });

    Matter.Events.on(mc, "enddrag", (e) => {
      const body = (e as unknown as { body: Matter.Body }).body;
      const slab = slabOf(body);
      if (!slab) return;
      slab.el.classList.remove("grabbed");
      pile.style.cursor = "";

      // click detection: minimal movement and short duration
      if (dragStart) {
        const dx = body.position.x - dragStart.x;
        const dy = body.position.y - dragStart.y;
        const dist = Math.hypot(dx, dy);
        const duration = performance.now() - dragStart.time;
        if (dist < 6 && duration < 250) {
          navigate(slab.label);
          dragStart = null;
          return;
        }
      }
      dragStart = null;

      const pileRect = pile.getBoundingClientRect();
      const px = pileRect.left + body.position.x;
      const py = pileRect.top + body.position.y;
      const toCenter = { x: window.innerWidth / 2 - px, y: window.innerHeight / 2 - py };
      const toCenterLen = Math.hypot(toCenter.x, toCenter.y) || 1;
      const speed = body.speed;
      const aim =
        speed > 0
          ? (body.velocity.x * toCenter.x + body.velocity.y * toCenter.y) /
            (speed * toCenterLen)
          : 0;

      if (speed >= escapeSpeed && aim >= AIM_TOLERANCE) {
        navigate(slab.label);
        // let the throw read, then feed the slab back in from the top
        setTimeout(() => respawn(slab), 650);
      }
      // below escape velocity: gravity brings it back to the pile on its own
    });

    pile.addEventListener("mousemove", (e) => {
      if (mc.body) return; // dragging
      const pileRect = pile.getBoundingClientRect();
      const point = { x: e.clientX - pileRect.left, y: e.clientY - pileRect.top };
      const hit = Matter.Query.point(slabs.map((s) => s.body), point).length > 0;
      pile.style.cursor = hit ? "grab" : "";
    });
  }

  // --- INDEX: the keyboard path, and the primary nav under reduced motion ---
  const toggle = document.getElementById("index-toggle")!;
  const dialog = document.getElementById("index-dialog") as HTMLDialogElement;

  // Dismiss on any press outside the panel. The listener exists only while the
  // panel is open — nothing global stays bound once it closes. <dialog> already
  // gives us Escape and returns focus, and the close event covers every path
  // (outside press, Escape, picking a destination) with one teardown.
  const onOutsidePointer = (e: PointerEvent) => {
    if (!dialog.open) return;
    // The backdrop belongs to the dialog, so a press on it reports the dialog
    // itself as the target; compare against the panel's own box instead.
    const r = dialog.getBoundingClientRect();
    const inside =
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) dialog.close();
  };

  toggle.addEventListener("click", () => {
    dialog.showModal();
    // registered on the next task so the click that opened it cannot close it
    setTimeout(() => document.addEventListener("pointerdown", onOutsidePointer), 0);
  });

  dialog.addEventListener("close", () => {
    document.removeEventListener("pointerdown", onOutsidePointer);
    toggle.focus(); // focus comes back to the control that opened it
  });

  dialog.querySelectorAll("a").forEach((a) => {
    a.addEventListener("click", (e) => {
      dialog.close();
      if (lenis) {
        e.preventDefault();
        const hash = a.getAttribute("href")!;
        lenis.scrollTo(hash);
        history.pushState(null, "", hash);
      }
    });
  });

  const run = async (driver: Driver) => {
    for (let i = 0; i < DESTINATIONS.length; i++) {
      spawnSlab(DESTINATIONS[i], i);
      await driver.wait(130);
    }
    await driver.settle();
  };

  return { world, run };
}
