# CLAUDE.md

**chill-night-drive**: a chill night-driving game through Lowlight, a city of our own generated from a hand-drawn skeleton, in TypeScript + Three.js. It is built with esbuild and deployed to GitHub Pages (`https://ccornejocastillo.github.io/chill-night-drive/`) by a GitHub Action.

**Before changing anything, read `docs/design.md`.** It covers:
- the vision and the stack
- the build and deploy setup
- the `city.json` format
- the game systems and the vehicles' models
- the art conventions
- the project phases

## Commands
- **Install dependencies:** `npm ci`
- **Develop:** `npm run dev`. It serves `dist/` at `http://localhost:8000` and rebuilds the JS and CSS on save; reload the browser by hand. Restart it after changing `index.html`, `assets/` or `data/`.
- **Type-check:** `npm run typecheck` (`tsc --noEmit`). esbuild does not check types; CI runs this before building.
- **Test:** `npm test` (Vitest; tests live next to the code as `*.test.ts`). CI runs them after the type-check, on pushes to `main` and on pull requests.
- **Build:** `npm run build`, which writes to `dist/`. Never commit `dist/`.
- **Rebuild a city:** `python3 tools/build_city.py <export.geojson> data/<city>/city.json [--coast]`
- **Generate our own city:** `npm run generate -- data/lowlight/skeleton.geojson data/lowlight/city.json` (from the skeleton, docs/design.md §4.5; regenerate after changing the skeleton or `src/ts/gen`)
- **Key a Nano Banana asset:** `python3 tools/key_asset.py <image> <output.webp> [--screen]` (`--screen` also darkens magenta screen areas)

## Conventions
- **Dependencies:** come from npm. Pin versions and commit `package-lock.json`. No CDN `<script>` tags.
- **Deploy:** happens on push to `main` (`.github/workflows/deploy.yml`). Every push leaves the game working.
- **TypeScript:** `strict`. No `any` without a comment explaining why. `city.json` shapes live in `src/ts/types.ts`; use them instead of raw indexes.
- **Language:** code comments and docs in English. In-game UI text in English too.
- **Performance:** merge geometry per material, use `InstancedMesh` for anything repeated and sprites for anything organic.
- **Look:** dark base, cyan light with red accents, red halation and coarse grain (`LOOKS.retro`). Color, but not garish. The vehicles' models are graded with the scene.
- **New art:** follow `docs/design.md` §6:
  - chroma `#00FF00`
  - magenta `#FF00FF` for screens
  - related pieces in a single image
- **`city.json` format changes:** update the table in `docs/design.md` §4.3 and `src/ts/types.ts`, and regenerate the data.
- **Credits:** the game uses no OpenStreetMap data, so it shows no OSM credit. If a city from OSM is played again (Phase 7), its credit must be visible on screen while it is.

## Git
- Work phase by phase (`docs/design.md` §7): one commit per push, each push leaves the published site working.
- The `prototype` branch is reference only. Port from it; never merge it.
- Show the diff and wait for the owner's approval before every commit and push.
- Commits are authored by the repository owner. **Do not add** `Co-Authored-By` or `Claude-Session` trailers.
