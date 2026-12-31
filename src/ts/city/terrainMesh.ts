import * as THREE from 'three';
import { COUNTRY, GROUND, SHORE, STREETSCAPE, TERRAIN, TILES } from '../config';
import type { CityData, Flat } from '../types';
import type { ChannelMask } from './channels';
import { RELIEF_GLSL, reliefUniform } from './relief';
import { gridNear, SHORE_GLSL } from './shore';
import { farCull } from './tiles';
import type { Terrain } from './terrain';

// The ground of a city with relief (docs/design.md §4.6): the terrain grid as a mesh in 300 m tiles,
// far-culled like the buildings, plus one coarse mesh of the whole island, always drawn, so the
// volcano stands on the skyline from anywhere (the fog turns it into a dark shape against the sky).
// Parks and beaches are colors of the terrain itself, not layers on top of it.

/** Bounding box of a flat ring, for a quick test before the point-in-polygon one. */
const box = (f: Flat) => {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < f.length; i += 2) [x0, z0, x1, z1] = [Math.min(x0, f[i]), Math.min(z0, f[i + 1]), Math.max(x1, f[i]), Math.max(z1, f[i + 1])];
  return { f, x0, z0, x1, z1 };
};

const inside = (x: number, z: number, f: Flat) => {
  let hit = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [f[i], f[i + 1], f[j], f[j + 1]];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
};

