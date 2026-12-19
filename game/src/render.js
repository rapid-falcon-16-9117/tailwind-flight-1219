// render.js — draws the world of TAILWIND on a 2D canvas: gradient sky, sun or
// moon, strip-built terrain with water and town lights, glowing storm gates,
// gust streaks, the home runway, and the aircraft seen from chase view.
// A simple perspective projection (divide by depth) does all the 3D work.

import { terrainHeight, scatterHash, RUNWAY_Z, RUNWAY_LENGTH, RUNWAY_HALF_WIDTH } from './world.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const FOCAL = 640; // projection focal length in pixels

// --- small colour helpers -------------------------------------------------
function hexRgb(hex) {
  if (hex.startsWith('rgb')) return hex.match(/\d+/g).slice(0, 3).map(Number);
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
function mix(a, b, k) {
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * k)},${Math.round(A[1] + (B[1] - A[1]) * k)},${Math.round(A[2] + (B[2] - A[2]) * k)})`;
}
function shade(hex, k) { // k<1 darker, k>1 lighter
  const [r, g, b] = hexRgb(hex);
  const c = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

// Camera + projection for one frame. The camera trails the plane, lags its
// lateral moves a little, and the whole world rolls against the bank angle.
export function makeCamera(plane) {
  const cam = {
    x: plane.x * 0.8,
    y: plane.y + 30,
    z: plane.z - 130,
    horizon: 318 + plane.pitch * 260,
    roll: plane.roll,
  };
  cam.project = (x, y, z) => {
    const dz = z - cam.z;
    if (dz < 14) return null;
    const s = FOCAL / dz;
    return { x: VIEW_W / 2 + (x - cam.x) * s, y: cam.horizon + (cam.y - y) * s, s, dz };
  };
  return cam;
}

// Flatten the ground near the home strip so the runway sits on a real plateau.
export function groundAt(route, x, z, runwayY) {
  const h = terrainHeight(route, x, z);
  // Flatten a corridor from 800 m before the threshold to past the far end,
  // so final approach flies over a real airfield plateau, not a hillside.
  const zIn = RUNWAY_Z - 800, zOut = RUNWAY_Z + RUNWAY_LENGTH + 260;
  if (z > zIn - 400 && z < zOut + 400 && Math.abs(x) < 340) {
    const kx = 1 - Math.max(0, (Math.abs(x) - 100) / 240);
    const kz = z < zIn ? 1 - (zIn - z) / 400 : z > zOut ? 1 - (z - zOut) / 400 : 1;
    const k = Math.min(kx, kz);
    return h + (runwayY - h) * Math.max(0, Math.min(1, k));
  }
  return h;
}

function drawSky(ctx, route, cam, time) {
  const g = ctx.createLinearGradient(0, 0, 0, cam.horizon + 190);
  g.addColorStop(0, route.sky[0]);
  g.addColorStop(0.45, route.sky[1]);
  g.addColorStop(0.78, route.sky[2]);
  g.addColorStop(1, route.sky[3]);
  ctx.fillStyle = g;
  ctx.fillRect(-80, -80, VIEW_W + 160, VIEW_H + 160);

  // Stars come out on the night route (and faintly at dusk).
  if (route.id !== 'coast') {
    ctx.save();
    for (let i = 0; i < 150; i++) {
      const sx = scatterHash(i, 77) * VIEW_W;
      const sy = scatterHash(i, 78) * cam.horizon * 0.92;
      const tw = 0.45 + 0.55 * Math.abs(Math.sin(time * 0.7 + i * 1.7));
      ctx.fillStyle = `rgba(230,240,255,${(route.id === 'harbor' ? 0.85 : 0.35) * tw})`;
      const r = scatterHash(i, 79) > 0.92 ? 1.9 : 1.1;
      ctx.fillRect(sx, sy, r, r);
    }
    ctx.restore();
  }

  // Sun (or moon) with a wide warm halo; it drifts against heading a touch.
  const sunX = route.sun.x * VIEW_W - cam.x * 0.012;
  const sunY = route.sun.y * VIEW_H + (cam.horizon - 318) * 0.4;
  const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, route.sun.r * 6.5);
  halo.addColorStop(0, route.sun.glow);
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - route.sun.r * 7, sunY - route.sun.r * 7, route.sun.r * 14, route.sun.r * 14);
  ctx.beginPath();
  ctx.arc(sunX, sunY, route.sun.r, 0, Math.PI * 2);
  ctx.fillStyle = route.sun.core;
  ctx.fill();
  if (route.id === 'harbor') { // crescent shadow bite for the moon
    ctx.beginPath();
    ctx.arc(sunX + route.sun.r * 0.42, sunY - route.sun.r * 0.22, route.sun.r * 0.86, 0, Math.PI * 2);
    ctx.fillStyle = route.sky[1];
    ctx.globalAlpha = 0.82; ctx.fill(); ctx.globalAlpha = 1;
  }
  return { sunX, sunY };
}

// Puffy billboard clouds drifting past at altitude, recycled down-route.
function drawClouds(ctx, route, cam, time) {
  ctx.save();
  for (let i = 0; i < 26; i++) {
    const span = 7000;
    const cz = cam.z + 800 + ((i * 613 + 900) % span);
    const cx = (scatterHash(i, 31) - 0.5) * 3600 + Math.sin(time * 0.02 + i) * 30;
    const cy = 470 + scatterHash(i, 32) * 320;
    const p = cam.project(cx, cy, cz);
    if (!p || p.x < -320 || p.x > VIEW_W + 320) continue;
    const w = Math.min(230, 210 * p.s * (0.7 + scatterHash(i, 33) * 0.8));
    if (w < 14) continue;
    ctx.fillStyle = route.cloud;
    const puffs = 5;
    for (let j = 0; j < puffs; j++) {
      const ox = (j - (puffs - 1) / 2) * w * 0.34;
      const oy = Math.sin(j * 2.1 + i) * w * 0.05;
      const r = w * (0.30 - Math.abs(j - 2) * 0.045);
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.28 + scatterHash(i + j, 34) * 0.3;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// Terrain as perspective quads: rows get exponentially denser near the camera,
// each quad coloured by height band, slope light and a whisper of checker.
function drawTerrain(ctx, route, cam, runwayY, sunX, time) {
  const rows = [];
  const ROWS = 96;
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    rows.push(26 + Math.pow(t, 2.6) * 5600); // depth ahead of camera
  }
  const COLS = 76;
  const halfSpan = 2900;
  // Pre-project the grid once; quads share corners.
  const grid = [];
  for (let r = 0; r <= ROWS; r++) {
    const z = cam.z + rows[r];
    const line = [];
    for (let c = 0; c <= COLS; c++) {
      const x = cam.x + (c / COLS - 0.5) * 2 * halfSpan * (0.13 + rows[r] / 2600);
      const h = groundAt(route, x, z, runwayY);
      const p = cam.project(x, h, z);
      line.push({ x, z, h, sx: p ? p.x : (c < COLS / 2 ? -400 : VIEW_W + 400), sy: p ? p.y : VIEW_H + 200 });
    }
    grid.push(line);
  }
  for (let r = ROWS - 1; r >= 0; r--) {
    const fogK = Math.min(0.82, Math.pow(rows[r] / 5600, 1.4) * 0.95);
    for (let c = 0; c < COLS; c++) {
      const a = grid[r][c], b = grid[r][c + 1], d = grid[r + 1][c + 1], e = grid[r + 1][c];
      if (a.sy < cam.horizon - 260 && e.sy < cam.horizon - 260) continue;
      const hMid = (a.h + b.h + d.h + e.h) / 4;
      const xMid = (a.x + b.x) / 2, zMid = (a.z + e.z) / 2;
      let col;
      const canyonRiver = route.landform === 'canyon'
        && Math.abs(xMid - Math.sin(zMid * 0.00055) * 120) < 74 && hMid < 60;
      if (hMid <= 2 || canyonRiver) {
        // Water: mostly the mid tone, a slow shimmer, a sun-glitter lane.
        const shimmer = 0.5 + 0.5 * Math.sin(zMid * 0.012 + time * 1.1 + xMid * 0.004);
        col = route.water[shimmer > 0.86 ? 2 : shimmer > 0.16 ? 1 : 0];
        const glint = Math.max(0, 1 - Math.abs(a.sx - sunX) / 190);
        if (glint > 0.25 && shimmer > 0.55) col = mix(col, route.sun.core, glint * 0.55);
      } else {
        const band = hMid < 30 ? 0 : hMid < 110 ? 1 : hMid < 220 ? 2 : hMid < 360 ? 3 : 4;
        col = route.ground[band];
        const slope = (b.h - a.h) * 0.010 + (e.h - a.h) * 0.005;
        col = shade(col, 1 + Math.max(-0.30, Math.min(0.30, slope)));
        if ((r + c) % 2 === 0) col = shade(col, 0.988);
        if (route.landform === 'canyon' && hMid > 120 && Math.sin(hMid * 0.045) > 0.55) {
          col = mix(col, route.rock, 0.45); // canyon strata stripes
        }
      }
      ctx.fillStyle = fogK > 0.03 ? mix(col, route.sky[2], fogK) : col;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy);
      ctx.lineTo(d.sx, d.sy); ctx.lineTo(e.sx, e.sy);
      ctx.closePath(); ctx.fill();
    }
  }
}

// Scattered detail: pine trees on green ground, rooftops and lit windows in
// the town belt, boulders in the canyon. Seeded by cell, stable per frame.
function drawScatter(ctx, route, cam, runwayY, time) {
  const cell = 110;
  const zStart = Math.floor((cam.z + 60) / cell) * cell;
  for (let gz = zStart; gz < cam.z + 2600; gz += cell) {
    for (let gx = -1500; gx <= 1500; gx += cell) {
      const wx = cam.x + gx + (scatterHash(gx / cell, gz / cell) - 0.5) * 70;
      const wz = gz + scatterHash(gz / cell, gx / cell) * 70;
      if (Math.abs(wz - (RUNWAY_Z + RUNWAY_LENGTH / 2)) < RUNWAY_LENGTH * 0.7 && Math.abs(wx) < 200) continue;
      const h = groundAt(route, wx, wz, runwayY);
      const roll = scatterHash(gx / cell + 500, gz / cell);
      const p = cam.project(wx, h, wz);
      if (!p || p.x < -60 || p.x > VIEW_W + 60 || p.s < 0.06) continue;
      const townBelt = route.landform === 'harbor' ? (wx > -60 && wx < 620 && h < 60)
        : route.landform === 'coast' ? (wx > 40 && wx < 520 && h < 130)
        : false;
      if (townBelt && roll > 0.30) {
        // A little house: walls, pitched roof, one warm lit window.
        const w = 36 * p.s, bh = 20 * p.s;
        if (w < 2.5) continue;
        ctx.fillStyle = route.id === 'harbor' ? '#1a2636' : '#8a6f52';
        ctx.fillRect(p.x - w / 2, p.y - bh, w, bh);
        ctx.beginPath();
        ctx.moveTo(p.x - w * 0.62, p.y - bh);
        ctx.lineTo(p.x, p.y - bh - w * 0.34);
        ctx.lineTo(p.x + w * 0.62, p.y - bh);
        ctx.closePath();
        ctx.fillStyle = route.id === 'harbor' ? '#0f1826' : '#6e4630';
        ctx.fill();
        ctx.fillStyle = route.town;
        ctx.globalAlpha = route.id === 'harbor' ? 0.95 : 0.55;
        ctx.fillRect(p.x - w * 0.16, p.y - bh * 0.68, Math.max(1.4, w * 0.2), Math.max(1.4, bh * 0.3));
        ctx.globalAlpha = 1;
      } else if (h > 6 && h < 300 && roll > 0.55) {
        // Pine tree: trunk tick plus two stacked dark-green triangles.
        const th = (route.landform === 'canyon' ? 17 : 30) * p.s;
        if (th < 3) continue;
        ctx.fillStyle = route.landform === 'canyon' ? route.rock : (route.id === 'harbor' ? '#0d2417' : '#274d2a');
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - th);
        ctx.lineTo(p.x - th * 0.30, p.y - th * 0.32);
        ctx.lineTo(p.x - th * 0.13, p.y - th * 0.32);
        ctx.lineTo(p.x - th * 0.36, p.y);
        ctx.lineTo(p.x + th * 0.36, p.y);
        ctx.lineTo(p.x + th * 0.13, p.y - th * 0.32);
        ctx.lineTo(p.x + th * 0.30, p.y - th * 0.32);
        ctx.closePath(); ctx.fill();
      } else if (route.landform === 'canyon' && roll > 0.7 && h < 200) {
        const w = 20 * p.s;
        if (w < 2.5) continue;
        ctx.fillStyle = route.rock;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - w * 0.2, w * 0.6, w * 0.34, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  void time;
}

// The home strip: asphalt slab, threshold piano keys, centreline dashes,
// edge lights and a PAPI pair that tells you if the glidepath is right.
function drawRunway(ctx, route, cam, runwayY, plane, time) {
  const z0 = RUNWAY_Z, z1 = RUNWAY_Z + RUNWAY_LENGTH;
  if (z1 < cam.z || z0 > cam.z + 6500) return;
  const corners = [
    cam.project(-RUNWAY_HALF_WIDTH, runwayY, z0), cam.project(RUNWAY_HALF_WIDTH, runwayY, z0),
    cam.project(RUNWAY_HALF_WIDTH, runwayY, z1), cam.project(-RUNWAY_HALF_WIDTH, runwayY, z1),
  ];
  if (corners.some(c => !c)) return;
  ctx.beginPath();
  corners.forEach((c, i) => i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y));
  ctx.closePath();
  ctx.fillStyle = route.id === 'harbor' ? '#232c38' : '#3c4148';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2; ctx.stroke();

  const quad = (x0, x1, za, zb, fill) => {
    const pts = [cam.project(x0, runwayY + 0.4, za), cam.project(x1, runwayY + 0.4, za),
                 cam.project(x1, runwayY + 0.4, zb), cam.project(x0, runwayY + 0.4, zb)];
    if (pts.some(p => !p)) return;
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  };
  // Threshold piano keys + touchdown blocks.
  for (let i = -3; i <= 3; i++) if (i !== 0) quad(i * 8 - 2.4, i * 8 + 2.4, z0 + 14, z0 + 74, '#f4f6f8');
  quad(-13, -8, z0 + 150, z0 + 205, '#e8ecf0');
  quad(8, 13, z0 + 150, z0 + 205, '#e8ecf0');
  // Centreline dashes marching away.
  for (let z = z0 + 90; z < z1 - 40; z += 90) quad(-1.1, 1.1, z, z + 42, 'rgba(255,255,255,0.9)');
  // Edge lights, brighter at night, with a soft halo each.
  for (let z = z0; z <= z1; z += 75) {
    for (const side of [-1, 1]) {
      const p = cam.project(side * (RUNWAY_HALF_WIDTH + 4), runwayY + 1.5, z);
      if (!p) continue;
      const r = Math.max(1.2, 2.6 * p.s);
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,214,130,0.20)'; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd682'; ctx.fill();
    }
  }
  // PAPI: two red / two white means you are on the glidepath.
  const glide = plane.y - runwayY - Math.max(0, (z0 - plane.z)) * 0.052;
  for (let i = 0; i < 4; i++) {
    const p = cam.project(-RUNWAY_HALF_WIDTH - 16 - i * 7, runwayY + 2, z0 + 130);
    if (!p) continue;
    const whites = glide > 26 ? 4 : glide > 8 ? 3 : glide > -8 ? 2 : glide > -26 ? 1 : 0;
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.6, 3 * p.s), 0, Math.PI * 2);
    ctx.fillStyle = i < whites ? '#ffffff' : '#ff4444';
    ctx.fill();
  }
  void time;
}

// Storm gates: glowing rings with a number flag; the next one pulses and
// throws a faint guide beam so the eye always knows where the line goes.
function drawGates(ctx, route, cam, gates, time) {
  const sorted = [...gates].sort((a, b) => b.z - a.z);
  for (const gate of sorted) {
    if (gate.z < cam.z + 20 || gate.z > cam.z + 6200) continue;
    const p = cam.project(gate.x, gate.y, gate.z);
    if (!p) continue;
    const rx = gate.radius * p.s, ry = gate.radius * p.s * 0.94;
    if (rx < 3) continue;
    const isNext = gate.state === 'next';
    const done = gate.state === 'cleared';
    const missed = gate.state === 'missed';
    const pulse = isNext ? 1 + Math.sin(time * 4.2) * 0.045 : 1;
    ctx.save();
    if (isNext) {
      const beam = ctx.createLinearGradient(p.x, p.y, VIEW_W / 2, VIEW_H * 0.72);
      beam.addColorStop(0, 'rgba(255,224,138,0.20)');
      beam.addColorStop(1, 'rgba(255,224,138,0)');
      ctx.strokeStyle = beam;
      ctx.lineWidth = Math.max(2, rx * 0.10);
      ctx.setLineDash([10, 14]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(VIEW_W / 2, VIEW_H * 0.72); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
    ctx.fillStyle = done ? 'rgba(110,255,170,0.10)' : missed ? 'rgba(255,90,90,0.05)' : 'rgba(255,190,90,0.10)';
    ctx.fill();
    ctx.lineWidth = Math.max(2.5, rx * 0.095);
    ctx.strokeStyle = done ? '#6effaa' : missed ? 'rgba(255,110,110,0.55)' : isNext ? route.gateNext : route.gate;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = isNext ? 26 : 12;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Inner rim + chevrons pointing through the ring.
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx * 0.86 * pulse, ry * 0.86 * pulse, 0, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, rx * 0.02);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.stroke();
    if (rx > 26) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (const a of [Math.PI / 2, -Math.PI / 2]) {
        const cxp = p.x + Math.cos(a) * rx * 0.93, cyp = p.y + Math.sin(a) * ry * 0.93;
        ctx.beginPath();
        ctx.moveTo(cxp - rx * 0.09, cyp);
        ctx.lineTo(cxp + rx * 0.09, cyp);
        ctx.lineTo(cxp, cyp + (a > 0 ? -rx * 0.11 : rx * 0.11));
        ctx.closePath(); ctx.fill();
      }
      // Number flag on top of the ring.
      const fw = Math.max(20, rx * 0.42), fh = fw * 0.62;
      ctx.fillStyle = isNext ? '#ffb347' : 'rgba(20,30,48,0.85)';
      ctx.beginPath();
      ctx.roundRect(p.x - fw / 2, p.y - ry * pulse - fh - 4, fw, fh, 4);
      ctx.fill();
      ctx.fillStyle = isNext ? '#40260a' : '#ffd9a0';
      ctx.font = `700 ${Math.round(fh * 0.72)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(gate.index + 1), p.x, p.y - ry * pulse - fh / 2 - 3);
    }
    ctx.restore();
  }
}

