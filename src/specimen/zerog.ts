// SPECIMEN 01 — ZERO G. The weightless-office photograph is a single plane
// tumbling in the void at ~0.2rpm; the cursor pushes the medium like a current
// and it eases back to its drift. Cyan mono tags drift independently and wrap
// the frame. Nothing ever comes to rest.
import { preload, type Shell } from "./shell";

const RPM = 0.2;
const ROT_PER_SEC = (RPM * 2 * Math.PI) / 60; // ~0.0209 rad/s

const TAGS = ["G ≈ 0", "MASS: IRRELEVANT HERE", "DRIFT: 0.2 RPM"];

export async function start(shell: Shell): Promise<() => void> {
  const img = await preload(shell.posterUrl);

  const canvas = document.createElement("canvas");
  shell.stage.appendChild(canvas);
  const ctx = canvas.getContext("2d")!;

  let W = 0;
  let H = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  };
  resize();

  // cover-scale the image, plus margin so slow rotation never reveals a hard edge
  const coverScale = () => Math.max(W / img.width, H / img.height) * 1.18;

  // --- pointer current ---
  let curVX = 0;
  let curVY = 0;
  let lastPX = 0;
  let lastPY = 0;
  let havePointer = false;
  const push = (px: number, py: number) => {
    if (havePointer) {
      curVX += (px - lastPX) * 0.16;
      curVY += (py - lastPY) * 0.16;
    }
    lastPX = px;
    lastPY = py;
    havePointer = true;
  };
  const onMove = (e: PointerEvent) => push(e.clientX, e.clientY);
  window.addEventListener("pointermove", onMove);

  // --- drift tags (independent parallax layer) ---
  interface Tag {
    el: HTMLElement;
    x: number;
    y: number;
    vx: number;
    vy: number;
    w: number;
    h: number;
  }
  const tags: Tag[] = TAGS.map((text, i) => {
    const el = document.createElement("span");
    el.className = "spec-tag";
    el.textContent = text;
    document.body.appendChild(el);
    const r = el.getBoundingClientRect();
    const ang = (i / TAGS.length) * Math.PI * 2 + 0.6;
    return {
      el,
      x: (0.2 + 0.6 * ((i * 0.37) % 1)) * W,
      y: (0.2 + 0.6 * ((i * 0.61) % 1)) * H,
      vx: Math.cos(ang) * 14,
      vy: Math.sin(ang) * 11,
      w: r.width,
      h: r.height,
    };
  });

  let rot = 0;
  let offX = 0;
  let offY = 0;
  let t = 0;
  let raf = 0;
  let last = performance.now();

  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    t += dt;

    rot += ROT_PER_SEC * dt;
    curVX *= 0.94;
    curVY *= 0.94;
    // perpetual base tumble (Lissajous) + eased pointer current
    const driftX = Math.sin(t * 0.13) * 20 + Math.sin(t * 0.041) * 10;
    const driftY = Math.cos(t * 0.09) * 16 + Math.cos(t * 0.037) * 9;
    offX = offX * 0.985 + curVX;
    offY = offY * 0.985 + curVY;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--field") || "#05070a";
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2 + driftX + offX, H / 2 + driftY + offY);
    ctx.rotate(rot);
    const s = coverScale();
    const dw = img.width * s;
    const dh = img.height * s;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    // tags drift with a touch of the current, and wrap the frame
    for (const tag of tags) {
      tag.x += (tag.vx + curVX * 6) * dt;
      tag.y += (tag.vy + curVY * 6) * dt;
      if (tag.x > W + tag.w) tag.x = -tag.w;
      if (tag.x < -tag.w) tag.x = W + tag.w;
      if (tag.y > H + tag.h) tag.y = -tag.h;
      if (tag.y < -tag.h) tag.y = H + tag.h;
      tag.el.style.transform = `translate3d(${tag.x}px, ${tag.y}px, 0)`;
    }

    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  window.addEventListener("resize", resize);

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__spec = {
      frame,
      state: () => ({ rot, offX, offY, tags: tags.map((t) => [Math.round(t.x), Math.round(t.y)]) }),
    };
  }

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("resize", resize);
    for (const tag of tags) tag.el.remove();
    canvas.remove();
  };
}
