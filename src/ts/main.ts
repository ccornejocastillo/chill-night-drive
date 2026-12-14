// Entry point (docs/design.md §7). Phase D.2: the endless drive through Santiago from inside the
// car, through a full streetscape, with your own music from YouTube on the car screen. On entry
// the player picks Relaxed (the autopilot) or Drive (arrows or WASD, on any street), and can switch
// between them at any time.

import { createBuildings } from './city/buildings';
import { ChannelMask, createChannels } from './city/channels';
import { createBridges, createParksAndWater, createSidewalks, waterMaterial } from './city/ground';
import { loadCity } from './city/load';
import { roadMask } from './city/mask';
import { createRoads } from './city/roads';
import { Cockpit } from './cockpit/cockpit';
import { WindshieldDrops } from './cockpit/drops';
import { CAR, DRIVE, LOOKS, type LookName, SCREEN } from './config';
import type { CarBounds, CarInput } from './drive/car';
import { bindKeyboard, bindTouchArrows, combine, isTouchScreen, Pad, readGamepads } from './drive/controls';
import { ManualPilot } from './drive/manual';
import type { Mode, Pilot } from './drive/pilot';
import { carBody, cityExtent, Obstacles } from './drive/obstacles';
import { RoadFinder } from './drive/roads';
import { createCrossings } from './props/crossings';
import { StreetLamps } from './props/lamps';
import { createShopSigns } from './props/shops';
import { TrafficSignals } from './props/signals';
import { createTrees } from './props/trees';
import { Driver } from './route/driver';
import { Planner } from './route/planner';
import { Route } from './route/route';
import { Distance } from './scene/distance';
import { createPost } from './scene/post';
import { Rain } from './scene/rain';
import { createStage } from './scene/stage';
import { Weather } from './scene/weather';
import { Music } from './screen/music';
import type { Road } from './types';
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
// ?look=warm shows the original post-processing look (docs/design.md §5.1)
const lookName = new URLSearchParams(location.search).get('look');
const look = lookName && lookName in LOOKS ? LOOKS[lookName as LookName] : LOOKS.retro;
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height, look);
const distance = new Distance();
stage.scene.add(distance.group);
const cockpit = new Cockpit($('cockpit'), stage.renderer.domElement);
// rain comes and goes at random: falling streaks in the 3D view and drops on the windshield
const weather = new Weather();
const rain = new Rain();
stage.scene.add(rain.mesh);
const drops = new WindshieldDrops($<HTMLCanvasElement>('drops'));
const rainBtn = $('rain');
/** The Rain button starts a shower now or ends the current one. */
const toggleRain = () => {
  weather.toggle();
  redraw();
};
rainBtn.addEventListener('click', toggleRain);
let screen: CarScreen | null = null;
let lamps: StreetLamps | null = null;
let signals: TrafficSignals | null = null;

/** Lays the cockpit and the windshield drops over the canvas, and the touchscreen over the painted one. */
function layout() {
  cockpit.layout();
  drops.layout(stage.renderer.domElement.getBoundingClientRect());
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
/** Who drives: the autopilot (`driver`) in Relaxed mode, the player in Drive mode. */
let pilot: Pilot | null = null;
let manual: ManualPilot | null = null;
/** Set when the city is loaded: what Drive mode needs (where the car may be, roads, street names). */
let driveKit: { bounds: CarBounds; finder: RoadFinder; roads: Road[]; names: string[] } | null = null;
/** Chosen on entry, switched with the Take the wheel / Autopilot button; nothing moves until it is chosen. */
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
  if (!driver || !planner || mode === 'drive') return;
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
// a button clicked with the mouse or a finger lets go of the focus, so the keys go back to the
// game: otherwise ← → on a focused car-screen tab would switch tabs instead of steering, and
// Space would press the button again instead of pausing. Keyboard users keep the focus.
document.addEventListener('click', (e) => {
  if (e.detail > 0 && e.target instanceof Element) e.target.closest('button')?.blur();
});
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
  else if (e.key === 'm' || e.key === 'M') switchMode();
  else if (e.key === 'l' || e.key === 'L') toggleRain();
});
// choose how to drive; the panel hides after a while, unless someone is using it with the keyboard
const start = $('start');
/** The player's input: arrows or WASD, the on-screen arrows and any gamepad, all at once. Made on first use. */
let input: (() => CarInput) | null = null;
function playerInput(): () => CarInput {
  if (!input) {
    const keys = new Pad();
    bindKeyboard(keys);
    const touch = new Pad();
    bindTouchArrows(touch, $('arrows').querySelectorAll<HTMLElement>('[data-dir]'));
    input = () => combine(keys.read(), touch.read(), readGamepads());
  }
  return input;
}

