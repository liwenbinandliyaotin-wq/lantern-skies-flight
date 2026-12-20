// Flight model for the little lantern plane. Arcade-true rather than
// simulator-true: bank turns you, pitch trades speed for height, slow
// flight stalls, and the runway forgives only a gentle, aligned arrival.
import { clamp, wrapAngle, lerp } from './random.js';
import { terrainHeight, onRunway, ringPlaneOffset, ringRadialError, RUNWAY } from './course.js';

export const STALL_SPEED = 24;      // m/s shown on the tape as ~47 kt
export const MAX_SPEED = 92;
export const CRUISE_THROTTLE = 0.62;

export function newFlight(course) {
  return {
    x: course.start.x, y: course.start.y, z: course.start.z,
    heading: course.start.heading, pitch: 0, roll: 0,
    speed: 52, throttle: CRUISE_THROTTLE, vy: 0,
    fuel: course.fuel, time: 0, score: 0, ringsCleared: 0,
    status: 'flying', // flying | landed | crashed | timeout
    message: '', messageT: 0, stall: false, wind: 0, gustPhase: 0,
    landingGrade: '', nearMisses: 0, prevRingOffset: null,
  };
}

export function windAt(flight, ringsCleared) {
  // Difficulty ramp: calm for the first rings, lively crosswind by the last.
  const base = ringsCleared * 0.55;
  return base * Math.sin(flight.time * 0.35 + flight.gustPhase) +
    base * 0.45 * Math.sin(flight.time * 1.13 + 2.1);
}

