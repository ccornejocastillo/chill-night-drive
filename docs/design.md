# chill-night-drive · Project Design

A chill, scoreless night-driving game, first-person from inside a car, through **Lowlight**, a city of our own generated from a hand-drawn skeleton (until 2026-12-16, Santiago's real streets from OpenStreetMap). It runs in the browser (TypeScript + Three.js) and is published as a static site on GitHub Pages.

Repository: `chill-night-drive`. Published at `https://ccornejocastillo.github.io/chill-night-drive/`.

This document describes what the game is, how it is built, and the order in which it gets built and pushed to the repository.

---

## 1. Vision

- **Chill, not competitive.** No score, crashes or goals. You drive, look at the city and listen to music. (Until 2026-12-26 there was no traffic either; now a few quiet cars keep you company, §5.4.)
- **Our own city.** Lowlight is designed for the game (Phase C): a hand-drawn skeleton of coast, roads and districts, filled in by a generator. Santiago, from OpenStreetMap, was the city until then and stays in `data/santiago/` as a reference.
- **Look.** An 80s city-pop night photo (since 2026-12; before, a warm amber night):
  - dark blue base
  - cyan light (windows, street lamps) with red accents (traffic lights, tail lights)
  - red-tinted halos (halation) and coarse grain
  - color, but not garish: saturation only a little above the original
- **From the inside.** The car's cabin and the motorcycle are simple solid models with a dark outline, like a drawing, in the scene (§5.5). The steering, the hands, the gauge needles and the mirrors move. A round minimap sits in a corner of the screen, like in a video game.

### Principles
1. Every push leaves the game working.
2. Light build, same setup as `listening-map-site`: dependencies come from npm, and **esbuild** bundles `src/` into `dist/`. A GitHub Action builds and deploys `dist/` to Pages. There is no framework and no config file beyond `package.json`.
3. City data is prepared offline (`tools/`: the Lowlight generator in TypeScript, the old OSM pipeline in Python). The browser only reads `city.json`. Later (Phase 7) it can also be generated in the browser.
4. Performance first:
   - merge geometry per material, split into 300 m tiles for big meshes (`city/tiles.ts`): only tiles in view and within 450 m are drawn, as the fog hides the rest
   - use `InstancedMesh` for anything repeated
   - use sprites for anything organic
   - at most 60 frames a second, and nothing drawn while nothing moves (pause, loading)
   - the renderer asks for the faster GPU (`powerPreference: 'high-performance'`), and a lost WebGL context (a GPU reset) is redrawn once three.js restores it, even while paused
   - matte surfaces (rough 0.8 or more, no metal: ground, terrain, sidewalks, paths, walls, pillars, the bridge deck, boats, and all facades) use `MeshLambertMaterial`, which costs less than `MeshStandardMaterial` and looks the same at night; the wet asphalt and the metal posts keep `MeshStandardMaterial` (2026-12-22; the water and the glass towers since 2026-12-29)
   - adaptive quality (`scene/quality.ts`): no multisampling on old Intel GPUs (HD/UHD Graphics, where Chrome itself reports it as slow). Once a second, the work of a frame (the longer of script time and GPU time, the latter from a timer query, `EXT_disjoint_timer_query_webgl2`) sets the rest:
     - *dynamic resolution:* the scene is drawn at 100, 90, 80, 70 or 60% of the window's resolution, stepping down at once when the work passes 70% of a frame and back up once the step up (whose cost grows with the pixels) would stay under 55% for 3 s running. The map and the text are HTML and stay sharp. (Until 2027-01-01 only the canvas shrank: the composer kept drawing the scene at 100%.) Measured on an Intel HD Graphics 620 at 1600×781: the scene's GPU time went from 7.5 ms at 100% to 4.8 ms at 75%, while the bloom costs under 1 ms;
     - *frame cap:* 60 fps, dropping to 30 only when 60 cannot be held over 3 s of driving at the lowest resolution (a steady 30 looks better than an uneven 45), and back to 60 once the work would fit in half a 60 fps frame for 3 s running. Without a GPU timer the resolution stays at 100% and the cap drops as before, for good. `?fps=30|60` and `?msaa=0|2|4` force them; `?stats` shows the frame rate, the cap, the multisampling, the drawing buffer's size, the script and GPU time per frame (a timer query, where the browser offers it), the draw calls and triangles, and the GPU; `?scale=0.5…1` draws the scene at that share of the window's resolution `?bloom=0` drops the glow and `?overlays=0` the layers the browser blends over the whole screen (grain, vignette), to find what a frame's time goes on
   - the HTML overlay (grain) changes by CSS transforms and opacity only, so the browser moves layers instead of redrawing them every frame

---

## 2. Stack

| Piece | Choice | Note |
|---|---|---|
| 3D | Three.js, from npm (`three`) | `EffectComposer`, `UnrealBloomPass`, `ShaderPass` from `three/examples/jsm/`. Added in Phase 1. |
| Language | TypeScript | `strict` mode from the first commit. esbuild compiles it; `tsc --noEmit` checks types (locally and in CI). Three.js types come from `@types/three`, pinned to the same release as `three`. |
| Build | esbuild (devDependency, pinned) | Bundles `src/ts/main.ts` and its imports into `dist/assets/js/main.js`, and `src/css/main.css` (with its `@import`s) into `dist/assets/css/main.css`, minified with sourcemaps. Copies `index.html`, `assets/` and `data/` as-is. |
| Deploy | GitHub Actions → GitHub Pages | `npm ci` → `npm run build` → upload `dist/` → `deploy-pages`. Pages source: **GitHub Actions**. |
| Cockpit | Solid models in the scene, made in code (§5.5) | The car's cabin and the motorcycle. |
| Minimap | HTML in a screen corner | Round map, street name, speed limit. |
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
├─ index.html              # loads assets/js/main.js and styles; containers for the panel, the maps and the loading screen
├─ src/
│  ├─ ts/
│  │  ├─ main.ts           # entry point: wires stage, vehicles, panel and city; the frame loop
│  │  ├─ config.ts         # tunables (colors, intensities, fog, grading, car, rain, …)
│  │  ├─ types.ts          # city.json types and shared types (see §4.3)
│  │  ├─ scene/            # renderer, camera, sky, fog, lights, post-processing (bloom + grading)
│  │  ├─ city/             # buildings, roads, sidewalks, parks, water/channels, bridges
│  │  ├─ props/            # trees, lamps, traffic lights, crossings, signs, welcome sign, far city, mountains
│  │  ├─ world/            # build.ts: a city into the scene, plus the start and the car's obstacles
│  │  ├─ game/             # session.ts: the player's vehicle, pause, clock, fast travel (no DOM, tested); choice.ts: which vehicle to start in
│  │  ├─ ui/               # hud.ts: top panel, shortcuts; loading.ts: loading screen; intro.ts: start card; minimap.ts: round map
│  │  ├─ drive/            # car model, obstacles, controls, lanes, the player's pilot
│  │  ├─ cockpit/          # the car's cabin and the motorcycle as solid models; hands, gauges, mirrors
│  │  ├─ sound/            # the engines, the wind and the tires, worked out at load (§5.8)
│  │  └─ screen/           # YouTube player and link parser (hidden for now, §5.6)
│  └─ css/
│     ├─ main.css          # entry point: @imports the rest
│     ├─ hud.css           # top panel and messages
│     └─ minimap.css       # round minimap
├─ assets/                 # trees.webp, lamps.webp, signals.webp, seafront-rail.webp, seafront-lantern.webp
├─ data/
│  ├─ lowlight/            # our own city: skeleton.geojson (§4.5) and the generated city.json
│  └─ santiago/city.json   # one folder per city
├─ tools/
│  ├─ build_city.py        # Overpass GeoJSON → city.json
│  ├─ generate_city.ts     # skeleton → city.json (npm run generate; the generator is src/ts/gen)
│  ├─ key_asset.py         # chroma keying for Nano Banana images
│  └─ overpass/santiago.overpassql
├─ docs/
│  └─ design.md
└─ CLAUDE.md
```

`dist/` and `node_modules/` go in `.gitignore`.

### 3.0 Prototype branch
The `prototype` branch holds the original single-file prototype (one `index.html` of ~1,100 lines of JavaScript, Three.js r147 from a CDN). It is **reference only**: nothing is merged from it. Each phase below ports one part of it into `main`, rewritten in TypeScript, in English, and organized into the modules above.

### 3.1 Build and deploy

`package.json` scripts, following the `listening-map-site` pattern:

```json
{
  "scripts": {
    "copy": "rm -rf dist && mkdir -p dist && cp -r index.html assets data dist/",
    "bundle": "esbuild assets/js/main=src/ts/main.ts assets/css/main=src/css/main.css --bundle --sourcemap --target=es2020 --loader:.woff2=file --loader:.woff=file --asset-names=assets/fonts/[name]-[hash] --outdir=dist",
    "build": "npm run copy && npm run bundle -- --minify",
    "dev": "npm run copy && npm run bundle -- --watch --servedir=dist --serve=8000",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  }
}
```

- `npm run dev` rebuilds the JS and CSS on save and serves at `localhost:8000`. Reload the browser by hand. Changes to `index.html`, `assets/` or `data/` need a restart of `npm run dev` (they are copied once). esbuild does not check types, so keep the editor's TypeScript checks on or run `npm run typecheck`.
- Assets and city data are copied as whole folders with `cp -r`, so new images or cities need no script changes.
- The font (Space Grotesk 400 and 600) comes from npm `@fontsource/space-grotesk`, imported in `src/css/main.css`; esbuild copies its font files to `dist/assets/fonts/`. The site makes no request to Google Fonts.
- `.github/workflows/deploy.yml` is the same as in `listening-map-site`:
  - runs on push to `main` and on manual dispatch; on pull requests it only type-checks and builds (no upload, no deploy), so Dependabot PRs show whether they are safe to merge
  - `actions/checkout`, then `actions/setup-node` (Node 22, npm cache)
  - `npm ci`, then `npm run typecheck` (the build fails on type errors), then `npm test`, then `npm run build`
  - `actions/upload-pages-artifact` with `dist`, then `actions/deploy-pages`
  - `concurrency: pages` without cancelling the running deploy
  - permissions: read-only for the workflow; only the `deploy` job gets `pages: write` and `id-token: write`
  - every action is pinned to a commit SHA, with its version in a comment; Dependabot updates both
- `.github/dependabot.yml` checks npm and the GitHub Actions weekly and opens one grouped pull request per ecosystem.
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
Coordinates are flat arrays (`flat = [x0, z0, x1, z1, …]`), rounded to 0.1 m. Until 2026-12-22 every city also had the autopilot's initial route (`route`, `names`, `routeRoad`); the game no longer reads them, and the old OSM data (`data/santiago/`, `tools/build_city.py`) still carries them. In code, every positional entry is a named tuple type in `src/ts/types.ts` (for example `type Road = [width: number, flat: number[], nameIdx: number, lanes: number, oneway: 0 | 1, main: 0 | 1, maxspeed: number, deck: Deck, median?: number]`), so a wrong index is a type error.

| Field | Shape | Description |
|---|---|---|
| `roads` | `[width, flat, nameIdx, lanes, oneway, main, maxspeed, deck, median?]` | Carriageways. Width is `lanes × 3.3 + 0.8` when lanes are tagged, otherwise a per-type default. `deck` is what the road stands on: `0` the ground, `1` a bridge, `2` an elevated deck on pillars, over the streets and joined to them at its ends and by its ramps (generated cities). It was `bridge` (0 or 1), so old data still reads. `median` (optional, generated cities) is a raised median between the two directions in meters, included in `width`: the lanes are painted and driven outside it. |
| `streetNames` | `[string]` | Street names. |
| `foot` | `[width, flat, bridge, isSidewalk]` | Paths, pedestrian streets, steps, footbridges. `isSidewalk = footway=sidewalk`. |
| `tracks` | `[name, width, flat, clearing]` | Generated cities (optional). Dirt tracks from a road's edge to a place off the streets; `clearing` is the radius of the round one at its end (0: none). |
| `rails` | `[name, flat, ys]` | Generated cities (optional). A railway and its height at each point: the streets' own where they cross. |
| `railCross` | `[x, z, angle, road]` | Where a railway crosses a street on the level: the point, the way the line goes there and the street's index in `roads`. |
| `walks` | `[width, flat]` | **Generated** sidewalks on both sides of streets. Already cut at intersections, over channels, and where a mapped sidewalk exists. |
| `blds` | `[height, flat, kind]` | Kind: `0` house, `1` apartments, `2` office/commercial, `3` civic, `4` shophouse (generated cities: a shop front lit at street level, dim above). Includes filler buildings. |
| `parks` | `[kind, flat]` | Squares, parks, grass. |
| `water` | `[flat]` | Still water (ponds). Rivers and canals are separate. |
| `rivers` | `[width, flat, depth]` | Open channels (Mapocho 36 m / 5 m, canal 11 m / 3.5 m). Culverted ones are excluded. |
| `trees` + `treeKind` | flat + `[kind]` | Kind: `0` jacaranda, `1` fan palm, `2` London plane, `3` conifer, `4` generic; generated cities also `5` Japanese black pine, `6` coconut palm, `7` cherry in bloom, `8` bamboo, `9` zelkova. |
| `signals` | `[x, z, angle, width, oneway]` | Point on the road centerline; the angle follows the way direction. |
| `cross` | `[x, z, angle, width, type, oneway]` | Type: `0` signalized, `1` zebra, `2` marked without signals. Unmarked crossings are excluded. |
| `pois` | `[x, z, angle, color]` | Signs snapped to the nearest facade. |
| `lamps` | flat | Street lamps mapped in OSM. |
| `signs` | `[x, z, angle, y, width, height, word, color, kind, flicker]` | Generated cities only (optional). Lit signs with a word: kind `0` a blade sticking out of a facade, the word top to bottom; `1` a panel on a roof edge. `angle` is the panel's width direction (as for `pois`), `y` its center height, `color` an index into the shop-sign palette, `flicker` `1` if it fails now and then. |
| `start` | `[x, z, heading, road]` | Generated cities only (optional). Where the game starts: a point on the centerline of `roads[road]` and the heading the car faces along it (atan2(dz, dx)). The car stands in its lane. Without it, the car starts at the first point of `roads[0]`, facing along it. |
| `welcome` | `[x, z, angle]` | With `start` (optional). The welcome sign ahead of the start: its foot, beside the road's edge, and the way its face looks (back towards the coming car). |
| `statues` | `[x, z, angle, kind]` | Generated cities only (optional). A statue in the middle of a roundabout's island: its center, the way it faces (atan2(dz, dx)) and what it shows (`dinosaur`). The island's lawn is a `parks` entry and its palms are in `trees`. |
| `places` | `[name, x, z, kind]` | Generated cities only (optional). Named places for the big map: `district`, `cove` (at its pier's end), `beach`, `landmark` (parks, lakes). |
| `seawalls` | `[flat, …]` | Generated cities only (optional). The seafront's rail, between its sidewalk and the sea. |
| `districts` | `[[name, flat], …]` | Generated cities only (optional). The built districts by name and outline, so the minimap can say where the car is. |
| `land` | `[flat, …]` | Generated cities only (optional). The outline of each piece of land, for maps. |
| `boats` | `[x, z, angle, length]` | Generated cities only (optional). Boats on the water: center, heading of the bow and length in meters. |
| `garlands` | `[x0, z0, x1, z1, y]` | Generated cities only (optional). Strings of bulbs hung across a street between two facades, at height `y`, sagging in the middle. |
| `terrain` | `[x0, z0, cell, cols, rows, dh]` | Generated cities with relief only (optional, §4.6). Ground heights on a grid of `cell` meters from (`x0`, `z0`), `rows` along z, in decimeters, each row delta-encoded (its first value absolute, then differences). Read bilinearly (`city/terrain.ts`). Without it the city is flat, and every `y` in this table is a height above the ground. |
| `waterLevel` | `[level, …]` | With `terrain` (optional). The water level of each `water` entry in meters: 0 for the sea, higher for a lake on the volcano. |
| `roadY` | `[[y, …] \| 0, …]` | With `terrain` (optional). Per road, its height at each point of its `flat` in meters (to 0.01): a straight grade between points, level across the road. Elevated roads and arched bridges have theirs too. `0` for a bridge over a river, which runs straight between the ground at its ends. |
| `towers` | `[x, z, angle, top, road]` | Generated cities only (optional). Towers of cable-stayed bridges: where each stands (on the bridge's middle line), the bridge's direction there in radians, the height of its top, and the bridge (index into `roads`) its cables hold. |

### 4.4 Pipeline rules
- **Building height:** use `height`. Otherwise use `building:levels × 3.2 + 1`. Otherwise use a per-kind default. A house taller than 12 m becomes apartments.
- **Speed limit:** use `maxspeed`. Otherwise use defaults: 50 urban, 80 trunk, 100 motorway, 20 service.
- **Sidewalks:** read from `sidewalk` and `sidewalk:both/left/right`. `separate` generates a sidewalk only where no mapped sidewalk exists outside the carriageway.
- **Cleanup:**
  - tunnels and below-grade ways are dropped
  - trees and filler buildings never land inside channels
- **Determinism:** `random.seed` is fixed. Adding new `random` calls changes the filler.

---

### 4.5 Skeleton format (our own city, Phase C)
The hand-designed part of a fictional city: `data/<city>/skeleton.geojson`. A GeoJSON `FeatureCollection`, so it can be drawn in any GeoJSON editor (geojson.io, JOSM) and diffed in git; one feature per line pair.

- **Coordinates:** degrees around (0, 0), so editors can open it: `x = lon × 111320 m`, `z = −lat × 110574 m` (north is −z, as in the game).
- **Polygons** (`kind`, `name`, optional `grid` and `blocks`; holes allowed): `sea` and `lake` (water), and districts the generator fills: `downtown` (towers), `neon` (downtown with neon signs, later), `residential`, `harbor`, `park` (trees, few buildings). Land outside every district is countryside. `grid` is the angle of the district's streets, in degrees clockwise from east, so neighborhoods are laid out at different angles, as in Santiago and Viña del Mar. It is one influence on the street directions among several (main roads, the coast, slopes), not a rigid grid: see "Street network" below. `blocks` scales the size of the district's blocks (1 when absent; the coves use 0.62 and Hot Springs 0.8, so a village keeps enough streets to be one).
- **Shore:** `beach` lines (`name`, `width` of sand in meters) drawn along the coast, which the generator snaps to; `pier` lines (`name`, `width`) from the shore out over the water.
- **Tracks:** `track` lines (`name`, optional `width` and `clearing`), drawn from a road to where they lead. The generator starts each at the edge of the nearest road and smooths it through its points (`gen/tracks.ts`).
- **Railway:** a `rail` line (`name`), drawn along the coast. The generator (`gen/rails.ts`) smooths it, gives it a point in common with every street it crosses, and takes away the buildings, trees and stretches of sidewalk in its way (`RAIL`). Draw it with curves of 120 m of radius or more, and across streets away from their junctions, with 70 m of open ground past each end for the hill its tunnel goes into.
- **Start:** one `start` line (`name`, `sign`, `side`, optional `on`: the name of the road to snap to, when another runs close by): from where the car stands towards where it faces. The generator snaps it to the nearest road (`gen/start.ts`) and puts the welcome sign `sign` meters further along that road, 3 m off its right edge (or its left one, with `side: "left"`, where the right is built up). Lowlight starts on the Bay Expressway at the north edge of Downtown, just past Bridge Circle (the roundabout at the foot of the Long Bridge), heading into the city with the bay on the left; the sign stands on the bay side. (It first started on Shrine Island, which was too far from everything.)
- **Lines:** roads (`kind` `ring`, `coastal`, `expressway`, `avenue` or `mountain`; `name`, `lanes`, `oneway`, `maxspeed` in km/h; optional `elevated` for a road on pillars, with `deck` (its height over the ground, default 9 m); with `under` (the name of a street at grade beneath it, which takes its place in the street network) and `ramps` (how many interchanges along it), or without them a **skyway**: no part of the street network, joined to it only where its ends meet a junction (or a point of a roundabout), and at its other ends to other skyways or a bridge's high end; optional `roundabout` on a closed one-way `ring` (its junctions get no lights or crossings, and its island is a lawn with six palms round the middle, `gen/islands.ts`), with an optional `statue` (`dinosaur`) in the middle of the island; optional `clearance` (meters) for a bridge over the sea that arches to that height, and `towers` (per stretch over the sea) to make it cable-stayed; relief in §4.6), railways (`kind` `rail`, `name`; their ends are stations) and rivers (`kind` `river`, `name`, `width` in meters). Every end of a road must lie on another road: the network is closed. Roads cross rivers on bridges and railways at level crossings. `mountain` roads are narrow and winding.
- **Preview:** `python3 tools/preview_skeleton.py data/<city>/skeleton.geojson preview.png` draws it, labels it, circles in red any road end that meets nothing and crosses out any district corner in the sea.
- **Overlaps:** districts do not overlap and stay on land (their edges follow the coast); land outside every district is countryside (fields, scattered houses). The generator also cuts local streets at the coast, so a district drawn slightly into the sea gets no streets on the water.

First sketch, the island of **Lowlight** (about 5.4 × 4.3 km, our own design, with the base of a Japanese coastal city and no Japanese names or lettering; every name is in English, like the rest of the game): a dense city filling the east of the island between the bay and the hills: **Downtown**, the **Neon District** and the **Harbor** with cranes on the waterfront, **Uptown** on the slopes, and the **North End**, the **Station District**, the **South End** and the **Valley District** further back. The **Bay Expressway** runs along the shore of the bay, a few meters from the water, with the seafront's sidewalk and low wall between it and the sea (until 2026-12-16 it ran partly over the water), with **Harbor Avenue** behind it, **Station Avenue** across the city, and since 2026-12-29 **Crescent Avenue** (an inland arc from coast to coast, through the North End, Uptown, the Valley District and the South End) and **Market Avenue** (a middle arc between Harbor and Station Avenues), with **North End**, **Hillside** and **South End Avenues** joining them to the coast and the harbor, **Orchard Road** and **River Road** through the countryside to Hot Springs, and the **Coast Line** railway along the city and the north coast. Behind the city, a volcano with a crater lake: **Volcano Pass** winds up to the **Crater Loop** around the lake, and **West Hill Road** and **North Road** wind down to the coast. A hot-spring town (**Hot Springs**) on the south slope, with the **Clear River** running down to **South Cove**. Fishing coves (**North**, **West** and **South Cove**) on the **Coast Road**, which with the expressway circles the island. **Lighthouse Point** closes the bay, and the **Long Bridge** crosses to **Shrine Island** and back to the city. Local streets get English names from the generator (Pine Street, Lantern Lane…). Polygons may have holes: the sea is a rectangle with the island and the islet cut out.

Earlier ideas: a 2.3 × 1.9 km coastal city after Viña del Mar and Providencia (a river with an avenue on each bank, grids at different angles), then an island around a bay; the city keeps the grids at different angles.

### 4.6 Elevation (design, Phase C.5)
Status: step 1 (the ground) built on 2026-12-16 and step 2 (over and under) on 2026-12-22; steps 3–5 to come. Before it every city was flat: the ground, the roads and the car at y = 0, with rivers as channels cut into it. This section is the plan for hills, roads over roads, bridges that arch, and a tunnel; the notes under **Steps** say where step 1 differs from the plan.

**Goals.** The volcano is a dark shape on the skyline from anywhere on the island, with the lamps of its roads climbing it. The mountain roads climb and wind, and the city stays nearly flat by the bay. The Long Bridge arches over the sea, cable-stayed, and West Hill Road goes through a lit tunnel. Every slope is one a car can drive: the generator enforces a grade limit per kind of road. A city without elevation data (Santiago, any OSM city) still loads flat, unchanged.

**Principles.**
- **Height lives in two places only.** A terrain grid for the ground, and an explicit height profile for each road (in step 1 it turned out every road needs one: see the notes there). Everything else (sidewalks, buildings, trees, lamps, signals, signs, crossings, markings) takes its height from the ground under it. The heights that `city.json` already stores (a sign's `y`, a garland's `y`) are measured from that ground.
- **The generator carves the ground for the roads.** It does not drape roads over raw terrain. It solves each road's profile within its grade limit and then cuts or fills the ground along the road, so the ground under a road is flat across its width. The client never has to reconcile a road with a hill.
- **Junctions are always at grade.** Two roads meet only where both are on the ground (or both on the same deck). An elevated road or a tunnel crosses everything else without a junction. Its ends come down to the ground (or meet the ground at the portals), so every skeleton junction stays an ordinary one and the closed-network check (Phase C step 3) does not change.
- **Flat is the default.** Every new field is optional. Without `terrain` the ground is y = 0, and without a profile a road is on the ground.

**Skeleton (§4.5) additions.**
- `peak` points with an altitude as the third coordinate (`[lon, lat, height]`, GeoJSON allows it) and a `radius` in meters: a cone that falls to the plain at `radius`.
- `ridge` lines with an altitude per vertex and a `width`: a crest that falls off to both sides over `width` meters. A closed `ridge` is a crater rim, and its vertex altitudes give the dips where roads cross it.
- `plateau` polygons with a `height`: ground held at that height (a crater floor), blending into its surroundings.
- `lake` polygons get a `level` (the water's height). River heights come from the ground, and the generator makes each river fall steadily from source to mouth.
- Roads: `elevated` (existing) with an optional `deck` height (default 9 m), `tunnel` for a stretch that goes under the ground, and an optional `clearance` for a bridge over the sea (its deck height at the middle). A road that is elevated or a tunnel only in part is split into consecutive features with the same name.
- `downtown`, `neon` and `harbor` districts are kept nearly flat (slopes scaled down to about 15%). Residential districts follow the ground.

**Terrain.** The generator builds the natural ground in this order:
1. A coastal plain rising gently inland, 1.5 m at the shore to about 12 m, and sloping down to −10 m under the sea, so the shore has no seam.
2. Each relief feature, combined by a smooth maximum (no creases where two meet).
3. Low seeded noise on the slopes only.
4. A coastal belt about 350 m wide, held low, so the Coast Road and the coves stay near the water.

It then carves the ground along every road (below), lakes and rivers.

**Road profiles** (`gen/relief.ts`, new):
1. **Node heights.** Each graph node gets the natural ground height under it. The ends of an elevated road or a tunnel are ordinary nodes, at grade.
2. **Edge profiles.** Sample the ground every 5 m, smooth it over about 60 m, then clamp the grade alternately forward and backward between the pinned end heights until it holds everywhere. Grade limits: expressway 5%, avenue, ring and coastal roads 8%, mountain roads 10%, local streets 12%, railway 2.5% (for the Coast Line, later).
3. **Structures.**
   - An elevated road rises to its `deck` with 5% ramps at both ends.
   - A tunnel is a straight grade between its two portals.
   - A bridge over a river is a straight line between its banks.
   - A bridge over the sea arches up to its `clearance` at 5%.
4. **Carving.** Along every road on the ground, the ground within half the width plus 2 m is set to the profile. Beyond that it blends back to the natural ground on a 1:2 slope (an embankment or a cutting). Before a tunnel portal the road runs in a cutting until the ground stands 7 m above it, and there the portal stands. The ground above a tunnel is left as it is.
5. **Street under a deck.** An elevated road named with `under` gets a 2-lane street at grade under it, so the streets that met it before still meet something; the seafront walk and wall go with the street below, and the pillars stand in its median. (Lowlight ended up with no elevated roads: see the step 2 notes.)
6. **Report.** `npm run generate` prints, per skeleton road, the climb, the steepest grade and the deepest cut or fill. It fails if a road still breaks its grade limit after the clamp.

**`city.json` additions** (all optional; `terrain`, `waterLevel` and `roadY` are in the table in §4.3):

| Field | Shape | Description |
|---|---|---|
| `terrain` | `[x0, z0, cell, cols, rows, dh]` | Ground height on a grid of `cell` meters (10 m for Lowlight) from (`x0`, `z0`), `rows` along z. `dh` holds decimeters, each row delta-encoded (first value absolute, then differences), so a smooth hill is mostly small numbers and compresses well in transit (Lowlight: about 300k samples). Read bilinearly. |
| `roadY` | `[[y, …] \| 0]` per road | Each road's height at each vertex of its `flat`, meters to 0.01 (built in step 1 for every road on the ground: see the notes there). Arched bridges and elevated roads got theirs in step 2, tunnels get theirs in step 3; `0` marks a bridge over a river. |
| `footY` | the same, per `foot` | For footbridges and piers. |

`Road`'s `bridge` field becomes `deck`, with values `0` ground, `1` bridge, `2` elevated, `3` tunnel (0 and 1 keep their meaning, so old data still reads; 0–2 since step 2). `waterLevel` gives each `water` entry its level (a lake on the volcano is high above the sea). The railway's own fields (`rails`, `railY`, level crossings, stations) come with the Coast Line, in the same shape.

**Client.**
- **Height queries** (`city/terrain.ts`, `city/surface.ts`). `Terrain.height(x, z)` is a bilinear read of the grid, or 0 without one. `Surface` adds the decks: road segments with a profile, bucketed in a 20 m grid like the obstacles. `Surface.under(x, z, y)` returns the surface nearest below `y + 1 m`: on a deck over a street, the car on the deck gets the deck and the car below gets the street. In a tunnel the hill above is ignored. The car keeps its layer because its own height decides.
- **Ground mesh.** The ground becomes a terrain mesh in 300 m tiles, culled like the buildings (`TILES`), plus one low-resolution mesh of the whole island (40 m cells, about 30k triangles) that is always drawn, so the volcano stands on the skyline from anywhere. The channel mask keeps cutting rivers, now along their sloping beds.
- **Geometry follows the ground.** Builders still make their triangle lists flat; `drape` (`city/drape.ts`) splits the triangles where the ground bends under them and lifts every vertex onto the ground, or onto a bridge's deck. Roads keep their height above the carved ground, as before.
- **Buildings** stand on the lowest ground under their footprint, with the walls running from 0.5 m below it, so the uphill side is buried instead of floating. Their height is measured from the highest corner.
- **Structures.**
  - The elevated deck is a slab with a dark underside, the bridges' railing with violet neon, and a pillar every 30 m (instanced).
  - The arched bridge is the same deck on taller pillars.
  - The tunnel is a lined tube with a row of warm sodium lights on the ceiling every 8 m (instanced, each streaking on the road), a dark concrete portal at each end and a light at each portal mouth. Its orange is the one warm accent in the city's cyan and red, kept dim.
- **Driving.**
  - The car's height comes from `Surface`.
  - The camera pitches with the road, smoothed over about 10 m, and keeps its 8° look down.
  - Gravity along the slope adds or takes a little speed (half of the real value, so a hill is felt without stalling the car).
  - Obstacles get a height range. The deck's railings stop only cars on the deck, the pillars only cars below, and the tunnel walls only cars inside. Ground steeper than 60% (`DRIVE.steep`) blocks the car off the road: a cliff does, a road's 1:2 bank does not.
- **Maps.** The big map gets a hillshade with a faint contour every 20 m, drawn once at load. Both maps draw elevated roads above everything with a dark outline, and tunnels dashed.
- **Far lights.** The lamps of the mountain roads are drawn as small glowing points at any distance (one instanced mesh), so the switchbacks of Volcano Pass read as a lit zigzag on the dark volcano from the city.

**Lowlight's relief** (prototyped on the skeleton, 2026-12-16).
- **The volcano.** The caldera floor is about 108 m at the Crater Loop, falling gently to Crater Lake at 96 m. A low rim stands about 300 m outside the loop at 135 m, dipping to roughly 125 m where Volcano Pass, North Road and Hot Springs Road cross it. **Lowlight Peak** (240 m) rises on the west rim, and West Hill Road goes under it through the **West Hill Tunnel** (about 380 m). The flanks fall to the coastal belt.
- **The rest of the island.** **Uptown** sits on a shoulder at 25–40 m, and **Hot Springs** on the south flank at 60–80 m. Downtown, the Neon District and the Harbor are nearly flat at 3–6 m. Lighthouse Point is a low spine along its peninsula (28 m as built).
- **The bay.** The Long Bridge arches to 24 m over each stretch of open water and comes down to Bridge Circle, a roundabout on the north shore (step 2). The Bay Expressway stays at grade along the shore.

**Skeleton changes this needs.** The prototype found these, and they are fixed in the skeleton, not by deeper cuts:
- North Road is too short to drop 100 m at 10%: it needs a run of hairpins down to North Cove, about 1.7 km instead of 1.1.
- Volcano Pass and Hot Springs Road still cut about 20 m deep near the rim, so the rim dips lower where they cross.

**Steps** (each one a push that leaves the game working):
1. **Ground** (built 2026-12-16). The skeleton relief, the terrain and road profiles in the generator, `terrain` and `waterLevel` in `city.json`, the terrain mesh and far mesh, everything placed on the ground, and the car and camera following it. The roads are still all at grade (the expressway on the ground, as today). How it came out:
   - **Bridges** run straight from the ground at one end to the ground at the other (arches come in step 2); piers are level with the shore they start from, at the edge of the street if they are drawn from the middle of one (`pierFrom`).
   - **Parks and beaches** are colors of the terrain mesh, not layers on top of it (a layer as big as Volcano Park would need too many triangles to follow the slopes).
   - **The shore** (`city/shore.ts`, `SHORE`) is a strip of sand all along the sea, some 8 to 12 m wide. The terrain's shader paints it wherever the land is under some 1.5 m, so it follows the water by itself, is wider where the coast is flatter, and needs no data nor triangles; its upper edge wanders. The sea leaves it wet and with a pale line of foam, and where the ground is steep it is rock. `shoreAt` says the same in TypeScript, and nothing grows there. The narrow strip between the seafront's wall and the sea is all sand too, though it is higher in places. The beaches of the coves are the same sand, grayer higher up: under the street lamps the grading breaks a rosy one into red and green. Stones lie along the water, in heaps, and more of them where it is rocky (`city/stones.ts`, shared with the river).
   - **Heights are read as the mesh draws them**, two flat triangles per grid cell, not bilinearly, so whatever lies on the ground meets the mesh exactly at its corners. The terrain is also pushed back a little in depth, so roads, sidewalks and paint win where they are within centimeters of it.
   - **Every road is drawn from its own profile** (`roadY`), not from the ground under it: level across, a straight grade between its points, which are its own plus any where the grade bends (by more than 2 cm). Draped on the ground, a road took the shape of whatever lay under its edges, and the ground there is shared with the roads next to it, so a road could tilt sideways or ripple. The car, the camera, the paint and everything standing on a road follow the same profile (`Surface`).
   - **Where roads overlap they share one surface** (`Surface.deck`, 2026-12-17). Each road is level across, so where two meet at a slant, or a street bends into another at a sharp corner, one road's level surface reached over the other's slope and showed a step (up to about 1 m on Lowlight, at about 250 places; the traced street network has many slanted junctions). Levelling the junctions farther along each road removed the steps but doubled the waviness (grade change per 100 m from 6.6 to 12 points), so instead the heights are blended where roads overlap: each road weighs `(1 − d / half)²` by its distance `d` from its middle line, nothing at its edge. A road drawn on that surface meets every road it overlaps without a step and is its own profile everywhere else; the car drives on the same surface. Profiles are unchanged.
   - **Draping** (sidewalks, curbs, paths, seawalls, channels) is adaptive: an edge is split only where the ground bends under it (more than 4 cm, down to 3 m; more than 10 cm, down to 0.75 m), or where it is over 24 m. Whether an edge is split depends on that edge alone, so two triangles sharing it always cut it the same way and no hairline cracks open between them. Lane markings sit 5 cm above the asphalt. A frame draws about 280–300k triangles, against 175k flat; loading takes about a second longer.
   - **Districts on hills are settled into one town with the flat ones.** Their ground becomes a gentle surface: the hill blurred over about 45 m and made no steeper than 9% (the mean of the highest and lowest such envelopes, worked out over all the hill districts together and never through a flat one), rising from a flat district at no more than 9%, so Uptown starts level with Downtown and climbs evenly. Outside the districts it eases back into the hill over 200 m, so every street of a district, the ones at its edge too, lies on gentle ground. The streets keep an even grade and the blocks lie level with them. (A first try settled every district on its own, fading inside its edge: the hill next to Downtown leaked into it and raised it to 47 m, and the streets at a district's edge zigzagged between the gentle ground and the hill.)
   - **One street surface.** Every road's profile follows the same surface (the ground blurred, the sea floor raised to the shore first), so two streets that cross meet at the same height. Measured along every road, the grade changes about 7 points per 100 m and 7% of the road has a bump (more than 3 points of grade within 20 m), most of it where a level junction meets the grade; with roads draped on each one's own smoothed ground it was 19 points and 21%.
   - **Roads and the ground: the usual pattern of game engines and city tools.**
     - *Junctions are level* (CityEngine's nodes are always flat and the segments between take the grade): a junction keeps its height as far as the widest road meeting there reaches, plus a meter, and the profiles round the bends off where the grade resumes.
     - *The ground conforms to the roads* (Unreal's landscape splines, BeamNG, Arma's Terrain Processor): flat for 1.5 grid cells past each side of a road, each grid point following its nearest road, then a 1:2 embankment back to the hill.
     - *Roads sit on a bed and their edges reach down* (Unreal's mesh offset, Cities: Skylines' build height): the carved ground lies 25 cm under the road, and never above a road within 4 m of its edges; the road's edges and the curbs are walls from their top straight down to the ground beside them (and 30 cm past it), however far it falls away, so no gap shows and a sidewalk on an embankment does not float. A sidewalk lies level with its road; at a corner it blends the heights of the roads near it, so it turns from one to the other without a step.
     - *Beaches at the water* (`settleBeaches`): where the coast is a cliff the sand hung on it, some 20 m up at North Cove. Before the roads get their profiles, each beach comes down to 0.5 m at the water and rises 7% inland, with a grassy bank behind it (1:2) up to the land.
     - *The sea stays clear* (`clearSea`): settling the towns and carving the roads push the ground out over the sea, so past the coast, and 6 m past any road at the water's edge, it falls to the sea floor within 18 m. The sea is drawn as one sheet under the land.
     - Measured over every road: the ground shows through the asphalt at 0.07% of points (a handful by more than 20 cm), and the curbs and road edges reach down to the ground everywhere.
     - Tried and dropped: taking the lowest road where flat strips overlap (roads up to 3 m above the ground near junctions, like bridges); not drawing the terrain under carriageways (a mask in its shader: it left holes wherever the sidewalk did not cover the edge, Cities: Skylines' "blue void").
     - Not done, if it is ever needed: stitching the edges of roads and sidewalks into the terrain mesh as constrained edges (a constrained Delaunay triangulation per tile), the one way that leaves no gap or overlap by construction. It needs a triangulation library or one written for it.
   - **Lowlight:** the West Hill Road crosses the rim through a dip for now. Lowlight Peak and the tunnel come together in step 3. Uptown climbs evenly from Downtown's edge up the volcano's flank, its streets from about 5 m to 60 m (higher than planned). Generation takes about 15 s, and `city.json` is 2.0 MB (about 560 KB compressed).
2. **Over and under** (built 2026-12-22). Arched bridges, `roadY` and `deck`, layered obstacles, and the generator's support for elevated roads. How it came out:
   - **Elevated roads: tried and dropped.** Three versions were built and none fit Lowlight: the Bay Expressway on a deck over a new street along the shore (with four-ramp interchanges); then skyways of their own (a spiral up to a bridge landing 24 m up, a skyway over Downtown to the Station District with a spur to Volcano Pass); then the same skyway starting from a roundabout. Real ones exist where a city needs them (Seattle's Alaskan Way Viaduct as a bypass of the downtown streets, Tokyo's Shuto over rivers and canals because buying land would have taken too long, the Rainbow Bridge's loop because the bridge is high); Lowlight's plan gives them no such reason, so they did not flow with the city. If one comes back, it is designed into the map from the start (§8.2). The generator keeps the support (`elevated` with `under` and `ramps`, or as a skyway, below), unused by Lowlight.
   - **Bridge Circle**, a roundabout (25 m radius, one way, counterclockwise as traffic keeps right) on the north shore, where the Long Bridge comes down and meets the Bay Expressway and the Coast Road. Its junctions have no lights or crossings. Its island is a lawn with six coconut palms and, in the middle, a bronze brontosaurus on a stone plinth (2026-12-22, §5.3).
   - **Elevated roads in the generator.** An elevated road with `under` leaves the street network to a street at grade under it, with optional interchanges (`gen/ramps.ts`); without `under` it is a skyway, out of the network, joined to it where its ends meet a junction or a roundabout's point, and the local streets under its low ends are cut back. Profiles (`gen/decks.ts`): at grade for 30 m at a junction, then up at 5% to the `deck` height over the ground; an end on no road on the ground is high (on a deck already laid it takes its height there). A deck that passes over itself is cut into pieces that do not.
   - **The Long Bridge** arches to 24 m (`clearance`) over each of its two stretches of open water (about 760 and 800 m), and is **cable-stayed** (`towers: 2`): two towers per stretch, at a third and two thirds, 70 m over the deck (about 85 m over the sea). Each tower is two dark legs with cross beams, thin cyan light strips up the legs and a red light on top; the cables fan from the top of each tower to both edges of the deck every 16 m, as faint cyan lines.
   - **Pillars** (`city/structures.ts`, instanced): a square column with a wide T cap under the deck, every 30 m under an elevated road and every 50 m under bridges (none between a bridge's towers), only where the deck is at least 3 m over the ground. A pillar never stands on a lane, nor through a deck below its own: it moves off the deck's middle line (up to 5 m, still under the cap) or up to 9 m along the deck, and with no such place there is none. They block cars below the deck; the tower legs block too. (A street under a deck with a `median` gets a raised concrete island there for the pillars, and its lanes are painted and driven outside it; Lowlight has none now.)
   - **Layers.** `Surface` keeps elevated decks as a second layer, and decks over one point 3 m apart or more as separate levels. `Surface.under(x, z, y)` is the highest level no more than 1 m over `y`, otherwise the street: the car's own height decides which it is on. Obstacles do the same: on a deck the car must stay between its edges and nothing below counts; under it, pillars count and a deck less than 4.5 m over the street stops the car. The view looks along the road the car is on (never more than a 15% grade from the seat), so it does not dive past a deck's edge.
   - **Lamps** on a deck stand at its edges (none in another deck's lanes where two meet); street lamps are left out where a deck is over them. A lamp on a deck is no obstacle. Its reflection lies on the viewer's road only when the viewer is on a deck too; seen from the street it stays on the deck, under the slab (the viewer's layer is worked out from the camera each frame).
   - **Maps** draw the elevated roads over everything (the dark outline and the hillshade are step 4). Fast travel never puts the car on an elevated road.
3. **Tunnel.** The West Hill Tunnel: the cutting, the portals, the tube and its lights.
4. **Maps and far lights.** The hillshade, elevated roads and tunnels on both maps, and the far lights on the mountain roads.
5. Elevated roads are left for later (§8.2).
6. Then the **Coast Line** (§7, Phase C step 5), on the same terrain, in three parts. **The track** (done 2026-12-30): its profile is solved together with the streets', within 2.5% and halfway between cutting and filling (`balanced`), and the ground is leveled for it; the deepest cut, about 6 m, is behind North Cove's lookout. A dirt track across it goes evenly from its road to the rails and from there to its end. **The level crossings** (done 2026-12-30): barriers, lights and a bell, and cars that wait (§5.7). **The trains** (done 2026-12-30): three cars, all one way, out of one tunnel and into another. Then the stations.

**Costs.**
- `city.json` grows by the terrain, about 1 MB as text but much less in transit, since GitHub Pages compresses JSON.
- The terrain adds about 2k triangles per near tile and 30k for the far mesh, one draw call each.
- Generation gets slower, mostly from carving: seconds, not minutes.

## 5. Game systems

### 5.1 Scene and look
- **Background:** the sky is a gradient sphere: navy at the top, lighter and slightly amber at the horizon. Fog is `FogExp2(0x182238, 0.0065)`.
- **Lighting:** a dim blue hemisphere light and a weak directional light (moon). The real light sources are emissive: windows, bulbs and traffic lights.
- **Color pipeline:** the look was authored on three.js r147 and kept on r187 by turning `ColorManagement` off (hex and shader colors are used as they are; textures are still decoded with their `colorSpace`) and composer buffers clamped to 1 before bloom and grading. They have 10 bits per color (`RGB10_A2`, 2026-12-28), as many bytes as the 8-bit ones they replaced: almost all of the night is in the darkest tenth of the range, where 8 bits have some 25 steps, which showed as reddish and cyan bands on the asphalt. Half-float buffers would double the memory and make the bloom much stronger. No tone mapping: three.js applies it only when it draws straight to the screen.
- **Bright lights keep their color** (`scene/softClip.ts`): windows shine up to four times brighter than the screen can show. Facades and the grading pass round them off to full brightness instead of cutting each color at 1, which turned them white.
- **Post-processing:** `RenderPass` → `UnrealBloomPass` → grading pass. The scene renders with 4× MSAA (none on GPUs where it is slow), and lane markings and crossings fade into the asphalt between 25 and 80 m. A lane line is thinner than a pixel much nearer than that when it crosses the view, so it is drawn on a band seven times as wide, and each pixel takes as much paint as the line covers of it (`linePaint`): it stays whole as the car moves, with MSAA or without. The bloom comes in between two brightnesses (`threshold` and `ease` more), not at a line, so windows nearly alike glow alike; lane paint is just bright enough to start, so it glows where the headlights reach it and not everywhere, like a neon tube (2026-12-28).
  - The grading pass applies (numbers of the `warm` look; `retro` below):
    - exposure ×1.45 and a soft S-curve
    - teal shadows and amber highlights
    - less saturation in the darks
    - vignette and grain
  - **Looks** (`LOOKS` in `config.ts`, picked with `?look=<name>`): `retro` is the default since 2026-12, an 80s city-pop photo: amber and yellow lights fade into cyan of the same brightness and as pale as they were (so the edge of a lamp's light does not stay brown), vivid reds get stronger, the bloom's wide layers are tinted red (halation), coarser grain on a layer over the cockpit too (`film`), a little more saturation (the flashing dust specks were dropped: in motion they looked like rain). `warm` is the original look described above, kept for comparison with `?look=warm`.
- **Framing:** the camera uses `setViewOffset` on a 1376×768 frame, cropped the same way as the SVG. The street stays visible through the windshield at any window aspect ratio.

### 5.2 City
- **Buildings:**
  - Extruded and merged per kind.
  - Each kind has a procedural facade texture with randomly lit warm windows. The windows are emissive and bright enough to trigger bloom. The texture runs up from the ground. The windows are drawn by chance at load, but all buildings of a kind share a texture, so the lowest floors of towers and offices are not left to it: the ground floor is a softly lit lobby, with never two dark bays side by side, and one of the three floors over it is always in use. (Until 2026-12-26 it hung upside down, and only the lowest meter of the shop fronts showed.)
  - **Houses** (`city/house.ts` for their shape, `city/houses.ts` to draw them, `HOUSES`; 2026-12-29): the 6,118 small ones were plain blocks until then. Each is worked out from its footprint in `city.json`, always the same: walls of boards or plaster in one of six colors, one or two floors, a gabled roof along the street or facing it, windows with shutters, some lit, and on the side nearest to a street a door with a small roof and a lantern that is sometimes on. About one in five has everybody asleep. Those in the open country have more (§5.3).
    - One atlas painted at load. Per tile of 300 m, one mesh of what shows from afar (walls, roofs, windows: about 20 faces a house); eaves, door roofs, porches and chimneys go in tiles of 100 m, drawn within 170 m.
    - Walls and roofs show faintly by themselves, in the night's blue, or they would be black shapes.
  - Apartment and office buildings 28 m or taller are towers: their own texture with many small windows (about 1.6 m apart on 3.3 m floors), lit in runs on busy floors, mostly cool white, with anisotropic filtering so they stay crisp far away.
  - Offices over 35 m get a cyan crown.
  - **Shophouses** (`city/shophouse.ts`, 2026-12-26): the neon district's buildings do not repeat one facade over their walls; each gets its own, from pieces drawn once on a shared 1024 × 2048 atlas.
    - On the walls that face a street, whole fronts that fit the wall's width, standing on the sidewalk: 20 shops (most with a generic word over them, and windows that go with it), shutters (some half open), the doors to the homes upstairs, and plain walls, some with vending machines. The other walls have only a pipe or a service door.
    - Most buildings have shops, some only homes, a few are closed up. The same front does not show again within 60 m if another is left. The mix is worked out from each building's position, so it does not change; which light, goods and frames each front has is drawn by chance at load.
    - Over them, one of six styles of upper floors (small windows, balconies, pilasters, ribbons of glass, brick, nearly blind).
  - **Setbacks** (`city/massing.ts`, 2026-12-26): about three quarters of the buildings from 28 m up that are wide enough step back once or twice on their way up, evenly or pushed to a corner. The shape is worked out at load from the building's own position, so `city.json` keeps only a footprint and a height, and a building always looks the same. A building with one of the city's roof signs on its edge keeps its full footprint. Roofs are dark (until then they had the facade's lit windows lying on them).
  - **Rooftops** (`props/rooftops.ts`): stair heads and machine rooms, air conditioning units, water tanks on legs, aerials, and masts whose red beacons swell and fade each on its own beat (on every building from 50 m up and some from 32 m). Boxes and cylinders, instanced by the tile of their building and drawn within 270 m; the beacons and brand signs, whose light shows farther through the fog, as far as the buildings (450 m).
  - **Brand signs:** up to 44 roofs carry a lit sign on two sides, in cyan and red, at least 110 m apart, offices first. The brands are invented (NOKTAVOX, CRATER LAGER, ORBIZENT, TIDEGLOW FM, DRIVOLUX, LOWLIGHT COLA, VELQUORA) and are drawn into a canvas atlas at load.
- **Roads:** one ribbon per segment, with lane markings:
  - white dashes
  - double yellow center line on two-way roads
  - edge lines on main roads
  - markings stop 1.5 m short of the edge of any road that meets theirs (a vertex the two share), so they never run across a junction (`city/junctions.ts`)
- **Sidewalks:** a 15 cm slab of gray concrete with a lighter curb.
- **Channels:** a hole is cut in the ground, parks and sidewalks with a mask (2048² canvas, 2 m/px) and a `discard` in the shader. In a flat city they are canals: concrete walls, plus a light line at water level. An island's **river** (`city/river.ts`, `RIVER`) is a natural one: in the same channel, banks of earth that wander down to the water, with stones and reeds, and no light of its own.
- **Bridges:** a 1 m railing with neon (violet for cars, cyan for pedestrians) and a deck visible from the bank. Those over an island's river (`props/riverBridges.ts`, `RIVER_BRIDGES`) are small and of the country, without neon: a stone curb, a wooden rail the water shows through, and a stone pillar at each end, with a lantern in a town and a reflector out of it.
- **Distance:**
  - about 4,000 city lights, mostly to the west
  - two mountain ranges to the east (`scene/distance.ts`), the farther one paler, with the night's haze at their foot: it is the fog's own color, so nothing in front of them looks paler than they do
  - both follow the camera

### 5.3 Props
- **Trees:**
  - painted sprites (`trees.webp` atlas), cylindrical (rotate on Y only)
  - size depends on species, with random variation
  - if a trunk lands on a carriageway, it is moved up to 4.5 m or dropped
- **Street lamps:** sprites from the `lamps.webp` atlas.
  - Type depends on the street:
    - double-arm on wide two-way avenues
    - heritage or short post on narrow streets
  - Mirrored as seen from the camera, so the arm points at the road whichever way the car drives along it. (Until 2026-12-24 each lamp was mirrored once by its side of the road's drawn direction, so driving against that direction showed the arms pointing away from the road, over their light pools.)
  - Placed at half the road width plus the sidewalk; never on a carriageway or over a channel.
  - They light every street within 240 m of the car (one lamp every 26 m, alternating sides, at most 500); each lamp has a fixed spot on its street, so moving on only adds lamps ahead and drops far ones in the fog. They are re-placed every 40 m.
  - Amber sodium bulb with a light pool on the ground.
- **Headlights** (`props/headlights.ts`, 2026-12-26): the light of the car's headlights on the street ahead, so the car lights its own way where there are no lamps.
  - Not a real light (a `SpotLight` would add its cost to every lit pixel of the city): one fan-shaped sheet of additive light, 24 × 13 points, from the car's nose to 46 m ahead, in one draw call.
  - It follows the relief: each time the car moves, every point takes the height of the road, deck or sidewalk under it (`Surface`), 17 cm above it like the wet streaks, on the car's own layer. A ray ends where the ground drops or rises steeply, so the light does not spill over a bridge's edge; the sheet itself goes straight on past it, so its lit part ends clean along the edge.
  - Two soft beams of halogen white, cooled by the look, dim enough not to bloom or wash out the neon's reflections; the asphalt's relief shows in them (`city/relief.ts`), read where the street is seen under the sheet, not on the sheet, so it stays still as the car moves. On a smooth floor (`smooth`: the garage's) it does not show. The fog fades them out.
- **Water and glass mirror the night** (`scene/nightMirror.ts`, 2026-12-29), without drawing the scene again: they read two small pictures made at load, always the same, and the sky dome's own gradient.
  - *Water:* more sky the flatter you look at it, on slow drifting waves (the streets' relief tile, enlarged). The sea and the lake also carry the city lights of the horizon, smeared towards the viewer: the picture is made from the same list of lights as the horizon's points, so each streak lies under its lights. The channels, between their walls, have only the sky.
  - *Glass:* the panes of offices and towers show the sky and an invented street of towers opposite, not the real one, each pane hung a little askew so the picture breaks from one to the next.
  - Both use Lambert shading now instead of `MeshStandardMaterial`: the mirror is all their shine, and that pays for part of it. Cars, boats and neon signs do not show in them.
- **Relief of the streets** (`city/relief.ts`, 2026-12-28): worn areas, blotches, bumps, grains and cracks, in one 8 m tile (512 × 512, made at load, always the same). Red and green hold how the surface climbs along x and z, blue how light it is.
  - Almost all the light on the streets is additive sheets, not three.js lights, so a normal map on the asphalt would show next to nothing. Each sheet reads the tile instead, once per pixel: the headlights light the side of a bump that faces them, the pools of light and the paint take its tone, and the streaks of the neon break up on it. The asphalt, its sheen and the sidewalks take the tone too.
  - A soaked street shows less of it. Far away its mipmaps average out to the middle, so nothing flickers there and the street keeps its brightness.
  - Walls have none: at night it would hardly show.
- **Light in the air** (`props/beams.ts`, 2026-12-28): a soft cone hangs from each street lamp, faint on a clear night and three times stronger in the heaviest rain, and a thin one ahead of the other cars' headlights.
  - No real volume: one flat additive sheet per lamp, turned on its axis to face the viewer and shaded like a cone; one draw call for the lamps and one for the cars. A cone fades out as the viewer comes under it.
  - Its color is the look's `lampAir`: mixed with the blue of the night, the grading could not tell amber light from it, and left it brown.
  - The player's own headlights have no cone: they light the raindrops in front of them instead (`RAIN.lit`).
- **Traffic lights:** 3D heads with painted faces from the `signals.webp` atlas (front, back, profile, pedestrian head and its profile).
  - One head per traffic direction, mounted in front of the pole.
  - A mast arm over the lanes on roads 10 m or wider.
  - The pedestrian head sits under the vehicle head, rotated 90°.
  - The cycle is 30 s: green 12, amber 3, red 15. Signals within 45 m form one intersection, and the cross street runs half a cycle out of phase.
  - The lights keep their own cycle: the car can meet a red. (Until 2026-12-22 the autopilot never ran one: signals ahead on its route skipped to green in time.)
- **Statue** (`props/statue.ts`, Bridge Circle's island): a bronze brontosaurus about 21 m long, its head 7.8 m up, on a round stone plinth (3.6 m in radius, 1.2 m high) with a cyan light line round its top.
  - Modeled in code: tubes with oval cross-sections (taller than wide) along curved spines, one for the body from the tail to the neck, one for the head and one per leg; one geometry, one draw.
  - Shaped after skeletal reconstructions: the hips are the highest point and the back slopes down to the shoulders; the chest is deep, so the belly hangs below the backbone; the forelegs are shorter and slimmer than the hind legs; the neck is deep at its base, rises at the shoulders and runs on straight at about 30°, with the head tilted down and turned a little to its right; the tail sweeps to one side and ends in a thin whip. It is walking: the left hind leg and the right foreleg are forward.
  - Lit with no lights: four cyan uplights on the plinth's edge and the night sky are baked into its vertex colors, so it glows teal from below and fades into the dark towards the head. A soft cyan pool lies on the lawn round it.
  - It walks with the traffic past the Long Bridge, so a car coming off the bridge sees it side on. The plinth stops the car; the tail and neck reach over the lawn, out of the car's way.
  - A Goku statue was asked for first; it is a copyrighted character, so the statue is a dinosaur of our own.
- **Countryside** (`props/countrySites.ts`, `props/country.ts`, `COUNTRY`; 2026-12-29). It is worked out from the map as the game runs, always the same, so `city.json` does not change.
  - **Open country** is all the land past the districts, coming up over 40 m; not the beaches, nor the lawn of a roundabout. The terrain is a dark green there, with grass, flowers and a bush here and there, in patches (`Fields`). They are planted around the camera as it goes, in tiles of 40 m up to 120 m away, one tile at a time over a few frames, so no frame takes long, and taken away once well behind: the island has room for millions of clumps, and only a few thousand are ever near.
  - **Along the country roads** (`COUNTRY.roads`, ten of them, some 21 km) there is more: dirt creeps raggedly over the asphalt up to the white line and spreads 0.8–2.4 m past it; the grass and the bushes are thicker; **groves** of 3 to 8 trees stand every 55–130 m, with open country in between to see the hills: round trees by the farmland, black pines along the coast, conifers in the hills, bamboo and cherries towards the hot springs; and **wooden poles** every 40 m on one side, closer in a tight bend, carry three cables that sag between them. The vehicle bumps into the poles.
  - **The houses** are those of §5.2 in their country version, the 250 of them out of the districts: a stone foot that takes up the slope, a higher roof, often a chimney, and a porch with a lantern that lights the wall and the grass.
  - **The plants** are upright pictures that face the camera, four of grass and four of bushes, painted leaf by leaf on a canvas at load, one instanced draw per tile. They stand on a round foot (in a row, the blades cut the ground in a straight line), and grow out of the ground at the distance where they start to be drawn, so none pops in.
  - **Their light** is worked out per plant, with no real lights: a dim night blue, the street lamps near it (their places are fixed) and the vehicle's headlights ahead of the camera. They are drawn after the sheets of light that lie on the ground, which would shine over their feet otherwise.
  - **Cost** on the Asus (Intel HD 620, 1600×747), with the plants along the two roads only: GPU 9.1–9.4 ms at 60 fps, as in the city.
- **Crossings:**
  - signalized: two parallel lines plus a stop line on the approach half (full width on one-way roads)
  - zebra: stripes plus a blue sign on each side
  - marked without signals: the two lines only

### 5.4 Driving
- **The player drives** (Phase D): arrows, WASD, the on-screen arrows or a gamepad (§5.7), on any street. The road's speed limit is a guide shown on the minimap, not a cap.
- **Camera:** at 1.15 m height, with slight body roll, looking about 8° down at a point 16 m ahead (it looked slightly up until 2026-12, then level; the 80s cockpit's high dashboard hid the road). The steering wheel follows the steering.
- **Car or motorcycle** (2026-12-29): `V` or the panel's *Motorcycle* button changes vehicle behind a fade, stopped on the spot (`Session.change`). Where the other one does not fit, as the car when a motorcycle has stopped at a wall, it is put at the nearest place where it does, up to 5 m away and never through a wall (`nearestRoom`); where there is none, the vehicle stays. The game asks for one at the start (§5.7); `?vehicle=motorcycle` or `?vehicle=car` skips the question. What sets them apart is in `VEHICLES` (`config.ts`): handling, eye height, lamps and body.
- **The motorcycle** (`drive/motorcycle.ts`) shares the car's throttle, brakes and bumps, but turns by leaning. The steering asks for a sideways push, up to 8.5 m/s²; the lean that goes with it (up to 24°) follows like a critically damped spring at 5.5 rad/s, so it takes a moment to fall into a bend and never swings past; and the lean sets the turn. It turns tighter than a real motorcycle for the same lean, which would need 41° for that push: the first version had the real ratio (35° for 6.9 m/s²), and on the screen it looked like a lot of lean for little turn. Under 2 m/s the handlebars steer it as a bicycle, and from there to 6 m/s it goes from one to the other. It speeds up at 3.4 m/s² (the car, 2.2), reaches 150 km/h, and is pushed backwards at walking pace.
  - **Its camera** is at 1.45 m. The head takes half of the lean, swings in with it and looks a little into the bend; the bike on the screen takes the rest. It dips a little on the brakes. `scene/eye.ts` shares the eyes' height with what works out the road's height from the camera's (rain, wet reflections).
  - One round headlight instead of two, and a body of 2.1 × 0.8 m for collisions and for the other cars.
  - Not yet: getting off, pushing it on foot and going into a garage.
- **Traffic** (`src/ts/traffic/`, 2026-12-26): a few other cars, for company and not as a challenge. Driving, one meets some 3 to 7 a minute.
  - **Network** (`network.ts`): the streets as lanes between junctions, and a curve across each junction from one lane to the next, worked out the first time a car needs them. A lane ends short of the streets it meets, farther back where they cross at a slant.
  - **Driving** (`sim.ts`, no three.js, tested for hours of traffic on Lowlight: no car touches another or runs a red). Each driver keeps the right-hand lane, holds 72–95% of the limit, slows for bends, picks a way out at random at each junction (main roads and straight on more often, never back) and keeps its distance with the Intelligent Driver Model (Treiber, 2000). They obey the traffic lights' own cycle. A junction is asked for when it is time to brake for it and granted if no car crossing it is in the way and the street after it has room, so there is no gridlock, with or without lights.
  - **The player:** a car brakes behind the player's car when it is on its lane, and waits for it at junctions. The player's car does not go through others: it bumps softly, as into any obstacle.
  - **How many:** by the length of street around the player, avenues counting more, at most 30. They appear 285–320 m away, where the fog hides them, mostly ahead, and are taken away past 340 m. The streets are filled at the start and after a fast travel.
  - **Look** (`models.ts`, `traffic.ts`): three low-poly models made in code, a saloon, a van and a taxi with a lit roof sign, one instanced draw per kind, painted per car. White headlights with a soft pool of light on the road ahead, red tail lights, brighter when braking, and all of them streak on the wet asphalt (`Streaks`). The player's headlights light the cars ahead.
- **No autopilot** (since 2026-12-22). Until then the game also had **Relaxed** mode: an autopilot that drove endless routes over the main roads (a road graph, a turn-limited search, routes picked by their trees and chained with no seams), with "New route" and a switch between modes. It was removed once the player could drive anywhere: the game is about driving, and the planned routes did not follow the city's changes (an elevated road it marked and drove under, §8.2).

### 5.5 Vehicle models (`cockpit/`)
What the player sees of the car or the motorcycle around them, as simple solids in the 3D scene (since 2026-12-29). Until then both were Nano Banana drawings laid over it as SVG and HTML, and next to the street they looked like they came from another game. The drawings (`cabin9.webp`, `wheel9.webp`, `handlebars.webp`, `tank.webp`) and their code are in git's history, before PR #74.

- **Style** (`shape.ts`): plain shapes in flat colors, joined in one geometry (`Shape`), drawn twice: once shaded and once as a dark outline.
  - `solidMaterial` shades in soft steps: a blue night from above, the two nearest street lamps (`lightRide`) and a thin light along the edges. The car's cabin gets half of the lamps' light, since its roof shades it.
  - Being in the scene, they go through its fog, glow and color grading. The grading turns pale yellows and warm browns towards cyan, so lights that must look warm are redder than they should look (`BEFORE_GRADING`), and the gloves' brown leans to red.
- **The car's cabin** (`cabinModel.ts`): a 1980s sedan, left-hand drive, with no brand. It goes with the camera.
  - **Traced from the drawing:** `at(px, py, d)` is the point `d` meters ahead that shows at a pixel of the drawing's 1376×768 frame, and nearly every part is placed with it. The camera still uses that frame (`FRAME`), scaled to cover the window from the bottom up.
  - **Gauges:** speedometer 0–140 km/h, tachometer 0–8, which climbs through a gear every 20 km/h. The speedometer's needle gets paler over the speed limit.
  - **Steering wheel:** lies back a little and turns on its own axis with the front wheels.
- **The motorcycle** (`motorcycleModel.ts`): a café racer of our own, with no brand: tank, clamps, bars, clock and bar-end mirrors. It stands on the road under the rider, leans with the bike (the camera takes half) and turns its bars about the steering head. The headlight is there, hidden behind the clock from the rider's eyes, as on a real one.
- **Hands** (`hands.ts`): brown gloves and dark sleeves.
  - **On the grips** the hand closes round the bar and turns with it.
  - **On the wheel** (`gloveOnWheel`), near three and nine o'clock, the back of the hand faces the driver, the thumb crosses the rim and the fingers go behind it. The hands follow half of the wheel's turn, and the rim slides through them for the rest: following all of it, an arm came up in front of the road. The sleeves run from each wrist to an elbow that stays still.
- **Mirrors** (`mirrors.ts`): not the real scene, but lights that recede at the vehicle's speed (lane dashes, street lamps, a few signs), painted on a small picture for each glass and only while moving.
- **The scene keeps out of the car:** no rain falls within 1.6 m of the eyes, and the plants nearest the camera lie down.
- **Cost:** 24.5 thousand triangles the cabin, 17.7 thousand the motorcycle, outlines included. Small round parts have few faces: they were most of the triangles at first, and it does not show.

### 5.6 Minimap
- **Where:** a round map in the lower right corner, like in a video game (`ui/minimap.ts`, `css/minimap.css`). On the motorcycle it goes to the upper right corner, out of the way of the right hand. A click or a tap on it opens the big map. On a touchscreen the thumbs hold both bottom corners, so it moves to the top right and shrinks to about a fifth of the screen's width in portrait or a quarter of its height sideways. (Until 2026-12-23 it stayed at the bottom on phones, just left of the pedals; in portrait it grew over the steering buttons, and it let taps through, so it never opened the big map.)
- **What:** streets, parks and water within 200 m, heading up around the car in the middle. N, E, S and W sit on the ring, turning with the map (N in red), so the player knows which way the city lies. The speed-limit sign sits on its rim; under it, the district the car is in (small, cyan, from `districts` in `city.json`; nothing in the countryside) and the current street name under it.
- **Big map and fast travel** (`ui/bigmap.ts`): `N`, the panel's *Map* button or a click on the minimap opens the whole city, north up, with its districts, coves (at their piers) and landmarks named (`places` in `city.json`) and the car as a red arrow. The main avenues (four lanes or more) are named along their own line, on the straightest stretch clear of the other names (`ui/avenueNames.ts`); a name with no room is left out. The places' names move up or down where they would cover each other or the car (`ui/placeNames.ts`); the game pauses while it is open. Clicking a name, or any street, travels there behind a fade, onto the nearest street, stopped. `N` or `Esc` closes it.
- **Why:** the cockpit is now a 1980s Japanese sedan (2026-12-16, §5.5), which has no touchscreen. The modern car screen with its Map and Music tabs is gone.
- **Music (hidden for now):** the YouTube player lived on the car screen, so it is hidden until it has a new place, maybe the radio-cassette's display. The code stays (`screen/music.ts`, `link.ts`, `youtube.ts`) and its rules still apply when it comes back:
  - the link is pasted by the player and lasts for the visit; a playlist, a single video or a video inside a playlist;
  - the player stays visible, with no controls over the video; playback starts from a user action; minimum size 200×200 px.

### 5.7 Controls
A loading screen (the city's name, a progress bar and the step being built) covers the game while the city loads, is built and its shaders compile, so nothing looks clickable while the page is too busy to answer. Then it asks **what to drive** (`ui/picker.ts`, 2026-12-29): motorcycle, already pointed at, or car, in a box over the windshield with the vehicle pointed at behind it. A click, Enter or a gamepad's accelerator starts in it, and Esc too. It comes up on every visit, unless the address says the vehicle. The game opens with the player at the wheel (Phase D), stopped inside their **garage** (since 2026-12-29), on River Road, facing out: the field across the road and the whole lit city on the horizon.

**The dirt tracks** (`props/trackSites.ts` for where they go, `props/tracks.ts` to draw them, `TRACKS`) lead to what is off the streets. The city's own come from the skeleton (`tracks` in `city.json`): to South Cove's pier, to North Cove's lookout, to the three beaches, and to a clearing over the crater lake, with two benches, a lantern and no trees in its view. Each has a wooden sign with its name where it leaves the road, and is a dashed line on both maps. Besides them, the houses in the country have one from the road to their door, worked out as the game runs (some 220 of the 250: not where something or a steep bank is in the way). They are two ruts with grass between them and ragged edges that turn into the ground's own color; nothing grows on them.

**The railway** (`props/railwaySite.ts` for where its parts go, `props/railway.ts` to draw them, `RAILWAY`) is the Coast Line: one track of 12 km between Coast Road and the sea, from near Long Bridge to the Harbor, with 13 level crossings in West Cove and South Cove. Its bed is a strip with a picture of stones, sleepers and rails; the rails are more than a picture only within `rail.far` m, as farther they would flicker. The masts stand on the sea's side, closer together in a bend so the wire stays over the track. A street crosses it on dark panels level with the rails, a dirt track on planks, both with crossed boards that warn of it; over South Cove's river it has a bridge with steel girders. It is one more surface to drive on (`Surface.lay`).

**The trains** (`props/trains.ts`, `props/trainModel.ts`, `TRAINS`) all go one way, one every 210 s at 16 m/s, so three or four are out at a time, some 3.4 km apart. Where they are is plain arithmetic on the game's clock (`fronts` in `props/railTraffic.ts`), so nothing is simulated and only the nearest one is drawn. The line is a loop: at the Harbor it goes into a tunnel and comes out near Long Bridge. There is no tunnel, only its two **mouths** (`props/portal.ts`): a concrete block with an arch, black inside, in a hill the generator raises past each end of the line (`HILL` in `gen/rails.ts`). A train appears and goes away behind that black. It has three cars of our own design; their sides and fronts are two pictures, the paint and what is lit inside (the seats, the straps, a few people), and their windows show on the wet street where they cross one. A train does not stop for anything: who stands on the rails is pushed aside, along the rails and before its front gets there (`Trains.clear`). There are no stations yet.

**The level crossings** (`props/railTraffic.ts` for when they close, `props/levelCrossings.ts` for the barriers and lights, `GATES`) follow the trains' timetable. The two red lights of each swap for 3 s and its bell rings, then half barriers come down, the train goes by, and all goes back; about 27 s in all. A barrier closes only the lane that comes to the line, so nobody is shut in. It stops the player's car once it is almost down. The other cars (`Gate` in `traffic/sim.ts`) stop at the white line, do not stand on the rails when there is no room past them (behind the player or another car that has stopped, counting those already on their way there), and do not turn into a street whose crossing is closed if there is no room to wait before it; where a junction is too near the line, they wait for it before the line. All of it is hidden farther than `GATES.far` m.

**The wooden piers** (`props/pierSite.ts` for where one is, `props/pier.ts` to draw it, `PIERS`) are worked out as the game runs from the piers in `foot` that end at a cove listed in `PIERS.coves`; one that is not listed is drawn as a footbridge. All are planks with gaps the water shows through, on piles, with ropes between low posts, few warm lanterns and a red light at the end; no neon. Each cove has its own:
- **West Cove**, the fishermen's: the longest, down a ramp from the street to 1.35 m over the water, with their hut and crates on the platform at its end, and boats along it.
- **South Cove**, for a walk from the beach: shorter, with a row of benches at its end and only small boats beside it.
- **North Cove**, on a cliff some 24 m high: a lookout at the top with two benches, and stairs with landings down to a small landing stage.

The motorcycle can ride out on them (in North Cove, onto the lookout) and turn around at the end; two posts at the entrance leave too little room for the car. Their light is worked out at load for every corner of their faces (`props/lit.ts`, shared with the garage). The boats' lights are rosy, not yellow, which the grading would turn cyan.

**The garage** (`props/garageSite.ts` for where it is, `props/garage.ts` to draw it, `GARAGE`) is a workshop of boards worked out as the game runs, so `city.json` does not change. Its outside is made as the houses are (§5.2). Inside, a bench with tools on the side the vehicle stands on, shelves, tyres and, under a cover, the vehicle the player is not in: the car or the motorcycle, each with its own shape. Its lamp is worked out at load, once, for every corner of its faces, and is rosier than it looks: the grading turns everything from orange to yellow cyan, and this is the one warm room in a cold night. It belongs to a two-floor house beside it (`garageHouse`: one more building of the city, drawn like the others), with a path of slabs from one to the other and a letterbox by the road. The vehicle bumps into its walls, the bench and what is under the cover; no rain falls under its roof; no trees grow across the road, in the way of the view; and it is on the big map, to go back to.

Until then the game started at the city's start (`start` in `city.json`, still used by a city without the garage's street): at the end of the Long Bridge, heading down to Bridge Circle, with the floodlit dinosaur on the circle's island and Downtown behind it. A lit "Welcome to Lowlight" sign still stands on the left where the bridge comes down, off the line to the statue (`props/welcome.ts`, a panel drawn on a canvas, on two posts the car cannot drive through). (Until 2026-12-22 the game started on the Bay Expressway just off the circle, heading into Downtown.) A card at the top of the windshield (`ui/intro.ts`) says how to drive (the keys, or the on-screen arrows on a touch screen) and the few keys worth knowing; it fades away once the car has driven 250 m or after 25 s. The panel starts hidden (`H` or a tap brings it back). The shortcuts below are off until the city is loaded. (Until 2026-12-17 a dialog asked for the mode on entry; it came up before the city was ready, so its buttons did not answer for a while; the question for the vehicle waits until everything is ready. Until 2026-12-22 `R` started a new route and `M` switched to the autopilot.)

| Input | Action |
|---|---|
| Arrows or WASD | ↑ accelerate · ↓ brake, then reverse · ← → steer |
| On-screen arrows (touch screens) | ◀ ▶ bottom left, ▲ ▼ bottom right; several fingers at once |
| Gamepad | left stick or d-pad steer · right trigger accelerate · left trigger brake, then reverse |
| Space | Pause |
| V | Car or motorcycle (also the panel's *Motorcycle* button) |
| M | Sound on or off (also the panel's *Sound* button) |
| L | Rain: start a shower now, or end the current one |
| N or a click on the minimap | Big map: click a place or a street to travel there; N or Esc closes it |
| H or tap on the scene | Show / hide the panel |

With Ctrl, Cmd or Alt down a key is the browser's, not the game's, and a shortcut held down counts once. While the big map is open the game stays paused: `Space` and `V` do nothing.

### 5.8 Sound (`sound/`)
The engines, the wind and the tires (since 2026-12-29) the level crossings' bell and the trains (2026-12-30); no music for now. There are no audio files: every sound is worked out at load.

- **How the engine revs** (`drive/engine.ts`, `ENGINES`): it only follows the vehicle, it does not move it. The gears change by themselves, up later the harder it pulls; in first the clutch slips until the wheels catch up; and it flares up when it starts. The car's tachometer reads it too.
- **Its loops** (`sound/loops.ts`): each firing is a burst that rings at the exhaust's own notes and is never quite like the last, on a loop of whole cycles, so it has no seam. The car is an old four-cylinder heard from inside, even and muffled. The motorcycle is a parallel twin with its cranks at 270°: it fires at 0° and 270° of every 720°, which gives it an uneven gallop at low speed.
- **While driving** (`sound/engineSound.ts`, `SOUND`): two loops, made at a low and a high speed, play faster or slower with the engine and cross over. A low-pass filter stands for the muffler: pulling, it opens and gets louder; coasting, it hums. The wind and the tires are one loop of noise that rises with the speed, louder on the motorcycle.
- **The bell** (`bellLoop`, `SOUND.bell`): soft strikes that ring over each other while a crossing's lights blink, louder the nearer it is (up to `GATES.bell.far` m) and fainter inside the car.
- **The trains** (`trainLoop`, `SOUND.train`): the rumble of the wheels and their knocks over the joints, a car's length of them over and over, from the side the train is on (up to `TRAINS.sound.far` m).
- **When:** browsers allow sound only after the player touches the page, so it is made at the first key, click or touch. It fades out and stops working while the game is paused or its tab is hidden. `M` or the panel's *Sound* button turns it off, which is remembered (`localStorage`).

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

The game is built iteratively. Every phase ends in something you can open and use on the published site, and every push inside a phase keeps it working. Code is ported from the `prototype` branch (§3.0), in TypeScript and with English UI text.

### Phase 0 · Infrastructure (no game yet)
1. Build and deploy: `package.json` (esbuild and TypeScript, pinned), `package-lock.json`, `tsconfig.json`, `.gitignore`, `.github/workflows/deploy.yml` (type-check, build, deploy) and a placeholder page in `index.html` + `src/ts/main.ts` + `src/css/main.css`. Set the Pages source to GitHub Actions. Done when the placeholder is live.
2. Data and asset tools: `tools/build_city.py`, `tools/key_asset.py`, `tools/overpass/santiago.overpassql`.
3. Docs: `docs/design.md`, `CLAUDE.md`, `README.md`.

### Phase 1 · First drive
Goal: an endless drive through Santiago, still without the cockpit.
1. Scene: `three` + `@types/three` from npm, renderer, camera, gradient sky, fog, lights, bloom and grading. A dark, empty world.
2. City: `data/santiago/city.json`, `src/ts/types.ts` with its types, buildings (facade textures with warm windows) and roads with lane markings.
3. Driving: follow the precomputed `route`, speed from OSM limits and curves, camera in the lane, street name on screen, pause.
4. Endless routes: road graph, turn-limited search, tree-weighted route choice, chaining and "new route".

### Phase 2 · Cockpit
Goal: you are inside the car.
1. Cockpit overlay (`cabin8.webp`, replaced by `cabin9.webp` in 2026-12) and the shared 1376×768 framing (§5.5).
2. Steering wheel and gauge needles.
3. Mirrors with fake receding lights.
4. Touchscreen with the Map tab (street map, route, current street name, speed-limit sign) and the New route button. The street name lives only on this screen, not over the windshield.

### Phase 3 · Streetscape
Goal: the city feels alive and real.
1. Sidewalks, parks, water channels and bridges.
2. Trees (sprite atlas, species from OSM).
3. Street lamps (sprite atlas, sodium light pools).
4. Traffic lights and crossings, with the green-ahead rule.
5. Shop signs, far city lights and the mountain range.

### Phase 4 · Music
Goal: drive with your own music.
1. Music tab: paste a YouTube playlist, video or video inside a playlist; player on the touchscreen, previous/play/next, now-playing line.

Dropped (2026-12-02): fullscreen, and remembering the link and the last tab between visits.

### Phase R · Review fixes
Goal: fix what the first full project review (2026-11-30) found before adding more features.
1. Bugs: traffic lights stay in phase after a turn (`signals.ts`); links with "Https://" rejected (`link.ts`).
2. Keyboard and screen readers: hidden panel out of the Tab order; error messages announced, and the panel stays open if YouTube fails; play/pause label follows its state; Space on a focused button presses it; "New route" out of the tab list.
3. Pause renders once instead of every frame.
4. Deploy workflow: Pages permissions only on the deploy job; Dependabot for npm and Actions; Actions pinned to commit SHAs.
5. Ship Space Grotesk with the site instead of loading it from Google Fonts (npm `@fontsource/space-grotesk`).
6. Tests: Vitest with tests for the link parser, route search (no U-turns) and `Route`; CI runs them before deploy and on every pull request. Tests live next to the code as `*.test.ts`.
7. Three.js r147 → r187 (and `@types/three`): `colorSpace` instead of `encoding`, `colorspace_fragment` in the custom shaders, and the color pipeline in §5.1 so the look stays the same. Needs npm with network to update `package-lock.json`.

Open, no fix yet: car-screen buttons and text are small on phones and do not grow with browser zoom. Revisit together with the YouTube player size (§9).

Review memory lives in `.claude/review/PROJECT-REVIEW.md` (committed); the rest of `.claude/review/` is ignored.

### Phase D · Take the wheel
Goal: let the player drive the car, as an alternative to the autopilot. Phase 5 is frozen until this is done.
1. Choose on entry (replaced by opening in Drive behind a loading screen, 2026-12-17, §5.7): **Relaxed** (the autopilot, as today) or **Drive** (manual). At first it was fixed for the visit; since 2026-12 the mode switches live (step 6). "Who drives" becomes a pilot interface with two implementations that give the same outputs (position, heading, speed, steering), so the camera, wheel, needles and mirrors work with either. Relaxed must behave exactly as before; covered by tests.
2. Keyboard driving: arrows or WASD (up accelerates, down brakes and then reverses, left/right steer). Simple car model: acceleration, braking, steering that depends on speed, inertia. Speed is free up to the car's top speed (about 120 km/h); the road's limit is a guide, not a cap: the sign on the car screen (now the minimap) shows it and the speedometer needle turns amber above it, with no penalty. Any street of the map, not only the main roads. At first there were no crashes: leaving the carriageway slid the car softly along the curb. "Can the car be here?" is a separate piece, so D.5 replaced it.
3. The city without a planned route, in Drive mode: lamps on the streets near the car; the map shows where the car is, with no route; the street name comes from the road under the car; traffic lights keep their real cycle (no green-ahead, so the car can meet a red).
4. On-screen arrows for touch screens (left/right on one side, up/down on the other, semi-transparent, only on touch devices) and gamepad support (Gamepad API).
5. Collisions. The car goes anywhere: streets, sidewalks, squares and parks. What stops it: building footprints and ponds (polygons), tree trunks and the poles of signals, lamps and zebra signs (circles), channels (except under bridges) and the end of the map (the box around every street). Our own geometry, no physics engine: the body is three circles as wide as the car along its length, and every move checks them, turned. A glancing touch (within 30° of the motion) slides along the obstacle, losing speed; a real hit is a soft bump: the car stops, bounces back at 15% of its speed (at most 1.5 m/s) and the camera nods forward a little. No damage, no score. Known: a few short OSM streets run into or under buildings (about 0.5% of all street length), and those parts are blocked like any building.
6. Switch mode without reloading: a *Take the wheel* / *Autopilot* button in the panel, or `M`. Relaxed → Drive: the player takes the car where the autopilot has it, at the same speed, with no jump. Drive → Relaxed: the planner starts a route on the nearest street within 80 m that goes the car's way (`Planner.from`), and the car moves onto it behind a short fade.
7. Drive only (2026-12-22): Relaxed mode, the autopilot, its routes and the mode switch are removed (§5.4). The route code (`src/ts/route/`, `gen/route.ts`) and the route fields of `city.json` went with it; the traffic lights' green-ahead, the minimap's yellow route and the lamps along a route too.

### Phase C · Our own city
Goal: a fictional city designed for the game, instead of a crop of a real one (decided 2026-12-02, see §8.1). Why: control of the mood (long avenues, a curved coast road, a neon district), streets designed for driving (no awkward corners or tight L-turns), size and density we choose, complete data (every street has a speed limit, every building a height), and a closed street network: the OSM crop cuts every street that crosses its edge, so the car can reach the end of a street and find nothing.
The city is still a `city.json` (§4.3), so every game system works unchanged. Santiago stays in `data/` as a reference.
1. **Skeleton format** (§4.5; first sketch, Lowlight, done). The hand-designed part: coastline and sea, a ring road that encloses the city, the main avenues (name, lanes, speed limit) and the districts (polygons with a kind: downtown, residential, coast, park, later neon). GeoJSON with our own properties, so it can be drawn in any GeoJSON editor (geojson.io, JOSM) and diffed in git: `data/<city>/skeleton.geojson`.
2. **Generator** (done: `src/ts/gen/`, `npm run generate -- data/lowlight/skeleton.geojson data/lowlight/city.json`; try it with `?city=lowlight`). From the skeleton to a `city.json`, with seeded random numbers (the same skeleton and seed always give the same city):
   - **Streets** (`streets.ts`, `network.ts`): the skeleton's roads, plus each built district's outer edge and streets traced along a cross field (see "Street network" below; spacing and width by kind: tight in the neon district, wide in the harbor). Everything goes into a planar graph where every crossing is a vertex both streets share, as in OSM. Local streets that run alongside another street are dropped, about 4% of the rest are dropped at random for longer blocks, local dead ends are pruned and only the connected network is kept. Stretches over water become bridges.
   - **Street network** (`field.ts`, `trace.ts`; 2026-12-17). Until then each district was one straight grid at its angle, clipped by its outline: stair-stepped edges, triangles and short jogs where two grids met, streets that ignored the coast, the avenues and the slopes, and no streets between the avenues and the local ones. Now, after Chen, Esch, Wonka, Müller and Zhang, "Interactive Procedural Street Modeling" (SIGGRAPH 2008, the basis of CityEngine's street tools; the open-source map generator by ProbableTrain uses it too):
     - *A cross field* gives the direction of a street at every point, and of the streets across at a right angle. Each district pulls towards its `grid` angle (fading out over 150 m past its edge); main roads and the coast pull towards running along and across them (Gaussian falloff, 110 and 140 m); slopes over 4% pull towards the contour lines. Directions are blended as angles times four, so θ and θ + 90° count as the same and two grids at right angles add up instead of cancelling. Smooth noise bends them a little: 2–3° in the harbor and downtown, 7° in the neon district, 16° in the residential districts. The field is computed on a 20 m grid and blurred, so streets bend gently and do not curl.
     - *Streets are traced* as evenly spaced streamlines (Jobard and Lefer 1997): collectors first (3.2 times the local spacing, 10 m wide, named "… Avenue"), then the local streets between them, each starting from a road already there. A street stops at the edge of the built area, where it would run beside another one closer than 0.65 of its spacing, or after turning 125° in all. Streets that stop in the middle of a block are joined to the street ahead (within 110 m, 50° off their way), so they end in a T-junction instead of being pruned.
     - *Clean-up:* junctions joined by less than 28 m of local street merge into one; what is left of a collector shorter than 160 m becomes a local street.
     - *District edges* are rounded (three passes of corner cutting) and kept only where they face the countryside or the coast: where two districts meet, the streets run on from one into the other.
     - Measured on Lowlight against the grids: junctions closer than 25 m to another went from 89 to 29; junctions with an angle under 40° from 13 to 7; still no dead ends and one connected network. (A bug was fixed on the way: a district edge that was a closed ring, a district touching no other, was dropped whole, because the run was measured from its first point to its last, which are the same.)
     - *Made for driving* (2026-12-29). The city drove like a grid: a corner every 65 m, streets that led nowhere. Seven new avenues in the skeleton make long circuits, and the blocks are larger (`GRID`: 130 × 92 m downtown and residential, 105 × 75 neon, 150 × 108 harbor). The clean-up also joins the streets it cuts short to the next one ahead, drops hairpins (a street that comes back near where it left, `dropHairpins`), keeps local streets off roundabouts (`clearRoundabouts`) and bends the corners left where a junction went (`roundCorners`, up to 32 m on each side). Measured on Lowlight: junctions from 1,016 to 507, and the median distance along a local street without having to turn a corner from 647 to 995 m; still closed.
   - **Buildings** (`fill.ts`): both sides of every street, in the style of the district behind them (downtown towers, narrow neon shops, houses and some apartment blocks, harbor warehouses, a house now and then in the countryside), then the inside of the blocks along the district's grid. Nothing overlaps a street, its sidewalk, the water or another building. Shop signs on street-facing facades, most of all in the neon district.
   - **Trees, by biome** (`BIOMES` in `config.ts`; ten species in `trees.webp`, the second row added 2026-12-16 from a Nano Banana sheet (straight trunks, no exposed roots), keyed by distance to the chroma green so the bamboo keeps its color, and night-tinted like the cabin): within ~160 m of the sea fan and coconut palms and Japanese black pines, with a row of palms along the inland edge of each beach; woods in the parks, mostly conifers with some black pines and zelkovas; street trees in residential and downtown districts, one species per block (planes and zelkovas downtown; planes, zelkovas, generic trees, jacarandas and cherries in the residential districts; cherries in bloom, jacarandas and bamboo in Hot Springs).
   - **Seafront** (`walks.ts`, `seafront`): wherever a road without sidewalks runs with the sea a few meters past its edge, a 3 m sidewalk on that side and a rail along its outer edge, between the street and the water (`seawalls`); the car hits it. The rail (`props/seafrontSite.ts`, `props/seafront.ts`, `SEAFRONT`) stands on a low stone base with a cyan light under its cap, level with the sidewalk, and the sea shows through it: what is under its handrail, a post and two tubes every 2.4 m, is a painted picture that repeats (`seafront-rail.webp`), so far away it fades instead of flickering. It has small warm lanterns, painted too (`seafront-lantern.webp`, turned to the camera and drawn switched off: the game lights the glass and adds the glow), and a row of palms before it, clear of the lamps and the traffic lights. (Until 2026-12-30 it was a 0.9 m concrete wall, which hid the water. Both pictures come from one Nano Banana image, 2026-12-31; the tubes were stretched to the 2.4 m and mirrored so the picture meets itself, and the upper one moved down from the handrail.) Bridges keep their railings instead.
   - **The rest:** sidewalks (as the OSM pipeline cuts them), traffic lights and signalized crossings on every arm of the junctions of main roads, round its bends if it has them near (until 2027-01-01 an arm with a bend within some 15 m got none, 45 of them; only an arm that meets another junction at once still has none), moved back with its crossing where a pole would stand on another street, as at a sharp angle (and of avenues with local streets downtown, at most one every 150 m), the sea as quads along each coast as far as the next land, lakes and rivers (and, until 2026-12-22, the autopilot's initial route). Lamps are placed by the game along every street, as for any city.
   - Not yet (then): the railway, beaches, elevation (the expressway and the volcano are flat for now, step 5).
3. **Closed network, tested** (done: `src/ts/gen/check.ts`). A check over the street graph as the game reads it (roads meet where they share a vertex): no dead ends and every point reachable from every other, respecting one-way streets. `npm run generate` fails if it does not hold, and a test runs it on the committed `data/lowlight/city.json` (Santiago fails it: the OSM crop cuts streets at its edge). Beyond the ring there is sea, hills or a wall of dark buildings, never the end of the world.
4. **First city** (done, 2026-12-16). Lowlight, generated whole (its built districts cover about 4 km², less than the Santiago crop), is the city the game loads. Santiago is no longer played (no selector, no URL parameter); its data stays in `data/santiago/` as a reference. With it the on-screen OSM credit went too. Tuning it by driving it goes on.
5. **Later:** the neon district (its own lights and signs), and elevation: a tunnel, roads over roads, hills. Elevation is a change to the `city.json` format (today the city is flat, §9), so it gets its own design first (§4.6).
   - **Neon district** (done, `props/neon.ts`; `signs` and `garlands` in `city.json`): blade signs out of most facades, a generic English word written top to bottom (BAR, HOTEL, KARAOKE…, no brands), readable from both sides along the street, with a pool of light on the sidewalk and a streak on the wet road; lit panels on the roofs of the taller buildings, facing the street; about one sign in eight fails now and then (off for a beat, a stutter), on the game clock; strings of bulbs across the narrow streets, hung between facades. Downtown gets a few blades and roof signs too. The words are drawn at load time into a canvas atlas (one cell per word), one instanced draw call per kind of sign.
   - **Beaches and coves** (done, `gen/coast.ts`, `props/boats.ts`): the skeleton's `beach` lines are snapped to the coast and become sand `width` meters inland (`beach` in `city.json`), where nothing is built and no local street runs; its `pier` lines become footbridges over the water (`foot` with `bridge`), with lanterns along both railings. Small fishing boats are moored along each pier and a few lie at anchor off its end (`boats`): dark hulls with lit cabin windows and a masthead light, rocking on the swell, every light streaking on the water. Lowlight has a beach and a pier at each of its three coves.
   - **Elevation:** designed in §4.6 (2026-12-16), built in the steps listed there (step 1, the ground, on 2026-12-16). The railway is laid on the terrain (§4.6, step 6): its track, its level crossings and its trains are done; the stations come next.

### Phase M · Motorcycle
1. Handling, lean, camera and a provisional drawing, chosen with `V` (done 2026-12-29, §5.4).
2. Final art: a café racer's tank, handlebars, clock and gloves with Nano Banana (done 2026-12-29, replaced the same day by 3).
3. The motorcycle and the car's cabin as solid models in the scene, with hands on the wheel (done 2026-12-29, §5.5).
4. A garage to start from, with the city on the horizon (done 2026-12-29, §5.7).
5. Later: get off it, push it on foot.

### Phase O · Outskirts
1. Grass over all the open country; along Orchard Road and River Road, also worn edges, bushes, groves and poles with cables (done 2026-12-29, §5.3).
2. The roadside of the other country roads: the Coast Road, Hot Springs Road, the volcano's roads (done 2026-12-29).
3. Country houses with roofs, porches and lit windows (done 2026-12-29, §5.3).
4. Dusk: a low sun behind the hills, with the night as an option.

### Phase 5 · Final look
Frozen (2026-12-02) while Phase D was under way; the wet road was taken out of it on 2026-12-14, for the retro look.
1. Wet road (done): every street lamp bulb, traffic-light head and shop sign leaves a long, narrow, additive streak on the asphalt, broken into uneven bands like wet asphalt, along the line from the point under the light towards the viewer, around where a mirror would show it (`d · h / (h + eye)` from its foot), brightest near the foot so it shows over the dashboard. Traffic lights take the color of their lit lens and show no streak from behind. One instanced draw call per kind of light (`Streaks`, `props/wet.ts`); the fog fades them out. Streaks are cut short (lights within 110 m, at most 30 m long, ending 6 m before the car): longer ones overlapped at the bottom of the screen and made the game several times slower. The asphalt also has a wet sheen: it mirrors the sky's glow near the horizon, more the flatter it is seen (Fresnel), so the road brightens towards the distance. Streaks lie just above the sidewalks, so a curb never cuts one in two, and are under a meter wide: wider ones read as round pools. The open shops of the neon district leave a wide, soft streak of their window's own light (`createWindowStreaks`, 2026-12-28); so does each bay of the towers and offices within 10 m of a street, once for its lobby and once for the three floors over it (`city/bays.ts`: it works out which bay of the shared texture falls where, and reads its light from the canvas). Higher windows, houses and low apartment blocks have no reflections. What lies on a sidewalk takes the height of `Surface.street`, not of the ground, which is about 25 cm lower there (until 2026-12-28 the neon signs' streaks and pools of light were hidden under the sidewalks).
2. Rain (done). It comes and goes at random (`Weather`, `scene/weather.ts`, on the game clock): dry spells of 6–15 minutes and showers of 3–8 minutes, about a third of the time raining; the first shower comes 1–7 minutes in. Each shower has its own strength, and it eases in and out over about 30 s (first a few drops, then heavier rain). The panel's *Rain* button or `L` starts a shower now or ends the current one; then the weather goes on as usual. Falling streaks in a 60 × 18 × 60 m box that follows the camera, in height too (`Rain`, `scene/rain.ts`; until 2026-12-26 its floor stayed at sea level, so it never rained on the top of the Long Bridge or on the volcano): up to 4,500 additive line segments moved entirely in the vertex shader, wrapping around the box so the rain stays put in the world; a lighter shower shows fewer of them. **The rain wets the streets** (`Weather.wetness` and `city/wetness.ts`, 2026-12-28): they are always a little damp, since the look needs its reflections, get soaked in a minute of heavy rain and dry in about 4 minutes. A soaked street reflects the lights and the sky more, stretches the streaks, and gathers puddles, which stay put in the world. It is one uniform shared by the asphalt, the lane paint and the streaks: no extra pass. Drops on the windshield were tried and dropped (2026-12-14): they looked like bubbles floating up the glass.
3. Landmark buildings with their own lighting (Gran Torre Costanera, Titanium, etc.).
4. Road surface: concrete with joints, cobblestones with vibration.
5. Bike lanes and lane arrows (`turn:lanes`).

### Phase 6 · Focus mode
1. Fullscreen with no UI and a discreet pomodoro on the dashboard.
2. Real time of day (dusk, night, dawn). Real weather was dropped (2026-12-14): rain comes at random instead (Phase 5.2).
3. Screensaver / stream-background mode.

### Phase 7 · Drive your own city
Before this phase: **load the city in tiles.** Today the whole `city.json` (a 3.1 × 2.3 km sector of Santiago, about 520 thousand vertices in 44 GPU objects, ~63 MB of JavaScript heap) is built once at load; nothing is created while driving, so memory stays flat. But the merged meshes span the whole area, so the GPU processes the whole city every frame, even what is behind the car or lost in the fog. A bigger city needs:
- tiles of about 500 × 500 m, each with its own meshes per material, so the ones out of view are skipped;
- tiles near the car built on demand and far ones freed with `dispose()` (geometries, materials, textures), by distance to the car, which also suits Drive mode;
- the data split per tile instead of one `city.json`.
Measure the frame rate on a phone first, and do it when a city large enough asks for it.

1. Port `build_city.py` to TypeScript (Web Worker).
2. Query Overpass from the browser for an address or city the user types.
3. Start or end at an address.
4. Precomputed featured cities (Santiago, Viña del Mar, etc.).

---

## 8. Open decisions

Ideas that are not committed to any phase yet. Each one gets decided later, with its own design notes.

### 8.1 Our own city
**Decided (2026-12-02):** build our own city, a fictional one designed for the game's mood, as Phase C. It is made from a hand-drawn skeleton (coast, ring road, avenues, districts) plus a generator that fills the districts. Real cities stay as an alternative: Santiago remains in `data/` (since 2026-12-16 as a reference only, not played), and Phase 7 (a city from OSM for an address the user types) still applies.

**What keeps both working:** the game only reads `city.json` (§4.3). Changes to the format should not depend on OSM-only details.

### 8.2 Elevated roads (later)
Lowlight has no elevated road for now: the three versions tried in §4.6 step 2 did not flow with the city. To be revisited later, starting from the map rather than adding one to it: first the reason the city needs it (a barrier the streets cannot cross, streets too dense for through traffic, a high bridge end, a canal or river to follow, as Tokyo's Shuto does), then where it goes, then its interchanges, drawn in 2D before anything is built. The generator already supports them (`elevated`, with `under` and `ramps` or as a skyway, §4.5 and §4.6 step 2).

## 9. Known issues
- Relief: the ground has slopes and the Long Bridge arches (§4.6 steps 1–2), but there is no tunnel yet.
- Traffic does not overtake: cars queue behind the player's car if it stops on their lane. Overtaking needs lane changes and a look at the oncoming traffic (§5.4).
- On a very short street between two junctions, a car asks for both at once without looking at the second one's light, so it can wait at that light with its tail in the first junction. Nobody hits it, as it keeps the junction reserved. Rare: 35 times in 300 simulated minutes next to those junctions, about 9 s each. Asking for green at both was tried and is worse (queues of up to 4 minutes): it needs the two lights timed together.
- Road widths without `lanes` are approximate, so some sidewalks or trees can look slightly off.
- YouTube is blocked in the Claude preview.
- Music is hidden while the cockpit changes (§5.6). When it comes back, its player must meet YouTube's 200×200 px minimum, which the old car screen did not.
- Viña del Mar exists only as an old export; it needs a new Overpass export and the current pipeline.
- The cyan highlight on the steering-wheel rim rotates with the wheel (prototype; revisit in Phase 2).

## 10. Licenses and credits
- The game uses no OpenStreetMap data and shows no OSM credit. `data/santiago/` (a reference, not played) is © OpenStreetMap contributors (ODbL), credited in the README; a city from OSM played again (Phase 7) shows its credit on screen.
- YouTube: follow the IFrame Player API terms (visible player, minimum size).
- No commercial logos or brand names on signs.
