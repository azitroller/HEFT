// Specimen entry: boot the shared shell, then (unless reduced motion) lazy-load
// exactly one engine for this page. One page = one engine, so two specimen
// engines never run at once. Any failure falls back to the honest still image.
import { initShell, type Shell } from "./shell";

type Start = (shell: Shell) => (() => void) | Promise<() => void>;

function showStill(shell: Shell) {
  const img = document.createElement("img");
  img.className = "spec-still";
  img.src = shell.posterUrl;
  img.alt = document.body.dataset.alt || ""; // honest description of the image
  shell.stage.appendChild(img);
}

async function boot() {
  const shell = initShell();

  if (shell.reduced) {
    showStill(shell); // the still IS the content here — keep it in the a11y tree
    return;
  }

  // Live: whatever the engine draws (canvas / image bands) is decorative; the
  // caption carries the specimen's identity for assistive tech.
  shell.stage.setAttribute("aria-hidden", "true");

  const spec = document.body.dataset.specimen;
  try {
    let start: Start;
    if (spec === "01") start = (await import("./zerog")).start;
    else if (spec === "02") start = (await import("./liquid")).start;
    else start = (await import("./reversed")).start;
    const dispose = await start(shell);
    shell.onExit(dispose);
  } catch (err) {
    // no WebGL, a shader error, anything — never a black square or a crash
    console.error("specimen engine failed; showing still", err);
    shell.stage.removeAttribute("aria-hidden");
    showStill(shell);
  }
}

if (document.readyState !== "loading") void boot();
else document.addEventListener("DOMContentLoaded", () => void boot());
