# chill-night-drive · Project Design

A chill, scoreless night-driving game, first-person from inside a car, through **real streets** taken from OpenStreetMap. It runs in the browser (TypeScript + Three.js) and is published as a static site on GitHub Pages.

Repository: `chill-night-drive`. Published at `https://ccornejocastillo.github.io/chill-night-drive/`.

This document describes what the game is, how it is built, and the order in which it gets built and pushed to the repository.

---

## 1. Vision

- **Chill, not competitive.** No score, crashes, traffic or goals. You drive, look at the city and listen to music.
- **Real cities.** Streets, buildings, trees, traffic lights, crossings, bridges and rivers come from OpenStreetMap. Anything invented (filler buildings, extra trees in parks) is flagged as such.
- **Look.** A warm, high-contrast night with a film-photo feel:
  - dark teal-blue base
  - amber lights (windows, sodium street lamps)
  - bloom halos and fine grain
  - shift the hue, don't oversaturate
- **Illustrated interior.** The cockpit is a 2D illustration (generated with Nano Banana) over the 3D scene. Its animated parts are the steering wheel, gauge needles, mirrors and touchscreen.

### Principles
1. Every push leaves the game working.
2. Light build, same setup as `listening-map-site`: dependencies come from npm, and **esbuild** bundles `src/` into `dist/`. A GitHub Action builds and deploys `dist/` to Pages. There is no framework and no config file beyond `package.json`.
3. City data is prepared offline with Python (`tools/`). The browser only reads `city.json`. Later (Phase 5) it can also be generated in the browser.
4. Performance first:
   - merge geometry per material
   - use `InstancedMesh` for anything repeated
   - use sprites for anything organic

---

## 2. Stack

| Piece | Choice | Note |
|---|---|---|
| 3D | Three.js, from npm (`three`) | `EffectComposer`, `UnrealBloomPass`, `ShaderPass` from `three/examples/jsm/`. Today the prototype uses r147 UMD from jsDelivr; the move to npm happens in Phase 1. |
| Language | TypeScript (from Phase 1) | `strict` mode. esbuild compiles it; `tsc --noEmit` checks types (locally and in CI). Three.js types come from `@types/three`, pinned to the same release as `three`. |
| Build | esbuild (devDependency, pinned) | Bundles `src/ts/main.ts` and its imports into `dist/assets/js/main.js`, and `src/css/main.css` (with its `@import`s) into `dist/assets/css/main.css`, minified with sourcemaps. Copies `index.html`, `assets/` and `data/` as-is. |
| Deploy | GitHub Actions → GitHub Pages | `npm ci` → `npm run build` → upload `dist/` → `deploy-pages`. Pages source: **GitHub Actions**. |
| Cockpit | SVG overlay (`viewBox 0 0 1376 768`, `preserveAspectRatio="xMidYMax slice"`) | Illustration + animated elements. |
| Car screen | HTML positioned over the SVG | Map/Music tabs and controls. |
| Music | YouTube IFrame Player API | Only works when published (blocked in the Claude preview). |
| Data | OpenStreetMap via Overpass Turbo → GeoJSON → `tools/build_city.py` → `city.json` | Python 3 + numpy. |
| Art | Nano Banana (Gemini) on a chroma background | Keyed with `tools/key_asset.py`. |
| Hosting | GitHub Pages | Static site built from `dist/` (never committed). |

---

## 3. Repository layout (target)

```
/
├─ package.json            # three (dependency); esbuild, typescript, @types/three (devDependencies, pinned); scripts
├─ tsconfig.json           # strict, noEmit, moduleResolution "bundler" 
├─ package-lock.json       # committed: CI installs exactly these versions with npm ci
├─ .github/workflows/deploy.yml
├─ index.html              # loads assets/js/main.js and styles; containers for cockpit and screen
├─ src/
│  ├─ ts/
│  │  ├─ main.ts           # entry point: boot, main loop, window sizing
│  │  ├─ config.ts         # visual parameters (Phase 1)
│  │  ├─ types.ts          # city.json types and shared types (see §4.3)
│  │  ├─ scene/            # renderer, camera, sky, fog, lights, post-processing (bloom + grading)
│  │  ├─ city/             # buildings, roads, sidewalks, parks, water/channels, bridges
│  │  ├─ props/            # trees, lamps, traffic lights, crossings, signs, far city, mountains
│  │  ├─ route/            # road graph, random routes, chaining, driving
│  │  ├─ cockpit/          # cockpit SVG, steering wheel, needles, mirrors
│  │  └─ screen/           # touchscreen: map, tabs, YouTube, controls
│  └─ css/
│     ├─ main.css          # entry point: @imports the rest
│     ├─ hud.css           # top panel, street name, messages
│     └─ screen.css        # car touchscreen
├─ assets/                 # cabin*.webp, wheel.webp, trees.webp, lamps.webp, signals.webp
├─ data/
│  └─ santiago/city.json   # one folder per city
├─ tools/
│  ├─ build_city.py        # Overpass GeoJSON → city.json
│  ├─ key_asset.py         # chroma keying for Nano Banana images
│  └─ overpass/santiago.overpassql
├─ docs/
│  └─ design.md
└─ CLAUDE.md
```

