// The WORK deck: five plates clipped to a horizontal gantry rail.
//
// Not a carousel. There are no dots, no arrows, no auto-advance and no
// featured centre slot. The rail is a loop of heavy plates you spin by hand:
// drag or flick it and it coasts under friction until it stops, and the plates
// swing on their hangers while the rail accelerates and brakes.
//
// Each plate carries a live, inert, scaled-down iframe of the demo page it
// links to, mounted only while the plate is near the viewport. The plates are
// real <a> links, so with no JS the section is a plain horizontal strip that
// still opens every demo; here we intercept the click and grow the plate into
// a full-viewport takeover instead.
import type Lenis from "lenis";

const RAIL_FRICTION = 2.1; // e-folding rate (1/s) of the coast after release
const STOP_SPEED = 6; // px/s — below this the rail is stopped, not crawling
const WHEEL_GAIN = 9; // px/s of rail speed per unit of horizontal wheel delta
const MAX_SPEED = 5200; // px/s — a flick can be hard, but not unreadable

// Motorised pull used when the keyboard steps the rail: critically damped, so
// the rail drives to the focused plate and stops dead. Not an ease.
const SNAP_K = 190;
const SNAP_C = 2 * Math.sqrt(SNAP_K);

// Plate sway. A plate on a short wire is a stiff pendulum: the rail's
// acceleration drives it, its own spring pulls it back, and it damps out.
const SWAY_K = 49; // (rad/s)^2 — ~0.9s natural period
const SWAY_C = 1.7; // light damping: it swings a few times, then stops
const SWAY_COUPLE = 4.2e-4; // rad per px/s^2 of rail acceleration
const SWAY_MAX = 0.09; // rad — hard limit so a violent flick stays believable

// Charter hover spring (mass 1, stiffness 900, damping 40).
const LIFT_K = 900;
const LIFT_C = 40;
const LIFT_PX = 7;

// Mount window, in multiples of a plate width beyond each viewport edge. Both
// windows must stay narrower than the loop itself, or nothing ever leaves them
// and every demo stays loaded. Hysteresis + dwell times below keep a fast spin
// from thrashing iframes in and out of the document.
const MOUNT_MARGIN = 0.8;
const UNMOUNT_MARGIN = 1.25;
/** Rail pitch, in plate widths. Five plates at this pitch make a loop longer
 * than the unmount window, which is what lets plates actually drop off it. */
const PITCH = 1.52;
const MOUNT_DWELL_MS = 180;
const UNMOUNT_DWELL_MS = 1200;

const TAKEOVER_MS = 450;
/** Stepping demo to demo inside the full view is a hard cut, not a transition. */
const STEP_CUT_MS = 90;

/** Tap vs spin. Under this much travel and this quick, a press is a tap and
 * opens the plate; anything looser is a drag and only moves the rail. Real
 * pointers jitter a few px on the way down, so the slop cannot be zero. */
const TAP_SLOP_PX = 6;
const TAP_MS = 300;

/** Per-plate art direction: uneven hang and uneven angle, so the row reads as
 * five things clipped to a rail by hand. Mirrored in site.css so the no-JS and
 * reduced-motion strips hang the same way. */
const WIRE_PX = [30, 74, 14, 58, 40, 66];
const BASE_DEG = [-2.1, 1.4, -0.8, 2.6, -1.7, 0.9];

interface Plate {
  hanger: HTMLElement;
  swing: HTMLElement;
  link: HTMLAnchorElement;
  view: HTMLElement;
  index: number;
  base: number; // radians
  sway: number;
  swayVel: number;
  swayK: number;
  lift: number;
  liftVel: number;
  liftTarget: number;
  frame: HTMLIFrameElement | null;
  inSince: number; // performance.now() when it entered the mount window
  outSince: number; // ...or left the unmount window; 0 = not pending
}

export interface DeckApi {
  onFrame(dtSec: number): void;
}

