// Entry point (docs/design.md §7): wires the stage, the cockpit, the panel and the city together
// and runs the frame loop. The endless night drive through Lowlight from inside the car: the
// player drives (arrows or WASD, on any street) once the loading screen is done. The game's state
// lives in game/session.ts, the city in world/build.ts.

import * as THREE from 'three';
import { loadCity } from './city/load';
import { Cockpit } from './cockpit/cockpit';
import { CabinModel } from './cockpit/cabinModel';
import { Handlebars } from './cockpit/handlebars';
import { MotorcycleModel } from './cockpit/motorcycleModel';
import { LOOKS, type LookName, MOTORCYCLE, type VehicleName, VEHICLES } from './config';
import { bindKeyboard, bindTouchArrows, combine, isTouchScreen, Pad, readGamepads } from './drive/controls';
import { rememberVehicle, startingVehicle } from './game/choice';
import { Session } from './game/session';
import { farCull } from './city/tiles';
import { wetness } from './city/wetness';
import { cabinLight } from './cockpit/light';
import { Distance } from './scene/distance';
import { waves } from './scene/nightMirror';
import { eye } from './scene/eye';
import { Film } from './scene/film';
import { createPost } from './scene/post';
import { DynamicScale, FrameCap, GpuTimer, gpuName, msaaSamples } from './scene/quality';
import { haze, lampAir } from './props/beams';
import { Rain } from './scene/rain';
import { createStage } from './scene/stage';
import { Weather } from './scene/weather';
import { $, Hud } from './ui/hud';
import { BigMap, type Stop } from './ui/bigmap';
import { Intro } from './ui/intro';
import { Loading } from './ui/loading';
import { Minimap } from './ui/minimap';
import { buildWorld, type World } from './world/build';

const loading = new Loading($('loading'));
const intro = new Intro($('intro'));
const fade = $('fade');

const params = new URLSearchParams(location.search);
// dynamic resolution (`?scale=0.5…1` fixes it), and `?bloom=0` drops the glow: the two, with
// `?stats`, show what a frame's time goes on, on a given machine
const dynamic = new DynamicScale(params);
const stage = createStage($('app'), dynamic.scale);
// ?look=warm shows the original post-processing look (docs/design.md §5.1);
// own keys only: `in` would also accept names inherited from Object, like toString
const lookName = new URLSearchParams(location.search).get('look');
const look = lookName && Object.prototype.hasOwnProperty.call(LOOKS, lookName) ? LOOKS[lookName as LookName] : LOOKS.retro;
// adaptive quality: no multisampling where it is slow, 60 fps dropping to 30 if 60 cannot be held
const gpu = gpuName(stage.renderer.getContext());
const samples = msaaSamples(gpu, params);
const cap = new FrameCap(params);
const stats = params.has('stats') ? $('stats') : null;
if (stats) stats.hidden = false;
const gpuTimer = GpuTimer.create(stage.renderer.getContext());
lampAir.setHex(look.lampAir);
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height, look, samples, params.get('bloom') !== '0');
const distance = new Distance();
distance.setScale(dynamic.scale);
stage.scene.add(distance.group);
const cockpit = new Cockpit($('cockpit'), stage.renderer.domElement);
const handlebars = new Handlebars($('cockpit'));
// prototype: what the player rides in as solid models; `?cockpit=2d` keeps the drawings, to compare them
const solid = params.get('cockpit') === '2d' ? null : { car: new CabinModel(), motorcycle: new MotorcycleModel() };
if (solid) stage.scene.add(solid.car.group, solid.motorcycle.group);
document.body.classList.toggle('solid-cockpit', solid !== null);
// `?overlays=0` drops the layers the browser blends over the whole screen (the grain, the vignette
// and the cockpit's glints and sweeps), to measure what compositing them costs on a given machine
const overlays = params.get('overlays') !== '0';
if (!overlays) document.body.classList.add('no-overlays');
const film = new Film($('grain'), $('vignette'), overlays ? look.film : null);
// rain comes and goes at random
const weather = new Weather();
const rain = new Rain();
stage.scene.add(rain.mesh);

let world: World | null = null;
let session: Session | null = null;
let minimap: Minimap | null = null;
let bigMap: BigMap | null = null;
/** Whether the game was paused before the big map opened (it pauses while open). */
let pausedBeforeMap = false;

/**
 * While paused (and while loading) the 3D view stands still, so it is drawn only for a short
 * while after something changes it (pausing, a resize, a trip) and the canvas keeps the last
 * frame; the cockpit and the minimap stand still with it. Nothing is drawn while nothing moves.
 */
const SETTLE_FRAMES = 30;
let framesToDraw = SETTLE_FRAMES;
const redraw = () => {
  framesToDraw = SETTLE_FRAMES;
};
// a lost WebGL context (a GPU reset, a driver update) is restored by three.js, but the restored
// canvas is blank: draw it again, or it stays black while the game is paused
stage.renderer.domElement.addEventListener('webglcontextrestored', redraw);

