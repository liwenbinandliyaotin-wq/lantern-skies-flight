// Canvas pseudo-3D renderer: a chase camera behind the lantern plane,
// painter-sorted terrain quads, projected houses / trees / rings, and a
// hand-drawn instrument panel. All art is code; nothing is loaded.
import { clamp, lerp, wrapAngle, latticeHash } from './random.js';
import { terrainHeight, riverX, onRunway, RUNWAY, LIGHTHOUSE, VILLAGE } from './course.js';
import { knots, feet, headingDegrees, STALL_SPEED } from './physics.js';

export const W = 1280, H = 800;
const FOCAL = 860;

export function makeCamera(flight) {
  const fx = Math.sin(flight.heading), fz = -Math.cos(flight.heading);
  return {
    x: flight.x - fx * 34, y: flight.y + 11, z: flight.z - fz * 34,
    fx, fz, rx: Math.cos(flight.heading), rz: Math.sin(flight.heading),
    horizon: H * 0.44 + flight.pitch * 430,
    roll: flight.roll,
  };
}

export function project(cam, x, y, z, clampDepth = false) {
  const dx = x - cam.x, dz = z - cam.z;
  let depth = dx * cam.fx + dz * cam.fz;
  if (depth < 5) {
    // Only quads just under the camera clamp (frame-edge ground); anything
    // well behind must vanish or it floods the sky.
    if (!clampDepth || depth < -170) return null;
    depth = 5;
  }
  const side = dx * cam.rx + dz * cam.rz;
  let sx = W / 2 + (side / depth) * FOCAL;
  let sy = cam.horizon - ((y - cam.y) / depth) * FOCAL;
  // The world tilts against the bank.
  const a = -cam.roll * 0.62, cx = W / 2, cy = H * 0.52;
  const cos = Math.cos(a), sin = Math.sin(a);
  const ox = sx - cx, oy = sy - cy;
  sx = cx + ox * cos - oy * sin;
  sy = cy + ox * sin + oy * cos;
  return { x: sx, y: sy, depth, scale: FOCAL / depth };
}

const mix = (c1, c2, t) => [
  Math.round(lerp(c1[0], c2[0], t)), Math.round(lerp(c1[1], c2[1], t)), Math.round(lerp(c1[2], c2[2], t)),
];
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const HAZE = [238, 183, 140];

function drawSky(ctx, flight, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, '#2b2a5e');
  g.addColorStop(0.34, '#6d4a7d');
  g.addColorStop(0.58, '#c96f5e');
  g.addColorStop(0.78, '#f2a65e');
  g.addColorStop(1, '#f7c873');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Stars fading out of the upper sky.
  ctx.save();
  for (let i = 0; i < 90; i++) {
    const sx = (latticeHash(i, 3, 99) * W * 1.4 + flight.heading * -160) % W;
    const sy = latticeHash(i, 8, 99) * H * 0.3;
    ctx.globalAlpha = 0.55 * (1 - sy / (H * 0.32)) * (0.6 + 0.4 * Math.sin(t * 1.7 + i));
    ctx.fillStyle = '#fff4d6';
    ctx.fillRect((sx + W) % W, sy, 2, 2);
  }
  ctx.restore();

  // The rising sun sits east-north-east; it slides across the canopy as you turn.
  const sunBearing = 1.15;
  const rel = wrapAngle(sunBearing - flight.heading);
  if (Math.abs(rel) < 1.25) {
    const sx = W / 2 + Math.tan(rel) * FOCAL * 0.72;
    const sy = H * 0.44 + flight.pitch * 430 - 66;
    const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 340);
    glow.addColorStop(0, 'rgba(255,236,180,0.95)');
    glow.addColorStop(0.16, 'rgba(255,190,105,0.55)');
    glow.addColorStop(1, 'rgba(255,160,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 350, sy - 350, 700, 700);
    ctx.beginPath(); ctx.arc(sx, sy, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3c4'; ctx.fill();
  }
  drawMountains(ctx, flight);
}

