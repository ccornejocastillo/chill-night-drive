// Entry point (docs/design.md §7, Phase 1.1): the night scene with sky, fog, lights, bloom and
// grading. The city, driving and cockpit arrive in the next steps.

import { createPost } from './scene/post';
import { createStage } from './scene/stage';

const app = document.getElementById('app');
if (!app) throw new Error('#app not found');

const stage = createStage(app);
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height);

addEventListener('resize', () => {
  stage.resize();
  post.setSize(stage.size.width, stage.size.height);
});

// A slow look around, so the empty world isn't a still image.
function tick(now: number) {
  const t = now / 1000;
  stage.camera.rotation.y = Math.sin(t * 0.05) * 0.6;
  stage.sky.position.copy(stage.camera.position);
  post.render(t);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