/** A material with per-vertex color and glow (the `glow` attribute adds to the emissive light), and over them the sand of the beaches (`beach`) and of the shore, by the ground's height (its mesh is `drop` m lower). */
function terrainMaterial(key: string, extra = '', drop = 0): THREE.MeshLambertMaterial {
  // pushed back a little in depth: whatever lies on the ground (roads, sidewalks, paint) wins
  const m = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.nearCut = { value: TERRAIN.farFrom };
    shader.uniforms.relief = reliefUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 glow;\nattribute float beach;\nvarying float vBeach;\nvarying vec3 vGlow;\nvarying vec2 vTerrainXZ;\nvarying vec2 vTerrainYUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;\nvBeach = beach;\nvTerrainXZ = (modelMatrix * vec4(transformed, 1.0)).xz;\nvTerrainYUp = vec2((modelMatrix * vec4(transformed, 1.0)).y, normal.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float nearCut;\nvarying float vBeach;\nvarying vec3 vGlow;\nvarying vec2 vTerrainXZ;\nvarying vec2 vTerrainYUp;\n' + RELIEF_GLSL + SHORE_GLSL)
      .replace('void main() {', `void main() {\n${extra}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float terrainY = vTerrainYUp.x + ${drop.toFixed(2)};
  float shore = max(shoreAt(vTerrainXZ, terrainY), smoothstep(0.3, 0.7, vBeach));
  vec3 shoreColor = shore > 0.0 ? shorePaint(vTerrainXZ, terrainY, vTerrainYUp.y) : vec3(0.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, shoreColor, shore);`,
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(vGlow, shoreColor * ${SHORE.glow.toFixed(2)}, shore);`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/**
 * The terrain mesh. `mask` cuts the channels out of the near tiles, as it does for the flat ground.
 * `open` is how much of each point is open country, green with grass (0…1). Returns the group to add to the scene.
 */
export function createTerrain(terrain: Terrain, city: CityData, mask: ChannelMask, open: (x: number, z: number) => number = () => 0): THREE.Group {
  const { cols, rows, cell, x0, z0, h } = terrain;
  // per grid point: color, glow, normal, and 1 on a beach or by the seafront's wall
  const color = new Float32Array(cols * rows * 3);
  const glow = new Float32Array(cols * rows * 3);
  const normal = new Float32Array(cols * rows * 3);
  const sand = new Float32Array(cols * rows);
  const ground = new THREE.Color(GROUND.color);
  const { parks } = STREETSCAPE;
  const parkColors = parks.colors.map((c) => new THREE.Color(c));
  const areas = city.parks.map(([k, f]) => ({ ...box(f), c: parkColors[k] ?? parkColors[1], g: (parkColors[k] ?? parkColors[1]).clone().multiplyScalar(parks.glow) }));
  const beaches = city.beach.map(box);
  const seafront = gridNear(terrain, city.seawalls ?? [], SHORE.seafront);
  const within = (x: number, z: number, a: ReturnType<typeof box>) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && inside(x, z, a.f);
  const black = new THREE.Color(0, 0, 0);
  const grassy = new THREE.Color(COUNTRY.field.color);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const x = x0 + c * cell;
      const z = z0 + r * cell;
      const green = open(x, z);
      let col = green > 0 ? ground.clone().lerp(grassy, green) : ground;
      let gl = black;
      for (const a of areas)
        if (within(x, z, a)) {
          col = a.c;
          gl = a.g;
        }
      sand[i] = seafront.has(i) || beaches.some((a) => within(x, z, a)) ? 1 : 0;
      color.set([col.r, col.g, col.b], i * 3);
      glow.set([gl.r, gl.g, gl.b], i * 3);
      const hx = (h[r * cols + Math.min(cols - 1, c + 1)] - h[r * cols + Math.max(0, c - 1)]) / (2 * cell);
      const hz = (h[Math.min(rows - 1, r + 1) * cols + c] - h[Math.max(0, r - 1) * cols + c]) / (2 * cell);
      const n = new THREE.Vector3(-hx, 1, -hz).normalize();
      normal.set([n.x, n.y, n.z], i * 3);
    }

  /** An indexed mesh of the grid points [c0, c1] × [r0, r1], every `step` points, lowered by `drop` m. */
  const patch = (c0: number, c1: number, r0: number, r1: number, step: number, drop: number) => {
    const cs: number[] = [];
    for (let c = c0; c < c1; c += step) cs.push(c);
    cs.push(c1);
    const rs: number[] = [];
    for (let r = r0; r < r1; r += step) rs.push(r);
    rs.push(r1);
    const n = cs.length * rs.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const gl = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const bea = new Float32Array(n);
    let k = 0;
    for (const r of rs)
      for (const c of cs) {
        const i = r * cols + c;
        pos.set([x0 + c * cell, h[i] - drop, z0 + r * cell], k * 3);
        col.set(color.subarray(i * 3, i * 3 + 3), k * 3);
        gl.set(glow.subarray(i * 3, i * 3 + 3), k * 3);
        bea[k] = sand[i];
        nor.set(normal.subarray(i * 3, i * 3 + 3), k * 3);
        k++;
      }
    const index: number[] = [];
    const w = cs.length;
    for (let r = 0; r + 1 < rs.length; r++)
      for (let c = 0; c + 1 < w; c++) {
        const a = r * w + c;
        // counter-clockwise seen from above (+y): a, a+w, a+1 and a+1, a+w, a+w+1
        index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('glow', new THREE.BufferAttribute(gl, 3));
    g.setAttribute('beach', new THREE.BufferAttribute(bea, 1));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(index);
    return g;
  };

  const group = new THREE.Group();
  const near = mask.cut(terrainMaterial('terrain-near'));
  const per = Math.round(TILES.size / cell);
  for (let r0 = 0; r0 < rows - 1; r0 += per)
    for (let c0 = 0; c0 < cols - 1; c0 += per) {
      const mesh = new THREE.Mesh(patch(c0, Math.min(cols - 1, c0 + per), r0, Math.min(rows - 1, r0 + per), 1, 0), near);
      farCull.add(mesh);
      group.add(mesh);
    }
  // the whole island, coarse and a little lower, drawn only where the near tiles may be missing
  const far = terrainMaterial(
    'terrain-far',
    '  if (distance(vTerrainXZ, cameraPosition.xz) < nearCut) discard;',
    TERRAIN.farDrop,
  );
  const whole = new THREE.Mesh(patch(0, cols - 1, 0, rows - 1, TERRAIN.farStep, TERRAIN.farDrop), far);
  whole.frustumCulled = false;
  group.add(whole);
  return group;
}
