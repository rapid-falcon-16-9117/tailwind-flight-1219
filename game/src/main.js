// main.js — TAILWIND game state, input and flight model.
// The wind picks your line: thread 12 storm gates per route while gust zones
// shove you sideways, then put her down on the home strip for a grade.
//
// Controls: ←/→ or A/D roll · ↑/↓ pitch (up climbs) · W/S or Shift/Ctrl
// throttle · hold mouse to steer · P pause · R restart · M mute.

import { ROUTES, GATE_COUNT, RUNWAY_Z, RUNWAY_LENGTH, RUNWAY_HALF_WIDTH,
         buildGates, buildGusts, windAt, terrainHeight, landingGrade } from './world.js';
import { drawScene, groundAt, VIEW_W, VIEW_H } from './render.js';
import { drawHud } from './hud.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const sound = new SoundBank();

function fitCanvas() {
  const k = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * k)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * k)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------------------------------------------------------- state ---
const game = {
  mode: 'menu',           // menu | flying | paused | landed | crashed
  routeIndex: 0,
  route: ROUTES[0],
  gates: [], gusts: [], runwayY: 30,
  plane: null, score: 0, gatesCleared: 0, perfects: 0,
  fuel: 1, elapsed: 0, wind: { push: 0, lift: 0 },
  message: null, result: null, shake: 0, stallHornAt: 0, wasGusty: false,
  shot: 0,                // screenshot staging mode (?shot=1..4), 0 = normal
};

function freshPlane() {
  return {
    x: 0, y: 265, z: 0, roll: 0, pitch: 0.02, headingOffset: 0,
    speed: 52, throttle: 0.68, vspeed: 0,
  };
}

function startRoute(index) {
  game.routeIndex = index;
  game.route = ROUTES[index];
  game.gates = buildGates(game.route);
  game.gusts = buildGusts(game.route);
  game.runwayY = Math.round(terrainHeight(game.route, 0, RUNWAY_Z + RUNWAY_LENGTH / 2));
  game.plane = freshPlane();
  game.score = 0; game.gatesCleared = 0; game.perfects = 0;
  game.fuel = 1; game.elapsed = 0; game.result = null; game.shake = 0;
  game.message = { text: `${game.route.name} — GATE 1 AHEAD`, until: now() + 3.2, colour: '#ffe08a' };
  game.mode = 'flying';
}

const now = () => performance.now() / 1000;
const keys = new Set();
const mouse = { down: false, x: VIEW_W / 2, y: VIEW_H / 2 };

// ------------------------------------------------------------- screenshot ---
// ?shot=1..4 stages a frozen, fully-populated scene for the entry photos:
// cover dawn ring, dusk canyon bank, night harbor instruments, final approach.
function stageShot(n) {
  game.shot = n;
  const setups = [
    { route: 0, gate: 2, back: 400, dx: -155, dy: 26, roll: 0.20, pitch: 0.05,
      throttle: 0.72, speed: 62, wind: { push: 15, lift: 2.4 }, cleared: 2,
      score: 340, fuel: 0.82, elapsed: 96, msg: 'GATE 3 — RIDE THE GUST →' },
    { route: 1, gate: 5, back: 520, dx: 34, dy: -8, roll: -0.38, pitch: 0.02,
      throttle: 0.8, speed: 68, wind: { push: -21, lift: -3 }, cleared: 5,
      score: 860, fuel: 0.64, elapsed: 214, msg: 'CANYON GUST — HOLD YOUR LINE' },
    { route: 2, gate: 7, back: 400, dx: -120, dy: 16, roll: 0.13, pitch: 0.04,
      throttle: 0.66, speed: 58, wind: { push: 9, lift: 1.2 }, cleared: 7,
      score: 1240, fuel: 0.47, elapsed: 318, msg: 'NIGHT HARBOR — GATE 8 LIT' },
    { route: 0, gate: -1, back: 0, dx: 7, dy: 0, roll: 0.05, pitch: -0.045,
      throttle: 0.34, speed: 39, wind: { push: 6, lift: 0 }, cleared: 12,
      score: 1980, fuel: 0.31, elapsed: 402, msg: 'FINAL — PAPI TWO RED, TWO WHITE' },
  ];
  const s = setups[n - 1];
  startRoute(s.route);
  game.gates.forEach((g, i) => {
    g.state = i < s.cleared ? 'cleared' : i === s.cleared ? 'next' : 'waiting';
  });
  const p = game.plane;
  if (s.gate >= 0) {
    const g = game.gates[s.gate];
    p.x = g.x + s.dx; p.y = g.y + s.dy; p.z = g.z - s.back;
  } else {
    p.x = s.dx; p.z = RUNWAY_Z - 185; p.y = game.runwayY + 30;
  }
  p.roll = s.roll; p.pitch = s.pitch; p.throttle = s.throttle; p.speed = s.speed;
  p.vspeed = s.pitch * s.speed * 0.5;
  p.headingOffset = s.roll * 24;
  game.wind = s.wind;
  game.gatesCleared = s.cleared; game.score = s.score;
  game.fuel = s.fuel; game.elapsed = s.elapsed;
  game.message = { text: s.msg, until: now() + 9999, colour: '#ffe08a' };
  game.mode = 'flying';
}

