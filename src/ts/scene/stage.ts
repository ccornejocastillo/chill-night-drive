import * as THREE from 'three';
import { CAMERA, FOG, GROUND, LIGHTS, RENDER } from '../config';
import { createSky } from './sky';

/** Background behind the sky dome; only visible for a moment before the first frame. */
const SKY_FALLBACK = 0x060a18;

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sky: THREE.Mesh;
  /** Current canvas size in CSS pixels. */
  size: { width: number; height: number };
  /** Recomputes the canvas size from the window and updates renderer and camera. */
  resize(): void;
}

/** Canvas size: the full window, or a 16:9 letterbox when the window is too narrow (portrait phones). */
function viewSize() {
  const w = innerWidth;
  const h = innerHeight;
  return w / h < RENDER.minAspect ? { width: w, height: Math.round((w * 9) / 16) } : { width: w, height: h };
}

/** Renderer, scene, camera, sky, fog, lights and the ground: a dark, empty night world. */
export function createStage(container: HTMLElement): Stage {
  const size = viewSize();
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, RENDER.maxPixelRatio));
  renderer.setSize(size.width, size.height);
  renderer.outputEncoding = THREE.sRGBEncoding;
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
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
  };

  return { renderer, scene, camera, sky, size, resize };
}
