import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCourse, terrainHeight, onRunway, RING_COUNT } from '../game/src/course.js';
import { newFlight, stepFlight, landingVerdict, STALL_SPEED, knots, headingDegrees } from '../game/src/physics.js';
import { makeRng } from '../game/src/random.js';

test('course is deterministic per seed and differs across seeds', () => {
  const a = makeCourse(1), b = makeCourse(1), c = makeCourse(2);
  assert.deepEqual(a.rings, b.rings);
  assert.notDeepEqual(a.rings.map((r) => r.x), c.rings.map((r) => r.x));
  assert.equal(a.rings.length, RING_COUNT);
});

test('rings narrow as the course progresses and stay airborne', () => {
  const { rings } = makeCourse(7);
  for (let i = 1; i < rings.length; i++) assert.ok(rings[i].radius < rings[i - 1].radius);
  for (const ring of rings) {
    assert.ok(ring.y > terrainHeight(ring.x, ring.z, 7) + 40, 'ring clears terrain');
  }
});

test('rng is seeded and bounded', () => {
  const a = makeRng('x'), b = makeRng('x');
  for (let i = 0; i < 50; i++) {
    const v = a.next();
    assert.equal(v, b.next());
    assert.ok(v >= 0 && v < 1);
  }
});

test('banking turns the plane; level flight holds heading', () => {
  const course = makeCourse(1);
  const straight = newFlight(course);
  for (let i = 0; i < 120; i++) stepFlight(straight, course, { pitch: 0, roll: 0 }, 1 / 60);
  assert.ok(Math.abs(straight.heading - course.start.heading) < 0.02);
  const banked = newFlight(course);
  for (let i = 0; i < 180; i++) stepFlight(banked, course, { pitch: 0, roll: 1 }, 1 / 60);
  assert.ok(banked.heading > course.start.heading + 0.4, 'right bank turns right');
});

test('slow flight stalls and drops the nose', () => {
  const course = makeCourse(1);
  const f = newFlight(course);
  f.speed = STALL_SPEED - 6; f.throttle = 0; f.y = 400;
  stepFlight(f, course, { pitch: 1, roll: 0 }, 1 / 30);
  assert.equal(f.stall, true);
  for (let i = 0; i < 60; i++) stepFlight(f, course, { pitch: 1, roll: 0 }, 1 / 60);
  assert.ok(f.vy < 0, 'stalled plane sinks');
});

test('flying through ring one scores and advances the sequence', () => {
  const course = makeCourse(1);
  const ring = course.rings[0];
  const f = newFlight(course);
  f.x = ring.x - Math.sin(ring.heading) * 160;
  f.z = ring.z + Math.cos(ring.heading) * 160;
  f.y = ring.y; f.heading = ring.heading; f.speed = 58; f.throttle = 0.7;
  for (let i = 0; i < 60 * 6 && f.ringsCleared === 0; i++) {
    stepFlight(f, course, { pitch: 0, roll: 0 }, 1 / 60);
  }
  assert.equal(f.ringsCleared, 1);
  assert.ok(ring.passed && ring.precision > 0.7);
  assert.ok(f.score >= 800);
});

test('missing a ring does not advance the sequence', () => {
  const course = makeCourse(1);
  const ring = course.rings[0];
  const f = newFlight(course);
  f.x = ring.x - Math.sin(ring.heading) * 160 + 220;
  f.z = ring.z + Math.cos(ring.heading) * 160;
  f.y = ring.y; f.heading = ring.heading; f.speed = 58;
  for (let i = 0; i < 60 * 6; i++) stepFlight(f, course, { pitch: 0, roll: 0 }, 1 / 60);
  assert.equal(f.ringsCleared, 0);
});

test('landing verdict: gentle+slow+aligned passes, hard/fast/sideways fail', () => {
  const base = { heading: 0, vy: -2.5, speed: 36, roll: 0.05 };
  assert.equal(landingVerdict(base).ok, true);
  assert.equal(landingVerdict({ ...base, vy: -12 }).ok, false);
  assert.equal(landingVerdict({ ...base, speed: 80 }).ok, false);
  assert.equal(landingVerdict({ ...base, heading: 1.4 }).ok, false);
  assert.equal(landingVerdict({ ...base, roll: 0.8 }).ok, false);
  assert.ok(landingVerdict(base).smoothness > landingVerdict({ ...base, vy: -6, speed: 48 }).smoothness);
});

test('full circuit ending: gentle runway arrival after all rings wins', () => {
  const course = makeCourse(1);
  course.rings.forEach((r) => { r.passed = true; });
  const f = newFlight(course);
  f.ringsCleared = course.rings.length;
  f.x = 0; f.z = 240; f.y = 26; f.heading = 0; f.speed = 36; f.throttle = 0.25;
  for (let i = 0; i < 60 * 12 && f.status === 'flying'; i++) {
    stepFlight(f, course, { pitch: -0.22, roll: 0 }, 1 / 60);
  }
  assert.equal(f.status, 'landed');
  assert.ok(f.score > 0 && f.landingGrade.length > 0);
});

test('terrain impact crashes; runway pad is flat and recognised', () => {
  const course = makeCourse(1);
  const f = newFlight(course);
  f.x = -900; f.z = -1400; f.y = terrainHeight(-900, -1400, 1) + 3; f.vy = -14; f.pitch = -0.4;
  for (let i = 0; i < 30 && f.status === 'flying'; i++) stepFlight(f, course, { pitch: -1, roll: 0 }, 1 / 30);
  assert.equal(f.status, 'crashed');
  assert.equal(onRunway(0, 0), true);
  assert.equal(onRunway(200, 0), false);
  assert.ok(Math.abs(terrainHeight(0, 0, 1) - 4) < 1.5);
});

test('fuel burns with throttle and empty tanks kill the engine', () => {
  const course = makeCourse(1);
  const f = newFlight(course);
  f.fuel = 0.05; f.throttle = 1; f.y = 400;
  for (let i = 0; i < 120; i++) stepFlight(f, course, { pitch: 0, roll: 0 }, 1 / 60);
  assert.equal(f.fuel, 0);
  assert.equal(f.throttle, 0);
});

test('air brake sheds speed faster than coasting', () => {
  const course = makeCourse(1);
  const coast = newFlight(course), braked = newFlight(course);
  for (const f of [coast, braked]) { f.y = 420; f.speed = 70; f.throttle = 0; }
  for (let i = 0; i < 180; i++) {
    stepFlight(coast, course, { pitch: 0, roll: 0 }, 1 / 60);
    stepFlight(braked, course, { pitch: 0, roll: 0, brake: true }, 1 / 60);
  }
  assert.ok(braked.speed < coast.speed - 8);
  assert.equal(braked.braking, true);
});

test('instrument conversions', () => {
  assert.equal(knots(0), 0);
  assert.ok(knots(50) > 90 && knots(50) < 105);
  assert.equal(headingDegrees(0), 0);
  assert.equal(headingDegrees(Math.PI / 2), 90);
  assert.equal(headingDegrees(-Math.PI / 2), 270);
});
