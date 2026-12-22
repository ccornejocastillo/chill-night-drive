import * as THREE from 'three';
import { CAMERA, FOG, FRAME, GROUND, LIGHTS, RENDER } from '../config';
import { createSky } from './sky';

/**
 * The look was authored on three.js r147, before color management: hex colors, vertex colors and
 * shader constants are used as they are, without converting them from sRGB to linear. Turning
 * color management off keeps that (textures are still decoded with their colorSpace). The scene
 * renders into the composer's linear render targets and the grading pass writes the final image.
 */
THREE.ColorManagement.enabled = false;

/** Background behind the sky dome; only visible for a moment before the first frame. */
const SKY_FALLBACK = 0x060a18;

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sky: THREE.Mesh;
  /** The ground plane; its material is cut by the channel mask. */
  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /** Current canvas size in CSS pixels. */
  size: { width: number; height: number };
  /** Recomputes the canvas size from the window and updates renderer and camera. */
  resize(): void;
  /** Draws the scene at `scale` of the window's resolution from now on (the caller resizes the post-processing). */
  setScale(scale: number): void;
}

/** Canvas size: the full window, or a 16:9 letterbox when the window is too narrow (portrait phones). */
function viewSize() {
  const w = innerWidth;
  const h = innerHeight;
  return w / h < RENDER.minAspect ? { width: w, height: Math.round((w * 9) / 16) } : { width: w, height: h };
}

/**
 * Frames the camera like the cockpit SVG (`preserveAspectRatio="xMidYMax slice"`): the full view is
 * the FRAME scaled to cover the canvas, and the canvas shows its bottom-center part.
 */
function frameCamera(camera: THREE.PerspectiveCamera, w: number, h: number) {
  const scale = Math.max(w / FRAME.width, h / FRAME.height);
  const fullW = FRAME.width * scale;
  const fullH = FRAME.height * scale;
  camera.aspect = fullW / fullH;
  camera.setViewOffset(fullW, fullH, (fullW - w) / 2, fullH - h, w, h);
  camera.updateProjectionMatrix();
}

/** Renderer, scene, camera, sky, fog, lights and the ground: a dark, empty night world, drawn at `scale` of the window's resolution. */
export function createStage(container: HTMLElement, scale = 1): Stage {
  const base = Math.min(devicePixelRatio, RENDER.maxPixelRatio);
  const size = viewSize();
  // the scene is anti-aliased in the composer's own multisampled target (post.ts); the canvas only
  // receives the fullscreen grading quad, so a multisampled canvas would be wasted memory. On a
  // laptop with two GPUs, ask for the faster one (the browser may still pick the integrated one).
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  // `scale` under 1 draws the scene at a lower resolution and stretches it to the window
  renderer.setPixelRatio(base * scale);
  renderer.setSize(size.width, size.height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY_FALLBACK);
  scene.fog = new THREE.FogExp2(FOG.color, FOG.density);

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, size.width / size.height, CAMERA.near, CAMERA.far);
  camera.position.set(0, CAMERA.eyeHeight, 0);
  scene.add(camera);

  const sky = createSky();
  scene.add(sky);

  const { hemisphere, moon } = LIGHTS;
  scene.add(new THREE.HemisphereLight(hemisphere.sky, hemisphere.ground, hemisphere.intensity));
  const moonLight = new THREE.DirectionalLight(moon.color, moon.intensity);
  moonLight.position.set(...moon.position);
  scene.add(moonLight);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND.size, GROUND.size),
    new THREE.MeshStandardMaterial({ color: GROUND.color, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const resize = () => {
    Object.assign(size, viewSize());
    renderer.setSize(size.width, size.height);
    frameCamera(camera, size.width, size.height);
  };
  frameCamera(camera, size.width, size.height);

  const setScale = (s: number) => {
    renderer.setPixelRatio(base * s);
    renderer.setSize(size.width, size.height);
  };
  return { renderer, scene, camera, sky, ground, size, resize, setScale };
}
