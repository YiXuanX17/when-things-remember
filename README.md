# When Things Remember

An interactive WebGL experience exploring Alzheimer's disease through everyday
objects and fragmented memories. The viewer enters a photogrammetric
reconstruction of a kitchen in Hong Kong, China, waits for the room to settle around
them, then turns to find a floating kettle that remembers a sound.

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:5178
```

Production build:

```bash
npm run build      # → dist/
npm run preview
```

Or on macOS, double-click **`OPEN_LOCAL.command`** — it builds current source and
opens the production build in the default browser. It now always builds current
source and prints its available localhost port. See **[docs/LOCAL_PREVIEW_GUIDE.md](docs/LOCAL_PREVIEW_GUIDE.md)**.

**Current source of truth: PRD v2.9.1 3x Object Presentation & Original Flat
Sound Echo.** The screen stays blank chalk-white while the 500K PLY loads and
draws; the point cloud and frost reveal first, then the pure-white
supporting/title copy animates. Immersive Mode and Pointer Lock remain removed:
ordinary incremental mouse-follow is the only background camera input, with
yaw ±75° and pitch ±45° independent, and zoom from 0.64× to 1.08375× of the
unchanged D0.

A successful kettle click restores the earliest flat 160px SVG ripple at the
Canvas-relative point captured before `audio.play()`: three r=14 rings, 1.5px
non-scaling stroke, 30% soft shadow, 0.75→4.8 scale, 1.8s duration and
0/0.28/0.56s stagger. The visible ripple and the independent 240px long-press
target use the same fixed anchor but never share dimensions. The unboxed
`PRESS AND HOLD` prompt follows the cursor separately. Ripple cycles continue
through playback; after audio ends the active cycles finish and fade before
disposal.

The Kettle is a separate OBJ/MTL group, never part of the PLY. After audio
starts it is animated from its captured live transform into a camera-relative
foreground pose at exactly 3× the v2.9 foreground scale (3.0), with independent
rotation and scale; the background camera is
frozen and the existing frosted-glass shader is applied only to the background
layer before the sharp Kettle is drawn on top. Audio end returns the Kettle to
the captured transform and clears the frost, while camera tracking resumes only
when both presentation and wheel states allow it. Once the entrance finishes,
moving the cursor over the enlarged Kettle yaws it ±35° around its visual centre
without clicking; the background camera stays fixed and pointer leave returns the
Kettle to frontal. Long-press the object or its
Sound Echo for 500 ms to toggle the Memory Wheel; a successful audio start also
arms the 5-second automatic opening with manual priority. Objects are mapped
through `src/config/interactions.ts`; Kettle is the only registered object. The
wheel is shifted left by 5% of the measured Canvas width with responsive
secondary text. All six memory entries and natural point RGB remain preserved.

---

## What it does

| Phase | What happens |
|---|---|
| **intro / loading** | Blank #F0F0ED while the PLY loads and its first real draw completes. |
| **intro / reveal** | Kitchen point cloud and frost appear, then eyebrow, three title lines and subtitle fade/rise in. |
| **introReady** | Text has settled. Click/tap/scroll/move to request entry. |
| **transitioning** | The title dissolves into drifting fragments, the frosted-glass edge expands outward, and the camera pushes gently forward. 2.5 s. |
| **experience** | You are inside the room. Move the pointer to look, scroll to zoom, long-press to open the Memory Wheel, click the kettle to hear it. |

### Controls

| Input | Effect |
|---|---|
| **Move pointer** | Begins the entrance transition (after the intro settles) |
| **Move pointer in experience** | Rotates the view incrementally with ordinary mouse-follow only; yaw ±75°, pitch ±45° |
| **Scroll** | Zooms between 0.64× and 1.08375× of the unchanged entrance distance |
| **Long-press empty area (500 ms)** | Opens or retracts the Memory Wheel; movement/cancellation aborts |
| **Scroll (wheel open)** | Rotates the Memory Wheel through its sections |
| **Click a wheel section** | Opens that fragment's story panel |
| **Click the kettle** | Plays the recording, leaves the original flat ripple at the click point, brings the Kettle forward over a frosted background and shows `PRESS AND HOLD` following the cursor |
| **Hover over the presented Kettle** | Smoothly yaws only the foreground Kettle ±35° around its visual centre; no click or drag is needed, and the camera stays fixed |
| **Long-press the kettle or its Sound Echo (500 ms)** | Toggles the Memory Wheel at the associated memory: closed → open, open → closed |
| **Wait 5 s after successful audio** | Opens the Memory Wheel at the associated memory unless audio ended or you interacted manually |
| **Escape** | Closes the Memory Wheel when open |
| **Right-button double-click** | No Immersive Mode remains; this gesture has no camera-mode effect |
| **Camera mode** | Immersive Mode and Pointer Lock were removed in v2.8; no re-entry control remains |
| **Tab / Enter** | Keyboard-accessible entry button and kettle trigger |

---

## Tech stack

- **React 18** + **TypeScript** + **Vite 5**
- **React Three Fiber** / **three.js r169** — a single `<Canvas>`, a single WebGL
  context, one draw call for the kitchen
- **GSAP** — entrance typography, particle dissolution, wheel rotation, kettle pulse
- **Custom GLSL** — point-cloud shader and a centre-plus-32-tap feathered frosted-perimeter post-process
- **Google Fonts** — Instrument Serif (title), Instrument Sans (UI), JetBrains Mono (labels)

---

## Project layout

```
web-experience/
├── index.html
├── vite.config.ts               base: './' — portable production build
├── OPEN_LOCAL.command           macOS launcher for the production build
├── docs/                        Full documentation set
│   ├── PROJECT_AUDIT.md         What was wrong, what was fixed, how it was verified
│   ├── PROJECT_OVERVIEW.md      What the project is, the experience flow, the story
│   ├── ARCHITECTURE.md          Component map, data flow, state machine
│   ├── ASSET_MAP.md             Every asset, its origin, size and role
│   ├── POINT_CLOUD_NOTES.md     PLY format analysis and the colour pipeline
│   ├── VISUAL_SPEC.md           Every measured visual value
│   ├── DEVELOPMENT_LOG.md       Chronological record of the rebuild
│   └── WORKING_CONTEXT.md       State of play, gotchas, next steps
├── public/assets/
│   ├── environment/kitchen_pointcloud_colored_500k.ply
│   ├── kettle/                  OBJ + MTL + 4 textures
│   ├── audio/kettle_sound.wav
│   └── kitchen/                 legacy OBJ/MTL (superseded, kept for reference)
└── src/
    ├── app/                     App.tsx, experienceState.ts
    ├── config/                  All tunable values live here
    ├── scene/                   3D: point cloud, kettle, camera, lights, post-processing
    ├── interface/               2D overlay: entrance, memory wheel, story panel
    ├── animation/               GSAP timelines
    ├── hooks/                   usePointCloud, useObjModel
    ├── data/                    Memory fragment copy
    └── styles/global.css