// input: {pitch:-1..1 (1=nose up), roll:-1..1 (1=bank right), throttleDelta, throttleSet, brake}
export function stepFlight(f, course, input, dt) {
  if (f.status !== 'flying') return f;
  dt = clamp(dt, 0, 0.05);
  f.time += dt;
  f.messageT = Math.max(0, f.messageT - dt);

  if (input.throttleSet != null) f.throttle = clamp(input.throttleSet, 0, 1);
  f.throttle = clamp(f.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  if (f.fuel <= 0) f.throttle = 0;
  f.fuel = Math.max(0, f.fuel - dt * (0.16 + f.throttle * 0.34));

  const targetRoll = (input.roll || 0) * 0.95;
  const targetPitch = (input.pitch || 0) * 0.42;
  f.roll = lerp(f.roll, targetRoll, 1 - Math.exp(-dt * 3.2));
  f.pitch = lerp(f.pitch, targetPitch, 1 - Math.exp(-dt * 2.6));

  f.stall = f.speed < STALL_SPEED;
  if (f.stall) f.pitch = lerp(f.pitch, -0.34, 1 - Math.exp(-dt * 1.8)); // nose drops

  // Energy: engine pushes, drag and climbing bleed speed, diving gains it.
  const thrust = f.throttle * 15.5;
  // The air brake (B) lets a fast arrival shed speed on final approach.
  const drag = 0.0019 * f.speed * f.speed + 1.1 + (input.brake ? 6.5 : 0);
  f.braking = Boolean(input.brake);
  f.speed = clamp(f.speed + (thrust - drag - Math.sin(f.pitch) * 11) * dt, 6, MAX_SPEED);

  const turnRate = Math.tan(f.roll) * 9.81 / Math.max(f.speed, 18);
  f.heading = wrapAngle(f.heading + turnRate * dt * (f.stall ? 0.45 : 1));

  f.wind = windAt(f, f.ringsCleared);
  const fx = Math.sin(f.heading), fz = -Math.cos(f.heading);
  const rx = Math.cos(f.heading), rz = Math.sin(f.heading);
  const lift = f.stall ? -9.5 : 0;
  f.vy = Math.sin(f.pitch) * f.speed * 0.82 + lift;
  f.x += (fx * f.speed + rx * f.wind) * dt;
  f.z += (fz * f.speed + rz * f.wind) * dt;
  f.y += f.vy * dt;
  f.y = Math.min(f.y, 640);

  checkRing(f, course);
  checkGround(f, course);
  if (f.status === 'flying' && f.time > course.parTime + 90) {
    f.status = 'timeout';
    f.message = 'The lanterns have burned down — out of time.';
  }
  return f;
}

function checkRing(f, course) {
  const ring = course.rings[f.ringsCleared];
  if (!ring) { f.prevRingOffset = null; return; }
  const offset = ringPlaneOffset(f, ring);
  if (f.prevRingOffset != null && f.prevRingOffset < 0 && offset >= 0) {
    const error = ringRadialError(f, ring);
    if (error <= ring.radius) {
      ring.passed = true;
      ring.precision = 1 - error / ring.radius;
      const points = Math.round(400 + ring.precision * 600);
      f.score += points;
      f.ringsCleared += 1;
      f.prevRingOffset = null;
      f.message = ring.precision > 0.82 ? `Dead centre! +${points}` :
        ring.precision > 0.5 ? `Through the ring! +${points}` : `Clipped through! +${points}`;
      f.messageT = 2.6;
      return;
    }
    if (error <= ring.radius * 1.45) {
      f.nearMisses += 1;
      f.score += 60;
      f.message = 'So close — loop back through the glow! +60 near miss';
      f.messageT = 2.6;
    } else {
      f.message = 'Missed the ring — turn back for it.';
      f.messageT = 2.6;
    }
  }
  f.prevRingOffset = offset;
}

export function landingVerdict(f) {
  const aligned = Math.abs(wrapAngle(f.heading - RUNWAY.heading)) < 0.32 ||
    Math.abs(wrapAngle(f.heading - RUNWAY.heading - Math.PI)) < 0.32;
  const gentle = f.vy > -6.5;
  const slow = f.speed < 50;
  const wingsLevel = Math.abs(f.roll) < 0.38;
  if (aligned && gentle && slow && wingsLevel) {
    const smoothness = clamp(1 - Math.abs(f.vy) / 6.5, 0, 1) * 0.6 +
      clamp(1 - f.speed / 50, 0, 1) * 0.4;
    return { ok: true, smoothness, grade: smoothness > 0.72 ? 'Feather landing' : smoothness > 0.45 ? 'Smooth landing' : 'Firm landing' };
  }
  const why = !aligned ? 'crossed the strip sideways' : !gentle ? 'came down too hard' :
    !slow ? 'touched down far too fast' : 'landed on one wing';
  return { ok: false, smoothness: 0, grade: why };
}

function checkGround(f, course) {
  const ground = terrainHeight(f.x, f.z, course.seed);
  const floor = onRunway(f.x, f.z) ? Math.max(ground, 4) : ground;
  if (f.y > floor + 2.2) return;
  f.y = floor + 2.2;
  if (onRunway(f.x, f.z)) {
    const verdict = landingVerdict(f);
    if (verdict.ok && f.ringsCleared >= course.rings.length) {
      f.status = 'landed';
      f.landingGrade = verdict.grade;
      const timeBonus = Math.max(0, Math.round((course.parTime - f.time) * 8));
      const fuelBonus = Math.round(f.fuel * 4);
      f.score += Math.round(verdict.smoothness * 900) + timeBonus + fuelBonus;
      f.message = `${verdict.grade}! Time bonus ${timeBonus}, fuel bonus ${fuelBonus}.`;
      return;
    }
    if (verdict.ok) {
      // A touch-and-go: roll, breathe, climb away for the remaining rings.
      f.speed = Math.max(f.speed, 34);
      f.pitch = Math.max(f.pitch, 0.08);
      f.y = floor + 7;
      f.message = 'Touch-and-go! The rings still wait.';
      f.messageT = 2.6;
      return;
    }
    f.status = 'crashed';
    f.message = `You ${verdict.grade} on the runway.`;
    return;
  }
  if (f.fuel <= 0 && f.speed < STALL_SPEED + 4) {
    f.status = 'timeout';
    f.message = 'Out of fuel, down in the fields as the lanterns fade.';
    return;
  }
  f.status = 'crashed';
  f.message = f.vy < -11 ? 'You flew into the hillside.' : 'You clipped the terrain.';
}

export function knots(speed) { return Math.round(speed * 1.944); }
export function feet(y, seed = 1, x = 0, z = 0) { return Math.max(0, Math.round((y - terrainHeight(x, z, seed)) * 3.281)); }
export function headingDegrees(heading) {
  return Math.round(((heading * 180 / Math.PI) % 360 + 360) % 360);
}
