// world.js — the three routes of TAILWIND: terrain shape, palettes, storm gates,
// gust zones and the home strip. Pure data + maths, no drawing, no DOM.
//
// World axes: z runs down-route (metres from the start line), x is lateral
// offset from the route centreline, y is altitude above sea level in metres.
// The plane always flies toward +z; heading is a compass flavour on the HUD.

export const GATE_COUNT = 12;          // storm gates per route (36 across the game)
export const GATE_FIRST_Z = 900;       // first gate this far down-route
export const GATE_SPACING = 780;       // metres between gates
export const RUNWAY_Z = GATE_FIRST_Z + GATE_COUNT * GATE_SPACING + 1400;
export const RUNWAY_LENGTH = 900;
export const RUNWAY_HALF_WIDTH = 34;

// Each route is a time of day over a different landform. The palette drives
// sky, sun, terrain bands and water so the three screenshots read at a glance.
export const ROUTES = [
  {
    id: 'coast', name: 'DAWN COAST', tag: 'Sea on your left, hills on your right',
    landform: 'coast', baseHeading: 42,
    sky: ['#2b4a7a', '#7fa8cf', '#f6c98b', '#ffd9a0'],
    sun: { x: 0.72, y: 0.30, r: 46, core: '#fff3d6', glow: 'rgba(255,196,110,0.55)' },
    fog: 'rgba(246,201,139,0.55)',
    water: ['#2c6a8a', '#3d84a3', '#5ea3bd'],
    ground: ['#35663a', '#527f42', '#6f924c', '#8b9a4e', '#a8a05e'],
    rock: '#7a6a55', town: '#ffe9b8', cloud: 'rgba(255,244,226,0.85)',
    gate: '#ffb347', gateNext: '#ffe08a',
  },
  {
    id: 'canyon', name: 'DUSK CANYON', tag: 'Thread the walls, ride the evening lift',
    landform: 'canyon', baseHeading: 118,
    sky: ['#2a2350', '#6b4470', '#c96f4a', '#f2a65a'],
    sun: { x: 0.30, y: 0.34, r: 52, core: '#ffe3b3', glow: 'rgba(255,150,80,0.6)' },
    fog: 'rgba(201,111,74,0.5)',
    water: ['#3a5a72', '#527a8f', '#7fa3b0'],
    ground: ['#6e3b2a', '#96502f', '#bd713c', '#d99a55', '#ecc07e'],
    rock: '#5d3226', town: '#ffd9a0', cloud: 'rgba(255,214,190,0.7)',
    gate: '#ffd166', gateNext: '#fff0b3',
  },
  {
    id: 'harbor', name: 'NIGHT HARBOR', tag: 'Town lights below, moon over the bay',
    landform: 'harbor', baseHeading: 276,
    sky: ['#050b1d', '#0d1d3d', '#1d3a5f', '#2c4f73'],
    sun: { x: 0.15, y: 0.18, r: 34, core: '#f4f7ff', glow: 'rgba(180,205,255,0.45)' },
    fog: 'rgba(29,58,95,0.55)',
    water: ['#0a2740', '#123a5c', '#1f5a82'],
    ground: ['#14281f', '#1d3a2a', '#2a4d36', '#3c6647', '#5a8560'],
    rock: '#22303a', town: '#ffd98a', cloud: 'rgba(160,190,230,0.35)',
    gate: '#6ee7ff', gateNext: '#c8f6ff',
  },
];

// Deterministic pseudo-noise from layered sines: same terrain every flight,
// no stored heightmap, cheap enough to sample thousands of times a frame.
function ridge(x, z, a, b, c) {
  return Math.sin(x * a + z * b) * 0.55
       + Math.sin(x * b * 1.7 - z * a * 0.6 + 2.1) * 0.3
       + Math.sin((x + z) * c + 4.7) * 0.15;
}

