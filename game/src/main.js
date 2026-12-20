// Lantern Skies — Ring Run. Boot, input and the game loop; the world,
// physics, renderer and audio live in their own modules.
import { makeCourse } from './course.js';
import { newFlight, stepFlight } from './physics.js';
import { render, W, H } from './render.js';
import { FlightAudio } from './audio.js';
import { shotScene } from './shots.js';
import { clamp } from './random.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = params.get('seed') ?? '1';
const shot = params.get('shot');

const audio = new FlightAudio();
let course, flight, mode, startTime = performance.now();
let keys = new Set();
let mouse = { x: 0.5, y: 0.5, active: false, down: false };
let lastRings = 0, lastStatus = 'flying';

function reset() {
  course = makeCourse(seed);
  flight = newFlight(course);
  mode = 'title';
  lastRings = 0;
  lastStatus = 'flying';
  startTime = performance.now();
}

function takeOff() {
  audio.start();
  if (mode === 'title' || mode === 'end') {
    if (mode === 'end') reset();
    mode = 'playing';
    flight.message = 'Ring one glows ahead — follow the golden arrow.';
    flight.messageT = 3.2;
  }
}

function readInput(dt) {
  const has = (...codes) => codes.some((c) => keys.has(c));
  let pitch = 0, roll = 0;
  if (has('ArrowUp', 'KeyW')) pitch += 1;
  if (has('ArrowDown', 'KeyS')) pitch -= 1;
  if (has('ArrowRight', 'KeyD')) roll += 1;
  if (has('ArrowLeft', 'KeyA')) roll -= 1;
  // Mouse steering blends in when the pointer moves off-centre.
  if (mouse.active && pitch === 0 && roll === 0) {
    roll = clamp((mouse.x - 0.5) * 2.6, -1, 1);
    pitch = clamp((0.5 - mouse.y) * 2.2, -1, 1);
    if (Math.abs(roll) < 0.08) roll = 0;
    if (Math.abs(pitch) < 0.08) pitch = 0;
  }
  let throttleDelta = 0;
  if (has('ShiftLeft', 'ShiftRight', 'Equal')) throttleDelta += 0.55;
  if (has('ControlLeft', 'ControlRight', 'Minus')) throttleDelta -= 0.55;
  return { pitch, roll, throttleDelta, brake: has('KeyB') };
}

window.addEventListener('keydown', (event) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === 'Enter' || event.code === 'Space') takeOff();
  if (event.code === 'KeyP') {
    if (mode === 'playing') mode = 'paused';
    else if (mode === 'paused') mode = 'playing';
  }
  if (event.code === 'KeyM') audio.toggleMute();
  if (event.code === 'KeyR') { reset(); takeOff(); }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); if (mode === 'playing') mode = 'paused'; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'playing') mode = 'paused';
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

canvas.addEventListener('pointermove', (event) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = (event.clientX - rect.left) / rect.width;
  mouse.y = (event.clientY - rect.top) / rect.height;
  mouse.active = true;
});
canvas.addEventListener('pointerdown', () => { mouse.down = true; takeOff(); });
window.addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  if (mode === 'playing') flight.throttle = clamp(flight.throttle - Math.sign(event.deltaY) * 0.06, 0, 1);
}, { passive: false });

if (shot) {
  const scene = shotScene(shot, seed);
  render(ctx, { ...scene, muted: false, seed });
} else {
  reset();
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - startTime) / 1000;
    if (mode === 'playing') {
      stepFlight(flight, course, readInput(dt), dt);
      if (flight.ringsCleared > lastRings) {
        const ring = course.rings[flight.ringsCleared - 1];
        audio.chime(ring ? ring.precision : 0.6);
        lastRings = flight.ringsCleared;
      }
      if (flight.status !== 'flying' && lastStatus === 'flying') {
        mode = 'end';
        if (flight.status === 'landed') audio.fanfare(); else audio.thud();
      }
      lastStatus = flight.status;
      audio.stallHorn(flight.stall);
    }
    if (mode === 'title') {
      // Attract sway: the parked-at-dawn plane breathes on its lantern strings.
      flight.roll = Math.sin(t * 0.7) * 0.13;
      flight.pitch = Math.sin(t * 0.45 + 1) * 0.035;
    }
    audio.update(flight, mode === 'playing');
    render(ctx, { course, flight, mode, t, muted: audio.muted, seed });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Kept for the curious in devtools; harmless in play.
window.lanternSkies = { get flight() { return flight; }, get course() { return course; }, W, H };
