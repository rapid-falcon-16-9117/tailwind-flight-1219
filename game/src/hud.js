// hud.js — everything the pilot reads: big ALT / SPD / HDG blocks, a compass
// strip, speed and altitude tapes, and a lit instrument panel along the
// bottom with artificial horizon, altimeter, airspeed, the wind arrow and
// gust meter (the heart of TAILWIND), throttle and fuel.

import { VIEW_W, VIEW_H } from './render.js';

const INK = '#eaf6ff';
const DIM = 'rgba(190,220,245,0.75)';
const AMBER = '#ffb347';
const PANEL = 'rgba(8,16,28,0.78)';

function panelBox(ctx, x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,240,0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 13, colour = DIM, align = 'center', weight = 700) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

// One round gauge with tick ring, needle and a digital window under the hub.
function roundGauge(ctx, cx, cy, r, frac, title, digital, dangerFrom = null) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0d1a2a'; ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,245,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * i / 10;
    const inner = i % 5 === 0 ? r * 0.78 : r * 0.86;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
    ctx.strokeStyle = dangerFrom !== null && i / 10 >= dangerFrom ? '#ff6b5e' : DIM;
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.stroke();
  }
  if (dangerFrom !== null) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.90, a0 + (a1 - a0) * dangerFrom, a1);
    ctx.strokeStyle = 'rgba(255,107,94,0.8)'; ctx.lineWidth = 3.4; ctx.stroke();
  }
  const na = a0 + (a1 - a0) * Math.max(0, Math.min(1, frac));
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(na) * r * 0.18, cy - Math.sin(na) * r * 0.18);
  ctx.lineTo(cx + Math.cos(na) * r * 0.80, cy + Math.sin(na) * r * 0.80);
  ctx.strokeStyle = '#ffd682'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#dfeaf4'; ctx.fill();
  label(ctx, title, cx, cy - r * 0.52, 11, DIM);
  label(ctx, digital, cx, cy + r * 0.55, 15, INK);
}

// Artificial horizon: sky/ground ball that rolls and pitches with the plane.
function horizonBall(ctx, cx, cy, r, roll, pitch) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const off = pitch * r * 1.5;
  ctx.fillStyle = '#3d7ab5';
  ctx.fillRect(-r * 1.6, -r * 1.6 + off, r * 3.2, r * 1.6);
  ctx.fillStyle = '#7a5a34';
  ctx.fillRect(-r * 1.6, off, r * 3.2, r * 1.6);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-r * 1.6, off - 1.2, r * 3.2, 2.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  for (const k of [-0.45, -0.22, 0.22, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, off + k * r);
    ctx.lineTo(r * 0.34, off + k * r);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(160,210,245,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  // Fixed aircraft symbol in the middle of the ball.
  ctx.strokeStyle = '#ffd682'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy);
  ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy);
  ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd682'; ctx.fill();
  label(ctx, 'ATTITUDE', cx, cy - r - 11, 11, DIM);
}

// The wind instrument: an arrow showing which way the gust shoves you and a
// bar meter of its strength. Green calm, amber working, red fighting you.
function windInstrument(ctx, x, y, w, wind, time) {
  label(ctx, 'WIND — GUST PUSH', x + w / 2, y, 12, DIM);
  const strength = Math.min(1, Math.abs(wind.push) / 30);
  const dir = Math.sign(wind.push) || 1;
  const cy = y + 30;
  // Arrow shaft + head, length and colour by strength.
  const colour = strength < 0.18 ? '#6effaa' : strength < 0.55 ? AMBER : '#ff6b5e';
  const len = 18 + strength * (w / 2 - 34);
  const cx = x + w / 2;
  ctx.strokeStyle = colour; ctx.fillStyle = colour;
  ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - dir * len, cy);
  ctx.lineTo(cx + dir * len, cy);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + dir * (len + 15), cy);
  ctx.lineTo(cx + dir * len, cy - 9);
  ctx.lineTo(cx + dir * len, cy + 9);
  ctx.closePath(); ctx.fill();
  // Gust meter bar under the arrow.
  const bw = w - 16, bx = x + 8, by = cy + 24;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, 11, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill();
  if (strength > 0.01) {
    ctx.beginPath(); ctx.roundRect(bx, by, bw * strength, 11, 5);
    ctx.fillStyle = colour; ctx.fill();
  }
  const knots = Math.round(Math.abs(wind.push) * 1.94);
  const word = strength < 0.18 ? 'CALM AIR' : strength < 0.55 ? `GUSTING ${dir > 0 ? '→' : '←'} ${knots} KT` : `STORM PUSH ${dir > 0 ? '→' : '←'} ${knots} KT`;
  const flash = strength >= 0.55 && (time % 0.8) < 0.45;
  label(ctx, word, cx, by + 24, 13, flash ? '#ff8a7a' : colour);
}