const hud = new Hud(
  {
    pause() {
      if (!session) return;
      session.paused = !session.paused;
      hud.setPaused(session.paused);
      redraw();
    },
    rain() {
      weather.toggle();
      redraw();
    },
    vehicle() {
      if (bigMap?.isOpen) return;
      const next: VehicleName = session?.manual?.vehicle === 'motorcycle' ? 'car' : 'motorcycle';
      if (session?.change(next)) rememberVehicle(next);
    },
    map() {
      const car = session?.manual?.car;
      if (!session || !car || !bigMap || !world) return;
      if (bigMap.isOpen) return bigMap.close();
      pausedBeforeMap = session.paused;
      session.paused = true;
      hud.setPaused(true);
      bigMap.open({ x: car.x, z: car.z, heading: car.heading });
    },
  },
  stage.renderer.domElement,
);

/** Lays the cockpit over the canvas and sizes the minimap. */
function layout() {
  cockpit.layout();
  minimap?.layout();
}
layout();
addEventListener('resize', () => {
  stage.resize();
  post.setSize(stage.size.width, stage.size.height);
  layout();
  redraw();
});

/** The player's input: arrows or WASD, the on-screen arrows and any gamepad, all at once. */
function playerInput() {
  const keys = new Pad();
  bindKeyboard(keys);
  const touch = new Pad();
  bindTouchArrows(touch, $('arrows').querySelectorAll<HTMLElement>('[data-dir]'));
  return () => combine(keys.read(), touch.read(), readGamepads());
}

/** Black out, swap, fade back in (the #fade transition takes 0.8 s): hides a jump of the car. */
function fadeThrough(swap: () => void) {
  fade.style.opacity = '1';
  setTimeout(() => {
    swap();
    fade.style.opacity = '0';
    redraw();
  }, 850);
}

/** Starts the game once the city is built: the car stands at the city's start. */
function startSession(w: World): Session {
  const s = new Session({ drive: w.drive, input: playerInput, fade: fadeThrough, vehicle: startingVehicle(params) });
  s.start(w.start);
  return s;
}

// our own city (Phase C); Santiago (data/santiago) is kept in the repository as a reference only
async function load() {
  await loading.step('Reading the map', 0.05);
  const city = await loadCity('lowlight');
  const built = await buildWorld(city, stage.scene, stage.ground, (label, done) => loading.step(label, done));
  minimap = new Minimap($('minimap'), city);
  bigMap = new BigMap($('bigmap'), city);
  bigMap.onClose = () => {
    if (!session) return;
    session.paused = pausedBeforeMap;
    hud.setPaused(session.paused);
    redraw();
  };
  bigMap.onTravel = (stop: Stop) => {
    // the fade runs on its own timer, so the trip goes ahead even though the map paused the game
    if (session?.travelTo(stop.x, stop.z, stop.heading)) redraw();
  };
  layout();
  // the shaders compile behind the loading screen, not on the first frames of the drive
  await loading.step('Warming up the engine', 0.92);
  await stage.renderer.compileAsync(stage.scene, stage.camera);
  world = built;
  session = startSession(built);
  hud.start();
  // the first frame is drawn (and the post-processing compiled) while the screen still covers it
  follow(session, built, performance.now(), 0);
  post.render(performance.now() / 1000);
  loading.done();
  intro.show(isTouchScreen(), performance.now());
}
load().catch((err: unknown) => {
  console.error(err);
  loading.fail('Could not load the city data.');
});

const forward = new THREE.Vector3();

/** What the screen shows: the vehicle whose cockpit and headlights are on. */
let shownVehicle: VehicleName | null = null;

/** Puts the player's vehicle on the screen: its cockpit and its headlights. */
function dress(w: World, vehicle: VehicleName) {
  if (vehicle === shownVehicle) return;
  shownVehicle = vehicle;
  $('cockpit').classList.toggle('riding', vehicle === 'motorcycle');
  hud.setRiding(vehicle === 'motorcycle');
  w.headlights.fit(VEHICLES[vehicle]);
}