export function buildDeck(reduced: boolean, lenis: Lenis | null): DeckApi {
  const rail = document.getElementById("deck-rail");
  const stage = rail?.parentElement;
  if (!rail || !stage) return { onFrame() {} };

  const hangers = Array.from(rail.querySelectorAll<HTMLElement>(".deck-hanger"));

  const plates: Plate[] = hangers.map((hanger, i) => {
    const swing = hanger.querySelector<HTMLElement>(".deck-swing")!;
    const link = hanger.querySelector<HTMLAnchorElement>(".deck-plate")!;
    const view = hanger.querySelector<HTMLElement>(".deck-view")!;
    const wire = hanger.querySelector<HTMLElement>(".deck-wire")!;
    wire.style.height = `${WIRE_PX[i % WIRE_PX.length]}px`;
    return {
      hanger,
      swing,
      link,
      view,
      index: i,
      base: (BASE_DEG[i % BASE_DEG.length] * Math.PI) / 180,
      sway: 0,
      swayVel: 0,
      // detune each plate so the row never sways in lockstep
      swayK: SWAY_K * (0.86 + i * 0.07),
      lift: 0,
      liftVel: 0,
      liftTarget: 0,
      frame: null,
      inSince: 0,
      outSince: 0,
    };
  });

  let vw = window.innerWidth;
  let plateW = plates[0].hanger.offsetWidth || vw * 0.3;
  let spacing = plateW * PITCH;
  let total = spacing * plates.length;
  let centerX = (vw - plateW) / 2;

  const measure = () => {
    vw = window.innerWidth;
    plateW = plates[0].hanger.offsetWidth || vw * 0.3;
    spacing = plateW * PITCH;
    total = spacing * plates.length;
    centerX = (vw - plateW) / 2;
  };
  window.addEventListener("resize", measure);

  // --- preview mounting -------------------------------------------------

  let sectionNear = false;

  const mount = (p: Plate) => {
    if (p.frame) return;
    const f = document.createElement("iframe");
    // The preview is a real render of the demo at desktop size, scaled down —
    // never a screenshot, so it can never drift out of date.
    f.width = "1440";
    f.height = "900";
    f.loading = "lazy";
    f.tabIndex = -1;
    f.setAttribute("aria-hidden", "true");
    f.setAttribute("scrolling", "no");
    f.src = p.link.getAttribute("href")!;
    f.style.transform = `scale(${p.view.clientWidth / 1440})`;
    p.view.appendChild(f);
    p.frame = f;
  };

  const unmount = (p: Plate) => {
    if (!p.frame) return;
    p.frame.remove();
    p.frame = null;
  };

  /** Is the deck close enough to be worth loading? One rect read, throttled —
   * cheaper than it looks, and unlike an observer it needs no compositing. */
  let nearCheckedAt = 0;
  const refreshNear = () => {
    const r = stage.getBoundingClientRect();
    const vh = window.innerHeight;
    sectionNear = r.bottom > -vh * 0.4 && r.top < vh * 1.4;
  };

  const updateMounts = (now: number) => {
    if (now - nearCheckedAt > 250) {
      nearCheckedAt = now;
      refreshNear();
    }
    for (const p of plates) {
      if (!sectionNear) {
        unmount(p);
        p.inSince = 0;
        p.outSince = 0;
        continue;
      }
      const x = plateX(p.index);
      const inWindow = x + plateW > -plateW * MOUNT_MARGIN && x < vw + plateW * MOUNT_MARGIN;
      const outWindow = x + plateW < -plateW * UNMOUNT_MARGIN || x > vw + plateW * UNMOUNT_MARGIN;

      if (inWindow) {
        p.outSince = 0;
        if (!p.inSince) p.inSince = now;
        if (!p.frame && now - p.inSince >= MOUNT_DWELL_MS) mount(p);
      } else {
        p.inSince = 0;
        if (outWindow) {
          if (!p.outSince) p.outSince = now;
          if (p.frame && now - p.outSince >= UNMOUNT_DWELL_MS) unmount(p);
        } else {
          p.outSince = 0;
        }
      }
    }
  };

  // Reduced motion has no frame loop to hang the mount check on, so the static
  // strip watches for itself. Still nothing loads until the deck is approaching.
  if (reduced) {
    const syncStatic = () => {
      refreshNear();
      for (const p of plates) (sectionNear ? mount : unmount)(p);
    };
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(syncStatic, { rootMargin: "40% 0px" }).observe(stage);
    }
    let queued = false;
    addEventListener(
      "scroll",
      () => {
        if (queued) return;
        queued = true;
        setTimeout(() => {
          queued = false;
          syncStatic();
        }, 200);
      },
      { passive: true },
    );
    syncStatic();
  }

  // --- takeover ---------------------------------------------------------

  let takeover: HTMLElement | null = null;
  let frame: HTMLIFrameElement | null = null;
  let hud: HTMLElement | null = null;
  let countEl: HTMLElement | null = null;
  let openedAt = -1; // the plate the view was entered from
  let current = -1; // the demo now on screen (arrows move this, not the rail)
  let closing = false;
  let lockedScrollY = 0;
  // set by a real spin so the click that ends the drag never opens a plate
  let suppressClick = false;
  // set when a tap already opened the plate on pointerup, so the click that
  // follows only has to stop the browser navigating to the demo's own URL
  let tapHandled = false;
  /** Live-mode only: snap the rail so plate i is centred, with no animation.
   * Assigned once the rail's state exists further down. */
  let jumpRailTo: ((i: number) => void) | null = null;

  /** Maps the full viewport back down onto a plate's rect. The panel starts
   * here and is released to nothing, so the plate grows into the page. Uniform
   * scale, so the demo never squashes on the way. */
  const plateTransform = (link: HTMLElement) => {
    const rect = link.getBoundingClientRect();
    const s = rect.width / vw;
    const vh = window.innerHeight;
    return `translate(${rect.left}px, ${rect.top + rect.height / 2 - (vh * s) / 2}px) scale(${s})`;
  };

  const label = (i: number) => plates[i].link.querySelector(".deck-label")?.textContent ?? "Demo";

  const showDemo = (i: number, hard: boolean) => {
    current = i;
    if (countEl) countEl.textContent = `${String(i + 1).padStart(2, "0")} / 0${plates.length}`;
    if (!frame) return;
    frame.title = label(i);
    if (!hard) {
      frame.src = plates[i].link.getAttribute("href")!;
      return;
    }
    // Stepping between demos is a cut, not a crossfade: the ink panel shows for
    // a beat while the next world loads, then it is simply there.
    frame.style.opacity = "0";
    frame.src = plates[i].link.getAttribute("href")!;
    const reveal = () => {
      frame!.style.opacity = "1";
      frame!.removeEventListener("load", reveal);
    };
    frame.addEventListener("load", reveal);
    window.setTimeout(reveal, STEP_CUT_MS * 3); // never leave it hidden
  };

  const step = (delta: number) => {
    if (!takeover || closing) return;
    showDemo((current + delta + plates.length) % plates.length, true);
  };

  const buildHud = () => {
    const el = document.createElement("div");
    el.className = "deck-hud";
    el.innerHTML = `
      <div class="deck-hud-corner">
        <button class="deck-hud-btn deck-hud-back" type="button">&#8592; BACK</button>
        <span class="deck-hud-count" aria-live="polite"></span>
      </div>
      <button class="deck-hud-btn deck-hud-arrow deck-hud-prev" type="button" aria-label="Previous demo">&#8592;</button>
      <button class="deck-hud-btn deck-hud-arrow deck-hud-next" type="button" aria-label="Next demo">&#8594;</button>`;
    el.querySelector(".deck-hud-back")!.addEventListener("click", close);
    el.querySelector(".deck-hud-prev")!.addEventListener("click", () => step(-1));
    el.querySelector(".deck-hud-next")!.addEventListener("click", () => step(1));
    countEl = el.querySelector(".deck-hud-count");
    return el;
  };

  const open = (p: Plate) => {
    if (takeover) return;
    openedAt = p.index;
    const start = plateTransform(p.link);

    const panel = document.createElement("div");
    panel.className = "deck-takeover";
    const f = document.createElement("iframe");
    panel.appendChild(f);
    document.body.appendChild(panel);
    takeover = panel;
    frame = f;

    // The overlay is a sibling of the panel, not a child: it must not scale up
    // with it, and it has to sit above the demo at every moment.
    hud = buildHud();
    document.body.appendChild(hud);

    // Freeze the page underneath and remember where it was.
    lockedScrollY = window.scrollY;
    document.documentElement.classList.add("deck-open");
    lenis?.stop();

    showDemo(p.index, false);

    if (!reduced) {
      panel.style.transform = start;
      void panel.offsetWidth; // commit the start transform before releasing it
      panel.style.transition = `transform ${TAKEOVER_MS}ms cubic-bezier(0.5, 0, 0.1, 1)`;
      panel.style.transform = "translate(0px, 0px) scale(1)";
    }

    // Once it has finished growing, drop the transform entirely. A panel still
    // carrying a scale is a panel that can render the demo at anything but 1:1;
    // with no transform at all, inset:0 is exactly the viewport.
    const settle = () => {
      if (takeover !== panel || closing) return;
      panel.style.transition = "";
      panel.style.transform = "none";
      panel.classList.add("full");
      (hud?.querySelector(".deck-hud-back") as HTMLElement | null)?.focus();
    };
    window.setTimeout(settle, reduced ? 0 : TAKEOVER_MS + 20);
  };

  const close = () => {
    const panel = takeover;
    if (!panel || closing) return;
    closing = true;

    // Arrows may have walked away from the plate we came in on; land back on
    // whichever demo the visitor ended on. Untouched index, untouched rail.
    const target = current >= 0 ? current : openedAt;
    if (target !== openedAt) jumpRailTo?.(target);
    const link = plates[target]?.link ?? null;

    // Let the page move again, exactly where it was left.
    document.documentElement.classList.remove("deck-open");
    window.scrollTo(0, lockedScrollY);
    lenis?.start();
    lenis?.scrollTo(lockedScrollY, { immediate: true });

    hud?.remove();
    hud = null;
    countEl = null;

    const done = () => {
      panel.remove();
      takeover = null;
      frame = null;
      closing = false;
      current = -1;
      openedAt = -1;
      link?.focus();
    };

    if (reduced || !link) {
      done();
      return;
    }
    panel.classList.remove("full");
    panel.style.transition = `transform ${TAKEOVER_MS}ms cubic-bezier(0.5, 0, 0.1, 1)`;
    panel.style.transform = plateTransform(link);
    window.setTimeout(done, TAKEOVER_MS);
  };

  // A demo never draws its own controls while framed — the overlay owns them —
  // but a standalone copy can still ask to be let out, so honour the message.
  window.addEventListener("message", (e) => {
    const data = e.data as { heft?: string } | null;
    if (data && data.heft === "back") close();
  });

  // Keys for the full view. Left/Right step demos here; the rail's own arrow
  // handling stands down while a demo is up, so the two never both fire.
  window.addEventListener("keydown", (e) => {
    if (!takeover) return;
    if (e.key === "Escape") {
      close();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    }
  });

  // The plates are real links, so this handler covers the paths that produce a
  // click without a pointer: Enter on a focused plate, assistive activation, and
  // the reduced-motion strip (which has no drag logic at all). Pointer taps are
  // opened on pointerup instead — see endDrag — because a captured or delayed
  // click is not something to rely on, especially on touch.
  for (const p of plates) {
    p.link.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return; // open in a new tab
      e.preventDefault(); // never navigate in place; the overlay is the demo view
      if (suppressClick) {
        suppressClick = false; // that was the end of a spin
        return;
      }
      if (tapHandled) {
        tapHandled = false; // pointerup already opened it
        return;
      }
      open(p);
    });
  }

  // --- reduced motion: a static strip, and we are done ------------------

  if (reduced) return { onFrame() {} };

  // --- rail state -------------------------------------------------------

  let offset = 0;
  let vel = 0;
  let prevVel = 0;
  let snapTarget: number | null = null;

  /** Screen x of plate i, wrapped to whichever copy of the loop is nearest the
   * viewport — this is what makes the rail endless with only five elements. */
  function plateX(i: number): number {
    const raw = i * spacing - offset;
    return raw - total * Math.round((raw - centerX) / total);
  }

  /** Shortest signed distance from the current offset to the one that parks
   * plate i in the middle of the viewport. */
  const snapDelta = (i: number) => {
    let d = i * spacing - centerX - offset;
    d -= total * Math.round(d / total);
    return d;
  };

  const centerPlate = (i: number) => {
    snapTarget = offset + snapDelta(i);
  };

  /** Write the rail to the DOM. Called every frame, and once more whenever the
   * rail is snapped outside the loop so a measurement taken straight afterwards
   * sees where the plates actually are. */
  const renderPlates = () => {
    for (const p of plates) {
      p.hanger.style.transform = `translate3d(${plateX(p.index)}px, 0, 0)`;
      p.swing.style.transform = `rotate(${p.base + p.sway}rad)`;
      p.link.style.transform = `translate3d(0, ${-p.lift}px, 0)`;
    }
  };

  // The full view can walk away from the plate it was opened from. Landing back
  // on the rail must put that plate under the shrinking panel, so snap rather
  // than spring — the rail is behind a full-screen overlay, nobody sees it move.
  jumpRailTo = (i: number) => {
    offset += snapDelta(i);
    snapTarget = null;
    vel = 0;
    prevVel = 0;
    renderPlates();
  };

  // --- drag / flick -----------------------------------------------------

  let dragging = false;
  let dragTarget = 0;
  let pointerId = -1;
  let lastX = 0;
  let downPlate: Plate | null = null;
  let downOriginX = 0;
  let downOriginY = 0;
  let downTime = 0;
  let moved = 0; // straight-line distance from where the pointer went down

  // NOTE: deliberately NO setPointerCapture here. Capturing the pointer on the
  // stage retargets the whole compat event sequence — including `click` — to the
  // stage, and the plates are its DESCENDANTS, so a click retargeted upward can
  // never reach them and no plate would ever open. The drag survives the pointer
  // leaving the stage by listening on `window` instead, which costs nothing.
  stage.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || takeover) return;
    suppressClick = false; // a spin that ended off a plate must not linger
    tapHandled = false;
    dragging = true;
    pointerId = e.pointerId;
    lastX = e.clientX;
    downOriginX = e.clientX;
    downOriginY = e.clientY;
    downTime = e.timeStamp || performance.now();
    moved = 0;
    dragTarget = offset;
    snapTarget = null;
    // Whose plate is under the finger? pointerdown is not retargeted, so this is
    // the real element — and it is the only reliable way to know after the fact.
    const t = e.target as Node | null;
    downPlate = (t && plates.find((p) => p.link.contains(t))) || null;
    stage.classList.add("dragging");
  });

  addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    // A mouse released outside the window never sends pointerup; if the button
    // is gone, stop following it rather than dragging the rail with no button.
    if (e.pointerType === "mouse" && e.buttons === 0) {
      endDrag(e);
      return;
    }
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    moved = Math.hypot(e.clientX - downOriginX, e.clientY - downOriginY);
    // pointer right → plates follow right → the rail's offset falls
    dragTarget -= dx;
  });

  /** A press that barely moved and did not linger is a TAP: it opens the plate
   * it landed on. Anything else is a spin — the rail keeps its momentum and the
   * click that follows is swallowed. */
  const endDrag = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    stage.classList.remove("dragging");
    pointerId = -1;

    const elapsed = (e.timeStamp || performance.now()) - downTime;
    if (moved < TAP_SLOP_PX && elapsed < TAP_MS) {
      vel = 0; // a tap must not fling the rail on the way out
      if (downPlate) {
        tapHandled = true; // the click that follows has nothing left to do
        open(downPlate);
      }
    } else {
      // Only real MOVEMENT swallows the click. A press that stayed put but took
      // its time is not a drag: let the click through to the plate handler and
      // open it, so a slow, deliberate click still works.
      suppressClick = moved >= TAP_SLOP_PX;
      vel = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, vel));
    }
    downPlate = null;
  };
  addEventListener("pointerup", endDrag);
  // A cancel (the browser took over for a vertical page scroll, say) is neither
  // a tap nor a throw — just let go of the rail.
  addEventListener("pointercancel", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    stage.classList.remove("dragging");
    pointerId = -1;
    downPlate = null;
  });

  // Trackpad / horizontal wheel drives the same rail. Vertical wheel is left
  // alone so the page still scrolls normally over the deck.
  stage.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      snapTarget = null;
      vel = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, vel + e.deltaX * WHEEL_GAIN));
    },
    { passive: false },
  );

  // --- keyboard ---------------------------------------------------------

  rail.addEventListener("keydown", (e) => {
    if (takeover) return; // the full view owns the arrow keys while it is up
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    const from = plates.findIndex((p) => p.link === document.activeElement);
    if (from < 0) return;
    e.preventDefault();
    const next = (from + dir + plates.length) % plates.length;
    plates[next].link.focus({ preventScroll: true });
    centerPlate(next);
  });

  for (const p of plates) {
    p.link.addEventListener("mouseenter", () => (p.liftTarget = LIFT_PX));
    p.link.addEventListener("mouseleave", () => (p.liftTarget = 0));
    p.link.addEventListener("focus", () => {
      p.liftTarget = LIFT_PX;
      // Tabbing to an off-screen plate brings the rail round to it. Only for
      // keyboard focus — a click must leave the rail exactly where it is, so
      // that closing the demo returns to the same view.
      if (p.link.matches(":focus-visible") && Math.abs(snapDelta(p.index)) > plateW * 0.6) {
        centerPlate(p.index);
      }
    });
    p.link.addEventListener("blur", () => (p.liftTarget = 0));
  }

  // --- frame ------------------------------------------------------------

  const onFrame = (dt: number) => {
    if (dt <= 0) return;

    if (dragging) {
      const raw = (dragTarget - offset) / dt;
      vel += (raw - vel) * Math.min(1, dt * 26); // smooth out pointer jitter
      offset = dragTarget;
    } else if (snapTarget !== null) {
      vel += (-SNAP_K * (offset - snapTarget) - SNAP_C * vel) * dt;
      offset += vel * dt;
      if (Math.abs(offset - snapTarget) < 0.4 && Math.abs(vel) < 10) {
        offset = snapTarget;
        vel = 0;
        snapTarget = null;
      }
    } else if (vel !== 0) {
      offset += vel * dt;
      vel *= Math.exp(-RAIL_FRICTION * dt);
      if (Math.abs(vel) < STOP_SPEED) {
        vel = 0;
        offset = ((offset % total) + total) % total; // keep the numbers small
      }
    }

    const accel = Math.max(-40000, Math.min(40000, (vel - prevVel) / dt));
    prevVel = vel;

    for (const p of plates) {
      // pendulum on its hanger, driven by the rail's acceleration
      const a = -p.swayK * p.sway - SWAY_C * p.swayVel - accel * SWAY_COUPLE;
      p.swayVel += a * dt;
      p.sway = Math.max(-SWAY_MAX, Math.min(SWAY_MAX, p.sway + p.swayVel * dt));

      // charter hover spring
      p.liftVel += (-LIFT_K * (p.lift - p.liftTarget) - LIFT_C * p.liftVel) * dt;
      p.lift += p.liftVel * dt;
    }

    renderPlates();
    updateMounts(performance.now());
  };

  return { onFrame };
}
