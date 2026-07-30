// SPECIMEN 03 — REVERSED. Time runs backward with the scroll. The assembled
// stack is cut into object-scaled horizontal bands; scrolling DOWN un-stacks it
// from the top, each band lifting and drifting off-frame, scrubbable and exactly
// reversible on scroll up. The ground stays put.
import { preload, type Shell } from "./shell";

// Object-scaled band boundaries (fractions of image height, top→bottom). Every
// band lifts away by the end — full disassembly leaves only the flat field.
const BOUNDS = [0, 0.2, 0.29, 0.37, 0.49, 0.68, 0.77, 0.85, 1.0];

export async function start(shell: Shell): Promise<() => void> {
  const img = await preload(shell.posterUrl);

  // Sample the field colour from a corner so vacated rows match seamlessly.
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const cx = c.getContext("2d")!;
    cx.drawImage(img, 2, 2, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = cx.getImageData(0, 0, 1, 1).data;
    document.body.style.setProperty("--field", `rgb(${r}, ${g}, ${b})`);
  } catch {
    /* keep the CSS default field colour */
  }

  const poster = `url("${shell.posterUrl}")`;

  // tall scroll room to scrub the disassembly through
  const room = document.createElement("div");
  room.className = "spec-scrollroom";
  room.style.height = `${350}vh`;
  document.body.appendChild(room);

  // one fixed, full-viewport band per object span, clipped to its rows
  const bands: { el: HTMLElement; start: number; driftX: number; rot: number }[] = [];
  const nBands = BOUNDS.length - 1;
  for (let i = 0; i < nBands; i++) {
    const top = BOUNDS[i];
    const bot = BOUNDS[i + 1];
    const el = document.createElement("div");
    el.className = "spec-band";
    Object.assign(el.style, {
      position: "fixed",
      inset: "0",
      background: `${poster} center / contain no-repeat`,
      clipPath: `inset(${top * 100}% 0 ${(1 - bot) * 100}% 0)`,
      willChange: "transform, opacity",
      zIndex: "2",
    });
    shell.stage.appendChild(el);
    // top bands leave first; alternate the drift direction and spin
    const start = (i / nBands) * 0.55;
    bands.push({ el, start, driftX: (i % 2 ? 1 : -1) * (0.25 + 0.12 * i), rot: (i % 2 ? 1 : -1) * (0.15 + 0.05 * i) });
  }

  // readout
  const readout = document.createElement("div");
  readout.className = "spec-readout";
  document.body.appendChild(readout);

  const WINDOW = 0.5; // scroll-fraction each band takes to fully leave
  let raf = 0;
  let W = window.innerWidth;
  let Hpx = window.innerHeight;
  const onResize = () => {
    W = window.innerWidth;
    Hpx = window.innerHeight;
  };
  window.addEventListener("resize", onResize);

  const apply = () => {
    const max = Math.max(1, document.documentElement.scrollHeight - Hpx);
    const p = Math.min(1, Math.max(0, window.scrollY / max));
    for (const b of bands) {
      if (!isFinite(b.start)) continue; // ground band: static
      const lp = Math.min(1, Math.max(0, (p - b.start) / WINDOW));
      const ty = -lp * Hpx * 1.35;
      const tx = lp * b.driftX * W;
      const rot = lp * b.rot;
      b.el.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}rad)`;
      b.el.style.opacity = lp > 0.8 ? String(1 - (lp - 0.8) / 0.2) : "1";
    }
    const assembly = Math.round((1 - p) * 100);
    const arrow = p > 0.001 ? "←" : "→";
    readout.textContent = `ASSEMBLY: ${assembly}%\nTIME: ${arrow}`;
    raf = requestAnimationFrame(apply);
  };
  raf = requestAnimationFrame(apply);

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__spec = {
      apply,
      bandStates: () =>
        bands.map((b) => ({ start: b.start, transform: b.el.style.transform, op: b.el.style.opacity })),
      readout: () => readout.textContent,
    };
  }

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", onResize);
    for (const b of bands) b.el.remove();
    readout.remove();
    room.remove();
  };
}
