import * as THREE from 'three';
import { drape, type Height } from '../city/drape';
import { meshFromTriangles, offsetLine, ribbon, skirtQuads, toPoints } from '../city/geometry';
import { farCull } from '../city/tiles';
import { ROADS, SEAFRONT } from '../config';
import type { Flat } from '../types';
import { along } from './seafrontSite';
import { band, Picture, picture } from './strip';

// The seafront's edge (docs/design.md §7, Phase C): a low stone base with a light under its cap, a rail over it that
// the sea shows through, and small lanterns. Level with the sidewalk; its base reaches down to the ground.

/**
 * `level` is the sidewalk's height, `ground` the land's own, `distance` how far the nearest road is. Also gives the
 * lanterns' lights (x, y, z each).
 */
export function createSeafront(rails: Flat[], level: Height, ground: Height, distance: (x: number, z: number) => number): { group: THREE.Group; lanterns: number[] } {
  const group = new THREE.Group();
  const lanterns: number[] = [];
  if (!rails.length) return { group, lanterns };
  const { base, rail, lantern } = SEAFRONT;
  const side = THREE.DoubleSide;
  const [stone, cap, tube]: number[][] = [[], [], []];
  // the light under the cap and what is under the handrail are pictures: far away they fade evenly, where a thin
  // line or tube would break up and flicker
  const [light, bars] = [new Picture(level), new Picture(level)];
  const posts: Flat = [];
  for (const flat of rails) {
    const pts = toPoints(flat);
    const half = base.thickness / 2;
    for (const o of [half, -half]) {
      skirtQuads(pts, o, base.height - base.cap, level, ground, ROADS.skirt, stone);
      // the cap sticks out, and the light is under it: seen from the street's side and from the sea's
      band(offsetLine(pts, o + Math.sign(o) * base.lip), base.height - base.cap, base.height, cap);
      light.along(offsetLine(pts, o + Math.sign(o) * 0.015), 0.02, base.height - base.cap, 1);
      // the handrail
      band(offsetLine(pts, (Math.sign(o) * rail.width) / 2), rail.height - rail.width * 0.7, rail.height, tube);
    }
    ribbon(pts, base.thickness + base.lip * 2, base.height, cap);
    ribbon(pts, rail.width, rail.height, tube);
    bars.along(pts, base.height, rail.height, rail.every);
    posts.push(...along(flat, lantern.every, lantern.every / 2, 0, distance));
  }
  const add = (mesh: THREE.Mesh) => {
    farCull.add(mesh, SEAFRONT.far);
    group.add(mesh);
  };
  const capping = new THREE.MeshLambertMaterial({ color: base.color, emissive: base.glow, side });
  const metal = new THREE.MeshLambertMaterial({ color: rail.color, emissive: rail.glow, side });
  add(meshFromTriangles(stone, new THREE.MeshLambertMaterial({ color: base.stone, emissive: base.stoneGlow, side })));
  add(meshFromTriangles(drape(cap, level), capping));
  add(meshFromTriangles(drape(tube, level), metal));
  add(light.mesh(lightTexture()));
  add(bars.mesh(railTexture()));

  const n = posts.length / 2;
  const post = new THREE.InstancedMesh(new THREE.PlaneGeometry(lantern.width, lantern.height).translate(0, lantern.height / 2, 0), lanternMaterial(), n);
  for (let i = 0; i < n; i++) {
    const [x, z] = [posts[i * 2], posts[i * 2 + 1]];
    const y = level(x, z) + base.height;
    post.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z));
    lanterns.push(x, y + lantern.height * lantern.lamp, z);
  }
  post.computeBoundingSphere();
  add(post);
  return { group, lanterns };
}

/** The painted lantern, turned to the camera on its post, with its glass lit. */
function lanternMaterial(): THREE.MeshBasicMaterial {
  const map = new THREE.TextureLoader().load('assets/seafront-lantern.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glass = { value: new THREE.Color(SEAFRONT.lantern.glass) };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec3 foot = instanceMatrix[3].xyz;
  vec3 aside = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  vec2 out2 = normalize(cameraPosition.xz - foot.xz) * ${SEAFRONT.lantern.out.toFixed(2)};
  vec4 mvPosition = viewMatrix * vec4(foot + aside * transformed.x + vec3(out2.x, transformed.y, out2.y), 1.0);
  gl_Position = projectionMatrix * mvPosition;`,
    );
    // the glass is the only pale thing in the picture
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 glass;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, glass, smoothstep(0.2, 0.4, diffuseColor.r));');
  };
  return material;
}

/** A line of light at the top, and its glow down the stone. */
function lightTexture(): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 64 });
  const c = canvas.getContext('2d')!;
  const { lit, light } = SEAFRONT.base;
  const glow = c.createLinearGradient(0, 0, 0, 64);
  light.forEach(([at, alpha]) => glow.addColorStop(at, `rgba(${lit.join()}, ${alpha})`));
  c.fillStyle = glow;
  c.fillRect(0, 0, 4, 64);
  return picture(canvas);
}

/** A post and the tubes under the handrail, on nothing. */
function railTexture(): THREE.Texture {
  const map = new THREE.TextureLoader().load('assets/seafront-rail.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}
