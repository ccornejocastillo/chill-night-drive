// Entry point (docs/design.md §7): wires the stage, the cockpit, the panel and the city together
// and runs the frame loop. The endless night drive through Santiago from inside the car: the
// player picks Relaxed (the autopilot) or Drive (arrows or WASD, on any street), and can switch
// between them at any time. The game's state lives in game/session.ts, the city in world/build.ts.

import { loadCity } from './city/load';
import { Cockpit } from './cockpit/cockpit';
import { LOOKS, type LookName, SCREEN } from './config';
import { bindKeyboard, bindTouchArrows, combine, Pad, readGamepads } from './drive/controls';
import type { Mode } from './drive/pilot';
import { Session } from './game/session';
import { Driver } from './route/driver';
import { Distance } from './scene/distance';
import { createPost } from './scene/post';
import { Rain } from './scene/rain';
import { createStage } from './scene/stage';
import { Weather } from './scene/weather';
import { Music } from './screen/music';
import { CarScreen } from './screen/screen';
import { $, Hud } from './ui/hud';
import { buildWorld, type World } from './world/build';

const msg = $('msg');
const fade = $('fade');

const stage = createStage($('app'));
// ?look=warm shows the original post-processing look (docs/design.md §5.1);
// own keys only: `in` would also accept names inherited from Object, like toString
const lookName = new URLSearchParams(location.search).get('look');
const look = lookName && Object.prototype.hasOwnProperty.call(LOOKS, lookName) ? LOOKS[lookName as LookName] : LOOKS.retro;
const post = createPost(stage.renderer, stage.scene, stage.camera, stage.size.width, stage.size.height, look);
const distance = new Distance();
stage.scene.add(distance.group);
const cockpit = new Cockpit($('cockpit'), stage.renderer.domElement);
// rain comes and goes at random
const weather = new Weather();
const rain = new Rain();
stage.scene.add(rain.mesh);

let world: World | null = null;
let session: Session | null = null;
let screen: CarScreen | null = null;
/** The mode picked in the start dialog, kept until the city is loaded if it comes first. */
let chosen: Mode | null = null;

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

const hud = new Hud(
  {
    choose(mode) {
      chosen = mode;
      startSession();
    },
    pause() {
      if (!session) return;
      session.paused = !session.paused;
      hud.setPaused(session.paused);
      redraw();
    },
    newRoute() {
      if (session?.newRoute()) redraw();
    },
    switchMode() {
      if (session?.switchMode(stage.camera.position)) redraw();
    },
    rain() {
      weather.toggle();
      redraw();
    },
  },
  stage.renderer.domElement,
);

/** Lays the cockpit over the canvas and the touchscreen over the painted one. */
function layout() {
  cockpit.layout();
  const f = SCREEN.frame;
  screen?.layout(cockpit.frameRect(f.x, f.y, f.width, f.height));
}
layout();
addEventListener('resize', () => {
  stage.resize();
  post.setSize(stage.size.width, stage.size.height);
  layout();
  redraw();
});

// music: paste a link in the top panel, play it on the car screen
const linkInput = $<HTMLInputElement>('link');
const linkMsg = $('linkMsg');
const music = new Music($('music'), () => {
  hud.show();
  linkInput.focus();
});
$('linkForm').addEventListener('submit', (e) => {
  e.preventDefault();
  void music.load(linkInput.value).then((error) => {
    linkMsg.textContent = error ?? '';
    if (!error) {
      screen?.showTab('music');
      linkInput.blur();
      hud.hide();
    }
  });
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

/** Starts the game once both the mode and the city are known. */
function startSession() {
  if (!world || !chosen || session) return;
  session = new Session({
    driver: new Driver(world.firstRoute, world.drive.roads),
    planner: world.planner,
    drive: world.drive,
    input: playerInput,
    fade: fadeThrough,
  });
  session.choose(chosen);
}

loadCity('santiago')
  .then((city) => {
    world = buildWorld(city, stage.scene, stage.ground.material);
    screen = new CarScreen($('scr'), city);
    layout();
    startSession();
    msg.remove();
  })
  .catch((err: unknown) => {
    console.error(err);
    msg.textContent = 'Could not load the city data.';
  });

/** Puts the world in step with the car: camera, cockpit, car screen, traffic lights and lamps. */
function follow(s: Session, w: World, now: number, dt: number) {
  const pilot = s.pilot;
  pilot.placeCamera(stage.camera, dt);
  const shown = s.running ? dt : 0;
  const manual = s.manual;
  if (manual) {
    const { car } = manual;
    const road = w.drive.roads[manual.road];
    cockpit.update(shown, pilot.steer, pilot.speed * 3.6, pilot.limit);
    screen?.updateFree(now, car.x, car.z, car.heading, road ? (w.drive.names[road[2]] ?? '') : '', pilot.limit);
    // traffic lights keep their real cycle: nothing turns green for the player
    w.signals.update(now, s.clock, null, 0);
    w.lamps.around(car.x, car.z);
  } else {
    const d = s.driver;
    cockpit.update(shown, pilot.steer, pilot.speed * 3.6);
    screen?.update(now, d.route, d.s, pilot.limit);
    w.signals.update(now, s.clock, d.route, d.s);
    w.lamps.follow(d.route);
  }
}

let last = performance.now();
let shownMode: Mode | null = null;

function tick(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const running = session?.running ?? false;
  if (running) weather.update(dt);
  hud.setRaining(weather.raining);
  if (session && world) {
    session.step(dt);
    if (session.mode && session.mode !== shownMode) {
      shownMode = session.mode;
      hud.showMode(shownMode, session.canSwitch);
    }
    follow(session, world, now, dt);
  }
  if (running || framesToDraw > 0) {
    framesToDraw--;
    stage.sky.position.copy(stage.camera.position);
    rain.update(session?.clock ?? 0, weather.intensity, stage.camera);
    distance.update(stage.camera, now / 1000);
    post.render(now / 1000);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