// Wind made visible: fast streaks slanting the way the gust is pushing.
function drawGustStreaks(ctx, wind, time, strength) {
  if (Math.abs(wind.push) < 3) return;
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${0.16 + strength * 0.22})`;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const dir = Math.sign(wind.push);
  for (let i = 0; i < 34; i++) {
    const seed = scatterHash(i, 991);
    const speed = 620 + seed * 520;
    const x = ((seed * VIEW_W * 2 + time * speed * dir) % (VIEW_W + 320) + VIEW_W + 320) % (VIEW_W + 320) - 160;
    const y = 90 + scatterHash(i, 992) * 430 + Math.sin(time * 3 + i) * 9;
    const len = 46 + seed * 90;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len * dir, y + len * 0.08 * (wind.lift >= 0 ? -1 : 1));
    ctx.stroke();
  }
  ctx.restore();
}

// The aircraft, chase view from behind and slightly above: cream fuselage,
// orange cheatline, glass canopy, nav lights, prop blur at the nose.
export function drawPlane(ctx, plane, route, time) {
  const cx = VIEW_W / 2, cy = 476 - plane.pitch * 90;
  const bank = plane.roll;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(bank * 0.92);
  const night = route.id === 'harbor';
  const body = night ? '#c9d4e2' : '#f6ead2';
  const bodyShade = night ? '#8fa3ba' : '#d9c49c';
  const accent = '#e86a2a';
  const flex = Math.abs(bank) * 16; // wings bend a little under load

  // Soft shadow blob is drawn by the caller on the ground; here: exhaust puffs.
  if (plane.throttle > 0.25) {
    for (let i = 0; i < 5; i++) {
      const t = (time * 2.4 + i / 5) % 1;
      ctx.beginPath();
      ctx.ellipse(-14 - t * 26, 66 + t * 66, 5 + t * 15, 4 + t * 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(235,240,245,${0.20 * (1 - t)})`;
      ctx.fill();
    }
  }

  const wing = (side) => {
    ctx.beginPath();
    ctx.moveTo(side * 26, -6);
    ctx.quadraticCurveTo(side * 150, -20 - flex, side * 238, -30 - flex * 1.7);
    ctx.lineTo(side * 246, -14 - flex * 1.7);
    ctx.quadraticCurveTo(side * 150, 6 - flex, side * 30, 26);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -40, 0, 30);
    g.addColorStop(0, body); g.addColorStop(1, bodyShade);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(70,50,30,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
    // Orange tip + aileron hinge line + registration-ish stripe.
    ctx.beginPath();
    ctx.moveTo(side * 196, -26 - flex * 1.45);
    ctx.lineTo(side * 238, -30 - flex * 1.7);
    ctx.lineTo(side * 246, -14 - flex * 1.7);
    ctx.lineTo(side * 200, -8 - flex * 1.3);
    ctx.closePath(); ctx.fillStyle = accent; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side * 60, 14 - flex * 0.3);
    ctx.quadraticCurveTo(side * 150, 0 - flex, side * 228, -12 - flex * 1.6);
    ctx.strokeStyle = 'rgba(70,50,30,0.4)'; ctx.lineWidth = 1.4; ctx.stroke();
  };
  wing(-1); wing(1);

  // Tailplane + fin.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 10, 92);
    ctx.lineTo(side * 88, 78);
    ctx.lineTo(side * 92, 90);
    ctx.lineTo(side * 12, 106);
    ctx.closePath();
    ctx.fillStyle = bodyShade; ctx.fill();
    ctx.strokeStyle = 'rgba(70,50,30,0.35)'; ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-4, 66); ctx.quadraticCurveTo(0, 18, 5, 60);
  ctx.lineTo(9, 104); ctx.lineTo(-9, 104);
  ctx.closePath();
  ctx.fillStyle = accent; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TW', 0, 88);

  // Fuselage teardrop, nose away from us at the top.
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.bezierCurveTo(30, -104, 38, -58, 34, -6);
  ctx.bezierCurveTo(31, 44, 18, 92, 7, 112);
  ctx.lineTo(-7, 112);
  ctx.bezierCurveTo(-18, 92, -31, 44, -34, -6);
  ctx.bezierCurveTo(-38, -58, -30, -104, 0, -118);
  ctx.closePath();
  const fg = ctx.createLinearGradient(-36, 0, 36, 0);
  fg.addColorStop(0, bodyShade); fg.addColorStop(0.42, body);
  fg.addColorStop(0.62, '#ffffff'); fg.addColorStop(1, bodyShade);
  ctx.fillStyle = fg; ctx.fill();
  ctx.strokeStyle = 'rgba(70,50,30,0.4)'; ctx.lineWidth = 1.6; ctx.stroke();
  // Cheatlines running down each flank.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 24, -88);
    ctx.bezierCurveTo(side * 34, -40, side * 30, 30, side * 12, 100);
    ctx.strokeStyle = accent; ctx.lineWidth = 5; ctx.stroke();
  }
  // Canopy glass with a sky reflection streak; warm glow at night.
  ctx.beginPath();
  ctx.ellipse(0, -46, 21, 44, 0, 0, Math.PI * 2);
  const cg = ctx.createLinearGradient(-20, -90, 20, 0);
  if (night) { cg.addColorStop(0, '#3d5a7d'); cg.addColorStop(0.6, '#16283f'); cg.addColorStop(1, '#0c1a2c'); }
  else { cg.addColorStop(0, '#bfe0f2'); cg.addColorStop(0.55, '#4d7fa8'); cg.addColorStop(1, '#274b6b'); }
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = 'rgba(30,40,60,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-7, -62, 6, 24, 0.24, 0, Math.PI * 2);
  ctx.fillStyle = night ? 'rgba(255,205,130,0.35)' : 'rgba(255,255,255,0.5)';
  ctx.fill();
  // Pilot helmet hint inside the glass.
  ctx.beginPath(); ctx.arc(0, -34, 9, 0, Math.PI * 2);
  ctx.fillStyle = night ? '#5a4632' : '#7a5a3a'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, -38, 9, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#e8e2d4'; ctx.fill();

  // Propeller blur disc at the nose + spinner.
  ctx.beginPath();
  ctx.ellipse(0, -116, 74, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(40,44,52,${0.10 + plane.throttle * 0.16})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(40,44,52,${0.16 + plane.throttle * 0.2})`;
  ctx.lineWidth = 2; ctx.stroke();
  const bladeA = time * (14 + plane.throttle * 40);
  ctx.strokeStyle = 'rgba(30,32,38,0.55)';
  ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(Math.cos(bladeA) * -70, -116 + Math.sin(bladeA) * 11);
  ctx.lineTo(Math.cos(bladeA) * 70, -116 - Math.sin(bladeA) * 11);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -116, 8, 0, Math.PI * 2);
  ctx.fillStyle = accent; ctx.fill();

  // Navigation lights: red left, green right, white tail strobe.
  const blink = (time % 1.1) < 0.09;
  const lamp = (x, y, colour, r) => {
    ctx.beginPath(); ctx.arc(x, y, r * 3.1, 0, Math.PI * 2);
    ctx.fillStyle = colour.replace('1)', '0.22)'); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = colour; ctx.fill();
  };
  lamp(-244, -20 - flex * 1.7, 'rgba(255,60,60,1)', 4);
  lamp(244, -20 - flex * 1.7, 'rgba(60,255,130,1)', 4);
  if (blink) lamp(0, 112, 'rgba(255,255,255,1)', 3.4);
  ctx.restore();
}

// Full scene pass. `view` bundles everything the frame needs so main.js stays
// about state and input, not pixels.
export function drawScene(ctx, view) {
  const { route, plane, gates, runwayY, wind, time } = view;
  const cam = makeCamera(plane);
  ctx.save();
  // Roll the world gently against the bank so turns feel like turns.
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.rotate(-plane.roll * 0.34);
  ctx.translate(-VIEW_W / 2, -VIEW_H / 2);
  const { sunX } = drawSky(ctx, route, cam, time);
  drawClouds(ctx, route, cam, time);
  drawTerrain(ctx, route, cam, runwayY, sunX, time);
  drawScatter(ctx, route, cam, runwayY, time);
  drawRunway(ctx, route, cam, runwayY, plane, time);
  drawGates(ctx, route, cam, gates, time);
  // Aircraft ground shadow: a soft ellipse tracking height above terrain.
  const groundH = groundAt(route, plane.x, plane.z + 60, runwayY);
  const sp = cam.project(plane.x, groundH, plane.z + 60);
  if (sp && plane.y - groundH < 420) {
    const k = Math.max(0.15, 1 - (plane.y - groundH) / 460);
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y, Math.min(200, 120 * sp.s * k + 14), Math.min(36, 26 * sp.s * k + 4), 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(10,18,26,${0.34 * k})`;
    ctx.fill();
  }
  ctx.restore();
  drawGustStreaks(ctx, wind, time, Math.min(1, Math.abs(wind.push) / 26));
  drawPlane(ctx, plane, route, time);
  // Vignette to seat the eye in the middle of the frame.
  const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(4,8,16,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}