/** The panel and screen for a mode: route buttons, key hints, touch arrows, the switch button. */
function showMode(m: Mode) {
  const drive = m === 'drive';
  // no planned route to change in Drive, and the panel shows the driving keys
  for (const id of ['newroute', 'scrRoute']) $(id).hidden = drive;
  $('keys').hidden = drive;
  $('keysDrive').hidden = !drive;
  $('arrows').hidden = !drive || !isTouchScreen();
  switchBtn.textContent = drive ? 'Autopilot' : 'Take the wheel';
  switchBtn.hidden = !driveKit;
}

/** Puts the player at the wheel at this pose and speed. */
function takeWheel(x: number, z: number, heading: number, speed: number) {
  if (!driveKit) return;
  const { bounds, finder, roads } = driveKit;
  manual = new ManualPilot({ x, z, heading }, playerInput(), bounds, roads, finder);
  manual.car.speed = speed;
  pilot = manual;
}

/** Picks who drives, once both the mode and the city are known. Drive starts where the first route starts. */
function choosePilot() {
  if (!mode || !driver || pilot) return;
  showMode(mode);
  if (mode === 'relaxed' || !driveKit) {
    pilot = driver;
    return;
  }
  const p = driver.route.at(0);
  takeWheel(p.x, p.y, driver.route.heading(4), 0);
}

/**
 * Switches mode while driving, with no reload (Phase D). Relaxed → Drive: the player takes the car
 * where the autopilot has it, at the same speed, with no jump. Drive → Relaxed: the autopilot plans a
 * route from the nearest street going the car's way; the car moves onto it behind a short fade.
 */
function switchMode() {
  if (!mode || !pilot || !driver || !planner || fading) return;
  if (mode === 'relaxed') {
    if (!driveKit) return;
    // the car stands where the camera is, minus the seat offset to the left of travel
    const h = driver.route.heading(driver.s);
    const cam = stage.camera.position;
    takeWheel(cam.x - Math.sin(h) * CAR.seatOffset, cam.z + Math.cos(h) * CAR.seatOffset, h, driver.v);
    mode = 'drive';
    showMode(mode);
    redraw();
    return;
  }
  if (!manual) return;
  const { x, z, heading } = manual.car;
  const r = planner.from(x, z, heading);
  if (!r) return;
  // start at the point of the new route nearest to the car
  let start = 0;
  let best = Infinity;
  for (let s = 0; s < Math.min(r.length, 200); s++) {
    const q = r.at(s);
    const d = Math.hypot(q.x - x, q.y - z);
    if (d < best) [best, start] = [d, s];
  }
  const speed = Math.max(0, manual.car.speed);
  fading = true;
  fade.style.opacity = '1';
  const autopilot = driver;
  setTimeout(() => {
    autopilot.route = r;
    autopilot.s = start;
    autopilot.v = speed;
    chained = false;
    manual = null;
    pilot = autopilot;
    mode = 'relaxed';
    showMode(mode);
    redraw();
    fade.style.opacity = '0';
    fading = false;
  }, 800);
}
const switchBtn = $('switchMode');
switchBtn.addEventListener('click', switchMode);

