# Project review memory

## Stack
- typecheck: `npm run typecheck` (`tsc --noEmit`, TypeScript 7.0.2); CI gates deploy on it
- build: `npm run build` (esbuild); writes `dist/`, never committed
- test: `npm test` (Vitest 5.1.2, `src/ts/**/*.test.ts`); CI runs it on push to main and on PRs
- test, locally without Vitest: bundle the tests with esbuild and run them with `node --test` over a vitest shim
- lint: none configured
- audit: `npm ci && npm audit --json` (needs network)

## Where to look
- game logic: `src/ts/route/` (graph, planner, route, driver), `src/ts/drive/` (car, obstacles, controls, manual pilot), `src/ts/props/signals.ts`, `src/ts/scene/weather.ts`
- rendering hot path: `tick()` in `src/ts/main.ts`; shaders in `props/wet.ts`, `scene/rain.ts`, `scene/post.ts`, `city/roads.ts`
- UI: `index.html`, `src/ts/screen/` (car screen, music, link parser), `src/css/`
- third-party requests: YouTube IFrame API in `src/ts/screen/youtube.ts` (user-initiated); fonts are self-hosted (@fontsource)
- no backend, no accounts, no stored user data; data is static `data/santiago/city.json`
- CI/deploy: `.github/workflows/deploy.yml` (GitHub Pages)

## Verdicts

## False-positive fixtures

## Run history
- 2026-11-30 · 351ebb2 · 4m20s · 7 slices · standard
- 2026-12-14 · 7add308 · 3m39s · 7 slices · standard
