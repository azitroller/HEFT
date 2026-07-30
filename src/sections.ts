// The shaft's destinations. WORK, STYLES and RATES are physics worlds whose
// bodies spawn and fall when the visitor first scrolls to them (or arrives via
// a thrown nav slab). CONTACT is the still room: static from the moment it
// appears, excluded from all physics, hard-cut into view.
//
// WORK owns only its headline and annotation tags here — the hanging rail
// itself is a transform-driven mechanism, built in deck.ts.
import Matter from "matter-js";
import type Lenis from "lenis";
import { createHeftWorld, type HeftWorld, type TrackedBody } from "./physics/world";
import { createBody } from "./physics/createBody";
import { installReadableSettling } from "./physics/readable";
import { installLandingDisplacement } from "./physics/landing";
import { attachScrollForce } from "./physics/scrollForce";
import { makeDriver, type Driver } from "./driver";

// Section-world collision categories.
const CAT_WALL = 0x0001; // section floor + side walls, catch everything
const CAT_STRIP = 0x0002; // per-item landing strips (paired to one item by group)
const CAT_PLATE_FLOOR = 0x0004; // shared floor the STYLES plates stack on
const CAT_ITEM = 0x0008; // headlines, copy lines, asides
const CAT_PLATE = 0x0010; // STYLES specimen plates
const CAT_TAG = 0x0020; // LIGHT riders
const CAT_PRICE = 0x0040; // RATES price bars — land on their own ledge, above the headline
const CAT_PRICE_LEDGE = 0x0080; // invisible ledge a price bar rests on

const STRIP_H = 80; // thick, so fast-arriving bodies never tunnel through
let groupSeq = 1; // unique positive collision group per item↔strip pair

interface Section {
  el: HTMLElement;
  world?: HeftWorld;
  top: number;
  spawn: (d: Driver) => Promise<void>;
  spawned: boolean;
}

export interface SectionsApi {
  worlds: HeftWorld[];
  onFrame(dtSec: number): void;
  checkTriggers(scrollY: number): void;
  spawnAllImmediate(): Promise<void>;
  counts(): { tracked: number; awake: number };
}

const offsetTop = (el: HTMLElement) => el.getBoundingClientRect().top + window.scrollY;