`dist/` and `node_modules/` go in `.gitignore`.

Today everything lives in a single `index.html` (~1,100 lines). Splitting it into `src/` is Phase 1.

### 3.1 Build and deploy

`package.json` scripts, following the `listening-map-site` pattern:

```json
{
  "scripts": {
    "copy": "rm -rf dist && mkdir -p dist && cp -r index.html assets data dist/",
    "bundle": "esbuild assets/js/main=src/ts/main.ts assets/css/main=src/css/main.css --bundle --sourcemap --target=es2020 --outdir=dist",
    "build": "npm run copy && npm run bundle -- --minify",
    "dev": "npm run copy && npm run bundle -- --watch --servedir=dist --serve=8000",
    "typecheck": "tsc --noEmit"
  }
}
```

- `npm run dev` rebuilds the JS and CSS on save and serves at `localhost:8000`. Reload the browser by hand. Changes to `index.html`, `assets/` or `data/` need a restart of `npm run dev` (they are copied once). esbuild does not check types, so keep the editor's TypeScript checks on or run `npm run typecheck`.
- Assets and city data are copied as whole folders with `cp -r`, so new images or cities need no script changes.
- `.github/workflows/deploy.yml` is the same as in `listening-map-site`:
  - runs on push to `main` and on manual dispatch
  - `actions/checkout`, then `actions/setup-node` (Node 22, npm cache)
  - `npm ci`, then `npm run typecheck` (the build fails on type errors), then `npm run build`
  - `actions/upload-pages-artifact` with `dist`, then `actions/deploy-pages`
  - `concurrency: pages` without cancelling the running deploy
`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "strict": true,
    "noEmit": true,
    "isolatedModules": true,
    "skipLibCheck": true
  },
  "include": ["src/ts"]
}
```

- The Python tools do not run in CI. `city.json` files are generated locally and committed.

---

## 4. City data

### 4.1 Overpass query
Within the chosen area, the query fetches:
- buildings and all roads (`highway=*`)
- `leisure`, `place=square` and `landuse=grass`
- `natural` (including `tree` and `tree_row`), `waterway` and water
- `street_lamp`, `traffic_signals` and `crossing` nodes
- `shop` and `amenity` nodes

It is exported as GeoJSON, and the query is versioned in `tools/overpass/`.

> To add to the query: bus stops, Metro entrances, cable car.

### 4.2 Projection
Local meters around the median of the building centroids:
- `x` points east
- `z` points south (`z = -north`)

The area is clipped to a radius `RAD = 1500 m`.

### 4.3 `city.json` format
Coordinates are flat arrays (`flat = [x0, z0, x1, z1, …]`), rounded to 0.1 m. In code, every positional entry is a named tuple type in `src/ts/types.ts` (for example `type Road = [width: number, flat: number[], nameIdx: number, lanes: number, oneway: 0 | 1, main: 0 | 1, maxspeed: number, bridge: 0 | 1]`), so a wrong index is a type error.

