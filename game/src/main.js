// BOUNTY HUNT boot module: renderer, run state, HUD, audio, input and the
// overlay flow (title -> play -> win/fail -> new contract). The frame loop and
// the DOM shell live here; the game rules live in game.js.

import { AIR, BLOCKS, BOUNTY_TARGET, HOLDABLE, SHOT_SCENES, WORLD } from './config.js';
import { createAudio } from './audio.js';
import { Game } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 7) || 7;
const shotParam = params.get('shot');
const shotMode = SHOT_SCENES.includes(shotParam);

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

const hud = createHud();
const audio = createAudio();
const game = new Game({ renderer, hud, audio, seed });

const ui = {
  show(name) {
    byId('title').hidden = name !== 'title';
    byId('pause').hidden = name !== 'paused';
    byId('end').hidden = name !== 'end';
    hud.setVisible(name === 'play' || name === 'paused');
  },
  end(info) {
    const win = info.kind === 'win';
    const copy = {
      critical: {
        title: 'CORE BUG CLAIMED',
        body: `The CRITICAL was real, and it is yours: the ${info.bounty} contract closes with ${info.integrity}% of the codebase still standing.`,
      },
      target: {
        title: 'CONTRACT CLOSED',
        body: `You banked $${info.bounty} in bounties and hit the target before the island gave way.`,
      },
      integrity: {
        title: 'THE CODEBASE IS GONE',
        body: `You mined the island to nothing. ${info.bugsFound} of ${info.bugsTotal} bugs were claimed; the rest went down with the rock.`,
      },
      void: {
        title: 'LOST TO THE VOID',
        body: 'You stepped off the edge and the run kept going without you.',
      },
      'critical-skipped': {
        title: 'THE CORE BUG IS LOST',
        body: `The CRITICAL went down in a rim collapse. Nothing else on this island is worth the trip.`,
      },
    }[info.reason] ?? { title: 'RUN OVER', body: 'The island is closed.' };
    byId('end-eyebrow').textContent = win ? 'contract closed' : ({
      integrity: 'run over · integrity 0',
      void: 'run over · lost to the void',
      'critical-skipped': 'run over · core bug skipped',
    }[info.reason] ?? 'run over');
    const titleNode = byId('end-title');
    titleNode.textContent = copy.title;
    titleNode.className = `end-title ${win ? 'win' : 'fail'}`;
    byId('end-body').textContent = copy.body;
    byId('end-note').textContent = win
      ? (info.reason === 'target' ? `target ${hud.money(BOUNTY_TARGET)} reached · ${info.skipped ? hud.money(info.skipped) + ' skipped' : 'nothing skipped'}` : `core bug · ${info.integrity}% integrity left`)
      : `integrity ${info.integrity}% · ${info.bugsFound}/${info.bugsTotal} bugs claimed · ${info.skippedBugs ?? 0} skipped`;
    byId('end-bounty').textContent = hud.money(info.bounty);
    byId('end-bugs').textContent = `${info.bugsFound}/${info.bugsTotal}`;
    byId('end-skipped').textContent = hud.money(info.skipped);
    byId('end-time').textContent = hud.formatTime(info.elapsed);
    this.show('end');
  },
};

const input = createInput(canvas, {
  lock: () => {
    if (game.state === 'play') input.requestLock();
  },
  mine: () => {
    if (game.state === 'play') game.mineBlock();
  },
  place: () => {
    if (game.state === 'play') game.placeBlock();
  },
  cycle: (direction) => {
    if (game.state === 'play') game.cycleSelected(direction);
  },
  pause: () => {
    if (game.state === 'play' && game.pause()) {
      input.releaseLock();
      ui.show('paused');
    }
  },
  keyPressed: (code) => {
    if (game.state !== 'play') return;
    if (code === 'KeyF') game.placeBlock();
    if (code === 'KeyQ') game.scanColumns();
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit) game.selectKind(HOLDABLE[Number(digit[1]) - 1]);
    if (code === 'KeyM') toggleMute();
  },
});

game.onEnd = (info) => {
  input.releaseLock();
  ui.end(info);
};

function startRun() {
  audio.unlock();
  game.start();
  game.cameraOverride = null;
  ui.show('play');
  input.requestLock();
}

function resume() {
  audio.unlock();
  if (game.resume()) {
    ui.show('play');
    input.requestLock();
  }
}

function restart() {
  audio.unlock();
  const seed = game.restart();
  game.cameraOverride = null;
  ui.show('play');
  hud.toast(`NEW CONTRACT · SEED ${seed}`, 2200);
  input.requestLock();
}