export function buildSections(
  reduced: boolean,
  lenis: Lenis | null,
  vw: number,
  vh: number,
): SectionsApi {
  const stacked = vw < 640;
  const sections: Section[] = [];
  const worlds: HeftWorld[] = [];
  const frameHooks: ((dt: number) => void)[] = [];

  // --- shared helpers ---

  const newSectionWorld = (h: number): HeftWorld => {
    const world = createHeftWorld();
    installReadableSettling(world.engine);
    installLandingDisplacement(world.engine);
    // outer bounds catch everything so nothing escapes the section
    world.addStatic(
      Matter.Bodies.rectangle(vw / 2, h + 40, vw * 1.4, STRIP_H, {
        isStatic: true,
        friction: 1,
        collisionFilter: { category: CAT_WALL, mask: 0xffff },
      }),
    );
    for (const wx of [-30, vw + 30]) {
      world.addStatic(
        Matter.Bodies.rectangle(wx, h / 2, 60, h * 2, {
          isStatic: true,
          friction: 1,
          collisionFilter: { category: CAT_WALL, mask: 0xffff },
        }),
      );
    }
    return world;
  };

  const addStrip = (
    world: HeftWorld,
    cx: number,
    topY: number,
    width: number,
    filter: Matter.ICollisionFilter,
    angle = 0,
  ) => {
    world.addStatic(
      Matter.Bodies.rectangle(cx, topY + STRIP_H / 2, width, STRIP_H, {
        isStatic: true,
        angle,
        friction: 1,
        collisionFilter: filter,
      }),
    );
  };

  const sizeToWidth = (el: HTMLElement, targetW: number, start: number) => {
    el.style.fontSize = `${start}px`;
    const w0 = el.getBoundingClientRect().width || 1;
    el.style.fontSize = `${start * (targetW / w0)}px`;
  };

  // A big askew stack of HEAVY plates with LIGHT (restitution 0.35) tags riding
  // on top can micro-jitter without ever crossing the sleep threshold. Charter:
  // sleeping is mandatory. After a bounded settle, zero residual motion and put
  // the whole world to sleep; the mouse constraint still wakes a plate on grab.
  const forceSleep = (world: HeftWorld) => {
    for (const b of Matter.Composite.allBodies(world.engine.world)) {
      if (b.isStatic) continue;
      Matter.Body.setVelocity(b, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(b, 0);
      Matter.Sleeping.set(b, true);
    }
  };

  const span = (cls: string, text: string) => {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    return el;
  };

  // Section headline as a real <h2> so the semantic document has proper heading
  // structure (physics still drives it via transform like any body).
  const headEl = (text: string) => {
    const el = document.createElement("h2");
    el.className = "section-head section-body";
    el.textContent = text;
    return el;
  };

  // Drop a copy body onto its OWN private strip: item and strip share a unique
  // positive collision group, so the item always lands on its strip and never
  // catches on a neighbour's. Its top edge rests at restTop.
  const dropItem = (
    world: HeftWorld,
    parent: HTMLElement,
    el: HTMLElement,
    massClass: "DEAD" | "STANDARD" | "LIGHT",
    cx: number,
    restTop: number,
    angle: number,
    dropDist: number,
    stripAngle = 0,
  ): TrackedBody => {
    parent.appendChild(el);
    const rect = el.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const group = groupSeq++;
    addStrip(world, cx, restTop + h, w + 24, { group, category: CAT_STRIP, mask: 0 }, stripAngle);
    const { body } = createBody(el, massClass, {
      x: cx,
      y: restTop + h / 2 - dropDist,
      angle,
      width: w,
      height: h,
      readable: true,
      collisionFilter: { group, category: CAT_ITEM, mask: CAT_WALL | CAT_TAG },
    });
    const tracked: TrackedBody = { body, el, width: w, height: h };
    world.track(tracked);
    return tracked;
  };

  // A LIGHT tag that rides on a plate or number — no strip, lands on the body
  // beneath it (or the section floor if it misses), free to sit askew.
  const dropRider = (
    world: HeftWorld,
    parent: HTMLElement,
    el: HTMLElement,
    cx: number,
    spawnTop: number,
    angle: number,
  ) => {
    el.setAttribute("aria-hidden", "true"); // decorative marginalia
    parent.appendChild(el);
    const rect = el.getBoundingClientRect();
    const { body } = createBody(el, "LIGHT", {
      x: cx,
      y: spawnTop + rect.height / 2,
      angle,
      width: rect.width,
      height: rect.height,
      collisionFilter: { category: CAT_TAG, mask: CAT_WALL | CAT_ITEM | CAT_PLATE | CAT_PRICE },
    });
    world.track({ body, el, width: rect.width, height: rect.height });
  };

  // =====================================================================
  // WORK — headline + rail annotations. The rail is deck.ts.
  // =====================================================================
  const deckEl = document.getElementById("work") as HTMLElement;
  const deckStage = deckEl.querySelector(".deck-stage") as HTMLElement;

  // The WORK headline is sized off the viewport WIDTH (sizeToWidth scales the
  // font until the word spans a fraction of vw), while the section height and
  // the rail's CSS `top` were in viewport HEIGHT. On a wide, short desktop the
  // headline therefore grew straight down through the gantry, and no fixed
  // percentage clears it at every aspect ratio. So: measure the headline, hang
  // the rail below it, and give the section whatever height that needs. Compact
  // widths already read correctly and keep their original geometry untouched.
  const deckCompact = vw < 720; // matches the deck's CSS breakpoint
  const deckHeadW = stacked ? vw * 0.8 : vw * 0.52;

  const measureHead = (text: string, targetW: number) => {
    const probe = headEl(text);
    probe.style.visibility = "hidden";
    deckEl.appendChild(probe);
    sizeToWidth(probe, targetW, vh * 0.24);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h;
  };

  // Depth of the deepest hanger (longest wire plus the plate under it), read
  // from the DOM so the rail's real furniture drives the geometry.
  const railDepth = Math.max(
    ...[...deckEl.querySelectorAll<HTMLElement>(".deck-hanger")].map(
      (h) => h.getBoundingClientRect().height,
    ),
  );

  const deckHeadTop = deckCompact ? deckEl.clientHeight * 0.09 : Math.round(vh * 0.1);

  if (!deckCompact) {
    // Enough air that the headline and the rail read as two separate objects
    // rather than a collision. The headline keeps its size; the section grows.
    const clearance = Math.max(96, vh * 0.11);
    const gantry = Math.round(deckHeadTop + measureHead("WORK", deckHeadW) + clearance);
    deckStage.style.setProperty("--gantry-y", `${gantry}px`);
    deckEl.style.height = `${Math.round(gantry + railDepth + Math.max(160, vh * 0.18))}px`;
  }

  const deckH = deckEl.clientHeight;
  // Wherever CSS actually put the gantry, measure it — one source of truth for
  // the annotations across both the measured desktop path and the compact one.
  const gantryY = deckStage.getBoundingClientRect().top - deckEl.getBoundingClientRect().top;
  const deck = newSectionWorld(deckH);
  worlds.push(deck);

  // The three drafting-blue tags around the rail, in the materials-report
  // voice. LIGHT bodies: they drop, land askew on their own strips, and a fast
  // scroll tumbles them. The last one is the honest one.
  // counted from the DOM, so adding a plate can never leave the tag stale
  const plateCount = deckEl.querySelectorAll(".deck-hanger").length;
  const DECK_TAGS: [text: string, cx: number, restTop: number, angle: number][] = deckCompact
    ? [
        [`${plateCount} PLATES ON RAIL`, 0.62, deckH * 0.3, -0.05],
        ["DRAG TO SPIN", 0.3, deckH * 0.855, 0.04],
        ["DEMOS — NOT FUNCTIONAL", 0.55, deckH * 0.915, -0.03],
      ]
    : [
        [`${plateCount} PLATES ON RAIL`, 0.78, gantryY - 54, -0.05],
        ["DRAG TO SPIN", 0.11, gantryY + railDepth + 34, 0.04],
        ["DEMOS — NOT FUNCTIONAL", 0.6, gantryY + railDepth + 92, -0.03],
      ];

  const spawnDeck = async (d: Driver) => {
    const head = headEl("WORK");
    deckEl.appendChild(head);
    sizeToWidth(head, deckHeadW, vh * 0.24);
    dropItem(deck, deckEl, head, "DEAD", vw * 0.5, deckHeadTop, 0.018, 260);
    await d.settle();

    for (const [text, cx, restTop, angle] of DECK_TAGS) {
      const el = span("deck-tag section-body", text);
      el.setAttribute("aria-hidden", "true"); // decorative marginalia
      dropItem(deck, deckEl, el, "LIGHT", vw * cx, restTop, angle, 170);
      await d.wait(120);
    }
    await d.settle();
  };

  sections.push({ el: deckEl, world: deck, top: offsetTop(deckEl), spawn: spawnDeck, spawned: false });

  // =====================================================================
  // STYLES — the three specimen plates
  // =====================================================================
  const stylesEl = document.getElementById("styles") as HTMLElement;
  const stylesH = stylesEl.clientHeight;
  const styles = newSectionWorld(stylesH);
  worlds.push(styles);

  interface Plate {
    tracked: TrackedBody;
    liftY: number;
    liftV: number;
    target: number;
  }
  const plates: Plate[] = [];

  // Static stills, never iframes: each specimen boots a heavy engine (WebGL
  // fluid, canvas drift, scroll-scrub) and only one may run at a time.
  //
  // Paths built from BASE_URL, not hard-coded with a leading slash: Vite rewrites
  // absolute URLs in markup and CSS it processes, but never inside a JS string,
  // so a literal "/specimen/..." would 404 on any subpath deploy (GitHub Pages
  // serves this at /HEFT/). BASE_URL is "/" in dev and the real base in a build.
  const B = import.meta.env.BASE_URL;
  const SPECIMENS = [
    { text: "SPECIMEN 01 — ZERO G", href: `${B}specimen-01.html`, still: `${B}specimen/specimen-01.jpg` },
    { text: "SPECIMEN 02 — LIQUID", href: `${B}specimen-02.html`, still: `${B}specimen/specimen-02.jpg` },
    { text: "SPECIMEN 03 — REVERSED", href: `${B}specimen-03.html`, still: `${B}specimen/specimen-03.jpg` },
  ];

  // Desktop: three plates side by side on ONE floor line, sized so the whole
  // group fits the viewport with even outer margins. 3 plates + 2 gaps = 90% of
  // the width, leaving 5% clear either side at every desktop width.
  const PLATE_VW = 0.28;
  const PLATE_GAP_VW = 0.03;
  const plateW = stacked ? vw * 0.82 : vw * PLATE_VW;
  const plateH = stacked ? vh * 0.16 : plateW * 0.62; // ~16:10, the stills' shape
  // Resting lean per plate, ≤3° — the same "planted, not toppling" rule as the
  // HEFT letters. Applied after settle, never as a spawn angle.
  const PLATE_TILT_DEG = [-1.8, 1.1, -2.4];

  const spawnStyles = async (d: Driver) => {
    // headline — one DEAD body, the hero-letter thud
    const head = headEl("STYLES");
    stylesEl.appendChild(head);
    sizeToWidth(head, stacked ? vw * 0.8 : vw * 0.55, vh * 0.24);
    dropItem(styles, stylesEl, head, "DEAD", vw * 0.5, stylesH * 0.28, -0.02, 260);
    await d.settle();

    // Three plates fall onto one shared floor. Compact still stacks them askew;
    // desktop lands them side by side on a single baseline.
    const plateFloorTop = stylesH * 0.92;
    addStrip(styles, vw * 0.5, plateFloorTop, vw * 1.1, { category: CAT_PLATE_FLOOR, mask: CAT_PLATE });
    // group centred: left edge at 5% of the width, then plate + gap per column
    const groupLeft = vw * (1 - (3 * PLATE_VW + 2 * PLATE_GAP_VW)) * 0.5;
    const plateXs = stacked
      ? [vw * 0.5, vw * 0.47, vw * 0.53]
      : [0, 1, 2].map((i) => groupLeft + plateW / 2 + i * (plateW + vw * PLATE_GAP_VW));
    for (let i = 0; i < 3; i++) {
      const a = document.createElement("a");
      a.className = "plate section-body";
      a.href = SPECIMENS[i].href;
      a.setAttribute("aria-label", SPECIMENS[i].text);
      // The specimen's own still is the plate face, cropped to fill it. The
      // label rides a solid ink bar so it reads over any part of the image.
      const face = document.createElement("img");
      face.className = "plate-face";
      face.src = SPECIMENS[i].still;
      face.alt = "";
      face.setAttribute("aria-hidden", "true");
      face.draggable = false;
      a.appendChild(face);
      a.appendChild(span("plate-num", SPECIMENS[i].text));
      stylesEl.appendChild(a);
      a.style.width = `${plateW}px`;
      a.style.height = `${plateH}px`;
      const { body } = createBody(a, "HEAVY", {
        x: plateXs[i],
        y: -plateH,
        // Desktop drops flat and dead straight: a spawn angle would let a wide
        // plate walk sideways off its column on landing. The lean is planted
        // after settle instead.
        angle: stacked ? (Math.random() - 0.5) * 0.2 : 0,
        width: plateW,
        height: plateH,
        // Compact keeps the steered-level "readable" treatment while the plates
        // stack on each other; desktop only needs the loose ±3° safety clamp,
        // because the planted lean is applied explicitly and must survive.
        readable: stacked,
        clampAngle: stacked ? undefined : (3 * Math.PI) / 180,
        collisionFilter: {
          category: CAT_PLATE,
          // Desktop plates ignore each other — each falls straight to its own
          // column on the shared floor, so they can never overlap or shove.
          mask: stacked
            ? CAT_WALL | CAT_PLATE_FLOOR | CAT_PLATE | CAT_TAG
            : CAT_PLATE_FLOOR | CAT_TAG,
        },
      });
      const tracked: TrackedBody = { body, el: a, width: plateW, height: plateH };
      styles.track(tracked);
      const plate: Plate = { tracked, liftY: 0, liftV: 0, target: 0 };
      plates.push(plate);
      wirePlate(a, plate);
      // staggered arrival — they land in sequence, never all at once
      await d.wait(stacked ? 220 : 130);
    }
    await d.settle();

    // Plant the lean: set the resting angle, then re-seat each base back onto
    // the shared floor line so a leaning plate is still planted on the baseline
    // (exactly how the HEFT letters are handled). Desktop only — compact keeps
    // whatever the stack gave it.
    if (!stacked) {
      plates.forEach((p, i) => {
        const b = p.tracked.body;
        Matter.Body.setAngle(b, (PLATE_TILT_DEG[i] * Math.PI) / 180);
        Matter.Body.setAngularVelocity(b, 0);
        Matter.Body.translate(b, { x: 0, y: plateFloorTop - b.bounds.max.y });
      });
    }

    // Three specimens are a sample, not the catalogue. Say so in the same
    // materials-report voice as the rest of the marginalia: LIGHT drafting-blue
    // tags in the bare concrete between the headline and the plates, set apart
    // from each other and clear of the plates and their labels.
    const SAMPLE_TAGS: [text: string, cx: number, restTop: number, angle: number][] = stacked
      ? [
          ["SAMPLE SET — THREE OF MANY.", 0.5, stylesH * 0.16, -0.03],
          ["MORE ON REQUEST.", 0.38, stylesH * 0.21, 0.04],
        ]
      : [
          ["SAMPLE SET — THREE OF MANY.", 0.2, stylesH * 0.56, -0.04],
          ["MORE ON REQUEST.", 0.76, stylesH * 0.63, 0.05],
        ];
    for (const [text, cx, restTop, angle] of SAMPLE_TAGS) {
      const el = span("deck-tag section-body", text);
      el.setAttribute("aria-hidden", "true"); // decorative marginalia
      dropItem(styles, stylesEl, el, "LIGHT", vw * cx, restTop, angle, 170);
      await d.wait(120);
    }
    await d.settle();

    // The specimens are built, so the "SEALED — PHASE 4" riders that used to
    // land on these plates are gone; the stills speak for themselves.
    //
    // Bounded settle, then guarantee sleep — the plate stack won't cross the
    // threshold on its own. (settle() alone can spin forever here.)
    await d.wait(900);
    forceSleep(styles);
  };

  // plate hover spring + click-vs-drag guard
  let dragDist = 0;
  let downX = 0;
  let downY = 0;
  const wirePlate = (a: HTMLElement, plate: Plate) => {
    a.addEventListener("mouseenter", () => (plate.target = 7));
    a.addEventListener("mouseleave", () => (plate.target = 0));
    a.addEventListener("focus", () => (plate.target = 7));
    a.addEventListener("blur", () => (plate.target = 0));
    a.addEventListener("pointerdown", (e) => {
      downX = e.clientX;
      downY = e.clientY;
      dragDist = 0;
    });
    a.addEventListener("click", (e) => {
      // a real drag shifted the plate — swallow the navigation
      if (dragDist > 8) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
  };
  window.addEventListener("pointermove", (e) => {
    if (e.buttons) dragDist = Math.max(dragDist, Math.hypot(e.clientX - downX, e.clientY - downY));
  });

  if (!reduced) {
    // heavy plates: a weak mouse constraint lets you shift them an inch, never
    // throw them. Drag listeners on the window so a drag survives leaving the plate.
    const mouse = Matter.Mouse.create(stylesEl);
    const mh = mouse as unknown as Record<"mousemove" | "mouseup", EventListener>;
    stylesEl.removeEventListener("mousemove", mh.mousemove);
    stylesEl.removeEventListener("mouseup", mh.mouseup);
    window.addEventListener("mousemove", mh.mousemove);
    window.addEventListener("mouseup", mh.mouseup);
    const mc = Matter.MouseConstraint.create(styles.engine, {
      mouse,
      constraint: { stiffness: 0.03, damping: 0.2 },
      collisionFilter: { mask: CAT_PLATE } as Matter.ICollisionFilter,
    });
    Matter.Composite.add(styles.engine.world, mc);
  }

  frameHooks.push((dt) => {
    // stiff mechanical spring (charter: mass 1, stiffness 900, damping 40)
    const k = 900;
    const c = 40;
    for (const p of plates) {
      const accel = -k * (p.liftY - p.target) - c * p.liftV;
      p.liftV += accel * dt;
      p.liftY += p.liftV * dt;
      p.tracked.liftY = p.liftY;
    }
  });

  sections.push({ el: stylesEl, world: styles, top: offsetTop(stylesEl), spawn: spawnStyles, spawned: false });

  // =====================================================================
  // RATES
  // =====================================================================
  const ratesEl = document.getElementById("rates") as HTMLElement;
  const ratesH = ratesEl.clientHeight;
  const rates = newSectionWorld(ratesH);
  worlds.push(rates);

  const numEl = (text: string) => {
    const el = span("rate-num price-bar section-body", text);
    el.style.fontSize = `${stacked ? vw * 0.14 : vw * 0.1}px`;
    return el;
  };

  // A price bar lands on an invisible ledge at restCenterY, above the RATES
  // headline. Its solid ink bar (CSS) plus a higher z-index keep it legible and
  // on top of the headline — never behind it.
  const dropPriceBar = (
    text: string,
    restCenterY: number,
    angle: number,
    dropDist: number,
  ): TrackedBody => {
    const el = numEl(text);
    ratesEl.appendChild(el);
    const r = el.getBoundingClientRect();
    const cx = vw * 0.5;
    // Private group pairs THIS price to its OWN ledge, so it can't come to rest
    // on the other price's ledge (both are CAT_PRICE_LEDGE).
    const group = groupSeq++;
    addStrip(rates, cx, restCenterY + r.height / 2, r.width + 40, {
      group,
      category: CAT_PRICE_LEDGE,
      mask: 0,
    });
    const { body } = createBody(el, "DEAD", {
      x: cx,
      y: restCenterY - dropDist,
      angle,
      width: r.width,
      height: r.height,
      readable: true,
      collisionFilter: { group, category: CAT_PRICE, mask: CAT_TAG },
    });
    const tracked: TrackedBody = { body, el, width: r.width, height: r.height };
    rates.track(tracked);
    return tracked;
  };

  const spawnRates = async (d: Driver) => {
    // headline — DEAD, lands on its own strip, lower on the section so the two
    // price bars have room to sit above it
    const head = headEl("RATES");
    ratesEl.appendChild(head);
    sizeToWidth(head, stacked ? vw * 0.84 : vw * 0.58, vh * 0.24);
    dropItem(rates, ratesEl, head, "DEAD", vw * 0.5, ratesH * 0.54, 0.015, 260);
    await d.settle();

    // BUILD + MAINTAIN prices — each lands on its ledge, stacked above the
    // headline, a [DRAFT] tag riding on top of each.
    const buildNum = dropPriceBar("$1,800", ratesH * 0.26, -0.02, 200);
    await d.settle();
    const maintNum = dropPriceBar("$150/MO", ratesH * 0.46, 0.02, 200);
    await d.settle();

    for (const [num, jitter] of [[buildNum, -0.3], [maintNum, 0.28]] as const) {
      dropRider(
        rates, ratesEl, span("rider-tag section-body", "[DRAFT — SET REAL PRICE]"),
        num.body.position.x + num.width * 0.12, num.body.position.y - num.height / 2 - 10, jitter,
      );
      await d.wait(90);
    }
    await d.settle();

    // BUILD / MAINTAIN copy lines below the headline
    const buildCol = stacked ? vw * 0.5 : vw * 0.34;
    const maintCol = stacked ? vw * 0.5 : vw * 0.66;
    dropItem(
      rates, ratesEl,
      span("rate-line section-body", "One site. Designed, built, live. Yours outright."),
      "STANDARD", buildCol, ratesH * (stacked ? 0.78 : 0.8), 0.01, 200,
    );
    await d.wait(160);
    dropItem(
      rates, ratesEl,
      span("rate-line section-body", "Updates, backups, fixes. We answer the phone."),
      "STANDARD", maintCol, ratesH * (stacked ? 0.84 : 0.8), -0.01, 200,
    );
    await d.wait(160);

    // the only serif on the page so far
    dropItem(
      rates, ratesEl,
      span("rate-aside section-body", "No invoices you need a lawyer to read."),
      "STANDARD", vw * 0.5, ratesH * 0.91, 0.015, 200,
    );
    await d.settle();
  };

  sections.push({ el: ratesEl, world: rates, top: offsetTop(ratesEl), spawn: spawnRates, spawned: false });

  // =====================================================================
  // CONTACT — the still room. No world, no physics, ever.
  // =====================================================================
  const contactEl = document.getElementById("contact") as HTMLElement;
  const contactInner = contactEl.querySelector(".contact-inner") as HTMLElement;
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            contactInner.classList.add("revealed");
            io.disconnect();
          }
        }
      },
      { threshold: 0.15 },
    );
    io.observe(contactEl);
  } else {
    contactInner.classList.add("revealed");
  }
  sections.push({ el: contactEl, top: offsetTop(contactEl), spawn: async () => {}, spawned: true });

  // --- scroll force on every physics section (never CONTACT) ---
  if (!reduced && lenis) {
    for (const s of sections) {
      if (!s.world) continue;
      const sTop = s.top;
      const sBottom = sTop + s.el.clientHeight;
      attachScrollForce(s.world!, lenis, {
        deadzone: 18,
        impulseScale: { HEAVY: 0.01, STANDARD: 0.03, LIGHT: 0.06 },
        maxKick: 6,
        throttleMs: 120,
        isActive: (scrollY) => scrollY + vh > sTop && scrollY < sBottom,
      });
    }
  }

  return {
    worlds,
    onFrame(dt) {
      for (const f of frameHooks) f(dt);
    },
    checkTriggers(scrollY) {
      for (const s of sections) {
        if (s.spawned || !s.world) continue;
        if (scrollY + vh * 0.8 >= s.top) {
          s.spawned = true;
          void s.spawn(makeDriver(s.world, false));
        }
      }
    },
    async spawnAllImmediate() {
      for (const s of sections) {
        if (s.spawned || !s.world) continue;
        s.spawned = true;
        await s.spawn(makeDriver(s.world, true));
      }
    },
    counts() {
      let tracked = 0;
      let awake = 0;
      for (const w of worlds) {
        tracked += w.trackedCount();
        awake += w.awakeCount();
      }
      return { tracked, awake };
    },
  };
}