| Field | Shape | Description |
|---|---|---|
| `route` | flat | Initial route: the longest path in the main-road graph, resampled every 2 m and smoothed. |
| `names` | `[[idx, name]]` | Street-name changes along `route`. |
| `routeRoad` | `[roadIdx]` per sample | Which `roads` entry each route sample belongs to. |
| `roads` | `[width, flat, nameIdx, lanes, oneway, main, maxspeed, bridge]` | Carriageways. Width is `lanes × 3.3 + 0.8` when lanes are tagged, otherwise a per-type default. |
| `streetNames` | `[string]` | Street names. |
| `foot` | `[width, flat, bridge, isSidewalk]` | Paths, pedestrian streets, steps, footbridges. `isSidewalk = footway=sidewalk`. |
| `walks` | `[width, flat]` | **Generated** sidewalks on both sides of streets. Already cut at intersections, over channels, and where a mapped sidewalk exists. |
| `blds` | `[height, flat, kind]` | Kind: `0` house, `1` apartments, `2` office/commercial, `3` civic. Includes filler buildings. |
| `parks` | `[kind, flat]` | Squares, parks, grass. |
| `water` | `[flat]` | Still water (ponds). Rivers and canals are separate. |
| `rivers` | `[width, flat, depth]` | Open channels (Mapocho 36 m / 5 m, canal 11 m / 3.5 m). Culverted ones are excluded. |
| `trees` + `treeKind` | flat + `[kind]` | Kind: `0` jacaranda, `1` palm, `2` London plane, `3` conifer, `4` generic. |
| `signals` | `[x, z, angle, width, oneway]` | Point on the road centerline; the angle follows the way direction. |
| `cross` | `[x, z, angle, width, type, oneway]` | Type: `0` signalized, `1` zebra, `2` marked without signals. Unmarked crossings are excluded. |
| `pois` | `[x, z, angle, color]` | Signs snapped to the nearest facade. |
| `lamps` | flat | Street lamps mapped in OSM. |

### 4.4 Pipeline rules
- **Building height:** use `height`. Otherwise use `building:levels × 3.2 + 1`. Otherwise use a per-kind default. A house taller than 12 m becomes apartments.
- **Speed limit:** use `maxspeed`. Otherwise use defaults: 50 urban, 80 trunk, 100 motorway, 20 service.
- **Sidewalks:** read from `sidewalk` and `sidewalk:both/left/right`. `separate` generates a sidewalk only where no mapped sidewalk exists outside the carriageway.
- **Cleanup:**
  - tunnels and below-grade ways are dropped
  - trees and filler buildings never land inside channels
- **Determinism:** `random.seed` is fixed. Adding new `random` calls changes the filler.

---

## 5. Game systems

### 5.1 Scene and look
- **Background:** the sky is a gradient sphere: navy at the top, lighter and slightly amber at the horizon. Fog is `FogExp2(0x182238, 0.0065)`.
- **Lighting:** a dim blue hemisphere light and a weak directional light (moon). The real light sources are emissive: windows, bulbs and traffic lights.
- **Post-processing:** `RenderPass` → `UnrealBloomPass(0.7, 0.5, 0.7)` → grading pass.
  - The grading pass applies:
    - exposure ×1.45 and a soft S-curve
    - teal shadows and amber highlights
    - less saturation in the darks
    - vignette and grain
  - The cockpit SVG is not graded.
- **Framing:** the camera uses `setViewOffset` on a 1376×768 frame, cropped the same way as the SVG. The street stays visible through the windshield at any window aspect ratio.

### 5.2 City
- **Buildings:**
  - Extruded and merged per kind.
  - Each kind has a procedural facade texture with randomly lit warm windows. The windows are emissive and bright enough to trigger bloom.
  - Offices over 35 m get a cyan crown; buildings over 55 m get red beacons.
- **Roads:** one ribbon per segment, with lane markings:
  - white dashes
  - double yellow center line on two-way roads
  - edge lines on main roads
- **Sidewalks:** a 15 cm slab with a light curb.
- **Channels:** a hole is cut in the ground, parks and sidewalks with a mask (2048² canvas, 2 m/px) and a `discard` in the shader. Concrete walls, plus a light line at water level.
- **Bridges:** a 1 m railing with neon (violet for cars, cyan for pedestrians) and a deck visible from the bank.
- **Distance:**
  - about 4,000 city lights, mostly to the west
  - the mountain-range silhouette to the east
  - both follow the camera

### 5.3 Props
- **Trees:**
  - painted sprites (`trees.webp` atlas), cylindrical (rotate on Y only)
  - size depends on species, with random variation
  - if a trunk lands on a carriageway, it is moved up to 4.5 m or dropped
- **Route lamps:** sprites from the `lamps.webp` atlas.
  - Type depends on the street:
    - double-arm on wide two-way avenues
    - heritage or short post on narrow streets
  - Mirrored by side so the arm points at the road.
  - Placed at half the road width plus the sidewalk; never on a carriageway or over a channel.
  - Amber sodium bulb with a light pool on the ground.
