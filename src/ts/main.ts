// Entry point (docs/design.md §7). Phase D.1: the endless drive through Santiago from inside the
// car, through a full streetscape, with your own music from YouTube on the car screen. On entry
// the player picks Relaxed (the autopilot) or Drive (manual, coming in Phase D.2).

import { createBuildings } from './city/buildings';
import { ChannelMask, createChannels } from './city/channels';
import { createBridges, createParksAndWater, createSidewalks, waterMaterial } from './city/ground';
import { loadCity } from './city/load';
import { roadMask } from './city/mask';
import { createRoads } from './city/roads';
import { Cockpit } from './cockpit/cockpit';
import { DRIVE, SCREEN } from './config';
import type { Mode, Pilot } from './drive/pilot';
import { createCrossings } from './props/crossings';
import { RouteLamps } from './props/lamps';
import { createShopSigns } from './props/shops';
import { TrafficSignals } from './props/signals';
import { createTrees } from './props/trees';
import { Driver } from './route/driver';
import { Planner } from './route/planner';
import { Route } from './route/route';
import { Distance } from './scene/distance';
import { createPost } from './scene/post';
import { createStage } from './scene/stage';
import { Music } from './screen/music';
import { CarScreen } from './screen/screen';

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found`);
  return el as T;
};
const app = $('app');
const msg = $('msg');
const hud = $('hud');
const fade = $('fade');
const pauseBtn = $<HTMLButtonElement>('pause');

const stage = createStage(app);
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height);
const distance = new Distance();
stage.scene.add(distance.group);
const cockpit = new Cockpit($('cockpit'), stage.renderer.domElement);
let screen: CarScreen | null = null;
let lamps: RouteLamps | null = null;
let signals: TrafficSignals | null = null;

/** Lays the cockpit over the canvas and the touchscreen over the painted one. */
function layout() {
  cockpit.layout();
  const f = SCREEN.frame;
  screen?.layout(cockpit.frameRect(f.x, f.y, f.width, f.height));
}
layout();

/**
 * While paused the 3D view stands still, so it is drawn only for a short while after something
 * changes it (pausing, a resize, a new route) and the canvas keeps the last frame. This saves the
 * bloom and grading passes on phones; the cockpit, the car screen and the music keep working.
 */
const SETTLE_FRAMES = 30;
let framesToDraw = SETTLE_FRAMES;
const redraw = () => {
  framesToDraw = SETTLE_FRAMES;
};

addEventListener('resize', () => {
  stage.resize();
  post.setSize(stage.size.width, stage.size.height);
  layout();
  redraw();
});

let driver: Driver | null = null;
/** Who drives: for now always the autopilot (the manual pilot arrives in Phase D.2). */
let pilot: Pilot | null = null;
/** Chosen on entry, fixed for the visit; nothing moves until it is chosen. */
let mode: Mode | null = null;
let planner: Planner | null = null;
/** Whether the next route has already been requested for the current one. */
let chained = false;
let paused = false;
/** Game clock in seconds; stops while paused (drives the traffic lights). */
let clock = 0;
let fading = false;

const setPaused = (p: boolean) => {
  paused = p;
  redraw();
  pauseBtn.textContent = p ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-pressed', String(p));
};
pauseBtn.addEventListener('click', () => setPaused(!paused));

/** Swaps in a new route that starts where the car is now, so there is no jump. */
function newRoute() {
  if (!driver || !planner) return;
  const r = planner.next(driver.route, driver.s);
  if (!r) return;
  driver.route = r;
  driver.s = 0;
  chained = false;
  redraw();
}
$('newroute').addEventListener('click', newRoute);
$('scrRoute').addEventListener('click', newRoute);
$('hide').addEventListener('click', () => hud.classList.add('hidden'));
stage.renderer.domElement.addEventListener('click', () => hud.classList.toggle('hidden'));
// music: paste a link in the top panel, play it on the car screen
const linkInput = $<HTMLInputElement>('link');
const linkMsg = $('linkMsg');
const showLinkForm = () => {
  hud.classList.remove('hidden');
  linkInput.focus();
};
const music = new Music($('music'), showLinkForm);
$('linkForm').addEventListener('submit', (e) => {
  e.preventDefault();
  void music.load(linkInput.value).then((error) => {
    linkMsg.textContent = error ?? '';
    if (!error) {
      screen?.showTab('music');
      linkInput.blur();
      hud.classList.add('hidden');
    }
  });
});

addEventListener('keydown', (e) => {
  // the shortcuts work once a mode is chosen
  if (!mode) return;
  // typing a link must not pause the game or start a new route, and Space on a focused button presses it
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === ' ' && e.target instanceof HTMLButtonElement) return;
  if (e.key === ' ') {
    e.preventDefault();
    setPaused(!paused);
  } else if (e.key === 'h' || e.key === 'H') hud.classList.toggle('hidden');
  else if (e.key === 'r' || e.key === 'R') newRoute();
});
// choose how to drive; the panel hides after a while, unless someone is using it with the keyboard
const start = $('start');
const choose = (m: Mode) => {
  mode = m;
  start.remove();
  setTimeout(() => {
    if (!hud.contains(document.activeElement)) hud.classList.add('hidden');
  }, 6000);
};
$('modeRelaxed').addEventListener('click', () => choose('relaxed'));
$('modeRelaxed').focus();

loadCity('santiago')
  .then((city) => {
    const mask = new ChannelMask(city.rivers);
    mask.cut(stage.ground.material);
    const water = waterMaterial();
    stage.scene.add(createParksAndWater(city, mask, water));
    stage.scene.add(createChannels(city.rivers, water));
    stage.scene.add(createSidewalks(city, mask));
    stage.scene.add(createBridges(city));
    stage.scene.add(createRoads(city.roads));
    // props keep off carriageways and channels
    const roads = roadMask(city.roads);
    const blocked = (x: number, z: number) => roads.at(x, z) || mask.holeAt(x, z);
    stage.scene.add(createTrees(city, blocked));
    lamps = new RouteLamps(city.roads, blocked);
    stage.scene.add(lamps.group);
    stage.scene.add(createCrossings(city.cross));
    signals = new TrafficSignals(city.signals);
    stage.scene.add(signals.group);
    stage.scene.add(createShopSigns(city.pois));
    stage.scene.add(createBuildings(city.blds));
    planner = new Planner(city);
    const first = planner.first() ?? new Route(city.route, city.names, city.routeRoad);
    driver = new Driver(first, city.roads);
    pilot = driver;
    screen = new CarScreen($('scr'), city);
    layout();
    msg.remove();
  })
  .catch((err: unknown) => {
    console.error(err);
    msg.textContent = 'Could not load the city data.';
  });

let last = performance.now();

function tick(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const running = !paused && mode !== null;
  if (running) clock += dt;
  if (driver && pilot) {
    if (running) pilot.update(dt);
    // chain the next route well before this one ends
    if (!chained && driver.s > driver.route.length - DRIVE.chainBeforeEnd) {
      chained = true;
      newRoute();
    }
    // fallback if no new route could be found: fade out, start over, fade in
    if (driver.s > driver.route.length - DRIVE.fadeBeforeEnd && !fading) {
      fading = true;
      fade.style.opacity = '1';
      setTimeout(() => {
        if (driver) {
          driver.s = 0;
          driver.v = 0;
        }
        chained = false;
        fade.style.opacity = '0';
        fading = false;
      }, 900);
    }
    pilot.placeCamera(stage.camera, dt);
    cockpit.update(running ? dt : 0, pilot.steer, pilot.speed * 3.6);
    screen?.update(now, driver.route, driver.s, pilot.limit);
    lamps?.follow(driver.route);
    signals?.update(now, clock, driver.route, driver.s);
  }
  if (running || framesToDraw > 0) {
    framesToDraw--;
    stage.sky.position.copy(stage.camera.position);
    distance.update(stage.camera, now / 1000);
    post.render(now / 1000);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
