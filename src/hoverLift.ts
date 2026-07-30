// The charter's one sanctioned non-physics motion: a stiff mechanical hover
// spring (mass 1, stiffness 900, damping 40 — snappy, not floaty). Used by the
// controls that sit outside a physics world and so have no body to lift them:
// the PARTNER callout in WHO WE ARE and the SEND slab in CONTACT.
//
// Under reduced motion nothing is attached at all: those elements simply keep
// their static edge-on-hover, which is all the charter allows there.

const K = 900;
const C = 40;

export interface LiftApi {
  onFrame(dtSec: number): void;
}

const NOOP: LiftApi = { onFrame() {} };

interface Lifted {
  el: HTMLElement;
  px: number;
  y: number;
  v: number;
  target: number;
}

export function attachHoverLift(
  selector: string,
  reduced: boolean,
  px = 5,
): LiftApi {
  if (reduced) return NOOP;
  const items: Lifted[] = [];
  document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const it: Lifted = { el, px, y: 0, v: 0, target: 0 };
    el.addEventListener("mouseenter", () => (it.target = px));
    el.addEventListener("mouseleave", () => (it.target = 0));
    el.addEventListener("focus", () => (it.target = px));
    el.addEventListener("blur", () => (it.target = 0));
    items.push(it);
  });
  if (!items.length) return NOOP;

  return {
    onFrame(dt) {
      for (const it of items) {
        // idle: don't touch the DOM at all
        if (it.y === 0 && it.v === 0 && it.target === 0) continue;
        it.v += (-K * (it.y - it.target) - C * it.v) * dt;
        it.y += it.v * dt;
        if (Math.abs(it.y - it.target) < 0.01 && Math.abs(it.v) < 0.05) {
          it.y = it.target;
          it.v = 0;
        }
        it.el.style.transform = `translate3d(0, ${-it.y}px, 0)`;
      }
    },
  };
}
