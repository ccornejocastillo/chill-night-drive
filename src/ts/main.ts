{
const msg = document.getElementById('msg');
if (!window.THREE) { msg.textContent = 'No se pudo cargar Three.js.'; }
else {
const T = THREE;
const view = () => { const w = innerWidth, h = innerHeight; return w / h < 1.3 ? [w, Math.round(w * 9 / 16)] : [w, h]; };
let [VW, VH] = view();
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(VW, VH);
renderer.outputEncoding = T.sRGBEncoding;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color(0x060a18);
scene.fog = new T.FogExp2(0x182238, 0.0065);
const camera = new T.PerspectiveCamera(70, VW / VH, 0.3, 1400);
scene.add(camera);
const sky = new T.Mesh(new T.SphereGeometry(1300, 32, 16), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); vec3 c = mix(vec3(0.10, 0.12, 0.20), vec3(0.025, 0.035, 0.08), pow(h, 0.45)); c += vec3(0.07, 0.045, 0.02) * exp(-h * 14.0); gl_FragColor = vec4(c, 1.0); }' }));
sky.renderOrder = -10; scene.add(sky);
/* lejos, más allá del mapa (acompaña a la cámara, como el cielo):
   - un manto de luces de ciudad, denso hacia el poniente y el sur, que titila apenas
   - la silueta de la cordillera al oriente, con el borde de nieve apenas visible */
const farGroup = new T.Group(); scene.add(farGroup);
{ const N = 7000, pos = [], col = [], sz = [], ph = [], rnd = Math.random;
  for (let i = 0; i < N; i++) {
    const th = rnd() * Math.PI * 2, west = (1 - Math.cos(th)) / 2;               /* 0 al oriente, 1 al poniente */
    if (rnd() > 0.12 + 0.88 * west * west) continue;                              /* hacia la cordillera casi no hay luces */
    const d = 950 + rnd() * 300, y = Math.pow(rnd(), 3) * 55 + (rnd() < 0.1 ? rnd() * 40 : 0);
    pos.push(Math.cos(th) * d, y, Math.sin(th) * d);
    const q = rnd(), c = q < 0.6 ? [1, 0.62 + rnd() * 0.15, 0.3] : q < 0.88 ? [1, 0.88, 0.7] : [0.7, 0.85, 1];
    const b = 0.5 + rnd() * 0.8; col.push(c[0] * b, c[1] * b, c[2] * b); sz.push(1.2 + Math.pow(rnd(), 4) * 3.2); ph.push(rnd() * 100);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setAttribute('size', new T.Float32BufferAttribute(sz, 1)); g.setAttribute('phase', new T.Float32BufferAttribute(ph, 1));
  const m = new T.ShaderMaterial({ uniforms: { time: { value: 0 }, px: { value: Math.min(devicePixelRatio, 2) } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: 'attribute vec3 color; attribute float size, phase; uniform float time, px; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float tw = 0.75 + 0.25 * sin(time * (0.6 + fract(phase) * 1.8) + phase); vC = color * tw; gl_PointSize = size * px; }',
    fragmentShader: 'varying vec3 vC; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - r * r), 1.0); }' });
  const pts = new T.Points(g, m); pts.frustumCulled = false; pts.renderOrder = -8; farGroup.add(pts); farGroup.userData.mat = m; }
{ const pos = [], col = [], R = 1200, A0 = -1.35, A1 = 1.35, steps = 220;
  const ridge = a => { const e = Math.cos(a * 1.15); return Math.max(0, e) * 0.75 * (150 + 70 * Math.sin(a * 7.3 + 1) + 35 * Math.sin(a * 17.1 + 2) + 15 * Math.sin(a * 41.7)); };
  for (let i = 0; i < steps; i++) {
    const a0 = A0 + (A1 - A0) * i / steps, a1 = A0 + (A1 - A0) * (i + 1) / steps, h0 = ridge(a0), h1 = ridge(a1);
    const p = (a, y) => [Math.cos(a) * R, y, Math.sin(a) * R], b0 = p(a0, -30), b1 = p(a1, -30), t0 = p(a0, h0), t1 = p(a1, h1);
    pos.push(...b0, ...b1, ...t0, ...t0, ...b1, ...t1);
    const dark = [0.035, 0.045, 0.075], snow = h => { const k = Math.min(1, Math.max(0, (h - 150) / 90)); return [0.035 + k * 0.07, 0.045 + k * 0.08, 0.075 + k * 0.1]; };
    col.push(...dark, ...dark, ...snow(h0), ...snow(h0), ...dark, ...snow(h1));
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  const mtn = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, fog: false, side: T.DoubleSide })); mtn.renderOrder = -9; farGroup.add(mtn); }
scene.add(new T.HemisphereLight(0x4a5c94, 0x06080e, 0.5));
const moon = new T.DirectionalLight(0x9fc8ff, 0.3); moon.position.set(-200, 300, 100); scene.add(moon);

let v = 13, vTarget = 13, curLim = 50;
const spr = document.createElement('div');
spr.id = 'spr';
spr.style.cssText = 'position:fixed;pointer-events:none;overflow:hidden';
spr.innerHTML = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1376 768\" width=\"100%\" height=\"100%\" preserveAspectRatio=\"xMidYMax slice\" aria-hidden=\"true\">\n<image id=\"cabImg\" href=\"assets/cabin7.webp\" x=\"0\" y=\"0\" width=\"1376\" height=\"768\"/>\n<clipPath id=\"rvClip\"><path d=\"M790,163 L1025,163 Q1034,164 1036,176 L1037,210 Q1036,220 1024,221 L789,221 Q778,220 777,210 L778,176 Q780,164 790,163 Z\"/></clipPath><g clip-path=\"url(#rvClip)\"><rect x=\"770\" y=\"158\" width=\"272\" height=\"68\" fill=\"#0a1226\" opacity=\"0.55\"/><g id=\"rvLights\"></g><path d=\"M840,163 L880,163 L835,221 L795,221 Z\" fill=\"#cfe8ff\" opacity=\"0.06\"/></g><clipPath id=\"smClip\"><path d=\"M48,413 L170,402 Q182,404 185,420 L184,470 Q182,485 166,487 L58,487 Q40,485 34,447 Z\"/></clipPath><g clip-path=\"url(#smClip)\"><rect x=\"28\" y=\"398\" width=\"164\" height=\"94\" fill=\"#0a1226\" opacity=\"0.5\"/><g id=\"smLights\"></g><path d=\"M70,410 L100,408 L80,487 L50,487 Z\" fill=\"#cfe8ff\" opacity=\"0.06\"/></g>\n<clipPath id=\"needleClip\"><ellipse cx=\"465\" cy=\"720\" rx=\"179\" ry=\"219\"/></clipPath>\n<g id=\"needles\">\n<line id=\"n1\" x1=\"416\" y1=\"562\" x2=\"416\" y2=\"528\" stroke=\"#ff6a3d\" stroke-width=\"3.5\" stroke-linecap=\"round\"/>\n<line id=\"n2\" x1=\"573\" y1=\"565\" x2=\"573\" y2=\"533\" stroke=\"#ff6a3d\" stroke-width=\"3.5\" stroke-linecap=\"round\"/>\n<circle cx=\"416\" cy=\"562\" r=\"5\" fill=\"#1a1f27\"/><circle cx=\"573\" cy=\"565\" r=\"5\" fill=\"#1a1f27\"/>\n</g>\n<g transform=\"translate(465 720) scale(0.834 0.992)\"><g id=\"steer\"><image href=\"assets/wheel.webp\" x=\"-256\" y=\"-256\" width=\"512\" height=\"512\"/></g></g>\n<rect id=\"scrRect\" x=\"716\" y=\"536\" width=\"251\" height=\"194\" fill=\"none\"/>\n</svg>";
document.body.appendChild(spr);
const n1 = spr.querySelector('#n1'), n2 = spr.querySelector('#n2');
/* ===== radio: música generada en vivo con Web Audio ===== */
let radioLabel = '', radioOn = 0;
const Radio = (() => {
  let ac = null, master, lp, verb, verbIn, dly, dlyIn, noiseBuf, crackle = null, timer = null, nextT = 0, step = 0, st = null;
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const range = (notes, lo, hi) => notes.map(n => { while (n < lo) n += 12; while (n > hi) n -= 12; return n; }).sort((a, b) => a - b);
  const STATIONS = [
    { name: 'Lo-fi Marga Marga', bpm: 76, swing: 0.2, inst: 'keys', drums: 'lofi',
      prog: [[57, [0, 3, 7, 10]], [62, [0, 3, 7, 10, 14]], [55, [0, 4, 7, 10]], [60, [0, 4, 7, 11]]], scale: [69, 72, 74, 76, 79, 81] },
    { name: 'Synth Costanera', bpm: 96, swing: 0, inst: 'pad', drums: 'synth', arp: true,
      prog: [[53, [0, 3, 7]], [49, [0, 4, 7]], [56, [0, 4, 7]], [51, [0, 4, 7]]], scale: [65, 68, 70, 72, 75, 77] },
    { name: 'Ambiente nocturno', bpm: 58, swing: 0, inst: 'pad', drums: null, bells: true,
      prog: [[60, [0, 4, 7, 11, 14]], [57, [0, 3, 7, 10, 14]], [53, [0, 4, 7, 11, 14]], [55, [0, 4, 7, 9, 14]]], scale: [72, 74, 76, 79, 81, 84] }
  ];
  function init() {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = 0.55;
    lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.4;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
    master.connect(lp); lp.connect(comp); comp.connect(ac.destination);
    const len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    verb = ac.createConvolver(); verb.buffer = ir; verbIn = ac.createGain(); verbIn.gain.value = 0.35; verbIn.connect(verb); verb.connect(master);
    dly = ac.createDelay(1.5); const fb = ac.createGain(); fb.gain.value = 0.32; dlyIn = ac.createGain(); dlyIn.gain.value = 0.3;
    dlyIn.connect(dly); dly.connect(fb); fb.connect(dly); dly.connect(master); dly.connect(verbIn);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
  function env(g, t, peak, a, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function tone(f, t, dur, type, peak, out, a = 0.01, detune = 0) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; o.detune.value = detune;
    env(g, t, peak, a, dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + a + dur + 0.05); return g;
  }
  function noise(t, dur, peak, ftype, freq, out) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noiseBuf; f.type = ftype; f.frequency.value = freq;
    env(g, t, peak, 0.002, dur); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  function kick(t, v = 1) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); env(g, t, 0.9 * v, 0.003, 0.32); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.4); }
  function snare(t, v = 1) { noise(t, 0.16, 0.35 * v, 'bandpass', 1900, master); noise(t, 0.3, 0.12 * v, 'bandpass', 1900, verbIn); tone(185, t, 0.08, 'triangle', 0.18 * v, master); }
  function hat(t, v = 1) { noise(t, 0.035, 0.09 * v, 'highpass', 7500, master); }
  function chordNotes(c) { return range(c[1].map(i => c[0] + i), 55, 77); }
  function playChord(c, t, dur) {
    const notes = chordNotes(c);
    if (st.inst === 'keys') notes.forEach((n, i) => { const tt = t + i * 0.025; tone(mtof(n), tt, dur * 0.9, 'sine', 0.09, master, 0.01); tone(mtof(n), tt, dur * 0.6, 'triangle', 0.035, verbIn, 0.01, 4); });
    else notes.forEach(n => { for (const dt of [-9, 9]) tone(mtof(n), t, dur * 1.05, 'sawtooth', 0.022, padBus(), 0.35, dt); tone(mtof(n), t, dur, 'sine', 0.03, verbIn, 0.4); });
  }
  let pb = null; function padBus() { if (!pb) { pb = ac.createBiquadFilter(); pb.type = 'lowpass'; pb.frequency.value = 1300; pb.connect(master); pb.connect(verbIn); } return pb; }
  function schedule(step, t) {
    const sxt = 60 / st.bpm / 4, bar = Math.floor(step / 16), s16 = step % 16, c = st.prog[bar % st.prog.length], barDur = sxt * 16;
    if (s16 === 0) playChord(c, t, barDur);
    const root = range([c[0]], 33, 45)[0];
    if (st.drums === 'lofi') {
      if (s16 === 0 || s16 === 10 || (s16 === 7 && Math.random() < 0.3)) kick(t, s16 === 0 ? 1 : 0.8);
      if (s16 === 4 || s16 === 12) snare(t, 0.8);
      if (s16 % 2 === 0) hat(t, s16 % 4 === 2 ? 1 : 0.6);
      if (s16 === 0 || s16 === 8 || s16 === 11) tone(mtof(root), t, sxt * 3, 'sine', 0.32, master, 0.01);
    } else if (st.drums === 'synth') {
      if (s16 % 4 === 0) kick(t, 0.9);
      if (s16 === 4 || s16 === 12) snare(t, 1);
      hat(t, s16 % 2 ? 0.5 : 0.9);
      if (s16 % 2 === 0) tone(mtof(root + (s16 % 4 === 2 ? 12 : 0)), t, sxt * 1.6, 'sawtooth', 0.09, padBus(), 0.005);
    } else if (s16 === 0) tone(mtof(root), t, barDur * 0.95, 'sine', 0.22, master, 0.5);
    if (st.arp) { const ns = chordNotes(c); tone(mtof(ns[s16 % ns.length] + 12), t, sxt * 0.9, 'square', 0.025, dlyIn, 0.003); }
    if (st.bells && s16 % 4 === 0 && Math.random() < 0.35) tone(mtof(st.scale[(Math.random() * st.scale.length) | 0]), t, 1.6, 'sine', 0.08, dlyIn, 0.005);
    if (st.inst === 'keys' && s16 % 2 === 0 && Math.random() < 0.18) tone(mtof(st.scale[(Math.random() * st.scale.length) | 0]), t, sxt * 4, 'triangle', 0.06, dlyIn, 0.01);
  }
  function startCrackle() {
    const len = ac.sampleRate * 3, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.02 + (Math.random() < 0.0004 ? (Math.random() * 2 - 1) * 0.6 : 0);
    crackle = ac.createBufferSource(); crackle.buffer = b; crackle.loop = true; const g = ac.createGain(); g.gain.value = 0.25; crackle.connect(g); g.connect(master); crackle.start();
  }
  function tick() {
    while (nextT < ac.currentTime + 0.15) {
      const sxt = 60 / st.bpm / 4;
      schedule(step, nextT + (step % 2 ? sxt * st.swing : 0));
      nextT += sxt; step++;
    }
  }
  return {
    set(k) {
      if (!ac) init();
      ac.resume && ac.resume();
      if (timer) { clearInterval(timer); timer = null; }
      if (crackle) { crackle.stop(); crackle = null; }
      if (!k) { master.gain.setTargetAtTime(0, ac.currentTime, 0.2); radioLabel = ''; return; }
      st = STATIONS[k - 1]; step = 0; nextT = ac.currentTime + 0.1; master.gain.setTargetAtTime(0.55, ac.currentTime, 0.1);
      if (st.inst === 'keys') startCrackle();
      timer = setInterval(tick, 25); radioLabel = '♪ ' + st.name;
    },
    speed(v) { if (ac && lp) lp.frequency.setTargetAtTime(1800 + v * 70, ac.currentTime, 0.5); },
    count: STATIONS.length
  };
})();
function cycleRadio() { radioOn = (radioOn + 1) % (Radio.count + 1); try { Radio.set(radioOn); } catch (e) { radioLabel = 'Audio no disponible'; } }
/* retrovisores: luces falsas que se alejan, con la velocidad del auto */
const NS = 'http://www.w3.org/2000/svg';
function mirrorSystem(groupId, vp, f, side, n) {
  const g = spr.querySelector(groupId), items = [];
  const cols = ['#ffd99a', '#ffd99a', '#b05cff', '#39ff9e', '#3df0ff', '#ff3dc8', '#ffe1a3'];
  const spawn = (it, z) => {
    const kind = Math.random();
    if (kind < 0.25) { it.x = 0; it.y = -1.1; it.c = '#9fb6cc'; it.dash = true; }
    else if (kind < 0.55) { it.x = (side ? 1 : (Math.random() < 0.5 ? -1 : 1)) * (6 + Math.random() * 2); it.y = 6.5; it.c = '#ffd99a'; it.dash = false; }
    else { it.x = (side ? 1 : (Math.random() < 0.5 ? -1 : 1)) * (10 + Math.random() * 14); it.y = 1 + Math.random() * 14; it.c = cols[(Math.random() * cols.length) | 0]; it.dash = false; }
    it.z = z; it.el.setAttribute('fill', it.c);
  };
  for (let i = 0; i < n; i++) { const el = document.createElementNS(NS, 'ellipse'); g.appendChild(el); const it = { el }; spawn(it, 2 + Math.random() * 90); items.push(it); }
  return dt => {
    for (const it of items) {
      it.z += v * dt; if (it.z > 95) spawn(it, 2 + Math.random() * 3);
      const k = f / it.z, sx = vp[0] + (side ? -it.x : it.x) * k, sy = vp[1] - it.y * k * 0.8;
      const r = Math.max(0.4, (it.dash ? 0.25 : 0.35) * k), o = Math.min(1, 6 / it.z) * (it.dash ? 0.6 : 0.95);
      it.el.setAttribute('cx', sx.toFixed(1)); it.el.setAttribute('cy', sy.toFixed(1));
      it.el.setAttribute('rx', (it.dash ? r * 0.6 : r).toFixed(2)); it.el.setAttribute('ry', (it.dash ? r * 2.2 : r).toFixed(2)); it.el.setAttribute('opacity', o.toFixed(2));
    }
  };
}
const rvTick = mirrorSystem('#rvLights', [906, 194], 34, false, 26);
const smTick = mirrorSystem('#smLights', [176, 452], 26, true, 18);
function drawSprite(kmh) {
  /* velocímetro: 0 a 120 km/h; tacómetro con cambios de marcha cada 20 km/h */
  n1.setAttribute('transform', 'rotate(' + (-125 + 250 * Math.min(1, kmh / 120)).toFixed(1) + ' 416 562)');
  const gear = Math.min(5, 1 + Math.floor(kmh / 20)), rpm = kmh < 2 ? 0.12 : 0.22 + Math.min(1, (kmh - (gear - 1) * 20) / 20) * 0.55;
  n2.setAttribute('transform', 'rotate(' + (-125 + 250 * rpm).toFixed(1) + ' 573 565)');
}






function glowTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}
function winTex(warm, lit, vivid) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#060b18'; g.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) {
    if (Math.random() < lit) {
      const a = 0.3 + Math.random() * 0.7;
      const q = Math.random();
      if (q < vivid) { const v = ['190,110,255', '80,255,170', '255,80,200', '120,140,255'][(Math.random() * 4) | 0]; g.fillStyle = `rgba(${v},${a})`; }
      else g.fillStyle = Math.random() < warm ? `rgba(255,206,140,${a})` : `rgba(160,215,255,${a})`;
      g.fillRect(x * 16 + 4, y * 16 + 3, 8, 10);
    }
  }
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding;
  t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / 51, 1 / 109);
  return t;
}

fetch('data/santiago/city.json').then(r => r.json()).then(build).catch(() => { msg.textContent = 'No se pudieron cargar los datos de la ciudad.'; });

function build(D) {
  msg.remove();
  /* ruta */
  let R = [], cum = [0], LEN = 1, routeNames = D.names, routeFlat = D.route, routeRoad = D.routeRoad || [];
  function loadRoute(flat, names, rr) {
    routeRoad = rr || [];
    R = []; for (let i = 0; i < flat.length; i += 2) R.push(new T.Vector2(flat[i], flat[i + 1]));
    cum = [0]; for (let i = 1; i < R.length; i++) cum.push(cum[i - 1] + R[i].distanceTo(R[i - 1]));
    LEN = cum[cum.length - 1]; routeNames = names; routeFlat = flat;
  }
  loadRoute(D.route, D.names, D.routeRoad);
  function idxAt(s) { let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; } return lo; }
  function at(s) { s = Math.max(0, Math.min(LEN - 0.01, s)); const i = idxAt(s); const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1); return new T.Vector2().lerpVectors(R[i], R[i + 1], t); }
  function heading(s) { const a = at(s - 3), b = at(s + 3); return Math.atan2(b.y - a.y, b.x - a.x); }

  /* calles como cintas */
  function ribbon(pts, w, y) {
    const pos = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1]; const d = new T.Vector2().subVectors(b, a); const L = d.length(); if (L < 0.01) continue;
      const n = new T.Vector2(-d.y / L * w / 2, d.x / L * w / 2);
      const p1 = [a.x + n.x, y, a.y + n.y], p2 = [a.x - n.x, y, a.y - n.y], p3 = [b.x + n.x, y, b.y + n.y], p4 = [b.x - n.x, y, b.y - n.y];
      pos.push(...p1, ...p2, ...p3, ...p3, ...p2, ...p4);
    }
    return pos;
  }
  const roadPos = [];
  for (const [w, flat] of D.roads) { const pts = []; for (let i = 0; i < flat.length; i += 2) pts.push(new T.Vector2(flat[i], flat[i + 1])); roadPos.push(...ribbon(pts, w, 0.07)); }
  const roadGeo = new T.BufferGeometry(); roadGeo.setAttribute('position', new T.Float32BufferAttribute(roadPos, 3)); roadGeo.computeVertexNormals();
  scene.add(new T.Mesh(roadGeo, new T.MeshStandardMaterial({ color: 0x0a0f18, roughness: 0.5, metalness: 0.1, side: T.DoubleSide })));
  /* líneas en la ruta */
  const dashMesh = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color: 0xcfe0ee, side: T.DoubleSide })); scene.add(dashMesh);
  function buildDashes() {
    return; /* reemplazado por las líneas de pista de todas las calles */
    const dashPos = [];
    for (let s = 0; s < LEN; s += 9) { const pts = []; for (let k = 0; k <= 3; k++) pts.push(at(s + k)); dashPos.push(...ribbon(pts, 0.14, 0.1)); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(dashPos, 3));
    dashMesh.geometry.dispose(); dashMesh.geometry = g;
  }
  buildDashes();
  const ground = new T.Mesh(new T.PlaneGeometry(6000, 6000), new T.MeshStandardMaterial({ color: 0x05080f, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  /* cauces hundidos (Mapocho y canales): una máscara vista desde arriba hace un hoyo en el suelo, plazas y veredas.
     el hoyo es 1,2 m más angosto que el cauce, así el borde del suelo tapa el canto superior de los muros */
  const HOLE = 2048, holeC = document.createElement('canvas'); holeC.width = holeC.height = HOLE;
  { const c = holeC.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, HOLE, HOLE); c.strokeStyle = '#fff'; c.lineCap = c.lineJoin = 'round';
    for (const [w, f] of D.rivers) { c.lineWidth = Math.max(0.5, (w - 2.4) / 2); c.beginPath(); for (let i = 0; i < f.length; i += 2) c[i ? 'lineTo' : 'moveTo']((f[i] + 2048) / 2, (f[i + 1] + 2048) / 2); c.stroke(); } }
  const holeData = holeC.getContext('2d').getImageData(0, 0, HOLE, HOLE).data;
  const holeAt = (x, z) => { const px = ((x + 2048) / 2) | 0, pz = ((z + 2048) / 2) | 0; return px >= 0 && pz >= 0 && px < HOLE && pz < HOLE && holeData[(pz * HOLE + px) * 4] > 60; };
  const holeTex = new T.CanvasTexture(holeC);
  /* máscara de calzadas (para no plantar faroles en medio de otra pista o del bandejón angosto) */
  const roadC = document.createElement('canvas'); roadC.width = roadC.height = HOLE;
  { const c = roadC.getContext('2d'); c.strokeStyle = '#fff'; c.lineCap = c.lineJoin = 'round';
    for (const [w, f] of D.roads) { c.lineWidth = (w + 0.6) / 2; c.beginPath(); for (let i = 0; i < f.length; i += 2) c[i ? 'lineTo' : 'moveTo']((f[i] + 2048) / 2, (f[i + 1] + 2048) / 2); c.stroke(); } }
  const roadData = roadC.getContext('2d').getImageData(0, 0, HOLE, HOLE).data;
  const roadAt = (x, z) => { const px = ((x + 2048) / 2) | 0, pz = ((z + 2048) / 2) | 0; return px >= 0 && pz >= 0 && px < HOLE && pz < HOLE && roadData[(pz * HOLE + px) * 4 + 3] > 60; };
  function holeify(m) {
    m.onBeforeCompile = sh => {
      sh.uniforms.holeMap = { value: holeTex };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vHoleXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D holeMap; varying vec2 vHoleXZ;').replace('void main() {', 'void main() {\n  if (texture2D(holeMap, vec2((vHoleXZ.x + 2048.0) / 4096.0, 1.0 - (vHoleXZ.y + 2048.0) / 4096.0)).r > 0.5) discard;');
    };
    return m;
  }
  holeify(ground.material);

  /* --- líneas de pista según el número de pistas de cada calle (OSM lanes) --- */
  function offsetLine(pts, o) {
    return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let dx = b.x - a.x, dz = b.y - a.y; const l = Math.hypot(dx, dz) || 1; return new T.Vector2(p.x - dz / l * o, p.y + dx / l * o); });
  }
  { const white = [], yellow = [];
    for (const [w, f, ni, ln = 1, ow = 0, main = 0] of D.roads) {
      if (ln < 2 && !main) continue;
      const pts = []; for (let i = 0; i < f.length; i += 2) pts.push(new T.Vector2(f[i], f[i + 1]));
      const laneW = Math.min(3.6, (w - 0.6) / ln), half = laneW * ln / 2;
      for (let k = 1; k < ln; k++) {
        const o = -half + k * laneW, line = offsetLine(pts, o);
        if (!ow && k === ln / 2) { for (const e of [-0.16, 0.16]) yellow.push(...ribbon(offsetLine(line, e), 0.11, 0.1)); continue; }
        let acc = 0; /* segmentada: 3 m pintado, 6 m sin pintar */
        for (let i = 0; i + 1 < line.length; i++) {
          const a = line[i], b = line[i + 1], L = a.distanceTo(b);
          for (let t = 0; t < L; ) { const ph = (acc + t) % 9, run = ph < 3 ? Math.min(3 - ph, L - t) : 0, skip = ph < 3 ? 0 : Math.min(9 - ph, L - t);
            if (run > 0.05) white.push(...ribbon([new T.Vector2().lerpVectors(a, b, t / L), new T.Vector2().lerpVectors(a, b, (t + run) / L)], 0.13, 0.1));
            t += run + skip; if (run <= 0.05 && skip <= 0.05) break; }
          acc += L;
        }
      }
      if (main && ln >= 2) for (const e of [-half + 0.25, half - 0.25]) white.push(...ribbon(offsetLine(pts, e), 0.1, 0.1));
    }
    for (const [arr, col] of [[white, 0xc9d6e4], [yellow, 0xe6c75a]]) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(arr, 3)); scene.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: col, side: T.DoubleSide }))); }
  }
  /* pista por la que va el auto: la de más a la derecha de su sentido (o la del medio en avenidas anchas) */
  function laneOffsetAt(s) {
    const ri = routeRoad[idxAt(s)], r = D.roads[ri];
    if (!r) return 1.4;
    const [w, , , ln = 1, ow = 0] = r, laneW = Math.min(3.6, (w - 0.6) / ln), half = laneW * ln / 2;
    if (ow) { const lane = ln >= 3 ? ln - 2 : ln - 1; return -half + laneW * (lane + 0.5); }
    const dirL = Math.max(1, Math.floor(ln / 2)), j = dirL >= 3 ? dirL - 2 : dirL - 1;
    return ln === 1 ? 0.6 : laneW * (j + 0.5) + (ln % 2 ? laneW / 2 : 0);
  }

  /* --- capas extra de OpenStreetMap --- */
  const V2 = flat => { const a = []; for (let i = 0; i < flat.length; i += 2) a.push(new T.Vector2(flat[i], flat[i + 1])); return a; };
  function flatPolys(list, y) {
    const geos = [];
    for (const flat of list) {
      const sh = new T.Shape(); V2(flat).forEach((p, i) => i ? sh.lineTo(p.x, -p.y) : sh.moveTo(p.x, -p.y));
      try { const g = new T.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); geos.push(g); } catch (e) {}
    }
    let n = 0; for (const g of geos) n += (g.index ? g.index.count : g.attributes.position.count);
    const P = new Float32Array(n * 3); let o = 0;
    for (const g of geos) { const gi = g.index ? g.toNonIndexed() : g; P.set(gi.attributes.position.array, o); o += gi.attributes.position.array.length; }
    const m = new T.BufferGeometry(); m.setAttribute('position', new T.BufferAttribute(P, 3)); m.computeVertexNormals(); return m;
  }
  /* plazas, parques, bosques y canchas */
  const parkCols = [0x061510, 0x081c13, 0x0a2818];
  [0, 1, 2].forEach(k => { const list = D.parks.filter(p => p[0] === k).map(p => p[1]); if (list.length) scene.add(new T.Mesh(flatPolys(list, 0.03), holeify(new T.MeshStandardMaterial({ color: parkCols[k], roughness: 1, emissive: parkCols[k], emissiveIntensity: 0.35 })))); });
  if (D.beach.length) scene.add(new T.Mesh(flatPolys(D.beach, 0.03), new T.MeshStandardMaterial({ color: 0x3a3022, roughness: 1, emissive: 0x1a140c, emissiveIntensity: 0.6 })));
  /* agua: estero y quebradas */
  const waterMat = new T.MeshStandardMaterial({ color: 0x081a36, roughness: 0.12, metalness: 0.3, emissive: 0x0a1c3c, emissiveIntensity: 0.5, side: T.DoubleSide });
  if (D.water.length) scene.add(new T.Mesh(flatPolys(D.water, 0.045), waterMat));
  /* cauces: agua abajo, muros de hormigón y una línea de luz donde el muro toca el agua */
  function wallQuads(pts, o, y0, y1, out) { const L = offsetLine(pts, o); for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1]; out.push(a.x, y0, a.y, b.x, y0, b.y, a.x, y1, a.y, a.x, y1, a.y, b.x, y0, b.y, b.x, y1, b.y); } }
  const meshOf = (pos, mat) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return new T.Mesh(g, mat); };
  { const water = [], walls = [], glow = [];
    for (const [w, flat, dep = 3] of D.rivers) { const pts = V2(flat), yw = -dep + 0.6;
      water.push(...ribbon(pts, w, yw));
      for (const sd of [1, -1]) { wallQuads(pts, sd * w / 2, 0, yw - 0.2, walls); wallQuads(pts, sd * (w / 2 - 0.02), yw, yw + 0.16, glow); } }
    scene.add(meshOf(water, waterMat));
    scene.add(meshOf(walls, new T.MeshStandardMaterial({ color: 0x10141f, roughness: 0.95, emissive: 0x060810, emissiveIntensity: 0.6, side: T.DoubleSide })));
    scene.add(meshOf(glow, new T.MeshBasicMaterial({ color: 0x2f8fd0, side: T.DoubleSide }))); }
  /* puentes (OSM bridge=yes): baranda con una línea de neón y la losa vista desde el costado */
  { const rail = [], slab = [], neonR = [], neonF = [];
    const add = (w, f, neon) => { const pts = V2(f);
      for (const sd of [1, -1]) { wallQuads(pts, sd * w / 2, 0.07, 1.0, rail); wallQuads(pts, sd * w / 2, -1.3, 0.07, slab); wallQuads(pts, sd * w / 2, 1.0, 1.08, neon); }
      slab.push(...ribbon(pts, w, -1.3)); };
    for (const r of D.roads) if (r[7]) add(r[0], r[1], neonR);
    for (const f of D.foot) if (f[2]) add(f[0], f[1], neonF);
    scene.add(meshOf(rail, new T.MeshStandardMaterial({ color: 0x181d28, roughness: 0.8, emissive: 0x0a0d16, emissiveIntensity: 0.8, side: T.DoubleSide })));
    scene.add(meshOf(slab, new T.MeshStandardMaterial({ color: 0x151b2a, roughness: 0.95, side: T.DoubleSide })));
    scene.add(meshOf(neonR, new T.MeshBasicMaterial({ color: 0xb46cff, side: T.DoubleSide })));
    scene.add(meshOf(neonF, new T.MeshBasicMaterial({ color: 0x5ad8ff, side: T.DoubleSide }))); }
  /* veredas y calles peatonales */
  /* veredas: losa 15 cm sobre la calzada con solera clara. las generadas a cada lado de las calles (cortadas en los cruces)
     y las que OSM dibuja aparte (footway=sidewalk) */
  { const top = [], curb = [];
    const add = (w, flat) => { const pts = V2(flat); top.push(...ribbon(pts, w, 0.15)); wallQuads(pts, w / 2, 0.0, 0.15, curb); wallQuads(pts, -w / 2, 0.0, 0.15, curb); };
    for (const [w, flat] of D.walks || []) add(w, flat);
    for (const [w, flat, br, sw] of D.foot) if (sw && !br) add(Math.max(w, 2.4), flat);
    scene.add(meshOf(top, holeify(new T.MeshStandardMaterial({ color: 0x141a26, roughness: 0.85, side: T.DoubleSide }))));
    scene.add(meshOf(curb, holeify(new T.MeshStandardMaterial({ color: 0x2c3446, roughness: 0.7, emissive: 0x0c101a, emissiveIntensity: 0.6, side: T.DoubleSide })))); }
  { const pos = [], posB = []; for (const [w, flat, br, sw] of D.foot) if (!sw || br) (br ? posB : pos).push(...ribbon(V2(flat), w, 0.055));
    scene.add(meshOf(pos, holeify(new T.MeshStandardMaterial({ color: 0x10151f, roughness: 0.9, side: T.DoubleSide }))));
    scene.add(meshOf(posB, new T.MeshStandardMaterial({ color: 0x10151f, roughness: 0.9, side: T.DoubleSide }))); }
  /* árboles reales: sprites pintados (atlas trees.webp) que siempre miran a la cámara, girando solo en Y.
     especie desde OSM: 0 jacarandá, 1 palmera, 2 plátano oriental, 3 conífera, 4 genérico */
  { const nT = D.trees.length / 2, K = D.treeKind || [];
    const UV = [[0.005859375, 0.19375, 0.9921875, 0.947], [0.266015625, 0.333984375, 0.9921875, 0.343], [0.421875, 0.578125, 0.9921875, 0.787], [0.645703125, 0.754296875, 0.9921875, 0.547], [0.81796875, 0.98203125, 0.9921875, 0.827]];
    const HT = [8, 12, 12.5, 11, 7.5];
    const base = new T.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    const g = new T.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('uv', base.getAttribute('uv'));
    const off = new Float32Array(nT * 3), siz = new Float32Array(nT * 2), uvr = new Float32Array(nT * 3), tnt = new Float32Array(nT);
    for (let i = 0; i < nT; i++) {
      const k = K[i] ?? 4, [u0, u1, vt, asp] = UV[k], s = 0.75 + Math.random() * 0.5, h = HT[k] * s, flip = Math.random() < 0.5;
      /* si el tronco cae sobre una calzada (posición de OSM imprecisa o ancho de calle aproximado), se corre a la vereda más cercana; si no hay, no va */
      let tx = D.trees[i * 2], tz = D.trees[i * 2 + 1], ok = !roadAt(tx, tz) && !holeAt(tx, tz);
      for (let r = 1.5; !ok && r <= 4.5; r += 1.5) for (let a = 0; a < 8 && !ok; a++) { const x = tx + Math.cos(a * 0.785) * r, z = tz + Math.sin(a * 0.785) * r; if (!roadAt(x, z) && !holeAt(x, z)) { tx = x; tz = z; ok = true; } }
      off.set([tx, 0, tz], i * 3); siz.set(ok ? [h * asp, h] : [0, 0], i * 2);
      uvr.set(flip ? [u1, u0, vt] : [u0, u1, vt], i * 3); tnt[i] = 0.85 + Math.random() * 0.3;
    }
    g.setAttribute('aOff', new T.InstancedBufferAttribute(off, 3)); g.setAttribute('aSize', new T.InstancedBufferAttribute(siz, 2));
    g.setAttribute('aUV', new T.InstancedBufferAttribute(uvr, 3)); g.setAttribute('aTint', new T.InstancedBufferAttribute(tnt, 1));
    g.instanceCount = nT;
    const tex = new T.TextureLoader().load('assets/trees.webp'); tex.encoding = T.sRGBEncoding; tex.anisotropy = 4;
    const mat = new T.ShaderMaterial({ fog: true, side: T.DoubleSide,
      uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { map: { value: null }, bright: { value: 1.0 } }]),
      vertexShader: `attribute vec3 aOff; attribute vec2 aSize; attribute vec3 aUV; attribute float aTint;
        varying vec2 vUv; varying float vTint;
        #include <fog_pars_vertex>
        void main(){
          vec3 r = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]); r = normalize(r);
          vec3 wp = aOff + r * (position.x * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
          vUv = vec2(mix(aUV.x, aUV.y, uv.x), uv.y * aUV.z); vTint = aTint;
          vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D map; uniform float bright; varying vec2 vUv; varying float vTint;
        #include <fog_pars_fragment>
        void main(){
          vec4 c = texture2D(map, vUv); if (c.a < 0.5) discard;
          gl_FragColor = vec4(c.rgb * bright * vTint, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
          #include <fog_fragment>
        }` });
    mat.uniforms.map.value = tex;
    const trees = new T.Mesh(g, mat); trees.frustumCulled = false; scene.add(trees); }
  /* cruces peatonales según OSM, como se pintan en Chile:
     0 con semáforo: dos líneas paralelas + línea de detención antes del cruce (en la mitad de la calzada por la que llegan los autos)
     1 cebra: franjas + letrero azul de paso cebra a cada lado
     2 marcado sin semáforo: solo las dos líneas (los sin marcar no vienen en el json) */
  { const stripes = [], bars = [], signs = [];
    for (const [x, z, a, w, ct = 1, ow = 0] of D.cross) {
      const ux = Math.cos(a), uz = Math.sin(a), nx = -uz, nz = ux, P = (u, n) => [x + ux * u + nx * n, z + uz * u + nz * n];
      if (ct === 1) {
        for (let k = -w / 2 + 0.6; k < w / 2 - 0.3; k += 1.1) stripes.push([...P(0, k), a]);
        for (const sd of [-1, 1]) signs.push([...P(0, sd * (w / 2 + 0.9)), a]);
      } else {
        for (const u of [-1.6, 1.6]) bars.push([...P(u, 0), a, 0.3, w]);
        if (ct === 0) {
          if (ow) bars.push([...P(-3.8, 0), a, 0.55, w]);
          else { bars.push([...P(-3.8, w / 4), a, 0.55, w / 2]); bars.push([...P(3.8, -w / 4), a, 0.55, w / 2]); }
        }
      }
    }
    const lineMat = new T.MeshBasicMaterial({ color: 0xa9b6c8 });
    const M = new T.Matrix4(), Qz = new T.Quaternion(), Y = new T.Vector3(0, 1, 0), Sz = new T.Vector3(1, 1, 1), Pz = new T.Vector3();
    const g = new T.PlaneGeometry(2.6, 0.55); g.rotateX(-Math.PI / 2);
    const zebra = new T.InstancedMesh(g, lineMat, Math.max(1, stripes.length));
    stripes.forEach(([x, z, a], i) => { Qz.setFromAxisAngle(Y, -a); M.compose(Pz.set(x, 0.09, z), Qz, Sz.set(1, 1, 1)); zebra.setMatrixAt(i, M); }); zebra.count = stripes.length;
    const gb = new T.PlaneGeometry(1, 1); gb.rotateX(-Math.PI / 2);
    const barsM = new T.InstancedMesh(gb, lineMat, Math.max(1, bars.length));
    bars.forEach(([x, z, a, th, len], i) => { Qz.setFromAxisAngle(Y, -a); M.compose(Pz.set(x, 0.09, z), Qz, Sz.set(th, 1, len)); barsM.setMatrixAt(i, M); }); barsM.count = bars.length;
    /* letrero de paso cebra: cuadrado azul, triángulo blanco, peatón sobre franjas */
    const sc = document.createElement('canvas'); sc.width = sc.height = 128; { const c = sc.getContext('2d');
      c.fillStyle = '#1f5fd1'; c.fillRect(0, 0, 128, 128); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(5, 5, 118, 118);
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(64, 14); c.lineTo(116, 110); c.lineTo(12, 110); c.closePath(); c.fill();
      c.fillStyle = '#111'; for (let i = 0; i < 4; i++) c.fillRect(30 + i * 18, 98, 10, 6);
      c.beginPath(); c.arc(66, 46, 7, 0, 6.3); c.fill(); c.lineWidth = 6; c.strokeStyle = '#111'; c.lineCap = 'round';
      c.beginPath(); c.moveTo(64, 56); c.lineTo(60, 76); c.lineTo(50, 92); c.moveTo(60, 76); c.lineTo(72, 92); c.moveTo(63, 60); c.lineTo(52, 70); c.moveTo(63, 60); c.lineTo(76, 68); c.stroke(); }
    const st = new T.CanvasTexture(sc); st.encoding = T.sRGBEncoding;
    const plate = new T.PlaneGeometry(0.7, 0.7); plate.translate(0, 2.35, 0);
    const post = new T.CylinderGeometry(0.035, 0.035, 2.0, 5); post.translate(0, 1.0, 0);
    const plates = new T.InstancedMesh(plate, new T.MeshBasicMaterial({ map: st, side: T.DoubleSide, color: 0xb8c4dc }), Math.max(1, signs.length));
    const posts = new T.InstancedMesh(post, new T.MeshStandardMaterial({ color: 0x6a7488, metalness: 0.5, roughness: 0.5 }), Math.max(1, signs.length));
    signs.forEach(([x, z, a], i) => { Qz.setFromAxisAngle(Y, -a + Math.PI / 2); M.compose(Pz.set(x, 0, z), Qz, Sz.set(1, 1, 1)); plates.setMatrixAt(i, M); posts.setMatrixAt(i, M); });
    plates.count = posts.count = signs.length;
    scene.add(zebra, barsM, plates, posts); }
  /* semáforos: cabezas en 3D con las caras pintadas (atlas signals.webp: frente, espalda, perfil, peatonal y su perfil).
     de frente se ve la luz; de costado, el perfil con las viseras; por detrás, la caja negra.
     cada nodo OSM da una cabeza por sentido de tránsito (una sola si la calle es de un sentido), mirando a los autos que llegan,
     en poste a la derecha y, en calles anchas, también colgando de un pescante sobre la pista. más los peatonales a cada lado */
  const SUV = { front: [0.0, 0.21978, 0.99306], back: [0.22344, 0.44322, 0.99306], side: [0.44689, 0.61172, 0.99306], ped: [0.61538, 0.82784, 0.78993], pside: [0.8315, 0.99634, 0.78993] };
  function headGeo(isPed) {
    const H = isPed ? 0.915 : 1.15, W = isPed ? 0.466 : 0.48, D = 0.362, zb = -0.13, hw = isPed ? 0.2 : 0.17, parts = [];
    const face = (w, h, key, f) => { const g = new T.PlaneGeometry(w, h), [u0, u1, vt] = SUV[key], uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), uv.getY(i) * vt); f(g); parts.push(g); };
    face(W, H, isPed ? 'ped' : 'front', g => g.translate(0, 0, 0.005));
    face(W, H, 'back', g => { g.rotateY(Math.PI); g.translate(0, 0, zb); });
    for (const sx of [-hw, hw]) face(D, H, isPed ? 'pside' : 'side', g => { g.rotateY(-Math.PI / 2); g.translate(sx, 0, zb + D / 2); });
    const box = new T.BoxGeometry(hw * 2, H * 0.97, -zb - 0.01); box.translate(0, 0, zb / 2);
    { const uv = box.getAttribute('uv'), [u0, u1, vt] = SUV.back; for (let i = 0; i < uv.count; i++) uv.setXY(i, (u0 + u1) / 2, vt * 0.5); } parts.push(box);
    /* fusionar a mano (sin BufferGeometryUtils) */
    const pos = [], uvs = []; for (const g of parts) { const gi = g.index ? g.toNonIndexed() : g; pos.push(...gi.getAttribute('position').array); uvs.push(...gi.getAttribute('uv').array); }
    const out = new T.BufferGeometry(); out.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); out.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); return out;
  }
  const sigTex = new T.TextureLoader().load('assets/signals.webp'); sigTex.encoding = T.sRGBEncoding; sigTex.anisotropy = 4;
  const sigMat = new T.MeshBasicMaterial({ map: sigTex, alphaTest: 0.5, side: T.DoubleSide, color: 0x8c8c9c });
  const vHeads = [], pHeads = [], posts = [], arms = [];
  const sigG = [], sigAx = [], sigXZ = [], sigC = (si, t) => (t + sigG[si].off + sigAx[si]) % 30;
  { const kept = [];
    for (const sg of D.signals) { const [x, z, a] = sg; if (kept.some(k => Math.hypot(k[0] - x, k[1] - z) < 14 && Math.abs(Math.sin(k[2] - a)) < 0.5)) continue; kept.push(sg); }
    /* cruces: semáforos a menos de 45 m forman un grupo; los de la calle perpendicular van medio ciclo desfasados */
    const groups = [];
    kept.forEach(([x, z, a], i) => { let g = groups.find(G => Math.hypot(G.x - x, G.z - z) < 45); if (!g) { g = { x, z, a, off: Math.random() * 30 }; groups.push(g); }
      sigG.push(g); sigAx.push(Math.abs(Math.cos(a - g.a)) > 0.7 ? 0 : 15); sigXZ.push([x, z, a]); });
    kept.forEach(([cx, cz, a, w, ow], si) => {
      const ux = Math.cos(a), uz = Math.sin(a), nx = -uz, nz = ux;
      for (const sd of (ow ? [1] : [1, -1])) {
        const px = cx + sd * nx * (w / 2 + 1.0), pz = cz + sd * nz * (w / 2 + 1.0), face = Math.atan2(-sd * ux, -sd * uz);
        posts.push([px, pz, 4.05]); vHeads.push([px + Math.sin(face) * 0.24, 3.0 + 0.575, pz + Math.cos(face) * 0.24, face, si]); /* la cabeza va montada delante del poste */
        if (w >= 10) { const L = Math.min(w * 0.55, 7), ex = px - sd * nx * L, ez = pz - sd * nz * L;
          posts.push([px + sd * ux * 0.6, pz + sd * uz * 0.6, 6.4]); arms.push([(px + ex) / 2 + sd * ux * 0.6, (pz + ez) / 2 + sd * uz * 0.6, a, L]);
          vHeads.push([ex + sd * ux * 0.6, 6.25 - 0.575, ez + sd * uz * 0.6, face, si]); }
      }
      /* peatonal: en el mismo poste del semáforo de autos, más abajo y mirando a la vereda de enfrente (si no hay poste en ese lado, uno propio) */
      for (const sd of [1, -1]) { const px = cx + sd * nx * (w / 2 + 1.0), pz = cz + sd * nz * (w / 2 + 1.0);
        const pf = Math.atan2(-sd * nx, -sd * nz); if (ow && sd < 0) posts.push([px, pz, 2.95]); pHeads.push([px + Math.sin(pf) * 0.24, 1.9 + 0.46, pz + Math.cos(pf) * 0.24, pf, si]); }
    });
  }
  const M5 = new T.Matrix4(), Q5 = new T.Quaternion(), P5 = new T.Vector3(), S5 = new T.Vector3(1, 1, 1), Y5 = new T.Vector3(0, 1, 0);
  const instOf = (geo, mat, list, place) => { const m = new T.InstancedMesh(geo, mat, Math.max(1, list.length)); list.forEach((e, i) => { place(e); m.setMatrixAt(i, M5); }); m.count = list.length; scene.add(m); return m; };
  instOf(headGeo(false), sigMat, vHeads, ([x, y, z, f]) => M5.compose(P5.set(x, y, z), Q5.setFromAxisAngle(Y5, f), S5.set(1, 1, 1)));
  instOf(headGeo(true), sigMat, pHeads, ([x, y, z, f]) => M5.compose(P5.set(x, y, z), Q5.setFromAxisAngle(Y5, f), S5.set(1, 1, 1)));
  const steel = new T.MeshStandardMaterial({ color: 0x2a3040, metalness: 0.5, roughness: 0.5, emissive: 0x0c0f18, emissiveIntensity: 1 });
  instOf(new T.CylinderGeometry(0.07, 0.09, 1, 6).translate(0, 0.5, 0), steel, posts, ([x, z, h]) => M5.compose(P5.set(x, 0, z), Q5.identity(), S5.set(1, h, 1)));
  instOf(new T.BoxGeometry(1, 0.12, 0.12), steel, arms, ([x, z, a, L]) => M5.compose(P5.set(x, 6.3, z), Q5.setFromAxisAngle(Y5, -a + Math.PI / 2), S5.set(L, 1, 1)));
  /* luces: discos aditivos sobre cada lente (rojo arriba, amarillo, verde abajo) y monitos en el peatonal */
  const glowC = document.createElement('canvas'); glowC.width = glowC.height = 64; { const c = glowC.getContext('2d'), gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.42, '#fff'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); }
  const addMat = map => new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.FrontSide });
  const lensY = [0.5 - 0.194, 0.5 - 0.484, 0.5 - 0.767].map(f => f * 1.15);
  const lensList = []; vHeads.forEach((h, i) => lensY.forEach((ly, k) => lensList.push([h, ly, k])));
  const lenses = instOf(new T.PlaneGeometry(0.44, 0.44), addMat(new T.CanvasTexture(glowC)), lensList, ([[x, y, z, f], ly]) => { Q5.setFromAxisAngle(Y5, f); P5.set(0, ly, 0.03).applyQuaternion(Q5).add(new T.Vector3(x, y, z)); M5.compose(P5, Q5, S5.set(1, 1, 1)); });
  const figC = walk => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineWidth = 7;
    x.beginPath(); x.arc(32, 12, 6, 0, 6.3); x.fill(); x.beginPath();
    if (walk) { x.moveTo(31, 22); x.lineTo(29, 40); x.lineTo(20, 56); x.moveTo(29, 40); x.lineTo(40, 56); x.moveTo(31, 26); x.lineTo(20, 36); x.moveTo(31, 26); x.lineTo(42, 34); }
    else { x.moveTo(32, 22); x.lineTo(32, 42); x.moveTo(27, 42); x.lineTo(27, 58); x.moveTo(37, 42); x.lineTo(37, 58); x.moveTo(25, 24); x.lineTo(25, 40); x.moveTo(39, 24); x.lineTo(39, 40); }
    x.stroke(); return new T.CanvasTexture(c); };
  const pPlace = dy => ([x, y, z, f]) => { Q5.setFromAxisAngle(Y5, f); P5.set(0, dy, 0.03).applyQuaternion(Q5).add(new T.Vector3(x, y, z)); M5.compose(P5, Q5, S5.set(1, 1, 1)); };
  const pStand = instOf(new T.PlaneGeometry(0.26, 0.26), addMat(figC(false)), pHeads, pPlace((0.5 - 0.266) * 0.915));
  const pWalk = instOf(new T.PlaneGeometry(0.26, 0.26), addMat(figC(true)), pHeads, pPlace((0.5 - 0.747) * 0.915));
  const SIGC = [new T.Color(0xff2a3d), new T.Color(0xffb02a), new T.Color(0x39ff6a)], OFF = new T.Color(0x000000), DIM = [new T.Color(0x220406), new T.Color(0x1e1404), new T.Color(0x04200a)];
  const PR = new T.Color(0xff3a3a), PG = new T.Color(0x3aff8a);
  /* el auto nunca pasa en rojo: los semáforos de la ruta que vienen adelante se adelantan a verde.
     a ~85 m: si está en rojo o amarillo, salta a 3 s antes del verde (la calle que cruza alcanza a dar su amarillo);
     a menos de 60 m: si el verde está por terminar, se estira */
  function sigAhead(t) {
    if (typeof at !== 'function' || !LEN) return;
    for (let d = 8; d <= 90; d += 6) {
      const q = at(s + d), hq = heading(s + d);
      for (let si = 0; si < sigXZ.length; si++) {
        const [x, z, a] = sigXZ[si]; if (Math.abs(x - q.x) > 10 || Math.abs(z - q.y) > 10 || Math.hypot(x - q.x, z - q.y) > 10 || Math.abs(Math.cos(a - hq)) < 0.7) continue;
        const c = sigC(si, t), set = target => { sigG[si].off = ((target - t - sigAx[si]) % 30 + 60) % 30; };
        if (c >= 12 && c < 27) set(27); else if (d < 60 && c >= 9 && c < 12) set(5);
      }
    }
  }
  /* ciclo de 30 s: verde 12, amarillo 3, rojo 15 (la calle que cruza, al revés) */
  function updateSignals(t) {
    if (t > 0) sigAhead(t);
    lensList.forEach(([h, , k], i) => { const c = sigC(h[4], t), on = c < 12 ? 2 : c < 15 ? 1 : 0; lenses.setColorAt(i, k === on ? SIGC[k] : DIM[k]); });
    pHeads.forEach((h, i) => { const c = sigC(h[4], t), walk = c >= 15.5 && (c < 26 || ((c * 2) | 0) % 2 === 0) && c < 29.5; pStand.setColorAt(i, walk ? OFF : PR); pWalk.setColorAt(i, walk ? PG : OFF); });
    for (const m of [lenses, pStand, pWalk]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  updateSignals(0);
  /* faroles reales mapeados */
  { const nR = D.lamps.length / 2; if (nR) {
    const rp = new T.InstancedMesh(new T.CylinderGeometry(0.07, 0.1, 7, 6).translate(0, 3.5, 0), new T.MeshStandardMaterial({ color: 0x0f1a2c, metalness: 0.5, roughness: 0.6 }), nR);
    const rh = new T.InstancedMesh(new T.SphereGeometry(0.32, 10, 8), new T.MeshBasicMaterial({ color: 0xffb055 }), nR);
    const M = new T.Matrix4(); for (let i = 0; i < nR; i++) { const x = D.lamps[i * 2], z = D.lamps[i * 2 + 1]; M.makeTranslation(x, 0, z); rp.setMatrixAt(i, M); M.makeTranslation(x, 7.1, z); rh.setMatrixAt(i, M); }
    scene.add(rp, rh); } }

  /* edificios extruidos desde OSM, con estilo según su tipo */
  function facadeTex(kind) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d');
    const R = Math.random, warm = a => { const q = R(); return q < 0.55 ? `rgba(255,${165 + (R() * 30 | 0)},${80 + (R() * 30 | 0)},${a})` : `rgba(255,${215 + (R() * 20 | 0)},${165 + (R() * 30 | 0)},${a})`; }, cool = a => `rgba(${200 + (R() * 30 | 0)},${225 + (R() * 20 | 0)},255,${a})`;
    const vivid = a => `rgba(${['190,110,255', '80,255,170', '255,80,200', '120,140,255'][R() * 4 | 0]},${a})`;
    if (kind === 0) { /* casas: muro cálido, pocas ventanas grandes y cálidas */
      g.fillStyle = '#0c0a10'; g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) if (R() < 0.14) { g.fillStyle = warm(0.7 + R() * 0.3); g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9); }
    } else if (kind === 1) { /* departamentos: ventanas medianas y franjas de balcón */
      g.fillStyle = '#070a12'; g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 32; y++) { g.fillStyle = '#0d111c'; g.fillRect(0, y * 16 + 13, 256, 3);
        for (let x = 0; x < 16; x++) if (R() < 0.24) { const q = R(); g.fillStyle = q < 0.05 ? vivid(0.8) : q < 0.82 ? warm(0.55 + R() * 0.45) : cool(0.5 + R() * 0.4); g.fillRect(x * 16 + 2, y * 16 + 3, 12, 9); } }
    } else if (kind === 2) { /* oficinas: muro cortina de vidrio, pisos encendidos en bloques */
      g.fillStyle = '#050b16'; g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 32; y++) { const floorOn = R() < 0.28, fw = R() < 0.35;
        for (let x = 0; x < 32; x++) { const on = floorOn ? R() < 0.75 : R() < 0.04; g.fillStyle = on ? (fw ? warm(0.6 + R() * 0.4) : cool(0.55 + R() * 0.4)) : '#08142a'; g.fillRect(x * 8 + 1, y * 16 + 2, 6, 12); } }
      g.fillStyle = 'rgba(120,180,255,0.08)'; for (let x = 0; x < 256; x += 8) g.fillRect(x, 0, 1, 512);
    } else if (kind === 3) { /* universidades, iglesias, edificios públicos: fachada iluminada desde abajo */
      const gr = g.createLinearGradient(0, 512, 0, 0); gr.addColorStop(0, '#24191a'); gr.addColorStop(1, '#0b090e'); g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) if (R() < 0.18) { g.fillStyle = warm(0.6 + R() * 0.4); g.fillRect(x * 16 + 5, y * 16 + 2, 6, 12); }
    }
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(kind === 2 ? 1 / 51 : 1 / 51, kind === 0 ? 1 / 100 : 1 / 109);
    return t;
  }
  const KIND = [
    { tex: facadeTex(0), color: 0x120d12, ei: 2.2, rough: 0.9 },
    { tex: facadeTex(1), color: 0x090d16, ei: 2.4, rough: 0.85 },
    { tex: facadeTex(2), color: 0x071224, ei: 2.0, rough: 0.35 },
    { tex: facadeTex(3), color: 0x161014, ei: 2.0, rough: 0.9 }
  ];
  const mats = KIND.map(k => new T.MeshStandardMaterial({ color: k.color, map: k.tex, emissive: 0xffffff, emissiveMap: k.tex, emissiveIntensity: k.ei, roughness: k.rough, metalness: k.rough < 0.5 ? 0.4 : 0 }));
  const buckets = [[], [], [], []], crowns = [], beacons = [];
  D.blds.forEach(([h, flat, kind = 1]) => {
    const sh = new T.Shape();
    let cx = 0, cz = 0; const n = flat.length / 2;
    for (let i = 0; i < flat.length; i += 2) { const x = flat[i], y = -flat[i + 1]; cx += flat[i] / n; cz += flat[i + 1] / n; if (i === 0) sh.moveTo(x, y); else sh.lineTo(x, y); }
    let g;
    try { g = new T.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }); } catch (e) { return; }
    g.rotateX(-Math.PI / 2);
    buckets[Math.min(3, kind)].push(g);
    if (kind === 2 && h > 35) {  /* corona de luz en las torres de oficinas */
      try { const cg = new T.ExtrudeGeometry(sh, { depth: 0.7, bevelEnabled: false }); cg.rotateX(-Math.PI / 2); cg.translate(-cx, 0, -cz); cg.scale(1.02, 1, 1.02); cg.translate(cx, h - 1.6, cz); crowns.push(cg); } catch (e) {}
    }
    if (h > 55) beacons.push([cx, h + 0.8, cz]);
  });
  function merge(list) {
    let n = 0; for (const g of list) n += g.attributes.position.count;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
    for (const g of list) { const c = g.attributes.position.count; P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); U.set(g.attributes.uv.array, o * 2); o += c; g.dispose(); }
    const m = new T.BufferGeometry(); m.setAttribute('position', new T.BufferAttribute(P, 3)); m.setAttribute('normal', new T.BufferAttribute(N, 3)); m.setAttribute('uv', new T.BufferAttribute(U, 2)); return m;
  }
  buckets.forEach((list, k) => { if (list.length) scene.add(new T.Mesh(merge(list), mats[k])); });
  if (crowns.length) scene.add(new T.Mesh(merge(crowns), new T.MeshBasicMaterial({ color: 0x6fd8ff })));
  if (beacons.length) { const bm = new T.InstancedMesh(new T.SphereGeometry(0.7, 8, 6), new T.MeshBasicMaterial({ color: 0xff2a3d }), beacons.length); const Mb = new T.Matrix4(); beacons.forEach(([x, y, z], i) => { Mb.makeTranslation(x, y, z); bm.setMatrixAt(i, Mb); }); scene.add(bm); }

  /* Colosseo: anillo con arcos iluminados */
  if (D.colosseo) {
    const [cx, cz] = D.colosseo;
    const outer = new T.Shape(); outer.absellipse(0, 0, 94, 78, 0, Math.PI * 2, false, 0);
    const hole = new T.Path(); hole.absellipse(0, 0, 70, 54, 0, Math.PI * 2, true, 0); outer.holes.push(hole);
    const g = new T.ExtrudeGeometry(outer, { depth: 48, bevelEnabled: false, curveSegments: 96 }); g.rotateX(-Math.PI / 2);
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x2 = c.getContext('2d');
    x2.fillStyle = '#2a2433'; x2.fillRect(0, 0, 512, 256);
    for (let f = 0; f < 4; f++) for (let a = 0; a < 16; a++) {
      const X = a * 32 + 6, Y = f * 64 + 14, w = 20, h = f === 3 ? 12 : 40;
      x2.fillStyle = f === 3 ? '#3a3142' : '#ffc77a'; x2.globalAlpha = f === 3 ? 1 : 0.55 + Math.random() * 0.35;
      x2.beginPath(); if (f < 3) { x2.moveTo(X, Y + h); x2.lineTo(X, Y + 10); x2.arc(X + w / 2, Y + 10, w / 2, Math.PI, 0); x2.lineTo(X + w, Y + h); } else x2.rect(X, Y, w, h); x2.fill();
    }
    x2.globalAlpha = 1;
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / 60, 1 / 48);
    const col = new T.Mesh(g, new T.MeshStandardMaterial({ color: 0x8a7a6a, map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.6, roughness: 0.9 }));
    col.position.set(cx, 0, cz); col.rotation.y = -0.35; scene.add(col);
    const wash = new T.PointLight(0xffb066, 2.2, 260); wash.position.set(cx, 30, cz); scene.add(wash);
  }

  /* faroles a lo largo de la ruta: sprites pintados (atlas lamps.webp), girando solo en Y y espejados según el lado,
     para que el brazo siempre apunte hacia la calle. tipos: 0 LED un brazo, 1 LED doble brazo, 2 farol patrimonial, 3 poste bajo */
  const nL = 500;
  const LT = [
    { uv: [0.05322265625, 0.19677734375, 0.9973958333333334], asp: 0.384, pole: 0.047, h: 9.5, lights: [[0.837, 0.97]] },
    { uv: [0.2509765625, 0.4990234375, 0.9908854166666666], asp: 0.668, pole: 0.392, h: 10, lights: [[0.907, 0.969], [0.085, 0.739]] },
    { uv: [0.56640625, 0.68310546875, 0.9973958333333334], asp: 0.312, pole: 0.216, h: 4.8, lights: [[0.822, 0.887]] },
    { uv: [0.82080078125, 0.9287109375, 0.9973958333333334], asp: 0.289, pole: 0.139, h: 4.3, lights: [[0.742, 0.89]] }];
  const lampG = new T.InstancedBufferGeometry(); { const base = new T.PlaneGeometry(1, 1); base.translate(0, 0.5, 0); lampG.index = base.index; lampG.setAttribute('position', base.getAttribute('position')); lampG.setAttribute('uv', base.getAttribute('uv')); }
  const lOff = new T.InstancedBufferAttribute(new Float32Array(nL * 3), 3), lSiz = new T.InstancedBufferAttribute(new Float32Array(nL * 3), 3), lUV = new T.InstancedBufferAttribute(new Float32Array(nL * 3), 3);
  lampG.setAttribute('aOff', lOff); lampG.setAttribute('aSize', lSiz); lampG.setAttribute('aUV', lUV); lampG.instanceCount = 0;
  const lampTex = new T.TextureLoader().load('assets/lamps.webp'); lampTex.encoding = T.sRGBEncoding; lampTex.anisotropy = 4;
  const lampMat = new T.ShaderMaterial({ fog: true, side: T.DoubleSide,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { map: { value: null } }]),
    vertexShader: `attribute vec3 aOff; attribute vec3 aSize; attribute vec3 aUV; varying vec2 vUv;
      #include <fog_pars_vertex>
      void main(){
        vec3 r = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        vec3 wp = aOff + r * ((position.x + 0.5 - aSize.z) * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
        vUv = vec2(mix(aUV.x, aUV.y, position.x + 0.5), uv.y * aUV.z);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv;
      #include <fog_pars_fragment>
      void main(){
        vec4 c = texture2D(map, vUv); if (c.a < 0.5) discard;
        /* lo que está pintado como ampolleta encendida brilla de verdad (lo toma el bloom); el poste queda tenue */
        float lum = dot(c.rgb, vec3(0.3, 0.6, 0.1)), hot = smoothstep(0.55, 0.75, lum) * step(0.5, c.r);
        gl_FragColor = vec4(mix(c.rgb * 0.85, c.rgb * vec3(1.0, 0.72, 0.42) * 4.5, hot), 1.0);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
        #include <fog_fragment>
      }` });
  lampMat.uniforms.map.value = lampTex;
  const lampMesh = new T.Mesh(lampG, lampMat); lampMesh.frustumCulled = false;
  const poolG = new T.PlaneGeometry(1, 1); poolG.rotateX(-Math.PI / 2);
  const pools = new T.InstancedMesh(poolG, new T.MeshBasicMaterial({ map: glowTex('rgba(255,160,70,0.42)', 'rgba(255,150,60,0)'), transparent: true, depthWrite: false, blending: T.AdditiveBlending }), nL * 2);
  const M4 = new T.Matrix4(), S4 = new T.Vector3(), P4 = new T.Vector3(), Q4 = new T.Quaternion();
  /* tipo según la calle: avenidas anchas de doble sentido con doble brazo, calles angostas con faroles patrimoniales y postes bajos */
  function lampType(ri, i) {
    const r = D.roads[ri], ln = r ? r[3] : 2, ow = r ? r[4] : 0, h = ((i * 2654435761) >>> 0) % 100;
    if (ln >= 4 && !ow) return h < 45 ? 1 : 0;
    if (ln <= 2) return h < 30 ? 2 : h < 45 ? 3 : 0;
    return h < 15 ? 3 : 0;
  }
  function placeLamps() {
    const n = Math.min(nL, Math.floor(LEN / 26)); let np = 0;
    for (let i = 0; i < n; i++) {
      const s = i * 26 + 10, p = at(s), hd = heading(s), side = i % 2 ? 1 : -1, rx = -Math.sin(hd), rz = Math.cos(hd);
      const ri = routeRoad[idxAt(s)], L = LT[lampType(ri, i)], w = L.h * L.asp, flip = side > 0;
      /* a la orilla de la calle real (mitad del ancho + vereda); si cae sobre otra calzada o el cauce, se corre hacia afuera o no va */
      let d = ((D.roads[ri] && D.roads[ri][0]) || 12) / 2 + (L.h < 6 ? 2 : 1.3), bx = 1e5, bz = 1e5;
      for (let k = 0; k < 3; k++, d += 3) { const x = p.x + rx * d * side, z = p.y + rz * d * side; if (!roadAt(x, z) && !holeAt(x, z)) { bx = x; bz = z; break; } }
      lOff.setXYZ(i, bx, 0, bz); lSiz.setXYZ(i, w, L.h, flip ? 1 - L.pole : L.pole);
      lUV.setXYZ(i, flip ? L.uv[1] : L.uv[0], flip ? L.uv[0] : L.uv[1], L.uv[2]);
      /* charco de luz bajo cada ampolleta: el brazo apunta hacia la calle */
      for (const [fx, fy] of L.lights) { if (np >= nL * 2) break; const reach = (fx - L.pole) * w, sz = Math.max(5, fy * L.h * 1.05);
        M4.compose(P4.set(bx - rx * side * reach, 0.17, bz - rz * side * reach), Q4.identity(), S4.set(sz, 1, sz)); pools.setMatrixAt(np++, M4); }
    }
    for (const a of [lOff, lSiz, lUV]) a.needsUpdate = true;
    lampG.instanceCount = n; pools.count = np; pools.instanceMatrix.needsUpdate = true;
  }
  placeLamps();
  scene.add(lampMesh, pools);

  /* letreros de neón donde hay locales reales: comida, cafés, bares, farmacias, bancos y tiendas */
  const NEON = [0xff3dc8, 0xffb347, 0xb05cff, 0x39ff9e, 0x3df0ff, 0x8aff5d];
  const nN = D.pois.length;
  const signs = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: 0xffffff }), nN);
  const glows = new T.InstancedMesh(poolG, new T.MeshBasicMaterial({ map: glowTex('rgba(255,255,255,0.32)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: T.AdditiveBlending }), nN);
  const C = new T.Color(), Q = new T.Quaternion(), S = new T.Vector3(), Pv = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  D.pois.forEach(([x, z, a, c], i) => {
    const vertical = Math.random() < 0.45;
    S.set(vertical ? 0.45 : 2.5 + Math.random() * 3, vertical ? 2 + Math.random() * 3 : 0.55, 0.2);
    Q.setFromAxisAngle(up, -a); M4.compose(Pv.set(x, 3.6 + Math.random() * 2.5, z), Q, S); signs.setMatrixAt(i, M4);
    C.setHex(NEON[c]).multiplyScalar(0.6); signs.setColorAt(i, C);
    M4.makeTranslation(x, 0.11, z); glows.setMatrixAt(i, M4); glows.setColorAt(i, C);
  });
  scene.add(signs, glows);

  /* pantalla de navegación: mapa real que sigue al auto */
  const navc = document.getElementById('navc'), nctx = navc ? navc.getContext('2d') : null;
  const pathOf = (flat, close) => { const p = new Path2D(); for (let i = 0; i < flat.length; i += 2) i ? p.lineTo(flat[i], flat[i + 1]) : p.moveTo(flat[i], flat[i + 1]); if (close) p.closePath(); return p; };
  const navParks = new Path2D(); D.parks.forEach(([k, f]) => navParks.addPath(pathOf(f, true)));
  const navWater = new Path2D(); D.water.forEach(f => navWater.addPath(pathOf(f, true)));
  const navRivers = D.rivers.map(([w, f]) => [w, pathOf(f)]);
  const navRoads = D.roads.map(([w, f]) => [w, pathOf(f)]).sort((a, b) => a[0] - b[0]);
  let navRoute = pathOf(D.route);
  function drawNav(px, pz, hd, name) {
    if (!nctx) return;
    const W = navc.width, H = navc.height, k = 0.85;
    nctx.setTransform(1, 0, 0, 1, 0, 0);
    const bg = nctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a3550'); bg.addColorStop(1, '#06223a');
    nctx.fillStyle = bg; nctx.fillRect(0, 0, W, H);
    nctx.setTransform(1, 0, 0, 1, W / 2, H * 0.68); nctx.rotate(-(hd + Math.PI / 2)); nctx.scale(k, k); nctx.translate(-px, -pz);
    nctx.fillStyle = '#0f5a48'; nctx.fill(navParks, 'nonzero');
    nctx.fillStyle = '#0d5aa8'; nctx.fill(navWater);
    nctx.lineCap = 'round'; nctx.lineJoin = 'round';
    nctx.strokeStyle = '#0d5aa8'; for (const [w, p] of navRivers) { nctx.lineWidth = w; nctx.stroke(p); }
    for (const [w, p] of navRoads) { nctx.strokeStyle = w >= 10 ? '#5fb4d8' : '#2f7fa8'; nctx.lineWidth = Math.max(4, w); nctx.stroke(p); }
    nctx.strokeStyle = '#ffd23a'; nctx.lineWidth = 6; nctx.globalAlpha = 0.85; nctx.stroke(navRoute); nctx.globalAlpha = 1;
    nctx.setTransform(1, 0, 0, 1, 0, 0);
    nctx.fillStyle = '#ffffff'; nctx.beginPath(); nctx.moveTo(W / 2, H * 0.68 - 9); nctx.lineTo(W / 2 + 7, H * 0.68 + 7); nctx.lineTo(W / 2, H * 0.68 + 3); nctx.lineTo(W / 2 - 7, H * 0.68 + 7); nctx.closePath(); nctx.fill();
    nctx.fillStyle = 'rgba(4,20,34,0.75)'; nctx.fillRect(0, 0, W, 26);
    nctx.fillStyle = '#d8f6ff'; nctx.font = '600 16px "Space Grotesk", sans-serif'; nctx.textBaseline = 'middle'; nctx.fillText(name || '', 10, 14);
    /* lo que suena se muestra bajo el mapa, en la pantalla táctil */
    /* señal de velocidad máxima del tramo actual */
    { const cx = W - 28, cy = H - 52; nctx.beginPath(); nctx.arc(cx, cy, 19, 0, 6.2832); nctx.fillStyle = '#f4f6fa'; nctx.fill();
      nctx.lineWidth = 5; nctx.strokeStyle = '#e8304a'; nctx.stroke();
      nctx.fillStyle = '#10131c'; nctx.font = '700 17px "Space Grotesk", sans-serif'; nctx.textAlign = 'center'; nctx.fillText(String(curLim), cx, cy + 1); nctx.textAlign = 'left'; }
    nctx.fillStyle = 'rgba(160,230,255,0.08)'; nctx.fillRect(0, 0, W, H);
  }
  let navT = 0;

  /* ruta al azar: grafo de calles principales armado en el navegador */
  const RG = new Map(), RC = new Map(), EN = new Map();
  const rkey = (x, z) => Math.round(x) + ',' + Math.round(z);
  const ER = new Map();
  D.roads.forEach(([w, f, ni, ln, ow, main], ri) => {
    if (main === undefined ? w < 10 : !main) return;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const a = rkey(f[i], f[i + 1]), b = rkey(f[i + 2], f[i + 3]), d = Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
      RC.set(a, [f[i], f[i + 1]]); RC.set(b, [f[i + 2], f[i + 3]]);
      if (!RG.has(a)) RG.set(a, []); if (!RG.has(b)) RG.set(b, []);
      RG.get(a).push([b, d]); if (!ow) RG.get(b).push([a, d]); /* sentido único: solo en el sentido de la vía */ EN.set(a + '|' + b, ni); EN.set(b + '|' + a, ni); ER.set(a + '|' + b, ri); ER.set(b + '|' + a, ri);
    }
  });
  /* tramos (u→v) desde los que siempre se puede seguir manejando sin giros prohibidos: componente fuertemente conexa más grande */
  const turnOK = (u, v, w) => { const [ux, uz] = RC.get(u), [vx, vz] = RC.get(v), [wx, wz] = RC.get(w), il = Math.hypot(vx - ux, vz - uz) || 1, ol = Math.hypot(wx - vx, wz - vz) || 1; return ((vx - ux) * (wx - vx) + (vz - uz) * (wz - vz)) / (il * ol) >= -0.42; };
  const MAINST = (() => {
    const S = [], SI = new Map();
    for (const [u, adj] of RG) for (const [v] of adj) { SI.set(u + '>' + v, S.length); S.push([u, v]); }
    const out = S.map(([u, v]) => (RG.get(v) || []).filter(([w]) => w !== u && turnOK(u, v, w)).map(([w]) => SI.get(v + '>' + w)));
    const inn = S.map(() => []); out.forEach((l, i) => l.forEach(j => inn[j].push(i)));
    const seen = new Uint8Array(S.length), order = [];
    for (let s0 = 0; s0 < S.length; s0++) { if (seen[s0]) continue; const st = [[s0, 0]]; seen[s0] = 1;
      while (st.length) { const top = st[st.length - 1], adj = out[top[0]]; if (top[1] < adj.length) { const j = adj[top[1]++]; if (!seen[j]) { seen[j] = 1; st.push([j, 0]); } } else { order.push(top[0]); st.pop(); } } }
    const comp = new Int32Array(S.length).fill(-1); let c = 0, bestC = 0, bestN = 0;
    for (let k = order.length - 1; k >= 0; k--) { const s0 = order[k]; if (comp[s0] >= 0) continue; let cnt = 0; const st = [s0]; comp[s0] = c;
      while (st.length) { const u = st.pop(); cnt++; for (const w of inn[u]) if (comp[w] < 0) { comp[w] = c; st.push(w); } }
      if (cnt > bestN) { bestN = cnt; bestC = c; } c++; }
    return new Set(S.filter((s, i) => comp[i] === bestC).map(([u, v]) => u + '>' + v));
  })();
  const MAIN = new Set([...MAINST].map(s => s.split('>')[1]));
  /* Dijkstra sobre tramos (nodo anterior → nodo), prohibiendo giros más cerrados que ~115°: sin vueltas en U ni "retornos" */
  function dijkstra(src, dir) {
    const sd = new Map(), sp = new Map(), sacc = new Map(), heap = [], best = new Map(), bestState = new Map();
    const sAng = (ax, az, bx, bz) => Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
    const push = e => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const [sx0, sz0] = RC.get(src);
    best.set(src, 0);
    for (const [v2, w] of RG.get(src)) {
      const [x, z] = RC.get(v2), l = Math.hypot(x - sx0, z - sz0) || 1;
      if (MAINST.has(src + '>' + v2) && (!dir || ((x - sx0) * dir[0] + (z - sz0) * dir[1]) / l > -0.3)) { const st = src + '>' + v2; sd.set(st, w); sacc.set(st, dir ? sAng(dir[0], dir[1], x - sx0, z - sz0) : 0); push([w, src, v2]); }
    }
    while (heap.length) {
      const [d, u, v] = pop(), st = u + '>' + v; if (d > sd.get(st)) continue;
      if (!best.has(v) || d < best.get(v)) { best.set(v, d); bestState.set(v, st); }
      const [ux, uz] = RC.get(u), [vx, vz] = RC.get(v), il = Math.hypot(vx - ux, vz - uz) || 1;
      for (const [w2, w] of RG.get(v)) {
        if (w2 === u || !MAINST.has(v + '>' + w2)) continue;
        const [wx, wz] = RC.get(w2), ol = Math.hypot(wx - vx, wz - vz) || 1;
        if (((vx - ux) * (wx - vx) + (vz - uz) * (wz - vz)) / (il * ol) < -0.42) continue;
        /* giro acumulado en tramos cortos: dos vueltas seguidas al mismo lado = vuelta en U por el bandejón */
        const th = sAng(vx - ux, vz - uz, wx - vx, wz - vz), acc = th + (il < 45 ? (sacc.get(st) || 0) * (il < 20 ? 1 : 0.6) : 0);
        if (Math.abs(acc) > 2.0) continue;
        const nst = v + '>' + w2, nd = d + w;
        if (nd < (sd.get(nst) ?? Infinity)) { sd.set(nst, nd); sp.set(nst, st); sacc.set(nst, acc); push([nd, v, w2]); }
      }
    }
    const pathTo = n => { let st = bestState.get(n); if (!st) return [src]; const out = [n]; while (st) { const [a] = st.split('>'); out.push(a); st = sp.get(st); } return out.reverse(); };
    return [best, pathTo];
  }
  const nodes = [...RG.keys()];
  const NG = new Map(); for (const n of RG.keys()) { const [x, z] = RC.get(n), k = Math.floor(x / 10) + ',' + Math.floor(z / 10); if (!NG.has(k)) NG.set(k, []); NG.get(k).push(n); }
  function nodeNear(x, z, r) { let best = null, bd = r; const cx = Math.floor(x / 10), cz = Math.floor(z / 10); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of NG.get((cx + i) + ',' + (cz + j)) || []) { const [nx, nz] = RC.get(n), d = Math.hypot(nx - x, nz - z); if (d < bd) { bd = d; best = n; } } return best; }
  /* árboles cerca de la ruta: la ruta prefiere calles arboladas (jacarandás y palmeras pesan más) */
  const TW = [3, 1.6, 1.2, 1, 1], TGd = new Map();
  for (let i = 0; i < D.trees.length / 2; i++) { const k = Math.floor(D.trees[i * 2] / 20) + ',' + Math.floor(D.trees[i * 2 + 1] / 20); if (!TGd.has(k)) TGd.set(k, []); TGd.get(k).push(i); }
  function treeScore(path) {
    const hit = new Set(); let len = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = RC.get(path[i]), [bx, bz] = RC.get(path[i + 1]), l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / 5)); len += l;
      for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, cx = Math.floor(x / 20), cz = Math.floor(z / 20);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of TGd.get((cx + a) + ',' + (cz + b)) || []) if (!hit.has(t) && Math.hypot(D.trees[t * 2] - x, D.trees[t * 2 + 1] - z) < 18) hit.add(t); }
    }
    let sc = 0; for (const t of hit) sc += TW[(D.treeKind || [])[t] ?? 4]; return sc / Math.max(200, len);
  }
  const ESC = new Map();
  function escapes(p) {
    /* dirección de llegada medida ~15 m atrás, igual que la que verá la próxima búsqueda (la ruta se suaviza) */
    const b = p[p.length - 1], [bx, bz] = RC.get(b); let j = p.length - 2;
    while (j > 0 && Math.hypot(RC.get(p[j])[0] - bx, RC.get(p[j])[1] - bz) < 15) j--;
    const a = p[j], key = a + '>' + b; if (ESC.has(key)) return ESC.get(key);
    const [ax, az] = RC.get(a), l = Math.hypot(bx - ax, bz - az) || 1;
    const [dd] = dijkstra(b, [(bx - ax) / l, (bz - az) / l]); let mx = 0; for (const d of dd.values()) mx = Math.max(mx, d);
    ESC.set(key, mx >= 900); return mx >= 900;
  }
  function randomRoute(fromS) {
    /* cruces que vienen adelante: se usa el primero desde el que se puede seguir lejos sin dar la vuelta */
    let src = null, sNode = 0, dist = null, prev = null, dirx = 1, dirz = 0, bestMax = -1;
    const tryNode = (n, sAt) => {
      const hq = heading(Math.max(0, sAt - 4)), dx = Math.cos(hq), dz = Math.sin(hq);
      const [dd, pp] = dijkstra(n, [dx, dz]); let mx = 0; for (const d of dd.values()) mx = Math.max(mx, d);
      if (dd.size > 1 && mx > bestMax) { bestMax = mx; src = n; sNode = sAt; dist = dd; prev = pp; dirx = dx; dirz = dz; }
      return mx >= 700;
    };
    let tried = 0, lastN = null;
    for (let d = 15; fromS + d <= LEN && tried < 150; d += 3) {
      const q = at(fromS + d), n = nodeNear(q.x, q.y, 7);
      if (n && n !== lastN) { lastN = n; tried++; if (tryNode(n, fromS + d)) break; }
    }
    if (!src) return null;
    let max = 0; for (const d of dist.values()) max = Math.max(max, d);
    /* destinos lejanos y, de preferencia, en cruces (no en calles sin salida) */
    let cands = [...dist.entries()].filter(([n, d]) => MAIN.has(n) && d >= Math.min(1500, max * 0.6) && RG.get(n).length >= 2);
    if (!cands.length) cands = [...dist.entries()].filter(([n, d]) => MAIN.has(n) && d >= max * 0.5);
    if (!cands.length) cands = [...dist.entries()].filter(([, d]) => d >= max * 0.5);
    /* varias rutas candidatas; gana una de las más arboladas (al azar entre las 3 mejores, para no repetir siempre la misma) */
    const opts = [];
    for (let tries = 0; tries < 40 && cands.length && opts.length < 14; tries++) {
      const [dst] = cands[(Math.random() * cands.length) | 0];
      const p = prev(dst);
      const [x0, z0] = RC.get(p[0]), [x1, z1] = RC.get(p[Math.min(3, p.length - 1)]);
      const len = Math.hypot(x1 - x0, z1 - z0) || 1;
      if (p.length > 2 && MAINST.has(p[p.length - 2] + '>' + p[p.length - 1]) && ((x1 - x0) * dirx + (z1 - z0) * dirz) / len > 0.1) opts.push([treeScore(p), p]);
    }
    if (!opts.length) return null;
    opts.sort((a, b) => b[0] - a[0]);
    /* que desde el destino se pueda seguir manejando lejos (si no, la próxima ruta queda atrapada en un rincón) */
    const good = [];
    for (const o of opts) { if (escapes(o[1])) good.push(o); if (good.length >= 3) break; }
    const pool = good.length ? good : opts, path = pool[(Math.random() * pool.length) | 0][1];
    let pts = [], pn = [], pr = [];
    for (let d = 0; fromS + d < sNode; d += 2) { const q = at(fromS + d); pts.push([q.x, q.y]); pn.push(-1); pr.push(routeRoad[idxAt(fromS + d)] ?? -1); }
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = RC.get(path[i]), [bx, bz] = RC.get(path[i + 1]), n = Math.max(1, (Math.hypot(bx - ax, bz - az) / 2) | 0), ni = EN.get(path[i] + '|' + path[i + 1]);
      const rix = ER.get(path[i] + '|' + path[i + 1]); for (let k = 0; k < n; k++) { pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); pn.push(ni); pr.push(rix); }
    }
    pts.push(RC.get(path[path.length - 1])); pn.push(pn[pn.length - 1]); pr.push(pr[pr.length - 1]);
    const firstName = pn.find(x => x >= 0); for (let i = 0; i < pn.length && pn[i] < 0; i++) pn[i] = firstName;
    for (let pass = 0; pass < 3; pass++) pts = pts.map((p, i) => { if (i < 3 || i === pts.length - 1) return p; let sx = 0, sz = 0, c = 0; for (let j = Math.max(0, i - 6); j <= Math.min(pts.length - 1, i + 6); j++) { sx += pts[j][0]; sz += pts[j][1]; c++; } return [sx / c, sz / c]; });
    const names = []; let runStart = 0;
    for (let i = 1; i <= pn.length; i++) if (i === pn.length || pn[i] !== pn[runStart]) { const nm = D.streetNames[pn[runStart]] || ''; if ((i - runStart >= 15 || !names.length) && (!names.length || names[names.length - 1][1] !== nm)) names.push([runStart, nm]); runStart = i; }
    return { flat: pts.flat(), names, rr: pr };
  }
  let chainTried = false, laneOff = 1.4;
  function applyRoute(r) { chainTried = false; loadRoute(r.flat, r.names, r.rr); buildDashes(); placeLamps(); navRoute = pathOf(r.flat); }
  /* partida: el tramo de calle principal con más árboles alrededor (al azar entre los 5 mejores) */
  { const starts = [];
    for (const st of MAINST) { const [u, v] = st.split('>'), [ux, uz] = RC.get(u), [vx, vz] = RC.get(v), l = Math.hypot(vx - ux, vz - uz); if (l < 4) continue;
      let sc = 0; const cx = Math.floor(ux / 20), cz = Math.floor(uz / 20);
      for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (const t of TGd.get((cx + a) + ',' + (cz + b)) || []) if (Math.hypot(D.trees[t * 2] - ux, D.trees[t * 2 + 1] - uz) < 80) sc += TW[(D.treeKind || [])[t] ?? 4];
      starts.push([sc, u, v]); }
    starts.sort((a, b) => b[0] - a[0]);
    /* evita repetir casi el mismo punto: toma uno al azar entre los mejores bien separados */
    const top = []; for (const s0 of starts) { const [x, z] = RC.get(s0[1]); if (top.every(t => Math.hypot(RC.get(t[1])[0] - x, RC.get(t[1])[1] - z) > 150)) top.push(s0); if (top.length >= 5) break; }
    top.sort(() => Math.random() - 0.5); let r0 = null;
    for (const [, u0, v0] of top) {
      let u = u0, v = v0, L = 0; const seq = [u, v];
      /* semilla: seguir derecho unos 120 m por la misma calle */
      for (;;) { const [ax, az] = RC.get(u), [bx, bz] = RC.get(v); L += Math.hypot(bx - ax, bz - az); if (L >= 120) break;
        let nx = null, bd = -2; for (const [w] of RG.get(v) || []) { if (w === u || !MAINST.has(v + '>' + w)) continue; const [wx, wz] = RC.get(w), c = ((bx - ax) * (wx - bx) + (bz - az) * (wz - bz)) / ((Math.hypot(bx - ax, bz - az) || 1) * (Math.hypot(wx - bx, wz - bz) || 1)); if (c > bd) { bd = c; nx = w; } }
        if (!nx || bd < 0.7) break; seq.push(nx); u = v; v = nx; }
      if (L < 40) continue;
      const pts = [], pn = [], pr = [];
      for (let i = 0; i + 1 < seq.length; i++) { const [ax, az] = RC.get(seq[i]), [bx, bz] = RC.get(seq[i + 1]), n = Math.max(1, (Math.hypot(bx - ax, bz - az) / 2) | 0);
        for (let k = 0; k < n; k++) { pts.push(ax + (bx - ax) * k / n, az + (bz - az) * k / n); pn.push(EN.get(seq[i] + '|' + seq[i + 1])); pr.push(ER.get(seq[i] + '|' + seq[i + 1])); } }
      pts.push(...RC.get(seq[seq.length - 1])); pr.push(pr[pr.length - 1]);
      loadRoute(pts, [[0, D.streetNames[pn[0]] || '']], pr);
      r0 = randomRoute(0); if (r0) break;
    }
    if (!r0) { loadRoute(D.route, D.names, D.routeRoad); r0 = randomRoute(0); }
    if (r0) applyRoute(r0); }

  /* post */
  let composer = null, grade = null;
  try {
    composer = new T.EffectComposer(renderer);
    composer.addPass(new T.RenderPass(scene, camera));
    composer.addPass(new T.UnrealBloomPass(new T.Vector2(VW, VH), 0.7, 0.5, 0.7));
    /* gradación tipo película: más contraste, sombras hacia azul petróleo, luces hacia ámbar,
       saturación algo menor en las sombras, negros apenas levantados, viñeta y grano fino.
       mueve el tono, no la intensidad del color, así no satura */
    grade = new T.ShaderPass({
      uniforms: { tDiffuse: { value: null }, time: { value: 0 }, res: { value: new T.Vector2(VW, VH) }, amount: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float time, amount; uniform vec2 res; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec3 src = texture2D(tDiffuse, vUv).rgb, c = clamp(src * 1.45, 0.0, 1.0);
          float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
          /* curva en S suave con medios un poco más abiertos */
          c = pow(c, vec3(0.78)); c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
          L = dot(c, vec3(0.2126, 0.7152, 0.0722));
          /* separación de tonos: sombras frías petróleo, luces cálidas */
          c *= mix(vec3(0.90, 1.02, 1.10), vec3(1.10, 1.00, 0.86), smoothstep(0.04, 0.55, L));
          /* menos saturación en lo oscuro, como en película */
          c = mix(vec3(L), c, 0.8 + 0.3 * smoothstep(0.1, 0.7, L));
          /* negros levantados apenas, con tinte frío */
          c = c * 0.975 + vec3(0.006, 0.011, 0.016);
          /* viñeta */
          vec2 q = (vUv - 0.5) * vec2(res.x / res.y, 1.0); c *= 1.0 - 0.25 * smoothstep(0.5, 1.2, length(q));
          /* grano fino, más visible en sombras */
          float n = hash(floor(vUv * res) + fract(time) * 917.0) - 0.5; c += n * 0.022 * (1.0 - 0.6 * L);
          gl_FragColor = vec4(mix(clamp(src, 0.0, 1.0), clamp(c, 0.0, 1.0), amount), 1.0);
        }` });
    composer.addPass(grade);
  } catch (e) { composer = null; }

  /* control */
  let sigT = 0, s = 0, paused = false, roll = 0, t0 = performance.now(), fading = false;
  /* nueva ruta sin cortes: parte desde donde va el auto y sigue andando */
  function newRoute() { const r = randomRoute(s); if (r) { applyRoute(r); s = 0; } }
  const hud = document.getElementById('hud'), fade = document.getElementById('fade'), street = document.getElementById('street');
  const pauseBtn = document.getElementById('pause');
  const setPause = p => { paused = p; pauseBtn.textContent = p ? 'Seguir' : 'Pausa'; };
  document.getElementById('faster').addEventListener('click', () => { vTarget = Math.min(30, vTarget + 3); });
  document.getElementById('slower').addEventListener('click', () => { vTarget = Math.max(5, vTarget - 3); });
  pauseBtn.addEventListener('click', () => setPause(!paused));
  document.getElementById('hide').addEventListener('click', () => hud.classList.add('hidden'));
  addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') vTarget = Math.min(30, vTarget + 3);
    else if (e.key === 'ArrowDown') vTarget = Math.max(5, vTarget - 3);
    else if (e.key === ' ') { e.preventDefault(); setPause(!paused); }
    else if (e.key === 'h' || e.key === 'H') hud.classList.toggle('hidden');
    else if (e.key === 'r' || e.key === 'R') newRoute();
    else if (e.key === 'm' || e.key === 'M') pressRadio(e);
  });
  setTimeout(() => hud.classList.add('hidden'), 6000);
  document.getElementById('newroute').addEventListener('click', newRoute);
  /* ---------- pantalla táctil: pestañas Mapa / Música, nueva ruta y controles ---------- */
  const scr = document.getElementById('scr'), nowEl = document.getElementById('now'), ytMsg = document.getElementById('ytMsg'), playIcon = document.getElementById('sPlayIcon');
  const ICON_PLAY = 'M2.5 1v10L11 6z', ICON_PAUSE = 'M2 1h3v10H2zM7 1h3v10H7z';
  let yt = null, ytReady = false, ytPlaying = false, ytTitle = '', ytApi = 0;
  const setTab = t => { scr.querySelectorAll('.tabs [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t)); document.getElementById('pMap').classList.toggle('on', t === 'map'); document.getElementById('pMusic').classList.toggle('on', t === 'music'); };
  scr.querySelectorAll('.tabs [data-t]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); setTab(b.dataset.t); }));
  scr.addEventListener('click', e => e.stopPropagation());
  document.getElementById('sRoute').addEventListener('click', () => newRoute());
  const radioStop = () => { if (radioOn) { radioOn = Radio.count; cycleRadio(); } };
  const refreshNow = () => {
    playIcon.setAttribute('d', (yt ? ytPlaying : radioOn) ? ICON_PAUSE : ICON_PLAY);
    nowEl.textContent = yt ? (ytTitle ? '♪ ' + ytTitle : '') : radioLabel;
  };
  document.getElementById('sPlay').addEventListener('click', () => {
    if (yt && ytReady) { if (ytPlaying) yt.pauseVideo(); else { radioStop(); yt.playVideo(); } }
    else cycleRadio();
    refreshNow();
  });
  /* sin playlist, anterior/siguiente cambian la estación de la radio del auto */
  const setStation = k => { radioOn = k; try { Radio.set(k); } catch (e) { radioLabel = 'Audio no disponible'; } };
  document.getElementById('sNext').addEventListener('click', () => { if (yt && ytReady) yt.nextVideo(); else setStation(radioOn ? radioOn % Radio.count + 1 : 1); refreshNow(); });
  document.getElementById('sPrev').addEventListener('click', () => { if (yt && ytReady) yt.previousVideo(); else setStation(radioOn ? (radioOn + Radio.count - 2) % Radio.count + 1 : Radio.count); refreshNow(); });
  /* playlist de YouTube: se pega el link, se guarda en el navegador y se reproduce en la pantalla */
  const listId = u => { u = (u || '').trim(); const m = u.match(/[?&]list=([\w-]+)/); return m ? m[1] : (/^[\w-]{12,}$/.test(u) ? u : ''); };
  function loadYtApi(cb) {
    if (window.YT && YT.Player) return cb();
    window.onYouTubeIframeAPIReady = cb;
    if (!ytApi) { ytApi = 1; const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api'; sc.onerror = () => ytFail(); document.head.appendChild(sc); setTimeout(() => { if (!(window.YT && YT.Player)) ytFail(); }, 7000); }
  }
  function ytFail() { if (ytReady) return; ytMsg.hidden = false; ytMsg.innerHTML = 'No se pudo cargar YouTube aquí.<br>En la vista previa de Claude está bloqueado; funciona al publicarlo (GitHub Pages).'; }
  function loadPlaylist(id) {
    setTab('music'); ytMsg.hidden = false; ytMsg.textContent = 'Cargando tu playlist…';
    loadYtApi(() => {
      if (yt) { yt.loadPlaylist({ list: id, listType: 'playlist' }); return; }
      yt = new YT.Player('yt', { width: '100%', height: '100%', playerVars: { listType: 'playlist', list: id, playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: () => { ytReady = true; ytMsg.hidden = true; refreshNow(); },
          onStateChange: e => { ytPlaying = e.data === 1; if (ytPlaying) radioStop(); try { ytTitle = yt.getVideoData().title || ''; } catch (_) {} refreshNow(); },
          onError: () => { ytMsg.hidden = false; ytMsg.textContent = 'Ese video no se puede reproducir aquí; prueba con ⏭.'; }
        } });
    });
  }
  document.getElementById('plForm').addEventListener('submit', e => {
    e.preventDefault(); const id = listId(document.getElementById('plUrl').value);
    if (!id) { ytMsg.hidden = false; ytMsg.textContent = 'Ese link no tiene una playlist (debe incluir "list=").'; setTab('music'); return; }
    try { localStorage.setItem('ytList', id); } catch (_) {}
    loadPlaylist(id);
  });
  try { const saved = localStorage.getItem('ytList'); if (saved) { document.getElementById('plUrl').value = 'https://www.youtube.com/playlist?list=' + saved; loadPlaylist(saved); setTab('map'); } } catch (_) {}
  setInterval(refreshNow, 1000);
  const pressRadio = e => { if (e) e.stopPropagation(); if (yt && ytPlaying) yt.pauseVideo(); cycleRadio(); refreshNow(); };
  document.getElementById('radio').addEventListener('click', e => pressRadio(e));
  renderer.domElement.addEventListener('click', () => hud.classList.toggle('hidden'));
  function applySize() {
    [VW, VH] = view();
    renderer.setSize(VW, VH);
    /* la cámara 3D usa el mismo encuadre que la cabina (1376x768, recortada desde abajo como el SVG "slice"):
       si la ventana es más ancha o más alta, ambas se recortan igual y la calle sigue viéndose por el parabrisas */
    const sc = Math.max(VW / 1376, VH / 768), FW = 1376 * sc, FH = 768 * sc;
    camera.aspect = FW / FH; camera.setViewOffset(FW, FH, (FW - VW) / 2, FH - VH, VW, VH); camera.updateProjectionMatrix();
    if (composer) composer.setSize(VW, VH);
    if (grade) grade.uniforms.res.value.set(VW, VH);
    const r = renderer.domElement.getBoundingClientRect();
    spr.style.left = r.left + 'px'; spr.style.top = r.top + 'px'; spr.style.width = VW + 'px'; spr.style.height = VH + 'px';
    /* la pantalla táctil (HTML) se calza sobre la pantalla pintada de la cabina */
    requestAnimationFrame(() => { const q = spr.querySelector('#scrRect').getBoundingClientRect(), sc = document.getElementById('scr');
      sc.style.left = q.left + 'px'; sc.style.top = q.top + 'px'; sc.style.transform = 'scale(' + (q.width / 251) + ')'; });
    drawSprite(Math.round(v * 3.6));
  }
  addEventListener('resize', applySize); applySize();
  let lastName = '', lastKmh = -1;
  let steer = 0; const steerEl = spr.querySelector('#steer');
  const look = new T.Vector3();
  function tick(now) {
    const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    if (!paused) { rvTick(dt); smTick(dt); }
    if (!paused) {
      /* frena antes de las curvas y acelera en las rectas */
      let bend = 0; for (let d = 6; d <= 46; d += 8) { let a = heading(s + d) - heading(s + d - 8); a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); bend = Math.max(bend, a * (1 - d / 70)); }
      /* velocidad máxima de OSM (km/h) del tramo actual; frena antes de entrar a una zona más lenta.
         las flechas / botones ajustan cuánto respeta el límite (13 = justo el límite) */
      const limAt = x => { const r = D.roads[routeRoad[idxAt(Math.min(LEN - 1, x))]]; return (r && r[6]) || 50; };
      curLim = limAt(s); const lim = Math.min(curLim, limAt(s + 25), limAt(s + 50)) / 3.6 * (vTarget / 13);
      const want = Math.min(lim, Math.max(4, lim - bend * 38));
      const acc = want > v ? 1.6 : 3.2;
      v += Math.max(-acc * dt, Math.min(acc * dt, want - v)); s += v * dt;
    }
    if (s > LEN - 400 && !chainTried) { chainTried = true; const r = randomRoute(s); if (r) { applyRoute(r); s = 0; } }
    if (s > LEN - 25 && !fading) { fading = true; fade.style.opacity = '1'; setTimeout(() => { s = 0; roll = 0; chainTried = false; fade.style.opacity = '0'; fading = false; }, 900); }
    laneOff += (laneOffsetAt(s + 6) - laneOff) * Math.min(1, dt * 0.9); const off = laneOff; const p = at(s), q = at(s + 16), hd = heading(s), hq = heading(s + 16);
    camera.position.set(p.x - Math.sin(hd) * off, 1.15, p.y + Math.cos(hd) * off); sky.position.copy(camera.position); farGroup.position.set(camera.position.x, 0, camera.position.z); farGroup.userData.mat.uniforms.time.value = now / 1000;
    look.set(q.x - Math.sin(hq) * off, 2.2, q.y + Math.cos(hq) * off); camera.lookAt(look);
    let dh = heading(s + 10) - heading(s - 2); dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const curv = dh / 12, target = Math.max(-0.05, Math.min(0.05, Math.atan(v * v * curv / 9.8) * 0.12));
    roll += (target - roll) * Math.min(1, dt * 2.5); camera.rotateZ(roll);
    const steerT = Math.max(-1.1, Math.min(1.1, dh * 3.2));
    steer += (steerT - steer) * Math.min(1, dt * 3);
    steerEl.setAttribute('transform', 'rotate(' + (steer * 57.3).toFixed(1) + ')'); /* gira como círculo y el grupo de afuera lo aplasta al óvalo: perspectiva correcta */
    const i = idxAt(s); let nm = ''; for (const [k, n] of routeNames) if (k <= i) nm = n;
    if (nm !== lastName) { street.textContent = nm; lastName = nm; }
    if (now - navT > 66) { navT = now; drawNav(p.x, p.y, hd, nm); Radio.speed(v); }
    const kmh = Math.round(v * 3.6); if (Math.abs(v * 3.6 - lastKmh) > 0.2) { drawSprite(v * 3.6); lastKmh = v * 3.6; }
    if (now - sigT > 250) { sigT = now; updateSignals(now / 1000); }
    if (grade) grade.uniforms.time.value = now / 1000;
    if (composer) composer.render(); else renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
}
}

