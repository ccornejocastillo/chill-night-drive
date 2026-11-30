# Project review memory

## Stack
- typecheck: `npm run typecheck` (`tsc --noEmit`, TypeScript 6.0.3); CI gates deploy on it
- build: `npm run build` (esbuild); writes `dist/`, never committed
- test: none (no test script, no runner)
- lint: none configured
- audit: `npm ci && npm audit --json` (needs network)

## Where to look
- game logic: `src/ts/route/` (graph, planner, route, driver), `src/ts/props/signals.ts`
- UI: `index.html`, `src/ts/screen/` (car screen, music, link parser), `src/css/`
- third-party requests: Google Fonts in `index.html`; YouTube IFrame API in `src/ts/screen/youtube.ts` (user-initiated)
- no backend, no accounts, no stored user data; data is static `data/santiago/city.json`
- CI/deploy: `.github/workflows/deploy.yml` (GitHub Pages)

## Verdicts

## False-positive fixtures

## Run history
- 2026-11-30 · 351ebb2 · 4m20s · 7 slices · standard