- **Traffic lights:** 3D heads with painted faces from the `signals.webp` atlas (front, back, profile, pedestrian head and its profile).
  - One head per traffic direction, mounted in front of the pole.
  - A mast arm over the lanes on roads 10 m or wider.
  - The pedestrian head sits under the vehicle head, rotated 90°.
  - The cycle is 30 s: green 12, amber 3, red 15. Signals within 45 m form one intersection, and the cross street runs half a cycle out of phase.
  - **Rule:** the car never runs a red. At ~85 m the intersection skips ahead to 3 s before green. Under 60 m the green is extended.
- **Crossings:**
  - signalized: two parallel lines plus a stop line on the approach half (full width on one-way roads)
  - zebra: stripes plus a blue sign on each side
  - marked without signals: the two lines only

### 5.4 Routes and driving
- **Graph:** primary, secondary, tertiary, trunk and link roads. Directed on one-way roads.
- **Main component:** the strongly connected component over *states* (directed segments), with a turn limit (`MAINST`).
- **Search:** state-based Dijkstra that forbids:
  - turns over ~115°
  - accumulated double turns (|sum| > 2 rad on segments under 45 m), which cause median U-turns
- **Route choice:**
  - Build ~14 candidates and pick at random among the 3 with the most trees (jacaranda ×3, palm ×1.6, plane ×1.2).
  - The destination must allow driving on for more than 900 m, so the car never gets trapped in a corner.
- **Chaining:** the next route is built 400 m before the end, with no seams. "New route" changes the path from the next intersection.
- **Speed:**
  - OSM limit of the current segment, looking 25 and 50 m ahead to slow down before a slower zone
  - slows down for curves
  - the car always drives at the limit; there is no manual speed control for now
- **Camera:** at 1.15 m height, offset into the lane, with slight body roll. The steering wheel follows the curvature.

### 5.5 Cockpit (SVG 1376×768 coordinates)
- **Base image:** `cabin7.webp`, with the windows keyed out and the screen painted dark.
- **Gauges:** centers at (416, 562) and (573, 565). Needles follow speed.
- **Steering wheel:** `wheel.webp`, drawn as a perfect circle. It rotates as a circle, and an outer group squashes it into the perspective ellipse: `translate(465 720) scale(0.834 0.992)`.
- **Mirrors:** fake receding lights driven by speed, clipped to:
  - the rear-view mirror area (777–1037, 163–221)
  - the side mirror area (34–185, 402–487)
- **Touchscreen:** guide rect (716, 536, 251×194). The HTML is scaled to it and clipped with a trapezoid `clip-path`.

### 5.6 Car screen
- **Tabs:** Map / Music, plus a **New route** button.
- **Map:** a 2D canvas with streets, the route in yellow and the speed-limit sign.
- **Music:** YouTube player.
  - The playlist link is pasted in the top panel and saved in `localStorage`.
  - Without a playlist, the Music tab shows how to add one and the buttons do nothing.
- **YouTube rules:**
  - the player stays visible, with no controls over the video
  - the user starts playback with a click
  - minimum size is 200×200 px: met in fullscreen from 1080p up, not in small windows

### 5.7 Controls
| Input | Action |
|---|---|
| Space | Pause |
| R | New route |
| H or tap on the scene | Show / hide the panel |
| Car screen | Tabs, new route, previous / play / next |

---

## 6. Art with Nano Banana

Conventions that keep keying automatic:
- **Background:** pure **chroma green `#00FF00`**, flat, no gradient. Explicitly ask for no green inside the object.
- **Areas the game replaces** (screens): use pure **magenta `#FF00FF`**.
- **Sprite sheets:** related pieces go **in a single image**, so style and scale stay consistent.
- **Changing states** (traffic-light lenses): request them **switched off**. The game adds the glow.
- **No painted halos or glow:** they ruin the key. Glow comes from bloom.
- **Cockpit edits:** ask to "keep everything else exactly the same", and only use the edited area if anything else drifts.

**Keying (`tools/key_asset.py`):**
- alpha: `alpha = 1 − clamp((g − max(r, b) − 40) / 60)`
- `MinFilter(3)` + 0.6 blur
- despill: `g = min(g, max(r, b))`

Sheets are split by connected components and packed into atlases. The UVs are noted in the code.

---

