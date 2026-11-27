// Entry point (docs/design.md §7). Phase 1.2: the night scene with Santiago's buildings and roads.
// The camera stands at the start of the route and looks around; driving arrives in Phase 1.3.

import { createBuildings } from './city/buildings';
import { loadCity } from './city/load';
import { createRoads } from './city/roads';
import { createPost } from './scene/post';
import { createStage } from './scene/stage';

const app = document.getElementById('app');
const msg = document.getElementById('msg');
if (!app || !msg) throw new Error('page markup is missing #app or #msg');

const stage = createStage(app);
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height);

addEventListener('resize', () => {
  stage.resize();
  post.setSize(stage.size.width, stage.size.height);
});

/** Direction the camera faces at rest (radians around Y; Three.js cameras look down -Z). */
let baseYaw = 0;

loadCity('santiago')
  .then((city) => {
    stage.scene.add(createRoads(city.roads));
    stage.scene.add(createBuildings(city.blds));

    // stand at the start of the route, facing along it
    const [x0, z0, x1, z1] = city.route;
    stage.camera.position.set(x0, stage.camera.position.y, z0);
    baseYaw = Math.atan2(-(x1 - x0), -(z1 - z0));
    msg.remove();
  })
  .catch((err: unknown) => {
    console.error(err);
    msg.textContent = 'Could not load the city data.';
  });

// A slow look around, so the scene isn't a still image.
function tick(now: number) {
  const t = now / 1000;
  stage.camera.rotation.y = baseYaw + Math.sin(t * 0.05) * 0.6;
  stage.sky.position.copy(stage.camera.position);
  post.render(t);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