// ----------------------------------------------------------------- input ---
window.addEventListener('keydown', (e) => {
  sound.wake();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (game.mode === 'menu') {
    if (k === '1' || k === '2' || k === '3') startRoute(Number(k) - 1);
    if (k === 'enter' || k === ' ') startRoute(game.routeIndex);
    if (k === 'arrowleft') game.routeIndex = (game.routeIndex + 2) % 3;
    if (k === 'arrowright') game.routeIndex = (game.routeIndex + 1) % 3;
  } else if (game.mode === 'flying') {
    if (k === 'p' || k === 'escape') game.mode = 'paused';
    if (k === 'r') startRoute(game.routeIndex);
  } else if (game.mode === 'paused') {
    if (k === 'p' || k === 'escape' || k === 'enter') game.mode = 'flying';
    if (k === 'r') startRoute(game.routeIndex);
    if (k === 'q') game.mode = 'menu';
  } else if (game.mode === 'landed' || game.mode === 'crashed') {
    if (k === 'enter' || k === 'r') startRoute(game.routeIndex);
    if (k === 'q' || k === 'escape') game.mode = 'menu';
  }
  if (k === 'm') sound.toggleMute();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

canvas.addEventListener('pointerdown', (e) => {
  sound.wake();
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * VIEW_W;
  const y = (e.clientY - r.top) / r.height * VIEW_H;
  mouse.down = true; mouse.x = x; mouse.y = y;
  if (game.mode === 'menu') {
    for (let i = 0; i < 3; i++) {
      const cx = 190 + i * 310;
      if (x > cx && x < cx + 280 && y > 392 && y < 540) { startRoute(i); return; }
    }
    if (y > 556 && y < 612 && x > VIEW_W / 2 - 170 && x < VIEW_W / 2 + 170) startRoute(game.routeIndex);
  } else if (game.mode === 'landed' || game.mode === 'crashed') {
    startRoute(game.routeIndex);
  }
});
window.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width * VIEW_W;
  mouse.y = (e.clientY - r.top) / r.height * VIEW_H;
});
window.addEventListener('pointerup', () => { mouse.down = false; });

