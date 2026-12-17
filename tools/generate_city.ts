// Generates a city.json from a skeleton (docs/design.md §4.5, Phase C):
//
//     npm run generate -- data/<city>/skeleton.geojson data/<city>/city.json [seed]
//
// Bundled for Node by the npm script; the generator itself lives in src/ts/gen and is tested there.
import { readFileSync, writeFileSync } from 'node:fs';
import { checkNetwork } from '../src/ts/gen/check';
import { generateCity } from '../src/ts/gen/city';
import { parseSkeleton } from '../src/ts/gen/skeleton';

const [src, dst, seed] = process.argv.slice(2);
if (!src || !dst) {
  console.error('usage: npm run generate -- <skeleton.geojson> <city.json> [seed]');
  process.exit(1);
}
const t0 = Date.now();
const city = generateCity(parseSkeleton(JSON.parse(readFileSync(src, 'utf8'))), seed ? Number(seed) : 1, (line) => console.log(line));
const json = JSON.stringify(city);
writeFileSync(dst, json);
const counts = Object.entries(city)
  .filter(([, v]) => Array.isArray(v))
  .map(([k, v]) => `${k} ${(v as unknown[]).length}`)
  .join(', ');
console.log(`wrote ${dst} (${(json.length / 1024).toFixed(0)} KB) in ${Date.now() - t0} ms: ${counts}`);
// the network must be closed (docs/design.md §7, Phase C step 3): say where it is not, and fail
const report = checkNetwork(city);
if (report.deadEnds.length || report.unreachable.length) {
  console.error(`network not closed: ${report.deadEnds.length} dead end(s), ${report.unreachable.length} unreachable point(s)`);
  for (const [x, z] of [...report.deadEnds, ...report.unreachable].slice(0, 10)) console.error(`  at ${x}, ${z}`);
  process.exit(1);
}
console.log(`network closed: ${report.nodes} points, no dead ends, all reachable`);