// Terrain height in metres at (x, z) for a route. Water sits at y <= 2.
export function terrainHeight(route, x, z) {
  if (route.landform === 'coast') {
    // Shoreline wanders around x = -260; sea to the left, green hills right.
    const shore = -260 + Math.sin(z * 0.0009) * 130 + Math.sin(z * 0.0031) * 40;
    const inland = (x - shore) / 620;
    if (inland <= 0) return -6 + ridge(x, z, 0.01, 0.008, 0.02) * 2;
    const hills = Math.pow(Math.min(inland, 1.6), 1.35) * 300;
    return 4 + hills + ridge(x, z, 0.004, 0.0026, 0.009) * 46 * Math.min(inland + 0.25, 1);
  }
  if (route.landform === 'canyon') {
    // A flat river floor between steep striped walls; the slot bends gently.
    const bend = Math.sin(z * 0.00055) * 120;
    const d = Math.abs(x - bend);
    const floor = 26 + ridge(x, z, 0.008, 0.005, 0.02) * 5;
    if (d < 240) return floor;
    const wall = Math.pow((d - 240) / 260, 1.5) * 430;
    const strata = Math.sin((floor + wall) * 0.045 + z * 0.001) * 14;
    return floor + wall + strata + ridge(x, z, 0.003, 0.002, 0.007) * 30;
  }
  // harbor: bay on the left, a low town plain on the right, headland far right.
  const shore = -180 + Math.sin(z * 0.0011 + 1.3) * 150;
  if (x < shore) return -8 + ridge(x, z, 0.012, 0.01, 0.03) * 2;
  const plain = 10 + ridge(x, z, 0.006, 0.004, 0.014) * 9;
  const headland = Math.max(0, (x - 520) / 420) ** 2 * 240;
  return plain + headland + ridge(x, z, 0.003, 0.002, 0.008) * 22 * Math.min(headland / 90, 1);
}

// Is this point water? Used for colour choice and ditching checks.
export function isWater(route, x, z) {
  return terrainHeight(route, x, z) <= 2;
}

// The storm gates: a slalom that wanders side to side and up and down so the
// pilot must work pitch and roll together. Radius shrinks a little late on.
export function buildGates(route) {
  const gates = [];
  for (let i = 0; i < GATE_COUNT; i++) {
    const z = GATE_FIRST_Z + i * GATE_SPACING;
    const swing = route.landform === 'canyon' ? 120 : 230;
    const x = Math.sin(i * 1.35 + route.baseHeading) * swing
            + Math.sin(i * 0.53) * swing * 0.35;
    const y = 210 + Math.sin(i * 0.9 + 0.7) * 95 + (i % 3) * 26;
    gates.push({
      index: i, z, x, y,
      radius: 86 - i * 2.2,
      state: 'waiting', // waiting | next | cleared | missed
      centreBonus: false,
    });
  }
  gates[0].state = 'next';
  return gates;
}

// Gust zones: stretches where the wind shoves the plane sideways. The whole
// game is named for this — the wind picks your line, you pick how to answer.
export function buildGusts(route) {
  const gusts = [];
  for (let i = 0; i < 7; i++) {
    const z0 = 1500 + i * 1350 + (route.baseHeading % 5) * 90;
    gusts.push({
      z0, z1: z0 + 620,
      push: (i % 2 === 0 ? 1 : -1) * (16 + (i * 7) % 14), // m/s of lateral shove
      lift: (i % 3 - 1) * 3.2,                            // gentle sink or lift
    });
  }
  return gusts;
}

// Wind at a point down-route: smooth in/out at zone edges so it feels like
// flying into a river of air rather than hitting a wall.
export function windAt(gusts, z) {
  let push = 0, lift = 0;
  for (const g of gusts) {
    if (z < g.z0 - 160 || z > g.z1 + 160) continue;
    const rampIn = Math.min(1, Math.max(0, (z - (g.z0 - 160)) / 320));
    const rampOut = Math.min(1, Math.max(0, ((g.z1 + 160) - z) / 320));
    const k = Math.min(rampIn, rampOut);
    push += g.push * k;
    lift += g.lift * k;
  }
  return { push, lift };
}

// Deterministic scatter for town lights / trees / rocks, seeded by cell so
// the world is stable frame to frame without storing any objects.
export function scatterHash(cx, cz) {
  let h = (cx * 374761393 + cz * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

// Landing grade from touchdown quality: centreline error and sink rate.
export function landingGrade(centreErr, sinkMs, speedKt) {
  const score = 100
    - Math.min(45, centreErr * 1.5)
    - Math.min(40, Math.max(0, sinkMs - 1.2) * 11)
    - Math.min(15, Math.max(0, speedKt - 95) * 0.5);
  if (score >= 88) return { letter: 'S', label: 'GREASED IT', score };
  if (score >= 74) return { letter: 'A', label: 'SMOOTH ARRIVAL', score };
  if (score >= 58) return { letter: 'B', label: 'FIRM BUT FAIR', score };
  if (score >= 40) return { letter: 'C', label: 'BOUNCED IT IN', score };
  return { letter: 'D', label: 'ANY LANDING YOU WALK FROM', score };
}
