import Lenis from "lenis";
import { buildHero } from "./hero";
import { buildNav } from "./nav";
import { buildSections } from "./sections";
import { buildDeck } from "./deck";
import { buildPiano } from "./piano";
import { buildWhoVideo } from "./whoVideo";
import { attachHoverLift } from "./hoverLift";
import { makeDriver } from "./driver";
import { attachScrollForce } from "./physics/scrollForce";
import type { HeftWorld } from "./physics/world";

const domReady = () =>
  new Promise<void>((resolve) => {
    if (document.readyState !== "loading") resolve();
    else document.addEventListener("DOMContentLoaded", () => resolve());
  });

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Dev-only escape hatch. Some QA surfaces (offscreen panes, headless shells)
 * never composite, so requestAnimationFrame never fires and the whole site
 * stalls before first paint — nothing falls and nothing can be inspected.
 * `?pump=1` drives the very same loop off a timer instead, so the live
 * (non-reduced) world can be stepped and measured. Stripped from production.
 */
function installFramePump() {
  const pending = new Map<number, FrameRequestCallback>();
  let seq = 0;
  window.requestAnimationFrame = (cb) => {
    pending.set(++seq, cb);
    return seq;
  };
  window.cancelAnimationFrame = (id) => void pending.delete(id);
  setInterval(() => {
    const due = [...pending.values()];
    pending.clear();
    const now = performance.now();
    for (const cb of due) cb(now);
  }, 16);
}

async function boot() {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("pump")) {
    installFramePump();
  }
  await domReady();
  // Letter metrics come from the real faces; wait for them (font-display:
  // block keeps the fallbacks invisible meanwhile), with a cap so a missing
  // file can't stall the page forever.
  await Promise.race([
    Promise.all([
      document.fonts.load("1rem Tanker"),
      document.fonts.load('1rem "Martian Mono"'),
      document.fonts.load('italic 1rem "Gambarino"'),
    ]),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
  // Physics initializes after first paint: give the bare concrete one frame.
  await nextFrame();

  // dev-only override so the reduced-motion path can be exercised in a browser
  // that can't emulate the media query; inert in production builds.
  const forcedReduced =
    import.meta.env.DEV && new URLSearchParams(location.search).has("reduced");
  const reduced =
    forcedReduced || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) document.documentElement.classList.add("reduced");
  const lenis = reduced ? null : new Lenis({ autoRaf: false });
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const hero = buildHero();
  const nav = buildNav(reduced, lenis);
  const sections = buildSections(reduced, lenis, vw, vh);
  // WORK's hanging rail — its own transform mechanism, not a physics world.
  const deck = buildDeck(reduced, lenis);
  // WHO WE ARE duotoned video (+ affiliation logos); piano now falls in the
  // RATES → CONTACT void.
  buildWhoVideo(reduced);
  // Controls that live outside any physics world still get the charter's hover
  // spring: the PARTNER callout and CONTACT's SEND slab.
  const lifts = attachHoverLift(".who-callout, .form-send", reduced);
  const piano = buildPiano(reduced, lenis, vh);
  const heroDriver = makeDriver(hero.world, reduced);
  const navDriver = makeDriver(nav.world, reduced);

  const allWorlds: HeftWorld[] = [hero.world, nav.world, ...sections.worlds];

  const setLive = (fps: number | null) => {
    let tracked = 0;
    let awake = 0;
    for (const w of allWorlds) {
      tracked += w.trackedCount();
      awake += w.awakeCount();
    }
    // hard cut per charter — instant text swap, no fade
    hero.annAwake.textContent = `${tracked} BODIES / ${awake} AWAKE`;
    hero.annFps.textContent = `FPS ${fps ?? "--"}`;
  };

  if (!reduced) {
    // One rAF loop steps every world and advances Lenis. Idle sleeping worlds
    // cost only a broadphase pass over a handful of static bodies. The loop
    // parks itself when the tab is hidden and resumes on return.
    let last = performance.now();
    let frames = 0;
    let fpsAcc = 0;
    let uiAcc = 0;
    let fps = 0;
    let rafId = 0;
    let hidden = document.hidden;
    const loop = (now: number) => {
      const delta = Math.min(now - last, 33.33);
      last = now;
      const dtSec = delta / 1000;
      lenis!.raf(now);
      sections.onFrame(dtSec); // hover springs, before the sync in step()
      deck.onFrame(dtSec); // spin the WORK rail: momentum, sway, previews
      lifts.onFrame(dtSec); // hover springs outside the physics worlds
      piano.onFrame(); // drive the falling piano against scroll position
      for (const w of allWorlds) w.step(delta);

      frames++;
      fpsAcc += delta;
      uiAcc += delta;
      if (fpsAcc >= 500) {
        fps = Math.round((frames * 1000) / fpsAcc);
        frames = 0;
        fpsAcc = 0;
      }
      if (uiAcc >= 500 && hero.settledOnce()) {
        uiAcc = 0;
        setLive(fps);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        hidden = true;
        cancelAnimationFrame(rafId);
      } else if (hidden) {
        hidden = false;
        last = performance.now(); // avoid a giant catch-up delta on resume
        rafId = requestAnimationFrame(loop);
      }
    });

    attachScrollForce(hero.world, lenis!, {
      deadzone: 18,
      impulseScale: { HEAVY: 0.012, STANDARD: 0.03, LIGHT: 0.06 },
      maxKick: 6,
      throttleMs: 120,
      isActive: (scrollY) => scrollY < vh * 1.4,
    });

    lenis!.on("scroll", ({ scroll }: { scroll: number }) => sections.checkTriggers(scroll));
    sections.checkTriggers(window.scrollY);

    void hero.run(heroDriver);
    hero.lettersSettled.then(async () => {
      await heroDriver.wait(1000);
      void nav.run(navDriver);
    });
  } else {
    // Reduced motion: the same choreography, stepped headlessly — the whole
    // shaft renders pre-settled, art-directed and dense, with no motion.
    await hero.run(heroDriver);
    await nav.run(navDriver);
    await sections.spawnAllImmediate();
    setLive(null);
  }

  // The layout is measured at build time; a real width change needs a rebuild.
  const builtWidth = window.innerWidth;
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    piano.refresh(); // re-measure the section's scroll range
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (Math.abs(window.innerWidth - builtWidth) > 120) location.reload();
    }, 400);
  });
  // the section's offset can shift as fonts/layout settle — re-measure once more
  window.addEventListener("load", () => piano.refresh());

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__heft = {
      hero: hero.world,
      nav: nav.world,
      sections,
      worlds: allWorlds,
      heroApi: hero,
      lenis,
      setLive,
      piano,
    };
  }
}

boot().catch((err) => {
  // Physics failed to initialize — drop the js gate so the CSS falls back to the
  // plain, readable, navigable document instead of a half-built concrete void.
  console.error("HEFT boot failed; degrading to static document", err);
  document.documentElement.classList.remove("js");
});
