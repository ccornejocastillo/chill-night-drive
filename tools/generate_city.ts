// Generates a city.json from a skeleton (docs/design.md §4.5, Phase C):
//
//     npm run generate -- data/<city>/skeleton.geojson data/<city>/city.json [seed]
//
// Bundled for Node by the npm script; the generator itself lives in src/ts/gen and is tested there.
import { readFileSync, writeFileSync } from 'node:fs';
import { generateCity } from '../src/ts/gen/city';
import { parseSkeleton } from '../src/ts/gen/skeleton';

const [src, dst, seed] = process.argv.slice(2);
if (!src || !dst) {
  console.error('usage: npm run generate -- <skeleton.geojson> <city.json> [seed]');
  process.exit(1);
}
const t0 = Date.now();
const city = generateCity(parseSkeleton(JSON.parse(readFileSync(src, 'utf8'))), seed ? Number(seed) : 1);
const json = JSON.stringify(city);
writeFileSync(dst, json);
const counts = Object.entries(city)
  .filter(([, v]) => Array.isArray(v))
  .map(([k, v]) => `${k} ${(v as unknown[]).length}`)
  .join(', ');
console.log(`wrote ${dst} (${(json.length / 1024).toFixed(0)} KB) in ${Date.now() - t0} ms: ${counts}`);
