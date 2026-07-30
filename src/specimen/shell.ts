// Shared shell for all three specimens: the entry/exit substrate wipe, the
// persistent throwable BACK control, the caption block, and reduced-motion
// detection. Each specimen is its own universe; the shell is the airlock.

export interface Shell {
  stage: HTMLElement;
  posterUrl: string;
  reduced: boolean;
  vw: number;
  vh: number;
  /** Register the engine teardown; run before the exit wipe + navigation. */
  onExit(dispose: () => void): void;
  /** Wipe back to substrate and return to the WORK section of the home world. */
  exit(): void;
}

// Built from BASE_URL rather than hard-coded: a literal "/#work" would leave the
// repo subpath on a GitHub Pages deploy and land on the domain root.
const RETURN_TO = `${import.meta.env.BASE_URL}#work`;
/** Pointer speed (px/frame) past which a BACK drag counts as a throw. */
const THROW_SPEED = 11;

export function initShell(): Shell {
  const body = document.body;
  const stage = document.querySelector<HTMLElement>(".spec-stage")!;
  const posterUrl = body.dataset.poster!;

  const reduced =
    (import.meta.env.DEV && new URLSearchParams(location.search).has("reduced")) ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // caption
  const capId = document.querySelector<HTMLElement>(".cap-id");
  const capDesig = document.querySelector<HTMLElement>(".cap-desig");
  if (capId) capId.textContent = body.dataset.name!;
  if (capDesig) capDesig.textContent = body.dataset.designation!;

  // --- entry wipe: a substrate panel already covering the screen slides off ---
  const wipe = document.createElement("div");
  wipe.className = "spec-wipe";
  body.appendChild(wipe);
  // two frames so the specimen paints under the cover before it lifts
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      wipe.classList.add("wipe-anim");
      wipe.style.transform = "translateX(100%)";
    }),
  );

  let disposeEngine: () => void = () => {};
  let leaving = false;

  const exit = () => {
    if (leaving) return;
    leaving = true;
    disposeEngine();
    // wipe back in from the left, then navigate once it covers the screen
    wipe.classList.add("wipe-anim");
    wipe.style.transform = "translateX(-100%)";
    // reflow so the from-state registers before the covering transition
    void wipe.offsetWidth;
    wipe.style.transform = "translateX(0)";
    let navigated = false;
    const go = () => {
      if (navigated) return;
      navigated = true;
      window.location.href = RETURN_TO;
    };
    wipe.addEventListener("transitionend", go, { once: true });
    setTimeout(go, 650); // fallback if transitionend is missed
  };

  // --- BACK: click, keyboard, or a desktop throw toward centre ---
  const back = document.querySelector<HTMLAnchorElement>(".spec-back")!;
  let dragging = false;
  let vx = 0;
  let vy = 0;
  let lastX = 0;
  let lastY = 0;
  let dragged = false;
  let homeX = 0;
  let homeY = 0;

  const setOffset = (dx: number, dy: number) => {
    back.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  };

  back.addEventListener("pointerdown", (e) => {
    if (reduced) return; // no throw in reduced motion; click still works
    dragging = true;
    dragged = false;
    homeX = e.clientX;
    homeY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    vx = vy = 0;
    back.classList.add("grabbed");
    back.setPointerCapture(e.pointerId);
  });

  back.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    vx = e.clientX - lastX;
    vy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (Math.hypot(e.clientX - homeX, e.clientY - homeY) > 5) dragged = true;
    setOffset(e.clientX - homeX, e.clientY - homeY);
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    back.classList.remove("grabbed");
    const speed = Math.hypot(vx, vy);
    if (speed >= THROW_SPEED) {
      // thrown hard enough — fling it off and return
      exit();
    } else {
      // fell short — snap back to its corner
      back.style.transition = "transform 220ms cubic-bezier(0.2,0.9,0.2,1)";
      setOffset(0, 0);
      setTimeout(() => (back.style.transition = ""), 240);
    }
  };
  back.addEventListener("pointerup", endDrag);
  back.addEventListener("pointercancel", endDrag);

  back.addEventListener("click", (e) => {
    e.preventDefault(); // click (incl. keyboard Enter) returns via the wipe
    if (dragged) return; // a real drag already decided the outcome
    exit();
  });

  return {
    stage,
    posterUrl,
    reduced,
    vw: window.innerWidth,
    vh: window.innerHeight,
    onExit(dispose) {
      disposeEngine = dispose;
    },
    exit,
  };
}

/** Resolve once an image URL is decoded, so the first paint has no blank flash. */
export function preload(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = url;
  });
}