// ------------------------------------------------------------ flight model --
function update(dt) {
  const p = game.plane;
  const prevZ = p.z;
  game.elapsed += dt;

  // Controls: keys first, held mouse adds a steer toward the pointer.
  let rollIn = (keys.has('arrowright') || keys.has('d') ? 1 : 0)
             - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  let pitchIn = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  if (mouse.down && game.mode === 'flying') {
    rollIn += Math.max(-1, Math.min(1, (mouse.x - VIEW_W / 2) / 260));
    pitchIn += Math.max(-1, Math.min(1, (VIEW_H * 0.46 - mouse.y) / 200));
  }
  if (keys.has('w') || keys.has('shift')) p.throttle = Math.min(1, p.throttle + dt * 0.55);
  if (keys.has('s') || keys.has('control')) p.throttle = Math.max(0, p.throttle - dt * 0.55);
  if (game.fuel <= 0) p.throttle = Math.max(0, p.throttle - dt * 0.8);

  const stalled = p.speed < 30;
  const targetRoll = Math.max(-0.92, Math.min(0.92, rollIn * 0.88));
  p.roll += (targetRoll - p.roll) * Math.min(1, dt * 4.2);
  const targetPitch = stalled ? -0.30 : Math.max(-0.34, Math.min(0.36, pitchIn * 0.34));
  p.pitch += (targetPitch - p.pitch) * Math.min(1, dt * 3.4);

  // Airspeed chases the throttle, trading height for speed and back.
  const cruise = 24 + p.throttle * 62;
  p.speed += (cruise - p.speed) * dt * 0.32 - p.pitch * 26 * dt;
  p.speed = Math.max(15, Math.min(96, p.speed));

  game.wind = windAt(game.gusts, p.z);
  const gusty = Math.abs(game.wind.push) > 13;
  if (gusty && !game.wasGusty) { sound.gustWhoosh(); game.shake = Math.max(game.shake, 0.35); }
  game.wasGusty = gusty;
  if (stalled && now() - game.stallHornAt > 0.85) { sound.stallHorn(); game.stallHornAt = now(); }

  p.headingOffset += p.roll * dt * 30;
  p.headingOffset *= (1 - dt * 0.22); // weathervane back toward the route
  p.x += Math.sin(p.roll) * p.speed * dt * 0.62 + game.wind.push * dt;
  p.vspeed = Math.sin(p.pitch) * p.speed * 0.62 + game.wind.lift - (stalled ? 7.5 : 0);
  p.y += p.vspeed * dt;
  p.z += p.speed * dt * Math.cos(p.roll * 0.35);
  p.y = Math.min(p.y, 980);
  game.fuel = Math.max(0, game.fuel - dt * (0.0022 + p.throttle * 0.0075));
  game.shake = Math.max(0, game.shake - dt * 1.6);
  sound.setEngine(p.throttle, p.speed * 1.944, game.fuel > 0);

  // Storm gates: judged the instant you cross their plane.
  for (const gate of game.gates) {
    if (gate.state !== 'next' && gate.state !== 'waiting') continue;
    if (prevZ < gate.z && p.z >= gate.z) {
      const d = Math.hypot(p.x - gate.x, p.y - gate.y);
      if (d <= gate.radius) {
        const perfect = d <= gate.radius * 0.36;
        gate.state = 'cleared'; gate.centreBonus = perfect;
        game.gatesCleared++;
        const pts = perfect ? 180 : 100;
        game.score += pts;
        if (perfect) game.perfects++;
        sound.gateChime(perfect);
        game.message = {
          text: perfect ? `DEAD CENTRE! +${pts}` : `GATE ${gate.index + 1} CLEAR +${pts}`,
          until: now() + 2.2, colour: perfect ? '#6effaa' : '#ffe08a',
        };
      } else {
        gate.state = 'missed';
        sound.missBuzz();
        game.message = { text: `GATE ${gate.index + 1} MISSED`, until: now() + 2.2, colour: '#ff8a7a' };
      }
      const next = game.gates.find(g => g.state === 'waiting');
      if (next) next.state = 'next';
      else game.message = { text: 'ALL GATES DONE — LAND HER HOME', until: now() + 3.4, colour: '#6ee7ff' };
    }
  }

  // Ground contact: a landing on the strip, a ditching or a crash elsewhere.
  const ground = groundAt(game.route, p.x, p.z, game.runwayY);
  if (p.y <= ground + 2.5) {
    const onStrip = Math.abs(p.x) <= RUNWAY_HALF_WIDTH + 6
      && p.z >= RUNWAY_Z - 30 && p.z <= RUNWAY_Z + RUNWAY_LENGTH;
    const sink = Math.max(0, -p.vspeed);
    if (onStrip && sink < 9 && Math.abs(p.roll) < 0.45) {
      const grade = landingGrade(Math.abs(p.x), sink, p.speed * 1.944);
      const fuelBonus = Math.round(game.fuel * 220);
      const timeBonus = Math.max(0, 300 - Math.round(game.elapsed * 0.55));
      game.score += Math.round(grade.score * 4) + fuelBonus + timeBonus;
      game.result = { grade, fuelBonus, timeBonus, sink, centre: Math.abs(p.x) };
      game.mode = 'landed';
      sound.thump(sink > 4);
      sound.setEngine(0, 0, false);
    } else {
      game.result = {
        reason: ground <= 2 ? 'You ditched in the water.' :
          onStrip ? 'Too hard, too crooked — the strip rejected you.' :
          'Terrain wins again. The hills were not a runway.',
      };
      game.mode = 'crashed';
      game.shake = 1;
      sound.thump(true);
      sound.setEngine(0, 0, false);
    }
    p.y = ground + 2.5;
  }
}