```

---

## Configuration

Every tunable value lives in `src/config/`. Nothing visual needs to be
changed in component code:

| File | Controls |
|---|---|
| `pointCloudConfig.ts` | PLY path, placement, rotation, point size, clear colour, depth behaviour |
| `cameraConfig.ts` | FOV, entrance and target positions, pointer-follow limits/sensitivity/smoothing, zoom limits |
| `kettleConfig.ts` | Kettle placement, scale, audio URL, volume, pulse feedback |
| `interactions.ts` | Object → audio → memory registry and per-object ripple tuning |
| `visualConfig.ts` | Frosted-glass blur, film grain, typography timing, Canvas-based wheel geometry, world-ripple size/opacity, palette |

Two development conveniences are stripped from production builds:

- `?cam=x,y,z` and `?target=x,y,z` — sweep the camera framing from the URL
- `window.__wtrCamera`, `__wtrPointMaterial`, `__wtrKettle`, `__wtrWheel` — live
  scene handles for inspecting the running app

---

## Performance

- The kitchen is **one draw call** — a single `THREE.Points` with 500,000 vertices
- Device pixel ratio is capped at **1.75** (`dpr={[1, 1.75]}`)
- The frosted-glass post-process runs **during opening and entrance transition**;
  it is switched off once the viewer is inside the room
- Point sizes are resolution-independent, so no per-frame recalculation is
  needed on resize
- The point cloud is excluded from raycasting — pointer events never touch
  500,000 points

As of v2.8, Immersive Mode and Pointer Lock have been removed. Ordinary pointer
camera control is active as soon as the experience begins. Sound Echo ripples
live in the scene at the captured raycast world point, keep generating delicate
expansion cycles throughout audio playback, and fade out only after the active
cycle completes; only the `PRESS AND HOLD` prompt follows the cursor.

---

## Documentation

Start with **[docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md)** for the
experience, **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for how the code
fits together, and **[docs/PROJECT_AUDIT.md](docs/PROJECT_AUDIT.md)** for the
list of problems that were found and how each was verified.

---

*Content note: fragments 03–06 of the Memory Wheel are intentional
placeholders. Their copy lives in `src/data/memoryFragments.ts`.*
