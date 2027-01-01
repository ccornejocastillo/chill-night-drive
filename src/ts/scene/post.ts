import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type Look } from '../config';
import { SOFT_CLIP } from './softClip';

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
      ${SOFT_CLIP}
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
        // the brightest lights round off to full brightness and keep their color
        vec3 c = softClip(texture2D(tDiffuse, vUv).rgb * ${f(look.exposure)});
        ${
          hsv
            ? `// amber and yellow lights fade into cyan of the same brightness (a crossfade, not a hue turn,
        // so nothing passes through green); vivid reds (tail lights, signals) get stronger
        vec3 h = rgb2hsv(c);
        float amber = smoothstep(0.02, 0.045, h.x) * (1.0 - smoothstep(0.16, 0.22, h.x));
        float red = (1.0 - smoothstep(0.0, 0.03, min(h.x, 1.0 - h.x))) * smoothstep(0.45, 0.8, h.y);
        h.y = min(1.0, h.y * (1.0 + red * ${f(look.reds)}));
        c = hsv2rgb(h);
        // a pale amber turns into an equally pale cyan: the edge of a lamp's light on the asphalt has
        // little color left, and stayed brown around the cyan
        c = mix(c, mix(vec3(1.0), vec3(0.55, 0.92, 1.0), smoothstep(0.0, 0.45, h.y)) * h.z, amber * ${f(look.cool)});`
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

/** RenderPass → bloom → grading. */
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
  // 10 bits per color: the night lives in the darkest tenth of the range, where 8 bits have only some
  // 25 steps, and the grading turned them into bands on the asphalt. As many bytes as 8-bit buffers,
  // and still clamped to 1, which the look and its bloom are tuned for (three.js defaults to
  // half floats: twice the memory, over-bright lights and a much stronger bloom). three.js has no
  // constant for this WebGL 2 type, but takes any by its WebGL name.
  const target = new THREE.WebGLRenderTarget(width, height, {
    internalFormat: 'RGB10_A2',
    type: 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType,
    samples,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const { strength, radius, threshold, tint } = look.bloom;
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), strength, radius, threshold);
  // halation: the wide layers of the glow take the look's tint (red around the lights, like old film)
  bloom.bloomTintColors.forEach((c, i) => (i >= 2 ? c.set(...tint) : c.set(1, 1, 1)));
  // the glow comes in over a range of brightness, not at a line: of two windows alike, one glowed and the other did not
  (bloom.highPassUniforms as Record<string, THREE.IUniform>).smoothWidth.value = look.bloom.ease;
  bloom.enabled = bloomOn;
  composer.addPass(bloom);
  const grade = new ShaderPass(gradeShader(look));
  composer.addPass(grade);

  const setSize = (w: number, h: number) => {
    // (the composer keeps the ratio it was made with: dynamic resolution would not reach the scene)
    composer.setPixelRatio(renderer.getPixelRatio());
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
