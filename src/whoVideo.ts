// WHO WE ARE — the duotoned skyline. Syncs the SVG duotone filter to the live
// CSS palette (so a palette change carries through), plays/pauses the video via
// IntersectionObserver (never decode it off-screen), and under reduced motion
// holds the first frame as a static duotoned poster. Also inlines the
// affiliation SVGs so `fill: currentColor` recolours them to flat marks.

function parseColor(raw: string): [number, number, number] | null {
  const s = raw.trim();
  const hex = s.match(/^#([0-9a-fA-F]{6})$/);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = s.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const [r, g, b] = rgb[1].split(",").map((x) => parseFloat(x));
    return [r, g, b];
  }
  return null;
}

export function buildWhoVideo(reduced: boolean): void {
  // inline affiliation logos (same-origin) in every mode; recoloured by CSS
  document.querySelectorAll<HTMLElement>(".affil-mark[data-logo]").forEach((el) => {
    fetch(el.dataset.logo!)
      .then((r) => (r.ok ? r.text() : ""))
      .then((t) => {
        if (t.includes("<svg") && !t.includes("<html")) el.innerHTML = t;
      })
      .catch(() => {});
  });

  // sync the duotone ramp to the live palette (the HTML has the values baked in
  // as the no-JS fallback; this keeps them in step if the palette ever changes)
  const cs = getComputedStyle(document.documentElement);
  const ink = parseColor(cs.getPropertyValue("--ink"));
  const sub = parseColor(cs.getPropertyValue("--substrate"));
  if (ink && sub) {
    // crushed ramp: gamma darkens midtones so shadows read fully ink, only true
    // highlights reach substrate — still strictly on the ink↔substrate axis
    const GAMMA = 2.4;
    const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.pow(t, GAMMA));
    (["R", "G", "B"] as const).forEach((c, i) => {
      const lo = ink[i] / 255;
      const hi = sub[i] / 255;
      const vals = stops.map((s) => (lo + (hi - lo) * s).toFixed(4)).join(" ");
      const f = document.querySelector(`#heft-duotone feFunc${c}`);
      if (f) f.setAttribute("tableValues", vals);
    });
  }

  const video = document.querySelector<HTMLVideoElement>(".who-video");
  if (!video) return;

  if (reduced) {
    // hold the first frame — a static duotoned poster, no playback
    video.removeAttribute("autoplay");
    video.autoplay = false;
    const showFirst = () => {
      try {
        video.pause();
        video.currentTime = 0.04;
      } catch {
        /* seeking may not be ready yet; loadeddata retries */
      }
    };
    if (video.readyState >= 2) showFirst();
    video.addEventListener("loadeddata", showFirst, { once: true });
    return;
  }

  // play only while the section is on-screen; never decode video off-screen
  video.play().catch(() => {});
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) video.play().catch(() => {});
          else video.pause();
        }
      },
      { threshold: 0.01 },
    );
    io.observe(video);
  }
}