// ---------------------------------------------------------------- overlays --
function overlayPanel(x, y, w, h) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 16);
  ctx.fillStyle = 'rgba(7,14,26,0.82)'; ctx.fill();
  ctx.strokeStyle = 'rgba(150,205,245,0.4)'; ctx.lineWidth = 1.6; ctx.stroke();
}
function text(str, x, y, size, colour = '#eaf6ff', align = 'center', weight = 700) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function drawMenu(time) {
  // Slow autopilot backdrop so the menu already looks like the game.
  if (!game.plane || game.mode === 'menu' && game.menuRoute !== game.routeIndex) {
    game.route = ROUTES[game.routeIndex];
    game.gates = buildGates(game.route);
    game.gusts = buildGusts(game.route);
    game.runwayY = Math.round(terrainHeight(game.route, 0, RUNWAY_Z + RUNWAY_LENGTH / 2));
    game.plane = freshPlane();
    game.plane.z = 260; game.plane.y = 300; game.plane.roll = 0.16;
    game.wind = { push: 11, lift: 1.5 };
    game.menuRoute = game.routeIndex;
  }
  game.plane.z = 260 + Math.sin(time * 0.05) * 40;
  game.plane.roll = Math.sin(time * 0.4) * 0.18;
  drawScene(ctx, { route: game.route, plane: game.plane, gates: game.gates,
                   runwayY: game.runwayY, wind: game.wind, time });

  ctx.fillStyle = 'rgba(5,10,20,0.34)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  text('TAILWIND', VIEW_W / 2, 108, 92, '#ffffff', 'center', 900);
  text('the wind picks your line — thread the storm gates, ride the gusts, land on the strip',
    VIEW_W / 2, 168, 21, '#ffe0ae');
  text('3 routes · 36 storm gates · gust zones · graded landings', VIEW_W / 2, 200, 17, 'rgba(210,232,250,0.9)');

  ROUTES.forEach((route, i) => {
    const x = 190 + i * 310, y = 392;
    const selected = i === game.routeIndex;
    ctx.beginPath(); ctx.roundRect(x, y, 280, 148, 14);
    ctx.fillStyle = selected ? 'rgba(24,44,72,0.92)' : 'rgba(9,18,32,0.82)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffb347' : 'rgba(150,205,245,0.35)';
    ctx.lineWidth = selected ? 3 : 1.5; ctx.stroke();
    // Mini sky swatch for the route.
    const g = ctx.createLinearGradient(0, y + 14, 0, y + 66);
    g.addColorStop(0, route.sky[0]); g.addColorStop(0.7, route.sky[2]); g.addColorStop(1, route.sky[3]);
    ctx.beginPath(); ctx.roundRect(x + 16, y + 14, 248, 52, 8);
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath();
    ctx.arc(x + 16 + route.sun.x * 248, y + 14 + route.sun.y * 90, 13, 0, Math.PI * 2);
    ctx.fillStyle = route.sun.core; ctx.fill();
    text(`${i + 1} · ${route.name}`, x + 140, y + 92, 20, '#ffffff');
    text(route.tag, x + 140, y + 120, 13.5, 'rgba(200,226,248,0.9)');
  });

  ctx.beginPath(); ctx.roundRect(VIEW_W / 2 - 170, 556, 340, 56, 12);
  ctx.fillStyle = '#e86a2a'; ctx.fill();
  text('TAKE OFF  (Enter)', VIEW_W / 2, 584, 24, '#ffffff', 'center', 800);
  text('←/→ roll · ↑/↓ pitch · W/S throttle · hold mouse to steer · P pause · M mute',
    VIEW_W / 2, 646, 16, 'rgba(220,238,252,0.95)');
  text('Watch the WIND meter: gust zones shove you sideways. Slow below 58 kt and she stalls.',
    VIEW_W / 2, 674, 15, '#ffd9a0');
}

