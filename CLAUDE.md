HEFT — Design Charter

Read this file in full at the start of every session before writing any code. Every decision in this repo answers to this document. When a request conflicts with this charter, flag the conflict instead of silently complying.

What this is

Heft is a web design studio. Its site is a physical space, not a document. Every visible element — headlines, images, navigation, paragraphs — is a rigid body with mass, friction, and restitution inside a 2D physics world. The site is dense, heavy, and loud. It is never in the same state twice.

The enemy of this project is the generic AI-made website: light and airy layout, polite easing, fade-up reveals, card grids, centered header, whitespace as a virtue. The previous version of this site had those qualities and a focus group called it boring. Density and physicality are the brief.

The one law

Nothing eases. Things fall, collide, and settle. If an element appears on screen, it arrived by physics: dropped, thrown, tipped, or pushed. CSS transitions and keyframe entrances are forbidden for content. The only permitted non-physics motion is: (1) annotation elements may hard-cut in and out (no fade duration over 80ms), (2) hover states may use a stiff mechanical spring (mass 1, stiffness 900, damping 40 — snappy, not floaty).

Physics spec

Engine: Matter.js. World gravity: y = 1.4 (heavier than earth — everything lands with intent).

Four mass classes. Every body must belong to one:

Class	Use for	Density	Restitution	Friction
DEAD	Section anchors, giant headlines	0.12	0.0	1.0
HEAVY	Nav slabs, images, big numbers	0.05	0.05	0.8
STANDARD	Paragraph blocks, list items	0.02	0.15	0.5
LIGHT	Tags, annotations, small labels	0.006	0.35	0.3

Rules:

DEAD bodies land and never move again (set static after first sleep).
Bodies sleep when settled. Sleeping is mandatory, not optional.
Hard cap: 40 awake bodies at any moment. If a design needs more, it's the wrong design.
Scroll input maps to a force impulse on awake non-DEAD bodies, scaled by scroll velocity. Slow scroll: nothing stirs. Fast scroll: LIGHT bodies tumble, STANDARD bodies shift, HEAVY bodies barely rock. Everything resettles.
Collision is audible in the visuals: a HEAVY landing displaces LIGHT bodies near it.

Palette

Four colors. No others. No gradients anywhere in the project, ever.

--substrate: #E9EAE6 — cold concrete. The page background. Cool, not cream.
--ink: #101010 — iron black. All primary type and heavy fills.
--safety: #FFC400 — safety yellow. The single accent. Used like the color of a load limit: sparingly, and always meaning "look here" or "interact here."
--draft: #2242C8 — drafting blue. Reserved exclusively for small annotations, measurements, and marginalia. Never for headlines, never for fills larger than a caption.

Type is ink on substrate, or substrate knocked out of ink. Safety yellow never touches drafting blue.

Type

Three faces, all self-hosted, loaded as woff2 with font-display: block (a flash of fallback type breaks the illusion of mass — better a brief blank).

Display: Tanker (Fontshare, free license). Set enormous — 12rem and up on desktop. Crop it, overlap it, let it collide. Tracking tight. Uppercase.
Aside serif: Gambarino (Fontshare, free license). For editorial asides and pull-lines only. Never above 2rem.
Utility mono: Martian Mono (Google Fonts, self-host the files). All annotations, measurements, labels, nav slab text. Small sizes, wide tracking, uppercase.

Banned faces: Inter, Roboto, Poppins, Space Grotesk, Satoshi, Montserrat, Open Sans, system-ui defaults.

Layout

No grid of cards. No centered column of sections. The page is a vertical shaft the content has fallen down. Elements overlap, sit askew where physics left them, and crowd each other. Density is correct; emptiness is a bug. Alignment happens because heavy things stack, not because a grid demanded it.

Annotations everywhere: measurements, weights ("240KG"), body-class labels, timestamps — set in Martian Mono, drafting blue, like the page is a materials-testing report on itself.

Navigation

There is no header. There is no hamburger.

Navigation is a pile of HEAVY slabs (ink fill, substrate mono type) lying in the lower corner where they fell on load. Desktop: grab a slab and throw it toward the center of the screen to navigate; a thrown slab that doesn't reach escape velocity falls back into the pile. Touch: flick. Slab under drag gets a safety-yellow edge.

Accessibility fallback (mandatory, built in the same commit as the nav): a keyboard-focusable "INDEX" control, visually a small mono label, that opens a plain list of destinations. Every destination reachable by keyboard alone. Focus states: 2px safety-yellow outline, no border-radius.

Copy voice

Short. Verbs and numbers. Written like a person who charges by the hour.

Good: "We build sites. They load fast. They don't break."
Good: "Maintenance. $XXX a month. We answer the phone."
Bad: "We craft bespoke digital experiences that elevate your brand."
Bad: anything containing: elevate, empower, seamless, bespoke, craft(ed), journey, unleash, transform, "isn't just X, it's Y", rhetorical questions, exclamation points, emoji.

If copy is needed and none is supplied, write a placeholder in the correct voice and mark it [DRAFT] in a drafting-blue annotation.

Ban list

Never, regardless of who asks:

Top or centered header navigation of any kind
Card grids, feature grids, three-column anything
Fade-up reveals (opacity: 0 + translateY) or any opacity-based entrance
Gradients (including "subtle" ones), glassmorphism, drop shadows softer than 0 blur
Border-radius above 2px
Hero = centered headline + subhead + two buttons
Warm cream (#F4F1EA-family) backgrounds, terracotta/clay accents
Near-black background with acid green accent
Smooth ease-out entrances, staggered 0.1s reveals
Purple-to-blue anything
Stock illustration styles, 3D blob characters, emoji
The previous site's aesthetic: minimal, airy, single-motif, tasteful

Performance budget

60fps during scroll on a mid-range laptop. If the sim drops frames, cut bodies, don't cut the frame rate.
Physics engine initializes after first paint. LCP under 2.5s.
All fonts subset and self-hosted. No third-party scripts of any kind.
prefers-reduced-motion: reduce: the physics world is pre-settled — the page renders in its landed state, fully static, and stays art-directed and dense. Scroll is normal scroll. Nothing is removed except motion.

Process

Re-read this charter at the start of every session.
One phase at a time. Do not build ahead of the current phase.
When feedback arrives, it will be physical ("landing feels floaty, raise gravity") — respond by changing physics values, not by adding decoration.
