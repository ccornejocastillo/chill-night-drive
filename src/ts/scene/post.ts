import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BLOOM, GRADE } from '../config';

/**
 * Film-like color grading (docs/design.md §5.1): exposure, a soft S-curve, teal shadows and
 * amber highlights, less saturation in the darks, slightly lifted blacks, vignette and grain.
 * It shifts the hue, not the saturation, so the image doesn't get garish.
 */
const GradeShader = {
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
    void main() {
      vec3 c = clamp(texture2D(tDiffuse, vUv).rgb * ${GRADE.exposure.toFixed(3)}, 0.0, 1.0);
      // soft S-curve with slightly opened mid-tones
      c = pow(c, vec3(0.78));
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
      float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split toning: teal shadows, warm highlights
      c *= mix(vec3(0.90, 1.02, 1.10), vec3(1.10, 1.00, 0.86), smoothstep(0.04, 0.55, L));
      // less saturation in the darks, like film
      c = mix(vec3(L), c, 0.8 + 0.3 * smoothstep(0.1, 0.7, L));
      // slightly lifted, cool blacks
      c = c * 0.975 + vec3(0.006, 0.011, 0.016);
      // vignette
      vec2 q = (vUv - 0.5) * vec2(res.x / res.y, 1.0);
      c *= 1.0 - ${GRADE.vignette.toFixed(3)} * smoothstep(0.5, 1.2, length(q));
      // fine animated grain, stronger in the shadows
      float n = hash(floor(vUv * res) + fract(time) * 917.0) - 0.5;
      c += n * ${GRADE.grain.toFixed(3)} * (1.0 - 0.6 * L);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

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
): Post {
  // 8-bit buffers, as in three.js r147: the scene is clamped to 1 before bloom and grading. (Newer
  // three.js defaults to half-float buffers, which keep the over-bright windows and lights and make
  // the bloom much stronger than the look was tuned for.)
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  // the bloom's own buffers too: 8-bit clamps the glow of the brightest lights as in r147
  for (const rt of [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical]) {
    rt.texture.type = THREE.UnsignedByteType;
  }
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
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