function drawMountains(ctx, flight) {
  const layers = [
    { base: 0.455, amp: 92, color: 'rgba(88,62,110,0.75)', par: 210, seed: 5 },
    { base: 0.475, amp: 64, color: 'rgba(66,52,92,0.9)', par: 330, seed: 11 },
  ];
  for (const layer of layers) {
    ctx.beginPath();
    ctx.moveTo(-20, H);
    for (let sx = -20; sx <= W + 20; sx += 16) {
      const world = (sx / W + flight.heading * layer.par / W) * 9 + layer.seed;
      const ridge = Math.abs(Math.sin(world * 1.7)) * 0.62 + Math.abs(Math.sin(world * 4.3 + 2)) * 0.38;
      const sy = H * layer.base + flight.pitch * 430 - ridge * layer.amp + Math.sin(world * 11) * 4;
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(W + 20, H);
    ctx.closePath();
    ctx.fillStyle = layer.color;
    ctx.fill();
    // Snow-kissed rim light on the far ridge.
    if (layer.seed === 5) {
      ctx.strokeStyle = 'rgba(255,205,150,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

const FIELD_COLORS = [
  [104, 138, 72], [128, 154, 78], [88, 122, 66], [166, 156, 84],
  [196, 168, 92], [76, 110, 70], [142, 140, 78], [112, 130, 86],
];

function groundColor(x, z, h, seed) {
  const riverDist = Math.abs(x - riverX(z));
  if (riverDist < 46) return [86, 150, 168]; // dawn water
  if (riverDist < 66) return [196, 178, 128]; // sandy bank
  const patch = Math.floor(latticeHash(Math.floor(x / 230), Math.floor(z / 230), seed + 31) * FIELD_COLORS.length);
  let c = FIELD_COLORS[patch];
  if (h > 150) c = mix(c, [96, 96, 108], clamp((h - 150) / 220, 0, 0.75));
  else if (h > 78) c = mix(c, [70, 102, 66], 0.45);
  const villageDist = Math.hypot(x - VILLAGE.x, z - VILLAGE.z);
  if (villageDist < VILLAGE.radius) c = mix(c, [150, 128, 96], 0.35);
  return c;
}

function drawTerrain(ctx, cam, flight, course, t) {
  const step = 88, radius = 1700;
  const cx0 = Math.round(flight.x / step) * step;
  const cz0 = Math.round(flight.z / step) * step;
  const quads = [];
  for (let gx = cx0 - radius; gx < cx0 + radius; gx += step) {
    for (let gz = cz0 - radius; gz < cz0 + radius; gz += step) {
      const corners = [[gx, gz], [gx + step, gz], [gx + step, gz + step], [gx, gz + step]];
      const pts = [];
      let depthSum = 0, ok = true, hSum = 0;
      for (const [x, z] of corners) {
        const h = terrainHeight(x, z, course.seed);
        hSum += h;
        const p = project(cam, x, h, z, true);
        if (!p) { ok = false; break; }
        pts.push(p); depthSum += p.depth;
      }
      if (!ok) continue;
      const depth = depthSum / 4;
      if (depth > 2600) continue;
      quads.push({ pts, depth, x: gx + step / 2, z: gz + step / 2, h: hSum / 4 });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);
  for (const q of quads) {
    let c = groundColor(q.x, q.z, q.h, course.seed);
    // River glint: a moving sparkle where water catches the sun.
    const isWater = Math.abs(q.x - riverX(q.z)) < 46;
    if (isWater) {
      const sparkle = 0.5 + 0.5 * Math.sin(t * 2.2 + q.x * 0.05 + q.z * 0.11);
      c = mix(c, [255, 214, 150], sparkle * 0.45);
    }
    const hazeT = clamp((q.depth - 500) / 1900, 0, 0.82);
    // Per-quad tint jitter breaks the checkerboard into ploughed texture.
    const jitter = 0.92 + latticeHash(Math.round(q.x / step), Math.round(q.z / step), course.seed + 53) * 0.16;
    c = c.map((v) => clamp(Math.round(v * jitter), 0, 255));
    ctx.beginPath();
    ctx.moveTo(q.pts[0].x, q.pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(q.pts[i].x, q.pts[i].y);
    ctx.closePath();
    ctx.fillStyle = css(mix(c, HAZE, hazeT));
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

function poly(ctx, pts, fill, stroke) {
  if (pts.some((p) => !p)) return false;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  return true;
}

function drawRunway(ctx, cam, t) {
  const hw = RUNWAY.width / 2, hl = RUNWAY.length / 2, y = 5.2;
  const corners = [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([x, z]) => project(cam, x, y, z));
  if (!poly(ctx, corners, '#3d3a44')) return;
  // Apron glow strip + threshold bars + centreline dashes.
  for (let i = -4; i <= 4; i++) {
    const a = project(cam, i * 4.6 - 1.6, y + 0.2, hl - 26), b = project(cam, i * 4.6 + 1.6, y + 0.2, hl - 26);
    const c = project(cam, i * 4.6 + 1.6, y + 0.2, hl - 6), d = project(cam, i * 4.6 - 1.6, y + 0.2, hl - 6);
    poly(ctx, [a, b, c, d], 'rgba(245,240,225,0.92)');
  }
  for (let z = -hl + 50; z < hl - 40; z += 62) {
    const a = project(cam, -1.7, y + 0.2, z), b = project(cam, 1.7, y + 0.2, z);
    const c = project(cam, 1.7, y + 0.2, z + 30), d = project(cam, -1.7, y + 0.2, z + 30);
    poly(ctx, [a, b, c, d], 'rgba(250,226,160,0.95)');
  }
  // Edge lanterns: the strip is lit like a festival path.
  for (let z = -hl; z <= hl; z += 46) {
    for (const side of [-1, 1]) {
      const p = project(cam, side * (hw + 7), y + 3.4, z);
      if (!p || p.depth > 2200) continue;
      const r = clamp(2.6 * p.scale, 1.2, 7);
      const flicker = 0.82 + 0.18 * Math.sin(t * 3.1 + z * 0.2 + side);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4.2);
      glow.addColorStop(0, `rgba(255,205,120,${0.85 * flicker})`);
      glow.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawHouse(ctx, cam, house, seed) {
  const base = terrainHeight(house.x, house.z, seed);
  const cos = Math.cos(house.rot), sin = Math.sin(house.rot);
  const corner = (lx, lz, ly) => project(cam,
    house.x + lx * cos - lz * sin, base + ly, house.z + lx * sin + lz * cos);
  const hw = house.w / 2, hd = house.d / 2, hh = house.h;
  const b = [corner(-hw, -hd, 0), corner(hw, -hd, 0), corner(hw, hd, 0), corner(-hw, hd, 0)];
  const e = [corner(-hw, -hd, hh), corner(hw, -hd, hh), corner(hw, hd, hh), corner(-hw, hd, hh)];
  const ridgeY = hh + house.w * 0.34;
  const r1 = corner(0, -hd - 2, ridgeY), r2 = corner(0, hd + 2, ridgeY);
  if ([...b, ...e, r1, r2].some((p) => !p)) return;
  const depth = e[0].depth;
  const hazeT = clamp((depth - 500) / 1800, 0, 0.8);
  const wall = css(mix(mix([232, 214, 182], [198, 168, 138], house.tone), HAZE, hazeT));
  const wallDark = css(mix(mix([196, 172, 140], [164, 138, 112], house.tone), HAZE, hazeT));
  const roof = css(mix(mix([150, 70, 56], [116, 58, 66], house.tone), HAZE, hazeT));
  poly(ctx, [b[1], b[2], e[2], e[1]], wallDark);
  poly(ctx, [b[2], b[3], e[3], e[2]], wall);
  poly(ctx, [b[0], b[1], e[1], e[0]], wallDark);
  poly(ctx, [b[3], b[0], e[0], e[3]], wall);
  poly(ctx, [e[0], e[1], r1], roof);
  poly(ctx, [e[2], e[3], r2], roof);
  poly(ctx, [e[1], e[2], r2, r1], roof);
  poly(ctx, [e[3], e[0], r1, r2], css(mix([128, 60, 52], HAZE, hazeT)));
  // Lit windows: someone is awake for the dawn flight.
  if (depth < 1500) {
    ctx.fillStyle = 'rgba(255,204,110,0.95)';
    for (let i = 0; i < 3; i++) {
      const wx = -hw * 0.55 + i * hw * 0.55;
      const p = corner(wx, hd + 0.4, hh * 0.52);
      if (p) ctx.fillRect(p.x - 1.6 * p.scale, p.y - 2.2 * p.scale, 3.2 * p.scale, 4.4 * p.scale);
    }
  }
}

function drawTree(ctx, cam, tree, seed) {
  const base = terrainHeight(tree.x, tree.z, seed);
  const p = project(cam, tree.x, base, tree.z);
  if (!p || p.depth > 2100) return;
  const hgt = 30 * tree.s * p.scale;
  if (hgt < 3) return;
  const hazeT = clamp((p.depth - 500) / 1800, 0, 0.8);
  ctx.fillStyle = css(mix([92, 64, 44], HAZE, hazeT));
  ctx.fillRect(p.x - hgt * 0.03, p.y - hgt * 0.24, hgt * 0.06, hgt * 0.24);
  const green = mix(mix([52, 96, 58], [84, 124, 62], tree.tone), HAZE, hazeT);
  ctx.fillStyle = css(green);
  for (let tier = 0; tier < 3; tier++) {
    const wdt = hgt * (0.42 - tier * 0.1);
    const yBase = p.y - hgt * (0.16 + tier * 0.24);
    ctx.beginPath();
    ctx.moveTo(p.x - wdt / 2, yBase);
    ctx.lineTo(p.x + wdt / 2, yBase);
    ctx.lineTo(p.x, yBase - hgt * 0.42);
    ctx.closePath(); ctx.fill();
  }
}

function drawLighthouse(ctx, cam, t, seed) {
  const base = terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z, seed);
  const foot = project(cam, LIGHTHOUSE.x, base, LIGHTHOUSE.z);
  const top = project(cam, LIGHTHOUSE.x, base + LIGHTHOUSE.height, LIGHTHOUSE.z);
  if (!foot || !top) return;
  const wBase = 13 * foot.scale, wTop = 8 * top.scale;
  const stripes = 5;
  for (let i = 0; i < stripes; i++) {
    const f0 = i / stripes, f1 = (i + 1) / stripes;
    const y0 = lerp(foot.y, top.y, f0), y1 = lerp(foot.y, top.y, f1);
    const w0 = lerp(wBase, wTop, f0) / 2, w1 = lerp(wBase, wTop, f1) / 2;
    const cx0 = lerp(foot.x, top.x, f0), cx1 = lerp(foot.x, top.x, f1);
    ctx.beginPath();
    ctx.moveTo(cx0 - w0, y0); ctx.lineTo(cx0 + w0, y0);
    ctx.lineTo(cx1 + w1, y1); ctx.lineTo(cx1 - w1, y1);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? '#c4503f' : '#f3ead8';
    ctx.fill();
  }
  // Lamp room + slow rotating beam.
  const lampR = Math.max(3, 5.5 * top.scale);
  ctx.fillStyle = '#33304a';
  ctx.fillRect(top.x - lampR, top.y - lampR * 1.7, lampR * 2, lampR * 1.7);
  ctx.beginPath();
  ctx.moveTo(top.x - lampR * 1.25, top.y - lampR * 1.7);
  ctx.lineTo(top.x + lampR * 1.25, top.y - lampR * 1.7);
  ctx.lineTo(top.x, top.y - lampR * 2.7);
  ctx.closePath(); ctx.fillStyle = '#8c3b34'; ctx.fill();
  const beamA = t * 0.5;
  const beamLen = 240 * top.scale;
  const grad = ctx.createLinearGradient(top.x, top.y - lampR, top.x + Math.cos(beamA) * beamLen, top.y - lampR + Math.sin(beamA) * beamLen * 0.24);
  grad.addColorStop(0, 'rgba(255,230,160,0.5)');
  grad.addColorStop(1, 'rgba(255,230,160,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - lampR);
  ctx.lineTo(top.x + Math.cos(beamA) * beamLen, top.y - lampR + Math.sin(beamA) * beamLen * 0.24 - beamLen * 0.07);
  ctx.lineTo(top.x + Math.cos(beamA) * beamLen, top.y - lampR + Math.sin(beamA) * beamLen * 0.24 + beamLen * 0.07);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff0bc';
  ctx.beginPath(); ctx.arc(top.x, top.y - lampR * 0.85, lampR * 0.55, 0, Math.PI * 2); ctx.fill();
}

function drawClouds(ctx, cam, course, t) {
  const sorted = course.clouds
    .map((c) => ({ c, p: project(cam, c.x + ((t * c.drift) % 400), c.y, c.z) }))
    .filter((o) => o.p && o.p.depth < 4200)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { c, p } of sorted) {
    const wdt = c.s * p.scale;
    if (wdt < 14) continue;
    ctx.save();
    ctx.globalAlpha = clamp(0.72 - p.depth / 5200, 0.16, 0.58);
    for (let i = 0; i < 6; i++) {
      const ox = (latticeHash(i, Math.round(c.x), 4) - 0.5) * wdt * 1.05;
      const oy = (latticeHash(i, Math.round(c.z), 9) - 0.5) * wdt * 0.15;
      const r = wdt * (0.16 + latticeHash(i, 2, 7) * 0.15);
      const g = ctx.createRadialGradient(p.x + ox, p.y + oy - r * 0.3, r * 0.1, p.x + ox, p.y + oy, r);
      g.addColorStop(0, 'rgba(255,240,224,0.8)');
      g.addColorStop(0.55, 'rgba(250,208,188,0.42)');
      g.addColorStop(1, 'rgba(240,180,175,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, r * 1.5, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function ringPoint(ring, angle) {
  const rx = Math.cos(ring.heading), rz = Math.sin(ring.heading);
  return {
    x: ring.x + rx * Math.cos(angle) * ring.radius,
    y: ring.y + Math.sin(angle) * ring.radius,
    z: ring.z + rz * Math.cos(angle) * ring.radius,
  };
}

function drawRing(ctx, cam, ring, state, t) {
  const centre = project(cam, ring.x, ring.y, ring.z);
  if (!centre) return;
  const colors = {
    next: ['#ffd166', 'rgba(255,190,80,'],
    later: ['#7fe3d0', 'rgba(110,220,200,'],
    passed: ['#9be15d', 'rgba(150,220,110,'],
  };
  const [stroke, glowPrefix] = colors[state];
  const pulse = state === 'next' ? 0.82 + 0.18 * Math.sin(t * 3.4) : 0.55;
  const segments = 44;
  let prev = null;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i <= segments; i++) {
    const pt = ringPoint(ring, (i / segments) * Math.PI * 2);
    const p = project(cam, pt.x, pt.y, pt.z);
    if (p && prev) {
      const width = clamp(3.4 * p.scale, 1.6, 15);
      ctx.strokeStyle = `${glowPrefix}${0.28 * pulse})`;
      ctx.lineWidth = width * 2.6;
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.strokeStyle = stroke;
      ctx.globalAlpha = state === 'later' ? 0.75 : 1;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    prev = p;
  }
  // Lantern beads strung around the hoop.
  for (let i = 0; i < 12; i++) {
    const pt = ringPoint(ring, (i / 12) * Math.PI * 2 + t * 0.12);
    const p = project(cam, pt.x, pt.y, pt.z);
    if (!p) continue;
    const r = clamp(2.1 * p.scale, 1, 6);
    ctx.fillStyle = state === 'next' ? '#fff0bc' : stroke;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  if (state === 'next') {
    // A soft pillar of light so the target reads from far away.
    const ground = project(cam, ring.x, terrainHeight(ring.x, ring.z, 1), ring.z);
    if (ground) {
      const grad = ctx.createLinearGradient(centre.x, centre.y, ground.x, ground.y);
      grad.addColorStop(0, 'rgba(255,209,102,0.34)');
      grad.addColorStop(1, 'rgba(255,209,102,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = clamp(7 * centre.scale, 2, 20);
      ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(ground.x, ground.y); ctx.stroke();
    }
  }
}

// The hero: a small high-wing monoplane seen from behind-above, lanterns
// swinging at the wingtips, dawn rim-light along the fuselage.
function drawPlane(ctx, flight, t, mode) {
  const cx = W / 2 + flight.roll * 26;
  const baseY = mode === 'title' ? H * 0.575 : H * 0.685;
  const cy = baseY - flight.pitch * 120 + Math.sin(t * 2.1) * 2.2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(flight.roll * 0.92);
  const squash = 1 - Math.abs(flight.pitch) * 0.22;
  ctx.scale(1, squash);

  // Propeller blur disc, far side of the nose.
  ctx.save();
  ctx.globalAlpha = 0.34 + flight.throttle * 0.3;
  ctx.strokeStyle = '#ffe9c4';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(0, -64, 44, 13, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha *= 0.6;
  ctx.beginPath(); ctx.ellipse(0, -64, 30, 9, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // Main wing with warm underside shading and striped tips.
  const wingGrad = ctx.createLinearGradient(-196, 0, 196, 0);
  wingGrad.addColorStop(0, '#8c3b34');
  wingGrad.addColorStop(0.18, '#c4503f');
  wingGrad.addColorStop(0.5, '#e0684f');
  wingGrad.addColorStop(0.82, '#c4503f');
  wingGrad.addColorStop(1, '#8c3b34');
  ctx.beginPath();
  ctx.moveTo(-198, -6);
  ctx.quadraticCurveTo(-120, -26, -34, -30);
  ctx.lineTo(34, -30);
  ctx.quadraticCurveTo(120, -26, 198, -6);
  ctx.quadraticCurveTo(202, 8, 188, 13);
  ctx.quadraticCurveTo(90, 2, 30, 4);
  ctx.lineTo(-30, 4);
  ctx.quadraticCurveTo(-90, 2, -188, 13);
  ctx.quadraticCurveTo(-202, 8, -198, -6);
  ctx.closePath();
  ctx.fillStyle = wingGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(70,26,24,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  // Cream wing stripes + aileron lines.
  ctx.fillStyle = 'rgba(250,236,205,0.9)';
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 158, -4);
    ctx.rotate(side * 0.06);
    ctx.fillRect(-13, -13, 26, 24);
    ctx.restore();
    ctx.strokeStyle = 'rgba(90,32,28,0.5)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(side * 62, -22); ctx.quadraticCurveTo(side * 130, -16, side * 186, 2);
    ctx.stroke();
  }

  // Wing struts down to the fuselage.
  ctx.strokeStyle = '#5d3436'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 96, -4); ctx.lineTo(side * 17, 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 58, -8); ctx.lineTo(side * 15, 30); ctx.stroke();
  }

  // Fuselage: tapered body from nose (far, up-screen) to tail (near).
  const bodyGrad = ctx.createLinearGradient(-30, 0, 30, 0);
  bodyGrad.addColorStop(0, '#a34a3c');
  bodyGrad.addColorStop(0.38, '#e8b06a');
  bodyGrad.addColorStop(0.55, '#f6cf8d');
  bodyGrad.addColorStop(1, '#9c4438');
  ctx.beginPath();
  ctx.moveTo(0, -78);
  ctx.quadraticCurveTo(21, -66, 25, -30);
  ctx.quadraticCurveTo(27, 18, 15, 62);
  ctx.quadraticCurveTo(8, 86, 0, 92);
  ctx.quadraticCurveTo(-8, 86, -15, 62);
  ctx.quadraticCurveTo(-27, 18, -25, -30);
  ctx.quadraticCurveTo(-21, -66, 0, -78);
  ctx.closePath();
  ctx.fillStyle = bodyGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(80,36,28,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  // Spine stripe.
  ctx.beginPath();
  ctx.moveTo(0, -74); ctx.quadraticCurveTo(4, 0, 0, 88);
  ctx.strokeStyle = 'rgba(140,59,52,0.75)'; ctx.lineWidth = 5; ctx.stroke();

  // Canopy glass with the pilot's silhouette inside.
  const canopyGrad = ctx.createLinearGradient(-16, -46, 16, -6);
  canopyGrad.addColorStop(0, '#bfe6f2');
  canopyGrad.addColorStop(0.55, '#5e93b8');
  canopyGrad.addColorStop(1, '#33506e');
  ctx.beginPath();
  ctx.ellipse(0, -26, 16.5, 27, 0, 0, Math.PI * 2);
  ctx.fillStyle = canopyGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(40,40,70,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#2c2438';
  ctx.beginPath(); ctx.arc(0, -30, 7.5, 0, Math.PI * 2); ctx.fill(); // helmet
  ctx.beginPath(); ctx.ellipse(0, -13, 9.5, 8, 0, 0, Math.PI * 2); ctx.fill(); // shoulders
  ctx.fillStyle = 'rgba(255,244,214,0.85)';
  ctx.beginPath(); ctx.ellipse(-6, -40, 4.5, 9, -0.5, 0, Math.PI * 2); ctx.fill(); // glint

  // Tailplane + fin, close to camera at the bottom of the body.
  ctx.beginPath();
  ctx.moveTo(-72, 74);
  ctx.quadraticCurveTo(-30, 62, 0, 64);
  ctx.quadraticCurveTo(30, 62, 72, 74);
  ctx.quadraticCurveTo(74, 86, 60, 88);
  ctx.quadraticCurveTo(24, 80, 0, 81);
  ctx.quadraticCurveTo(-24, 80, -60, 88);
  ctx.quadraticCurveTo(-74, 86, -72, 74);
  ctx.closePath();
  ctx.fillStyle = '#c4503f'; ctx.fill();
  ctx.strokeStyle = 'rgba(70,26,24,0.6)'; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.quadraticCurveTo(13, 62, 9, 88);
  ctx.lineTo(-9, 88);
  ctx.quadraticCurveTo(-13, 62, 0, 44);
  ctx.closePath();
  ctx.fillStyle = '#e0684f'; ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#faecce';
  ctx.beginPath(); ctx.arc(0, 70, 5, 0, Math.PI * 2); ctx.fill();

  // Landing gear hinted under the belly.
  ctx.strokeStyle = '#4a2f30'; ctx.lineWidth = 4;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 12, 34); ctx.lineTo(side * 30, 58); ctx.stroke();
    ctx.fillStyle = '#2e2a33';
    ctx.beginPath(); ctx.ellipse(side * 32, 62, 7, 10, side * 0.2, 0, Math.PI * 2); ctx.fill();
  }

  // Wingtip lanterns, swinging gently, trailing warm light.
  for (const side of [-1, 1]) {
    const sway = Math.sin(t * 2.6 + side * 1.4) * 5 - flight.roll * 14 * side;
    const lx = side * 196 + sway, ly = 22 + Math.cos(t * 2.6 + side) * 3;
    ctx.strokeStyle = 'rgba(60,36,30,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(side * 194, 6); ctx.quadraticCurveTo(side * 198, 14, lx, ly - 9); ctx.stroke();
    const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 46);
    glow.addColorStop(0, 'rgba(255,220,150,0.95)');
    glow.addColorStop(0.35, 'rgba(255,180,90,0.45)');
    glow.addColorStop(1, 'rgba(255,160,80,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(lx, ly, 46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffdf9e';
    ctx.beginPath(); ctx.ellipse(lx, ly, 8.5, 10.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(160,84,40,0.85)'; ctx.lineWidth = 1.4;
    for (const rib of [-5, 0, 5]) {
      ctx.beginPath(); ctx.ellipse(lx, ly, Math.max(2, 8.5 - Math.abs(rib)), 10.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#7a3b2e';
    ctx.fillRect(lx - 4, ly - 13, 8, 4);
    ctx.fillRect(lx - 4, ly + 9, 8, 4);
  }
  ctx.restore();
}

// ---------- HUD ----------
function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(24,20,44,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,140,0.4)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function text(ctx, str, x, y, size, color = '#fdf3dd', align = 'left', weight = '600', font = 'Georgia, serif') {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawCompass(ctx, flight) {
  const wdt = 430, x = W / 2 - wdt / 2, y = 18;
  panel(ctx, x, y, wdt, 46, 12);
  const deg = headingDegrees(flight.heading);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 6, y + 4, wdt - 12, 38, 9); ctx.clip();
  const pxPerDeg = 3.4;
  for (let d = deg - 70; d <= deg + 70; d++) {
    const norm = ((d % 360) + 360) % 360;
    const sx = W / 2 + (d - deg) * pxPerDeg;
    if (norm % 30 === 0) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] ?? String(norm / 10).padStart(2, '0');
      text(ctx, label, sx, y + 19, norm % 90 === 0 ? 19 : 14, norm % 90 === 0 ? '#ffd166' : '#e8dcc2', 'center', '700');
      ctx.fillStyle = 'rgba(255,220,160,0.8)';
      ctx.fillRect(sx - 1, y + 32, 2, 7);
    } else if (norm % 10 === 0) {
      ctx.fillStyle = 'rgba(240,225,195,0.55)';
      ctx.fillRect(sx - 0.75, y + 33, 1.5, 6);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, y + 44); ctx.lineTo(W / 2 + 8, y + 44); ctx.lineTo(W / 2, y + 34);
  ctx.closePath(); ctx.fillStyle = '#ffd166'; ctx.fill();
  ctx.fillStyle = 'rgba(24,20,44,0.66)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 30, y + 47, 60, 22, 10); ctx.fill();
  text(ctx, `${String(deg).padStart(3, '0')}°`, W / 2, y + 58.5, 15, '#ffe9bd', 'center', '700');
}

function tape(ctx, x, y, label, value, unit, frac, warn) {
  panel(ctx, x, y, 108, 196, 12);
  text(ctx, label, x + 54, y + 22, 13, '#d9c9a8', 'center', '700');
  const bx = x + 44, by = y + 44, bh = 104;
  ctx.fillStyle = 'rgba(255,244,214,0.16)';
  ctx.beginPath(); ctx.roundRect(bx, by, 20, bh, 6); ctx.fill();
  const fillH = clamp(frac, 0, 1) * bh;
  const grad = ctx.createLinearGradient(0, by + bh, 0, by);
  grad.addColorStop(0, warn ? '#e4573d' : '#f2a65e');
  grad.addColorStop(1, warn ? '#ff8a5c' : '#ffd166');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.roundRect(bx, by + bh - fillH, 20, fillH, 6); ctx.fill();
  text(ctx, value, x + 54, y + 166, 27, warn ? '#ffb59d' : '#fff6e0', 'center', '700');
  text(ctx, unit, x + 54, y + 186, 12, '#d9c9a8', 'center', '600');
}

function drawHorizon(ctx, flight) {
  const cx = 104, cy = H - 112, r = 62;
  panel(ctx, cx - r - 12, cy - r - 34, (r + 12) * 2, (r + 12) * 2 + 22, 16);
  text(ctx, 'HORIZON', cx, cy - r - 20, 11, '#d9c9a8', 'center', '700');
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-flight.roll);
  const pitchPx = flight.pitch * 120;
  const sky = ctx.createLinearGradient(0, -r, 0, 0);
  sky.addColorStop(0, '#4a5fa5'); sky.addColorStop(1, '#9fc6e8');
  ctx.fillStyle = sky; ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
  const gnd = ctx.createLinearGradient(0, 0, 0, r);
  gnd.addColorStop(0, '#8a6a44'); gnd.addColorStop(1, '#5d4630');
  ctx.fillStyle = gnd; ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#fdf3dd'; ctx.fillRect(-r * 1.5, pitchPx - 1.2, r * 3, 2.4);
  ctx.strokeStyle = 'rgba(253,243,221,0.75)'; ctx.lineWidth = 1.6;
  for (const step of [-30, -15, 15, 30]) {
    const yy = pitchPx - step * 1.15;
    ctx.beginPath(); ctx.moveTo(-22, yy); ctx.lineTo(22, yy); ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 11, cy); ctx.lineTo(cx - 11, cy + 8);
  ctx.moveTo(cx + 34, cy); ctx.lineTo(cx + 11, cy); ctx.lineTo(cx + 11, cy + 8);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,205,140,0.55)'; ctx.lineWidth = 2; ctx.stroke();
}

function drawMinimap(ctx, flight, course) {
  const size = 178, x = W - size - 26, y = H - size - 26;
  panel(ctx, x, y, size, size, 14);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 5, y + 5, size - 10, size - 10, 11); ctx.clip();
  ctx.fillStyle = 'rgba(58,72,58,0.9)';
  ctx.fillRect(x, y, size, size);
  // Fixed whole-valley view: every ring is always on the map.
  const scale = size / 3150;
  const mx = (wx) => x + size / 2 + (wx - 60) * scale;
  const my = (wz) => y + size / 2 + (wz + 720) * scale;
  // River ribbon.
  ctx.strokeStyle = 'rgba(120,190,205,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let z = -2600; z <= 1100; z += 160) {
    const px = mx(riverX(z)), py = my(z);
    if (z === -2600) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // Village + runway.
  ctx.fillStyle = 'rgba(232,200,150,0.85)';
  ctx.beginPath(); ctx.arc(mx(VILLAGE.x), my(VILLAGE.z), 9, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(mx(RUNWAY.x), my(RUNWAY.z));
  ctx.fillStyle = '#f3ead8';
  ctx.fillRect(-2.4, -RUNWAY.length * scale / 2, 4.8, RUNWAY.length * scale);
  ctx.restore();
  // Rings in order, next one pulsing gold.
  course.rings.forEach((ring, i) => {
    const px = mx(ring.x), py = my(ring.z);
    const isNext = i === flight.ringsCleared;
    ctx.beginPath(); ctx.arc(px, py, isNext ? 8 : 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = ring.passed ? '#9be15d' : isNext ? '#ffd166' : 'rgba(127,227,208,0.85)';
    ctx.lineWidth = isNext ? 3 : 2;
    ctx.stroke();
    text(ctx, String(i + 1), px, py + 0.5, 9.5, '#fff6e0', 'center', '700', 'Verdana, sans-serif');
  });
  // The plane, pointing along its heading.
  ctx.save();
  ctx.translate(mx(flight.x), my(flight.z));
  ctx.rotate(flight.heading);
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 8); ctx.lineTo(0, 4); ctx.lineTo(-6.5, 8);
  ctx.closePath();
  ctx.fillStyle = '#ffd166'; ctx.fill();
  ctx.strokeStyle = 'rgba(90,50,20,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = 'rgba(24,20,44,0.78)';
  ctx.beginPath(); ctx.roundRect(x + 8, y + 8, 92, 18, 8); ctx.fill();
  text(ctx, 'VALLEY MAP', x + 54, y + 17.5, 11, '#e8dcc2', 'center', '700');
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function drawHud(ctx, view) {
  const { flight, course, muted } = view;
  drawCompass(ctx, flight);

  // Top-left: score + rings.
  panel(ctx, 22, 18, 252, 92, 12);
  text(ctx, 'SCORE', 42, 40, 12, '#d9c9a8', 'left', '700');
  text(ctx, flight.score.toLocaleString('en-US'), 42, 68, 32, '#fff6e0', 'left', '700');
  text(ctx, `RINGS  ${flight.ringsCleared} / ${course.rings.length}`, 42, 94, 15, '#ffd166', 'left', '700');
  for (let i = 0; i < course.rings.length; i++) {
    const px = 176 + i * 12;
    ctx.beginPath(); ctx.arc(px, 92, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = course.rings[i].passed ? '#9be15d' : i === flight.ringsCleared ? '#ffd166' : 'rgba(240,225,195,0.3)';
    ctx.fill();
  }

  // Top-right: fuel + clock.
  panel(ctx, W - 274, 18, 252, 92, 12);
  text(ctx, 'FUEL', W - 254, 40, 12, '#d9c9a8', 'left', '700');
  ctx.fillStyle = 'rgba(255,244,214,0.16)';
  ctx.beginPath(); ctx.roundRect(W - 254, 52, 196, 13, 6); ctx.fill();
  const fuelFrac = clamp(flight.fuel / 100, 0, 1);
  ctx.fillStyle = fuelFrac < 0.22 ? '#e4573d' : '#f2a65e';
  ctx.beginPath(); ctx.roundRect(W - 254, 52, Math.max(8, 196 * fuelFrac), 13, 6); ctx.fill();
  text(ctx, `TIME  ${fmtTime(flight.time)}`, W - 254, 86, 16, '#fff6e0', 'left', '700');
  text(ctx, muted ? 'MUTED (M)' : 'SOUND ON (M)', W - 42, 86, 12, '#d9c9a8', 'right', '700');

  // Speed + altitude tapes.
  const kt = knots(flight.speed);
  tape(ctx, 22, 238, 'SPEED', String(kt), 'KNOTS', flight.speed / 95, flight.stall);
  const altFt = feet(flight.y, course.seed, flight.x, flight.z);
  tape(ctx, W - 130, 238, 'ALTITUDE', altFt.toLocaleString('en-US'), 'FEET AGL', flight.y / 620, altFt < 140 && flight.vy < -4);

  // Throttle bar under the speed tape.
  panel(ctx, 22, 446, 108, 58, 12);
  text(ctx, 'THROTTLE', 76, 462, 11.5, '#d9c9a8', 'center', '700');
  ctx.fillStyle = 'rgba(255,244,214,0.16)';
  ctx.beginPath(); ctx.roundRect(36, 476, 80, 12, 6); ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.roundRect(36, 476, Math.max(6, 80 * flight.throttle), 12, 6); ctx.fill();
  if (flight.braking) text(ctx, 'AIR BRAKE', 76, 496, 11, '#ffb59d', 'center', '700');

  drawHorizon(ctx, flight);
  drawMinimap(ctx, flight, course);

  // Target guidance: arrow + distance to the next ring (or home).
  const target = course.rings[flight.ringsCleared];
  const tx = target ? target.x : RUNWAY.x;
  const tz = target ? target.z : RUNWAY.z;
  const bearing = Math.atan2(tx - flight.x, -(tz - flight.z));
  const rel = wrapAngle(bearing - flight.heading);
  const dist = Math.round(Math.hypot(tx - flight.x, tz - flight.z));
  panel(ctx, W / 2 - 168, H - 74, 336, 52, 14);
  ctx.save();
  ctx.translate(W / 2 - 122, H - 48);
  ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -15); ctx.lineTo(9, 10); ctx.lineTo(0, 4); ctx.lineTo(-9, 10);
  ctx.closePath();
  ctx.fillStyle = target ? '#ffd166' : '#9be15d';
  ctx.fill();
  ctx.restore();
  text(ctx, target ? `RING ${flight.ringsCleared + 1} · ${dist} m` : `RUNWAY HOME · ${dist} m`,
    W / 2 - 96, H - 48, 19, '#fff6e0', 'left', '700');

  if (flight.stall && flight.status === 'flying') {
    const blink = Math.sin(view.t * 9) > -0.2;
    if (blink) {
      panel(ctx, W / 2 - 128, 128, 256, 46, 12);
      text(ctx, '⚠ STALL — NOSE DOWN, POWER UP', W / 2, 151, 16.5, '#ffb59d', 'center', '700');
    }
  }
  if (flight.messageT > 0 && flight.message) {
    ctx.save();
    ctx.globalAlpha = clamp(flight.messageT / 0.5, 0, 1);
    panel(ctx, W / 2 - 300, 184, 600, 48, 14);
    text(ctx, flight.message, W / 2, 208, 21, '#ffe9bd', 'center', '700');
    ctx.restore();
  }
  if (Math.abs(flight.wind) > 2.6 && flight.status === 'flying') {
    text(ctx, flight.wind > 0 ? 'crosswind →' : '← crosswind', W / 2, 252, 15, 'rgba(255,233,189,0.85)', 'center', '600');
  }
}

function drawTitle(ctx, view) {
  const { seed } = view;
  ctx.save();
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(20,16,44,0.42)');
  shade.addColorStop(0.45, 'rgba(20,16,44,0)');
  shade.addColorStop(1, 'rgba(20,16,44,0.5)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  text(ctx, 'LANTERN SKIES', W / 2, 104, 84, '#fff3d0', 'center', '700');
  ctx.strokeStyle = 'rgba(255,209,102,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(W / 2 - 250, 150); ctx.lineTo(W / 2 - 60, 150); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W / 2 + 60, 150); ctx.lineTo(W / 2 + 250, 150); ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(W / 2, 150, 5, 0, Math.PI * 2); ctx.fill();
  text(ctx, '—  R I N G   R U N  —', W / 2, 182, 27, '#ffd166', 'center', '600');
  text(ctx, 'Thread eight dawn rings over the river valley, then bring her home to the lantern strip.',
    W / 2, 220, 19.5, '#fdf3dd', 'center', '500');

  panel(ctx, W / 2 - 430, H - 238, 860, 168, 18);
  const rows = [
    ['↑ ↓  or  W / S', 'climb and dive — but slow flight stalls'],
    ['← →  or  A / D', 'bank to turn; mouse steers too, hold to look ahead'],
    ['Shift / Ctrl  or  mouse wheel', 'throttle — B is the air brake, watch the fuel'],
    ['P pause · M mute · R restart', 'gentle, slow and straight to land'],
  ];
  rows.forEach(([keys, what], i) => {
    const y = H - 202 + i * 36;
    text(ctx, keys, W / 2 - 398, y, 18, '#ffd166', 'left', '700', 'Verdana, sans-serif');
    text(ctx, what, W / 2 - 62, y, 18, '#fdf3dd', 'left', '500');
  });
  const pulse = 0.75 + 0.25 * Math.sin(view.t * 3);
  ctx.save();
  ctx.globalAlpha = pulse;
  text(ctx, 'Click or press Enter to take off', W / 2, H - 40, 23, '#fff3d0', 'center', '700');
  ctx.restore();
  text(ctx, `course seed ${seed} — add ?seed=N for a new valley`, W - 24, 30, 14, 'rgba(253,243,221,0.75)', 'right', '500');
  ctx.restore();
}

function drawEnd(ctx, view) {
  const { flight, course } = view;
  const won = flight.status === 'landed';
  ctx.save();
  ctx.fillStyle = won ? 'rgba(24,32,30,0.34)' : 'rgba(30,16,26,0.46)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 330, 104, 660, 508, 22);
  text(ctx, won ? 'Home by lantern light' : flight.status === 'timeout' ? 'The lanterns fade' : 'Down in the valley',
    W / 2, 168, 46, won ? '#ffe9bd' : '#ffb59d', 'center', '700');
  text(ctx, flight.message || (won ? flight.landingGrade : ''), W / 2, 218, 19, '#fdf3dd', 'center', '500');

  const precision = course.rings.filter((r) => r.passed)
    .reduce((sum, r) => sum + r.precision, 0) / Math.max(1, flight.ringsCleared);
  const rows = [
    ['Rings threaded', `${flight.ringsCleared} / ${course.rings.length}`],
    ['Average precision', flight.ringsCleared ? `${Math.round(precision * 100)}%` : '—'],
    ['Near misses', String(flight.nearMisses)],
    ['Flight time', fmtTime(flight.time)],
    ['Fuel remaining', `${Math.round(flight.fuel)}%`],
    ['Landing', won ? flight.landingGrade : '—'],
  ];
  rows.forEach(([label, value], i) => {
    const y = 268 + i * 40;
    text(ctx, label, W / 2 - 250, y, 20, '#d9c9a8', 'left', '600');
    text(ctx, value, W / 2 + 250, y, 20, '#fff6e0', 'right', '700');
    if (i < rows.length - 1) {
      ctx.strokeStyle = 'rgba(255,220,160,0.18)';
      ctx.beginPath(); ctx.moveTo(W / 2 - 250, y + 21); ctx.lineTo(W / 2 + 250, y + 21); ctx.stroke();
    }
  });
  text(ctx, 'FINAL SCORE', W / 2, 526, 14, '#d9c9a8', 'center', '700');
  text(ctx, flight.score.toLocaleString('en-US'), W / 2, 564, 46, '#ffd166', 'center', '700');
  const pulse = 0.75 + 0.25 * Math.sin(view.t * 3);
  ctx.save(); ctx.globalAlpha = pulse;
  text(ctx, 'Press R or click to fly again', W / 2, H - 118, 22, '#fff3d0', 'center', '700');
  ctx.restore();
  ctx.restore();
}

function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(20,16,44,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 230, H / 2 - 96, 460, 192, 18);
  text(ctx, 'Paused', W / 2, H / 2 - 44, 42, '#ffe9bd', 'center', '700');
  text(ctx, 'P to resume · R to restart · M for sound', W / 2, H / 2 + 12, 18, '#fdf3dd', 'center', '500');
  text(ctx, 'The dawn will wait for you.', W / 2, H / 2 + 48, 17, '#d9c9a8', 'center', '500');
}

// view: {course, flight, mode:'title'|'playing'|'paused'|'end', t, muted, seed}
export function render(ctx, view) {
  const { course, flight, mode, t } = view;
  const cam = makeCamera(flight);
  drawSky(ctx, flight, t);
  drawTerrain(ctx, cam, flight, course, t);
  drawRunway(ctx, cam, t);

  const scenery = [];
  for (const house of course.houses) {
    const p = project(cam, house.x, terrainHeight(house.x, house.z, course.seed) + house.h, house.z);
    if (p) scenery.push({ depth: p.depth, draw: () => drawHouse(ctx, cam, house, course.seed) });
  }
  for (const tree of course.trees) {
    const p = project(cam, tree.x, terrainHeight(tree.x, tree.z, course.seed), tree.z);
    if (p && p.depth < 2100) scenery.push({ depth: p.depth, draw: () => drawTree(ctx, cam, tree, course.seed) });
  }
  const lh = project(cam, LIGHTHOUSE.x, terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z, course.seed), LIGHTHOUSE.z);
  if (lh) scenery.push({ depth: lh.depth, draw: () => drawLighthouse(ctx, cam, t, course.seed) });
  scenery.sort((a, b) => b.depth - a.depth);
  for (const item of scenery) item.draw();

  // Far rings first so the golden target always reads on top.
  const ringOrder = course.rings
    .map((ring, i) => ({ ring, i, p: project(cam, ring.x, ring.y, ring.z) }))
    .filter((o) => o.p)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { ring, i } of ringOrder) {
    drawRing(ctx, cam, ring, ring.passed ? 'passed' : i === flight.ringsCleared ? 'next' : 'later', t);
  }
  drawClouds(ctx, cam, course, t);
  drawPlane(ctx, flight, t, mode);

  if (mode === 'title') drawTitle(ctx, view);
  else if (mode === 'end') { drawHud(ctx, view); drawEnd(ctx, view); }
  else { drawHud(ctx, view); if (mode === 'paused') drawPaused(ctx); }
}