function drawResults() {
  const r = game.result || {};
  overlayPanel(VIEW_W / 2 - 330, 150, 660, 400);
  if (game.mode === 'landed') {
    text('TOUCHDOWN', VIEW_W / 2, 196, 30, '#6effaa', 'center', 800);
    text(r.grade.letter, VIEW_W / 2 - 190, 300, 150, '#ffb347', 'center', 900);
    text(r.grade.label, VIEW_W / 2 - 190, 392, 19, '#ffe0ae');
    const lines = [
      `Gates cleared      ${game.gatesCleared} / ${GATE_COUNT}   (${game.perfects} dead centre)`,
      `Centreline error   ${r.centre.toFixed(0)} m`,
      `Touchdown sink     ${r.sink.toFixed(1)} m/s`,
      `Fuel bonus         +${r.fuelBonus}`,
      `Time bonus         +${r.timeBonus}`,
      `FINAL SCORE        ${game.score}`,
    ];
    lines.forEach((line, i) => text(line, VIEW_W / 2 - 40, 238 + i * 40, 20,
      i === lines.length - 1 ? '#ffffff' : 'rgba(215,236,252,0.95)', 'left', i === lines.length - 1 ? 800 : 600));
  } else {
    text('FLIGHT OVER', VIEW_W / 2, 210, 36, '#ff8a7a', 'center', 800);
    text(r.reason || 'The ground arrived early.', VIEW_W / 2, 272, 21, '#eaf6ff');
    text(`Gates cleared  ${game.gatesCleared} / ${GATE_COUNT}      Score  ${game.score}`,
      VIEW_W / 2, 336, 22, '#ffe0ae');
    text('The wind is still out there. So is the strip.', VIEW_W / 2, 392, 17, 'rgba(200,226,248,0.9)');
  }
  text('Enter — fly it again      Q — route menu', VIEW_W / 2, 512, 18, '#ffd9a0');
}

function nextLabel() {
  const next = game.gates.find(g => g.state === 'next');
  if (next) return `GATE ${next.index + 1} · ${Math.max(0, Math.round(next.z - game.plane.z))} m`;
  const d = Math.round(RUNWAY_Z - game.plane.z);
  return d > 0 ? `RUNWAY · ${d} m` : 'ON THE STRIP — FLARE!';
}

// -------------------------------------------------------------------- loop --
let lastT = performance.now();
function frame(tms) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (tms - lastT) / 1000);
  lastT = tms;
  const time = tms / 1000;

  if (game.mode === 'menu') { drawMenu(time); return; }
  if (game.mode === 'flying' && !game.shot) update(dt);

  ctx.save();
  if (game.shake > 0.01) {
    const s = game.shake * 7;
    ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  }
  drawScene(ctx, { route: game.route, plane: game.plane, gates: game.gates,
                   runwayY: game.runwayY, wind: game.wind, time });
  ctx.restore();
  drawHud(ctx, {
    plane: game.plane, route: game.route, score: game.score,
    gatesCleared: game.gatesCleared, gateTotal: GATE_COUNT,
    elapsed: game.elapsed, wind: game.wind, fuel: game.fuel,
    message: game.message, time: now(), nextLabel: nextLabel(),
    stall: game.plane.speed < 30 && game.mode === 'flying',
    lowFuel: game.fuel < 0.2 && game.mode === 'flying',
  });
  if (game.mode === 'paused') {
    overlayPanel(VIEW_W / 2 - 250, 250, 500, 200);
    text('PAUSED', VIEW_W / 2, 308, 40, '#ffffff', 'center', 800);
    text('P — resume    R — restart    Q — route menu', VIEW_W / 2, 372, 18, '#ffd9a0');
  }
  if (game.mode === 'landed' || game.mode === 'crashed') drawResults();
}

const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam && ['1', '2', '3', '4'].includes(shotParam)) stageShot(Number(shotParam));
requestAnimationFrame(frame);