## 7. Phases and pushes

Each phase is split into small pushes that keep the game working.

### Phase 0 · Repository and baseline (what exists today)
1. `package.json` (esbuild pinned), `package-lock.json`, `.gitignore`, `.github/workflows/deploy.yml`. Set the Pages source to GitHub Actions.
2. The current prototype as-is: `index.html` (still loading Three.js r147 from jsDelivr), `assets/` and `data/santiago/city.json`. The build only copies files at this point.
3. `tools/build_city.py`, `tools/key_asset.py` and the Overpass query.
4. `docs/design.md` and `CLAUDE.md`.

### Phase 1 · Code structure
1. Move the inline styles to `src/css/` (`main.css`, `hud.css`, `screen.css`) and the inline script to `src/ts/main.ts`; esbuild bundles both. The script is still plain JavaScript and Three.js still comes from the CDN, so the game doesn't change.
2. Add `three` and `@types/three` to npm, pinned to r147 so the look doesn't change, and replace the CDN `<script>` tags with imports in `main.ts`.
3. TypeScript setup: `typescript`, `tsconfig.json` (`strict`), `src/ts/types.ts` with the `city.json` types, `typecheck` script and the CI step. While the code is still one file, type errors can be silenced with targeted `// @ts-expect-error` comments and fixed during the split.
4. Split `src/ts/main.ts` into modules per system (`scene/`, `city/`, `props/`, `route/`, `cockpit/`, `screen/`), one push per system.
5. Remove the generated radio (Web Audio) and the faster/slower controls (↑/↓ keys and panel buttons) from the prototype.
6. Remove the remaining `@ts-expect-error` comments.
7. Upgrade `three` and `@types/three` to a current release. Adapt bloom and grading to the new color management (`outputColorSpace`, `OutputPass`).
8. Move visual parameters (colors, intensities, fog, grading) into `src/ts/config.ts`.

### Phase 2 · Music on the published site
1. Test YouTube on GitHub Pages: playlist loading, previous/next, title and state.
2. Fullscreen screen and the player's minimum size.
3. Keyboard shortcuts for music; remember the last tab.

### Phase 3 · Final look
1. Wet road: stretched reflections under lamps, traffic lights and signs.
2. Optional rain with drops on the windshield.
3. Landmark buildings with their own lighting (Gran Torre Costanera, Titanium, etc.).
4. Road surface: concrete with joints, cobblestones with vibration and sound.
5. Bike lanes and lane arrows (`turn:lanes`).

### Phase 4 · Focus mode
1. Fullscreen with no UI and a discreet pomodoro on the dashboard.
2. Real time of day (dusk, night, dawn) and real weather (Open-Meteo): rain when it's raining.
3. Screensaver / stream-background mode.

### Phase 5 · Drive your own city
1. Port `build_city.py` to TypeScript (Web Worker).
2. Query Overpass from the browser for an address or city the user types.
3. Start or end at an address.
4. Precomputed featured cities (Santiago, Viña del Mar, etc.).

---

## 8. Open decisions

Ideas that are not committed to any phase yet. Each one gets decided later, with its own design notes.

### 8.1 Our own city
At some point we may want to build our own city (our own map) instead of, or alongside, real cities from OpenStreetMap. Examples:
- a fictional city designed for the game's mood
- a stylized mix of real places
- a hand-tuned version of a real neighborhood

**Not decided:** whether to do it, how the map would be made (a map editor, procedural generation, or hand-editing OSM data in a tool like JOSM), and whether it replaces or complements real cities.

**What keeps the door open today:** the game only reads `city.json` (§4.3). As long as a custom map can be exported to that same format, every game system works unchanged. Changes to the format should keep this in mind and avoid depending on OSM-only details.

## 9. Known issues
- Flat terrain: no hills or slopes.
- Road widths without `lanes` are approximate, so some sidewalks or trees can look slightly off.
- Some chained routes are short in areas with few avenues.
- YouTube is blocked in the Claude preview.
- Viña del Mar is on an older version (no lanes, building kinds or oneway handling). It needs to be regenerated with the current pipeline.
- The cyan highlight on the steering-wheel rim rotates with the wheel.

## 10. Licenses and credits
- Data © OpenStreetMap contributors (ODbL): keep the credit visible on screen.
- YouTube: follow the IFrame Player API terms (visible player, minimum size).
- No commercial logos or brand names on signs.
