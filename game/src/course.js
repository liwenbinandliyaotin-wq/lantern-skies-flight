// The valley of Lantern Skies: a seeded ring course over a river, patchwork
// fields, a rooftop village and a lighthouse runway. Pure data + maths, no
// DOM, so Node tests can fly the same course the browser renders.
import { makeRng, valueNoise, clamp, smoothstep, wrapAngle } from './random.js';

export const RUNWAY = { x: 0, z: 0, length: 560, width: 46, heading: 0 }; // heading 0 = north (-z)
export const VILLAGE = { x: -430, z: -620, radius: 300 };
export const LIGHTHOUSE = { x: 150, z: -330, height: 92 };
export const RING_COUNT = 8;

export function riverX(z) {
  return 520 + Math.sin(z * 0.00085) * 340 + Math.sin(z * 0.0021 + 1.7) * 90;
}

// Terrain height in metres. Rolling hills rise away from the valley floor;
// the river carves a channel, and the runway / village pads are flattened.
export function terrainHeight(x, z, seed = 1) {
  const hills = valueNoise(x, z, 620, seed) * 120 + valueNoise(x, z, 210, seed + 7) * 30;
  const rim = smoothstep(1600, 3400, Math.hypot(x, z + 700)) * 230;
  let h = 6 + hills * smoothstep(350, 1350, Math.hypot(x - 40, z + 650)) + rim;
  const riverDist = Math.abs(x - riverX(z));
  h = h * smoothstep(40, 260, riverDist) + 1.5 * (1 - smoothstep(40, 260, riverDist));
  const pad = (cx, cz, r) => 1 - smoothstep(r * 0.55, r, Math.hypot(x - cx, z - cz));
  h = h * (1 - pad(RUNWAY.x, RUNWAY.z, 520)) + 4 * pad(RUNWAY.x, RUNWAY.z, 520);
  h = h * (1 - pad(VILLAGE.x, VILLAGE.z, 430)) + 9 * pad(VILLAGE.x, VILLAGE.z, 430);
  return h;
}

export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
    Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin;
}

// Eight rings in a great dawn circuit: out over the river, around the
// village, past the lighthouse, then home. Later rings are narrower and
// the wind (in physics) rises with each one cleared.
export function makeCourse(seed = 1) {
  const rng = makeRng(`lantern-${seed}`);
  const rings = [];
  // A great ellipse around the valley: south-east start, up the river on
  // the east, across the north hills, down past the village in the west,
  // and home over the lighthouse. Seeded jitter keeps each seed its own.
  const centre = { x: 60, z: -720 };
  const angles = [62, 24, -14, -52, -92, -130, -168, 152];
  let y = 165;
  for (let i = 0; i < RING_COUNT; i++) {
    const theta = (angles[i] + rng.range(-5, 5)) * Math.PI / 180;
    const rx = 1180 + rng.range(-110, 110);
    const rz = 960 + rng.range(-90, 90);
    const x = centre.x + Math.cos(theta) * rx;
    const z = centre.z + Math.sin(theta) * rz;
    // Tangent for travel in the decreasing-theta direction.
    const tx = rx * Math.sin(theta), tz = -rz * Math.cos(theta);
    const heading = Math.atan2(tx, -tz);
    y = clamp(y + rng.range(-48, 62), 120, 255);
    rings.push({
      index: i, x, z,
      y: Math.max(y, terrainHeight(x, z, seed) + 88),
      heading: wrapAngle(heading),
      radius: Math.round(48 - i * 2.8), // 48 m down to 28 m
      passed: false, precision: 0,
    });
  }
  const first = rings[0];
  const start = {
    x: first.x - Math.sin(first.heading) * 520,
    y: first.y + 14,
    z: first.z + Math.cos(first.heading) * 520,
    heading: first.heading,
  };
  // Deterministic scenery anchors shared by renderer and minimap.
  const houses = [];
  for (let i = 0; i < 64; i++) {
    const a = rng.next() * Math.PI * 2, r = Math.sqrt(rng.next()) * VILLAGE.radius;
    const hx = VILLAGE.x + Math.cos(a) * r, hz = VILLAGE.z + Math.sin(a) * r * 0.8;
    houses.push({ x: hx, z: hz, w: rng.range(22, 40), d: rng.range(20, 34), h: rng.range(14, 30), rot: rng.range(-0.5, 0.5), tone: rng.next() });
  }
  const trees = [];
  for (let i = 0; i < 220; i++) {
    const tx = rng.range(-1900, 1900), tz = rng.range(-2400, 1100);
    if (onRunway(tx, tz, 70) || Math.abs(tx - riverX(tz)) < 55) continue;
    trees.push({ x: tx, z: tz, s: rng.range(0.7, 1.7), tone: rng.next() });
  }
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({ x: rng.range(-2600, 2600), y: rng.range(330, 560), z: rng.range(-3200, 1400), s: rng.range(90, 260), drift: rng.range(1.5, 4) });
  }
  return { seed, rings, start, houses, trees, clouds, parTime: 210, fuel: 100 };
}

export function ringDistance(plane, ring) {
  return Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z);
}

// Signed distance to the ring's plane along its facing direction; a sign
// change between steps means the plane crossed the ring this tick.
export function ringPlaneOffset(pos, ring) {
  const fx = Math.sin(ring.heading), fz = -Math.cos(ring.heading);
  return (pos.x - ring.x) * fx + (pos.z - ring.z) * fz;
}

export function ringRadialError(pos, ring) {
  const fx = Math.sin(ring.heading), fz = -Math.cos(ring.heading);
  const dx = pos.x - ring.x, dy = pos.y - ring.y, dz = pos.z - ring.z;
  const along = dx * fx + dz * fz;
  const px = dx - fx * along, pz = dz - fz * along;
  return Math.hypot(px, dy, pz);
}