// Vertical tape (speed on the left, altitude on the right) with a window.
function tape(ctx, x, y, h, value, step, title, unit, colour) {
  panelBox(ctx, x, y, 86, h, 10);
  label(ctx, title, x + 43, y + 16, 12, DIM);
  const cy = y + h / 2 + 8;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, y + 28, 78, h - 40, 8); ctx.clip();
  const pxPerUnit = (h - 60) / (step * 6);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < 0) continue;
    const ty = cy - (v - value) * pxPerUnit;
    if (ty < y + 30 || ty > y + h - 14) continue;
    ctx.fillStyle = DIM;
    ctx.fillRect(x + 8, ty - 1, 12, 2);
    label(ctx, String(v), x + 52, ty, 13, DIM);
  }
  ctx.restore();
  // Current-value window with a pointer notch.
  ctx.beginPath(); ctx.roundRect(x + 6, cy - 17, 74, 34, 7);
  ctx.fillStyle = '#12263e'; ctx.fill();
  ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.stroke();
  label(ctx, `${Math.round(value)}`, x + 40, cy - 2, 21, INK);
  label(ctx, unit, x + 40, cy + 12, 10, DIM);
}

export function drawHud(ctx, s) {
  const { plane, route, score, gatesCleared, gateTotal, elapsed, wind, fuel, message, time } = s;
  const altFt = Math.max(0, plane.y * 3.281);
  const spdKt = plane.speed * 1.944;
  const hdg = ((route.baseHeading + plane.headingOffset) % 360 + 360) % 360;

  // --- Top strip: route, compass, score block ------------------------------
  panelBox(ctx, 18, 14, 300, 58);
  label(ctx, 'TAILWIND', 34, 34, 21, INK, 'left', 800);
  label(ctx, route.name, 34, 56, 13, AMBER, 'left');
  label(ctx, `GATES ${gatesCleared}/${gateTotal}`, 302, 34, 17, INK, 'right');
  label(ctx, `SCORE ${score}`, 302, 56, 13, DIM, 'right');

  // Compass strip across the top centre.
  const cw = 430, cx0 = VIEW_W / 2 - cw / 2;
  panelBox(ctx, cx0, 14, cw, 58);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(cx0 + 6, 18, cw - 12, 50, 8); ctx.clip();
  const pxPerDeg = cw / 90;
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = VIEW_W / 2 + (Math.round(hdg / 5) * 5 + d - hdg) * pxPerDeg;
    if (x < cx0 + 8 || x > cx0 + cw - 8) continue;
    const major = deg % 30 === 0;
    ctx.fillStyle = major ? INK : DIM;
    ctx.fillRect(x - 1, 52, 2, major ? 13 : 8);
    if (major) {
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      label(ctx, names[deg] || String(deg / 10).padStart(2, '0'), x, 38, 15, major ? INK : DIM);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(VIEW_W / 2 - 8, 16); ctx.lineTo(VIEW_W / 2 + 8, 16); ctx.lineTo(VIEW_W / 2, 27);
  ctx.closePath(); ctx.fillStyle = AMBER; ctx.fill();
  label(ctx, `HDG ${String(Math.round(hdg)).padStart(3, '0')}°`, VIEW_W / 2, 84, 15, INK);

  // Big ALT / SPD readouts top-right, readable at thumbnail size.
  panelBox(ctx, VIEW_W - 318, 14, 300, 58);
  label(ctx, 'ALT', VIEW_W - 292, 30, 12, DIM, 'left');
  label(ctx, `${Math.round(altFt).toLocaleString('en-US')} FT`, VIEW_W - 292, 54, 23, INK, 'left', 800);
  label(ctx, 'SPD', VIEW_W - 158, 30, 12, DIM, 'left');
  label(ctx, `${Math.round(spdKt)} KT`, VIEW_W - 158, 54, 23, spdKt < 58 ? '#ff8a7a' : INK, 'left', 800);
  const vs = plane.vspeed;
  label(ctx, vs >= 0 ? `▲ ${Math.round(vs * 197)}` : `▼ ${Math.round(-vs * 197)}`,
    VIEW_W - 34, 54, 14, vs >= 0 ? '#6effaa' : AMBER, 'right');

  // --- Side tapes ------------------------------------------------------------
  tape(ctx, 18, 210, 250, spdKt, 10, 'AIRSPEED', 'KNOTS', spdKt < 58 ? '#ff6b5e' : AMBER);
  tape(ctx, VIEW_W - 104, 210, 250, altFt, 200, 'ALTITUDE', 'FEET', '#6ee7ff');

  // --- Bottom instrument panel ----------------------------------------------
  const py = VIEW_H - 128;
  panelBox(ctx, 128, py, VIEW_W - 256, 114, 14);
  horizonBall(ctx, 238, py + 62, 40, plane.roll, plane.pitch);
  roundGauge(ctx, 356, py + 60, 42, spdKt / 200, 'KNOTS', `${Math.round(spdKt)}`, 0.29);
  roundGauge(ctx, 472, py + 60, 42, (altFt % 1000) / 1000, 'ALT ×1000', `${Math.round(altFt)}`);
  windInstrument(ctx, 540, py + 22, 230, wind, time);

  // Throttle + fuel bars on the right of the panel.
  const bx = 800, bw = 150;
  label(ctx, 'THROTTLE', bx, py + 26, 12, DIM, 'left');
  ctx.beginPath(); ctx.roundRect(bx, py + 36, bw, 13, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill();
  ctx.beginPath(); ctx.roundRect(bx, py + 36, bw * plane.throttle, 13, 6);
  ctx.fillStyle = AMBER; ctx.fill();
  label(ctx, `${Math.round(plane.throttle * 100)}%`, bx + bw + 10, py + 43, 14, INK, 'left');
  label(ctx, 'FUEL', bx, py + 68, 12, DIM, 'left');
  ctx.beginPath(); ctx.roundRect(bx, py + 78, bw, 13, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill();
  ctx.beginPath(); ctx.roundRect(bx, py + 78, bw * Math.max(0, fuel), 13, 6);
  ctx.fillStyle = fuel < 0.22 ? '#ff6b5e' : '#6effaa'; ctx.fill();
  label(ctx, `${Math.round(fuel * 100)}%`, bx + bw + 10, py + 85, 14, fuel < 0.22 ? '#ff8a7a' : INK, 'left');

  // Clock + next-gate distance, far right of the panel.
  const mm = Math.floor(elapsed / 60), ss = Math.floor(elapsed % 60);
  label(ctx, 'TIME', 1042, py + 26, 12, DIM, 'left');
  label(ctx, `${mm}:${String(ss).padStart(2, '0')}`, 1042, py + 48, 22, INK, 'left', 800);
  label(ctx, s.nextLabel, 1042, py + 80, 13, AMBER, 'left');

  // --- Centre messages & warnings -------------------------------------------
  if (message && message.until > time) {
    const age = message.until - time;
    ctx.save();
    ctx.globalAlpha = Math.min(1, age / 0.4);
    panelBox(ctx, VIEW_W / 2 - 230, 108, 460, 52, 12);
    label(ctx, message.text, VIEW_W / 2, 134, 24, message.colour || INK, 'center', 800);
    ctx.restore();
  }
  if (s.stall && (time % 0.7) < 0.45) {
    panelBox(ctx, VIEW_W / 2 - 130, 172, 260, 44, 10);
    label(ctx, '⚠ STALL — NOSE DOWN', VIEW_W / 2, 194, 20, '#ff8a7a', 'center', 800);
  } else if (s.lowFuel && (time % 1.1) < 0.7) {
    panelBox(ctx, VIEW_W / 2 - 130, 172, 260, 44, 10);
    label(ctx, 'LOW FUEL — LAND SOON', VIEW_W / 2, 194, 19, AMBER, 'center', 800);
  }
}