const choose = (m: Mode) => {
  mode = m;
  start.remove();
  choosePilot();
  setTimeout(() => {
    if (!hud.contains(document.activeElement)) hud.classList.add('hidden');
  }, 6000);
};
$('modeRelaxed').addEventListener('click', () => choose('relaxed'));
$('modeDrive').addEventListener('click', () => choose('drive'));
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
    const trees = createTrees(city, blocked);
    stage.scene.add(trees.mesh);
    lamps = new StreetLamps(city.roads, blocked);
    stage.scene.add(lamps.group);
    const crossings = createCrossings(city.cross);
    stage.scene.add(crossings.group);
    signals = new TrafficSignals(city.signals);
    stage.scene.add(signals.group);
    stage.scene.add(createShopSigns(city.pois));
    stage.scene.add(createBuildings(city.blds));
    planner = new Planner(city);
    const first = planner.first() ?? new Route(city.route, city.names, city.routeRoad);
    driver = new Driver(first, city.roads);
    const finder = new RoadFinder(city.roads);
    // Drive mode: the car goes anywhere but through buildings, ponds, trunks, poles, channels (bridges
    // span them) and the end of the map
    const bridges = new RoadFinder([
      ...city.roads.filter((r) => r[7]),
      ...city.foot.filter((f) => f[2]).map(([w, flat]): Road => [w, flat, 0, 1, 0, 0, 0, 1]),
    ]);
    const obstacles = new Obstacles([...city.blds.map((b) => b[1]), ...city.water], cityExtent(city.roads), (x, z) =>
      mask.holeAt(x, z) && !bridges.onRoad(x, z, 0.5),
    );
    obstacles.addPoints(trees.trunks, CAR.trunkRadius);
    obstacles.addPoints(signals.poles, CAR.poleRadius);
    obstacles.addPoints(crossings.posts, CAR.poleRadius);
    lamps.onPlace = (poles) => obstacles.setMoving(poles, CAR.poleRadius);
    driveKit = { bounds: carBody(obstacles, CAR.length, CAR.width), finder, roads: city.roads, names: city.streetNames };
    choosePilot();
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
  if (running) {
    clock += dt;
    weather.update(dt);
  }
  if (rainBtn.getAttribute('aria-pressed') !== String(weather.raining)) rainBtn.setAttribute('aria-pressed', String(weather.raining));
  if (driver && pilot) {
    if (running) pilot.update(dt);
    // chain the next route well before this one ends (Relaxed only)
    if (pilot === driver && !chained && driver.s > driver.route.length - DRIVE.chainBeforeEnd) {
      chained = true;
      newRoute();
    }
    // fallback if no new route could be found: fade out, start over, fade in
    if (pilot === driver && driver.s > driver.route.length - DRIVE.fadeBeforeEnd && !fading) {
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
    if (manual && driveKit) {
      const { x, z, heading } = manual.car;
      const road = driveKit.roads[manual.road];
      cockpit.update(running ? dt : 0, pilot.steer, pilot.speed * 3.6, pilot.limit);
      screen?.updateFree(now, x, z, heading, road ? (driveKit.names[road[2]] ?? '') : '', pilot.limit);
      // traffic lights keep their real cycle: nothing turns green for the player
      signals?.update(now, clock, null, 0);
    } else {
      cockpit.update(running ? dt : 0, pilot.steer, pilot.speed * 3.6);
      screen?.update(now, driver.route, driver.s, pilot.limit);
      signals?.update(now, clock, driver.route, driver.s);
    }
    drops.update(running ? dt : 0, pilot.speed, weather.intensity);
    if (manual) lamps?.around(manual.car.x, manual.car.z);
    else lamps?.follow(driver.route);
  }
  if (running || framesToDraw > 0) {
    framesToDraw--;
    stage.sky.position.copy(stage.camera.position);
    rain.update(clock, weather.intensity, stage.camera);
    distance.update(stage.camera, now / 1000);
    post.render(now / 1000);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
