// BOUNTY HUNT boot module. The renderer and the codebase island are wired here
// first; the run state, HUD and overlay flow join this file as they land.

import { SHOT_TIME, WORLD } from './config.js';
import { buildMesh } from './mesh.js';
import { createRenderer } from './render.js';
import { generateIsland } from './world.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 7) || 7;

const byId = (id) => document.getElementById(id);
const canvas = byId('game');
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  window.__gameError = 'WebGL context lost';
});

let renderer;
try {
  renderer = createRenderer(canvas);
} catch (error) {
  byId('fatal').classList.add('show');
  byId('fatal-msg').textContent = String(error?.message ?? error);
  throw error;
}

const island = generateIsland(seed);
let mesh = buildMesh(island);
renderer.setMesh(mesh);

let builds = 1;
function rebuild() {
  builds++;
  mesh = buildMesh(island);
  renderer.setMesh(mesh);
  return mesh;
}

window.__bountyHunt = {
  seed,
  island,
  renderer,
  rebuild,
  frames: 0,
  get builds() { return builds; },
  get mesh() { return mesh; },
  get meshInfo() {
    return { faces: mesh.faces, vertices: mesh.vertices.length / 10 };
  },
};

let time = 0;
let last = performance.now();

function orbit(timeSeconds) {
  const [cx, cz] = island.center;
  const angle = timeSeconds * 0.07 + 0.7;
  const eye = [cx + 20 * Math.cos(angle), WORLD.surfaceY + 9, cz + 20 * Math.sin(angle)];
  const yaw = Math.atan2(-(cx - eye[0]), -(cz - eye[2]));
  const dx = cx - eye[0];
  const dz = cz - eye[2];
  const pitch = Math.atan2(WORLD.surfaceY + 1 - eye[1], Math.hypot(dx, dz));
  return { eye, yaw, pitch };
}

function draw(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  time += dt;
  const cam = orbit(SHOT_TIME + time * 0.3);
  renderer.setCamera(cam.eye, cam.yaw, cam.pitch);
  renderer.frame(SHOT_TIME + time * 0.3);
  renderer.clear();
  renderer.drawSky();
  renderer.drawWorld();
  if (window.__bountyHunt) window.__bountyHunt.frames++;
  requestAnimationFrame(draw);
}

byId('title').hidden = false;
requestAnimationFrame(draw);
