// Entry point (docs/design.md §7). Phase 1.3: drive along Santiago's precomputed route.
// When the route ends, the screen fades and the drive starts over (endless routes come in Phase 1.4).

import { createBuildings } from './city/buildings';
import { loadCity } from './city/load';
import { createRoads } from './city/roads';
import { DRIVE } from './config';
import { Driver } from './route/driver';
import { Route } from './route/route';
import { createPost } from './scene/post';
import { createStage } from './scene/stage';

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found`);
  return el as T;
};
const app = $('app');
const msg = $('msg');
const hud = $('hud');
const street = $('street');
const fade = $('fade');
const pauseBtn = $<HTMLButtonElement>('pause');

const stage = createStage(app);
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height);

addEventListener('resize', () => {
  stage.resize();
  post.setSize(stage.size.width, stage.size.height);
});

let driver: Driver | null = null;
let paused = false;
let fading = false;

const setPaused = (p: boolean) => {
  paused = p;
  pauseBtn.textContent = p ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-pressed', String(p));
};
pauseBtn.addEventListener('click', () => setPaused(!paused));
$('hide').addEventListener('click', () => hud.classList.add('hidden'));
stage.renderer.domElement.addEventListener('click', () => hud.classList.toggle('hidden'));
addEventListener('keydown', (e) => {
  if (e.key === ' ') {
    e.preventDefault();
    setPaused(!paused);
  } else if (e.key === 'h' || e.key === 'H') hud.classList.toggle('hidden');
});
setTimeout(() => hud.classList.add('hidden'), 6000);

loadCity('santiago')
  .then((city) => {
    stage.scene.add(createRoads(city.roads));
    stage.scene.add(createBuildings(city.blds));
    driver = new Driver(new Route(city.route, city.names, city.routeRoad), city.roads);
    msg.remove();
  })
  .catch((err: unknown) => {
    console.error(err);
    msg.textContent = 'Could not load the city data.';
  });

let last = performance.now();
let lastName = '';

function tick(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (driver) {
    if (!paused) driver.update(dt);
    // end of the route: fade out, start over, fade in
    if (driver.s > driver.route.length - DRIVE.fadeBeforeEnd && !fading) {
      fading = true;
      fade.style.opacity = '1';
      setTimeout(() => {
        if (driver) {
          driver.s = 0;
          driver.v = 0;
        }
        fade.style.opacity = '0';
        fading = false;
      }, 900);
    }
    driver.placeCamera(stage.camera, dt);
    const name = driver.route.nameAt(driver.s);
    if (name !== lastName) {
      street.textContent = name;
      street.hidden = !name;
      lastName = name;
    }
  }
  stage.sky.position.copy(stage.camera.position);
  post.render(now / 1000);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