function abandon() {
  game.pause();
  game.restart();
  game.state = 'title';
  ui.show('title');
if (shotMode) stageShot(game, ui, hud, shotParam, seed);
  input.releaseLock();
}

function toggleMute() {
  audio.unlock();
  const muted = audio.toggle();
  const label = muted ? 'SOUND OFF' : 'SOUND ON';
  byId('mute-btn').textContent = label;
  byId('mute-title').textContent = `Sound: ${muted ? 'off' : 'on'}`;
}

hud.bindScan(() => game.scanColumns());
byId('play-btn').addEventListener('click', () => startRun());
byId('resume-btn').addEventListener('click', () => resume());
byId('restart-btn').addEventListener('click', () => restart());
byId('quit-btn').addEventListener('click', () => abandon());
byId('pause').addEventListener('click', (event) => {
  if (event.target.closest('button')) return;
  resume();
});
byId('mute-btn').addEventListener('click', (event) => {
  event.stopPropagation();
  toggleMute();
});
byId('mute-title').addEventListener('click', (event) => {
  event.stopPropagation();
  toggleMute();
});

ui.show('title');
if (shotMode) stageShot(game, ui, hud, shotParam, seed);

/** Title backdrop: a slow orbit over the island, behind the title card. */
function titleCamera(timeSeconds) {
  const [cx, cz] = game.island.center;
  const angle = timeSeconds * 0.08 + 0.7;
  const eye = [cx + 19 * Math.cos(angle), WORLD.surfaceY + 8.5, cz + 19 * Math.sin(angle)];
  const dx = cx - eye[0];
  const dz = cz - eye[2];
  return {
    eye,
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(WORLD.surfaceY + 0.5 - eye[1], Math.hypot(dx, dz)),
  };
}

let time = 0;
let last = performance.now();
let shotFrames = 0;

function draw(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  time += dt;

  if (shotMode) {
    // Staged scenes are frozen: fixed render time, no physics, no look.
    if (game.state === 'title') {
      const cam = titleCamera(2.4);
      game.cameraOverride = { ...cam, pitch: cam.pitch };
    }
    game.render(2.4);
    window.__bountyHunt.frames++;
    shotFrames++;
    if (shotFrames >= 2) window.__shotReady = true;
    requestAnimationFrame(draw);
    return;
  }

  if (game.state === 'title') {
    const cam = titleCamera(time);
    game.cameraOverride = { ...cam, pitch: cam.pitch };
    game.elapsed = 0;
  } else if (game.state === 'play') {
    const [dx, dy] = input.takeLook();
    if (dx || dy) game.player.look(dx, dy);
    game.update(dt, input.command());
  }

  game.render(time);
  window.__bountyHunt.frames++;
  if (shotMode) {
    shotFrames++;
    if (shotFrames >= 2) window.__shotReady = true;
  }
  requestAnimationFrame(draw);
}

window.__bountyHunt = {
  game,
  hud,
  audio,
  input,
  ui,
  renderer,
  startRun,
  resume,
  restart,
  abandon,
  seed,
  shotMode,
  scene: shotParam,
  frames: 0,
  get builds() { return game.builds; },
  get island() { return game.island; },
  get player() { return game.player; },
  get mesh() { return game.mesh; },
  get meshInfo() {
    const m = game.mesh;
    return { faces: m?.faces ?? 0, vertices: (m?.vertices.length ?? 0) / 10 };
  },
  blocks: BLOCKS.filter((b) => b.id !== AIR).map((b) => ({
    id: b.id, key: b.key, name: b.name, color: b.color,
  })),
  get bugs() {
    return game.island.bugList.map((b) => ({ ...b }));
  },
  get bugTierCounts() { return game.bugTierCounts; },
  tick(dt, cmd = {}) {
    if (cmd.look) game.player.look(cmd.look[0], cmd.look[1]);
    game.update(dt, cmd);
    return game.player.pos;
  },
  rebuild: () => game.rebuild(),
  mine: () => game.mineBlock(),
  place: () => game.placeBlock(),
  scan: () => game.scanColumns(),
  select: (id) => game.selectKind(id),
  project: (p) => renderer.project(p),
  aimAt(target) {
    const eye = game.player.eye;
    const dx = target.x + 0.5 - eye[0];
    const dy = target.y + 0.5 - eye[1];
    const dz = target.z + 0.5 - eye[2];
    game.player.yaw = Math.atan2(-dx, -dz);
    game.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    return game.aim();
  },
};

requestAnimationFrame(draw);
