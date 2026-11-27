// Entry point. For now it only proves the pipeline works: esbuild compiles this TypeScript and
// `npm run typecheck` checks it in CI. The game is built here phase by phase (docs/design.md §7).

const statusEl = document.querySelector<HTMLParagraphElement>('#status');
if (statusEl) statusEl.textContent = 'Coming soon. The first drive is on its way.';

export {};
