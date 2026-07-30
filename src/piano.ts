// The falling cascade in the RATES → CONTACT void: five heavy objects (piano +
// fridge, cabinet, armchair, bathtub) driven by scroll progress across a pinned
// section. Each has its own lane, timing window, rotation and size (from data-*)
// so they read as individual falling objects, not a row or a clump. One shared
// velocity blur keeps five simultaneous filters cheap. Reduced-motion / no-JS
// get a static frozen cascade. Decorative throughout.
import type Lenis from "lenis";

const SVG_NS = "http://www.w3.org/2000/svg";
// scroll velocity → vertical blur px. Scaled up a little for the 2× objects so
// the smear stays proportional to their size, but deliberately under 2× so it
// reads as motion rather than a wash.
const BLUR_SCALE_1X = 0.45;
const BLUR_MAX_1X = 22;
const BLUR_BIG = 1.55;

interface Obj {
  wrap: HTMLElement;
  img: HTMLElement;
  lane: number;
  p0: number;
  p1: number;
  rot: number;
  r: number; // frozen local-progress for reduced motion
}

export interface PianoApi {
  onFrame(): void;
  refresh(): void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function buildPiano(reduced: boolean, lenis: Lenis | null, vh: number): PianoApi {
  const section = document.getElementById("pianovoid");
  const stage = section?.querySelector<HTMLElement>(".piano-stage");
  const wraps = stage ? [...stage.querySelectorAll<HTMLElement>(".fall-wrap")] : [];
  if (!section || !stage || !wraps.length) return { onFrame() {}, refresh() {} };

  const objs: Obj[] = wraps.map((wrap) => ({
    wrap,
    img: wrap.querySelector<HTMLElement>(".fall-obj")!,
    lane: parseFloat(wrap.dataset.lane || "50"),
    p0: parseFloat(wrap.dataset.p0 || "0"),
    p1: parseFloat(wrap.dataset.p1 || "1"),
    rot: parseFloat(wrap.dataset.rot || "300"),
    r: parseFloat(wrap.dataset.r || "0.5"),
  }));
  // Static geometry: lane + size come from the data (kept out of the CSS so the
  // five objects can each be tuned independently). Desktop renders them at
  // double scale — at the original size they were too small to read as objects.
  const compact = window.innerWidth < 720;
  const SCALE = compact ? 1 : 2;

  /** Set each object's width, then pull its lane in far enough that the object
   * cannot be clipped by either viewport edge. At 2× the objects are wide
   * enough that a raw lane percentage is no longer safe on its own, and the
   * width resolves through a min() of vh and vw, so this has to be measured
   * rather than computed. */
  const placeLanes = () => {
    for (const o of objs) {
      const size = parseFloat(o.wrap.dataset.size || "30") * SCALE;
      o.wrap.style.width = `min(${size}vh, ${Math.round(size * 1.6)}vw)`;
    }
    const vwPx = window.innerWidth;
    for (const o of objs) {
      const halfPct = ((o.wrap.offsetWidth || vwPx * 0.2) / 2 / vwPx) * 100;
      const margin = 1.5; // never let an edge kiss the viewport
      const lo = Math.min(50, halfPct + margin);
      const hi = Math.max(50, 100 - halfPct - margin);
      o.wrap.style.left = `${Math.min(hi, Math.max(lo, o.lane)).toFixed(2)}%`;
    }
  };
  placeLanes();

  // fall pose: centre travels from just above the viewport to just below it
  const fall = (o: Obj, lp: number) => {
    const h = o.wrap.offsetHeight || vh * 0.6;
    const cy = -h * 0.6 + lp * (vh + h * 1.2);
    o.wrap.style.transform = `translate(-50%, ${(cy - h / 2).toFixed(1)}px)`;
    o.img.style.transform = `rotate(${(lp * o.rot).toFixed(1)}deg)`;
  };

  if (reduced) {
    // frozen cascade: spread the objects across the static void at staggered
    // heights and rotations (re-run on load once the images have measured)
    const place = () => {
      const stageH = section.offsetHeight;
      for (const o of objs) {
        const h = o.wrap.offsetHeight || vh * 0.6;
        const y = o.r * Math.max(0, stageH - h);
        o.wrap.style.transform = `translate(-50%, ${y.toFixed(1)}px)`;
        o.img.style.transform = `rotate(${(o.r * o.rot).toFixed(1)}deg)`;
      }
    };
    place();
    return {
      onFrame() {},
      refresh() {
        placeLanes();
        place();
      },
    };
  }

  // one shared screen-vertical Gaussian blur for all five wraps
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.setAttribute("aria-hidden", "true");
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = "pianoBlur";
  // The blur is vertical-only (stdDeviation "0 N"), so horizontal padding on the
  // filter region is pixels rasterised for nothing. At 2× the objects that waste
  // is four times what it was, so the region is trimmed to what the smear
  // actually needs: a sliver either side, generous room above and below.
  filter.setAttribute("x", "-4%");
  filter.setAttribute("y", "-22%");
  filter.setAttribute("width", "108%");
  filter.setAttribute("height", "144%");
  const gb = document.createElementNS(SVG_NS, "feGaussianBlur");
  gb.setAttribute("edgeMode", "duplicate");
  gb.setAttribute("stdDeviation", "0 0");
  filter.appendChild(gb);
  svg.appendChild(filter);
  document.body.appendChild(svg);

  let top = 0;
  let height = 0;
  const refresh = () => {
    top = section.getBoundingClientRect().top + window.scrollY;
    height = section.offsetHeight;
    placeLanes(); // widths and clamped lanes are viewport-dependent
  };
  refresh();

  const blurScale = compact ? BLUR_SCALE_1X : BLUR_SCALE_1X * BLUR_BIG;
  const blurMax = compact ? BLUR_MAX_1X : BLUR_MAX_1X * BLUR_BIG;

  let lastScroll = window.scrollY;
  let blurActive = false;

  const onFrame = () => {
    const scrollY = window.scrollY;
    const p = clamp01((scrollY - top) / Math.max(1, height - vh));
    for (const o of objs) {
      fall(o, clamp01((p - o.p0) / Math.max(0.001, o.p1 - o.p0)));
    }

    // velocity → shared vertical blur (idle = crisp)
    const vel = lenis ? Math.abs(lenis.velocity) : Math.abs(scrollY - lastScroll);
    lastScroll = scrollY;
    const n = Math.min(vel * blurScale, blurMax);
    if (n > 0.6) {
      gb.setAttribute("stdDeviation", `0 ${n.toFixed(2)}`);
      if (!blurActive) {
        for (const o of objs) o.wrap.style.filter = "url(#pianoBlur)";
        blurActive = true;
      }
    } else if (blurActive) {
      for (const o of objs) o.wrap.style.filter = "none";
      blurActive = false;
    }
  };

  return { onFrame, refresh };
}