/** Puts the world in step with the car: camera, cockpit, minimap, traffic lights, lamps and failing neon signs. */
function follow(s: Session, w: World, now: number, dt: number) {
  const pilot = s.manual;
  if (!pilot) return;
  dress(w, pilot.vehicle);
  pilot.placeCamera(stage.camera, dt);
  eye.value = pilot.eyeHeight;
  const shown = s.running ? dt : 0;
  const cam = stage.camera;
  cam.getWorldDirection(forward);
  const light = cabinLight(w.lamps.bulbs, cam.position.x, cam.position.z, forward.x, forward.z);
  w.neon.update(s.clock);
  w.rooftops.update(s.clock);
  w.boats.update(s.clock);
  waves.value = s.clock;
  const { car } = pilot;
  const road = w.drive.roads[pilot.road];
  if (solid) {
    solid.car.group.visible = pilot.vehicle === 'car';
    solid.motorcycle.group.visible = pilot.vehicle === 'motorcycle';
    if (pilot.vehicle === 'car') solid.car.update(shown, cam, pilot.steer, pilot.speed * 3.6, pilot.limit, w.lamps.bulbs);
    else solid.motorcycle.update(shown, car, pilot.floor, pilot.steer, pilot.lean, pilot.speed * 3.6, pilot.limit, w.lamps.bulbs);
  } else if (pilot.vehicle === 'motorcycle') handlebars.update(shown, pilot.steer, pilot.lean * (1 - MOTORCYCLE.lean.head), pilot.speed * 3.6, pilot.limit, light);
  else cockpit.update(shown, pilot.steer, pilot.speed * 3.6, pilot.limit, light);
  minimap?.update(now, car.x, car.z, car.heading, road ? (w.drive.names[road[2]] ?? '') : '', pilot.limit);
  // traffic lights keep their own cycle: nothing turns green for the player
  w.signals.update(now, s.clock);
  w.lamps.around(car.x, car.z);
  w.fields.update(cam.position.x, cam.position.z);
  w.traffic.update(shown, s.clock, car, cam.position);
  // after the camera, which finds the level the car is on
  w.headlights.update(car.x, car.z, car.heading, w.drive.level.y);
}

let last = performance.now();

/**
 * Drawn frames in the last second, and the time spent in script over them: once a second the work
 * of a frame (the longer of script and GPU time) sets the resolution and the frame cap; with
 * `?stats` it is shown, with the draw calls and triangles.
 */
let statFrames = 0;
let statSince = performance.now();
let statWork = 0;
let statCalls = 0;
let statTris = 0;
// the counts cover every pass of a frame (the post-processing renders several), so they are reset per frame
if (stats) stage.renderer.info.autoReset = false;

function tick(now: number) {
  // frames closer together than the cap allows are skipped (60, or 30 on a slow machine)
  if (!cap.due(now)) {
    requestAnimationFrame(tick);
    return;
  }
  const started = performance.now();
  const running = session?.running ?? false;
  // the cap drops to 30 only once the resolution cannot go lower (or cannot be adapted: no GPU timer)
  if (running && (dynamic.lowest || !gpuTimer)) cap.record(now - last);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  statFrames++;
  if (now - statSince >= 1000) {
    const n = Math.max(1, statFrames);
    const script = statWork / n;
    const gpuMs = gpuTimer ? gpuTimer.take() : NaN;
    // only while driving: paused, nothing is drawn and nothing is measured
    if (running) {
      const work = Math.max(script, gpuMs);
      if (dynamic.update(work, cap.fps)) {
        stage.setScale(dynamic.scale);
        post.setSize(stage.size.width, stage.size.height);
        distance.setScale(dynamic.scale);
      }
      cap.work(work);
    }
    if (stats) {
      const buffer = stage.renderer.getDrawingBufferSize(new THREE.Vector2());
      stats.textContent =
        `${Math.round((statFrames * 1000) / (now - statSince))} fps · cap ${cap.fps} · MSAA ${samples || 'off'} · ${buffer.x}×${buffer.y} (${Math.round(dynamic.scale * 100)}%)\n` +
        `script ${script.toFixed(1)} ms · GPU ${Number.isNaN(gpuMs) ? 'n/a' : gpuMs.toFixed(1) + ' ms'} · ${Math.round(statCalls / n)} draws · ${Math.round(statTris / n / 1000)}k triangles\n${gpu}`;
    }
    statFrames = 0;
    statSince = now;
    statWork = 0;
    statCalls = 0;
    statTris = 0;
  }
  if (running) weather.update(dt);
  wetness.value = weather.wetness;
  haze.value = weather.intensity;
  hud.setRaining(weather.raining);
  if (session && world) {
    session.step(dt);
    const car = session.manual?.car;
    intro.update(now, car ? Math.hypot(car.x - world.start.x, car.z - world.start.z) : 0);
    // while the view stands still (paused, or loading), the cockpit and minimap do too
    if (running || framesToDraw > 0) follow(session, world, now, dt);
  }
  // nothing is drawn under the loading screen: it covers the view, and the frames it lets through
  // between steps of the build would only slow the build down
  if (session && (running || framesToDraw > 0)) {
    framesToDraw--;
    farCull.update(stage.camera);
    stage.sky.position.copy(stage.camera.position);
    rain.update(session?.clock ?? 0, weather.intensity, stage.camera);
    distance.update(stage.camera, now / 1000);
    if (gpuTimer) gpuTimer.measure(() => post.render(now / 1000));
    else post.render(now / 1000);
    film.update(now);
    if (stats) {
      statCalls += stage.renderer.info.render.calls;
      statTris += stage.renderer.info.render.triangles;
      stage.renderer.info.reset();
    }
  }
  statWork += performance.now() - started;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
