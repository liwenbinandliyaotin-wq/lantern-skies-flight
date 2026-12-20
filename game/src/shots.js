// Frozen screenshot scenes (?shot=start|play|end&seed=1). Each one poses a
// real flight state through the same physics/course the game uses, so the
// pictures are honest renders of play, not mock-ups.
import { makeCourse } from './course.js';
import { newFlight, stepFlight } from './physics.js';

export function shotScene(name, seed) {
  const course = makeCourse(seed);
  const flight = newFlight(course);

  if (name === 'start') {
    // On final approach to the first ring at dawn, title over the valley.
    const ring = course.rings[0];
    flight.x = ring.x - Math.sin(ring.heading) * 330;
    flight.z = ring.z + Math.cos(ring.heading) * 330;
    flight.y = ring.y + 16;
    flight.heading = ring.heading + 0.06;
    flight.roll = 0.14;
    flight.pitch = 0.03;
    flight.speed = 56;
    return { course, flight, mode: 'title', t: 4.2 };
  }

  if (name === 'play') {
    // Mid-flight, banked gently, first ring dead ahead over river + village.
    // Fly the real model for a few seconds so instruments read true values.
    const ring = course.rings[0];
    flight.x = ring.x - Math.sin(ring.heading) * 430;
    flight.z = ring.z + Math.cos(ring.heading) * 430;
    flight.y = ring.y + 26;
    flight.heading = ring.heading - 0.1;
    flight.speed = 58;
    flight.throttle = 0.68;
    for (let i = 0; i < 90; i++) {
      stepFlight(flight, course, { pitch: 0.08, roll: 0.34 }, 1 / 60);
    }
    flight.message = 'Through the dawn — ring one ahead!';
    flight.messageT = 2;
    return { course, flight, mode: 'playing', t: 7.5 };
  }

  // end: a completed circuit, on short final over the lantern strip with
  // the win panel up. Rings marked as flown with believable precision.
  course.rings.forEach((ring, i) => { ring.passed = true; ring.precision = 0.68 + (i % 4) * 0.08; });
  flight.ringsCleared = course.rings.length;
  flight.x = 6; flight.z = 470; flight.y = 64;
  flight.heading = 0.02; flight.pitch = -0.07; flight.roll = 0.05;
  flight.speed = 39; flight.throttle = 0.3; flight.vy = -3.4;
  flight.fuel = 34; flight.time = 168; flight.nearMisses = 1;
  flight.score = 7240;
  flight.status = 'landed';
  flight.landingGrade = 'Feather landing';
  flight.message = 'Feather landing! Time bonus 336, fuel bonus 136.';
  return { course, flight, mode: 'end', t: 11.3 };
}
