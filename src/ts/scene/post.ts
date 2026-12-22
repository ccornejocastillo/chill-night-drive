import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type Look } from '../config';

const f = (v: number) => v.toFixed(4);
const v3 = (a: readonly number[]) => `vec3(${a.map(f).join(', ')})`;

/**
 * Film-like color grading (docs/design.md §5.1): exposure, a soft S-curve, split toning, less
 * saturation in the darks, slightly lifted blacks, vignette and grain. The look sets the numbers;
 * its optional steps (amber turned cyan, stronger reds, coarse grain, dust) are left out when off,
 * so `warm` compiles to the original shader.
 */
function gradeShader(look: Look) {
  const hsv = look.cool > 0 || look.reds > 0;
  return {
    uniforms: {
      tDiffuse: { value: null },
      time: { value: 0 },
      res: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float time;
      uniform vec2 res;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      ${
        hsv
          ? `vec3 rgb2hsv(vec3 c) {
        vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
        vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
        vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
        float d = q.x - min(q.w, q.y);
        return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
      }
      vec3 hsv2rgb(vec3 c) {
        vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
        return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
      }`
          : ''
      }
      void main() {
        vec3 c = clamp(texture2D(tDiffuse, vUv).rgb * ${f(look.exposure)}, 0.0, 1.0);
        ${
          hsv
            ? `// amber and yellow lights fade into cyan of the same brightness (a crossfade, not a hue turn,
        // so nothing passes through green); vivid reds (tail lights, signals) get stronger
        vec3 h = rgb2hsv(c);
        float amber = smoothstep(0.03, 0.07, h.x) * (1.0 - smoothstep(0.16, 0.22, h.x)) * smoothstep(0.15, 0.45, h.y);
        float red = (1.0 - smoothstep(0.0, 0.03, min(h.x, 1.0 - h.x))) * smoothstep(0.45, 0.8, h.y);
        h.y = min(1.0, h.y * (1.0 + red * ${f(look.reds)}));
        c = hsv2rgb(h);
        c = mix(c, vec3(0.55, 0.92, 1.0) * h.z, amber * ${f(look.cool)});`
            : ''
        }
        // soft S-curve with slightly opened mid-tones
        c = pow(c, vec3(0.78));
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
        float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // split toning
        c *= mix(${v3(look.shadows)}, ${v3(look.highlights)}, smoothstep(0.04, 0.55, L));
        // less saturation in the darks, like film
        c = mix(vec3(L), c, ${f(look.saturation)} + ${f(look.saturationRise)} * smoothstep(0.1, 0.7, L));
        // slightly lifted, cool blacks
        c = c * 0.975 + vec3(0.006, 0.011, 0.016);
        // vignette
        vec2 q = (vUv - 0.5) * vec2(res.x / res.y, 1.0);
        c *= 1.0 - ${f(look.vignette)} * smoothstep(0.5, 1.2, length(q));
        // animated grain, stronger in the shadows
        vec2 cell = floor(vUv * res / ${f(look.grainSize)});
        float n = hash(cell + fract(time) * 917.0) - 0.5;
        c += n * ${f(look.grain)} * (1.0 - 0.6 * L);
        ${
          look.sparkle > 0
            ? `// dust: a few specks flash bright for one frame, mostly over the dark sky and walls
        if (hash(cell * 1.37 + fract(time * 1.3) * 513.0) > ${f(1 - look.sparkle)}) c += vec3(0.55, 0.6, 0.65) * (1.0 - L);`
            : ''
        }
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
  };
}

export interface Post {
  render(timeSeconds: number): void;
  setSize(width: number, height: number): void;
}

/** RenderPass → bloom → grading. The cockpit overlay (Phase 2) is HTML/SVG and is not graded. */
export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  look: Look,
  samples: number,
  bloomOn = true,
): Post {
  // 8-bit buffers, as in three.js r147: the scene is clamped to 1 before bloom and grading. (Newer
  // three.js defaults to half-float buffers, which keep the over-bright windows and lights and make
  // the bloom much stronger than the look was tuned for.)
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, samples });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const { strength, radius, threshold, tint } = look.bloom;
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), strength, radius, threshold);
  // halation: the wide layers of the glow take the look's tint (red around the lights, like old film)
  bloom.bloomTintColors.forEach((c, i) => (i >= 2 ? c.set(...tint) : c.set(1, 1, 1)));
  // the bloom's own buffers too: 8-bit clamps the glow of the brightest lights as in r147
  for (const rt of [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical]) {
    rt.texture.type = THREE.UnsignedByteType;
  }
  bloom.enabled = bloomOn;
  composer.addPass(bloom);
  const grade = new ShaderPass(gradeShader(look));
  composer.addPass(grade);

  const setSize = (w: number, h: number) => {
    composer.setSize(w, h);
    grade.uniforms.res.value.set(w, h);
  };
  setSize(width, height);

  return {
    render(timeSeconds) {
      grade.uniforms.time.value = timeSeconds;
      composer.render();
    },
    setSize,
  };
}
