// Staged screenshot scenes. Each scene is built from the seed alone by driving
// the real game verbs (mineBlock, scanColumns, collapseRim), then parked on a
// free camera. ?shot=<scene>&seed=N sets window.__shotReady once two frames
// have rendered, so the capture harness never photographs a half-built frame.

import { AIR, BUG, HOLDABLE, SHOT_TIME, WORLD } from './config.js';
import { hash2 } from './random.js';

/** Point a free camera at a world point. */
export function lookFrom(game, eye, target) {
  const dx = target[0] - eye[0];
  const dy = target[1] - eye[1];
  const dz = target[2] - eye[2];
  game.cameraOverride = {
    eye,
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

/** Mark a bug as already claimed, so the hunter board and HUD read as mid-run. */
function markFound(game, bug) {
  if (bug.found || bug.skipped) return false;
  bug.found = true;
  game.found.push(bug);
  game.island.set(bug.x, bug.y, bug.z, BUG);
  return true;
}

/** Open a pocket above a bug so the staged camera can see the claim. */
function openAbove(game, bug, height = 3) {
  for (let y = bug.y + 1; y <= bug.y + height; y++) game.island.mine(bug.x, y, bug.z);
}

/** A deterministic decoy column near a point, for the scan scene. */
function decoyColumn(island, seed, cx, cz, radius, used, n) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const angle = hash2(seed + n * 17, attempt, n) * Math.PI * 2;
    const dist = 2 + hash2(seed + 31, attempt + 7, n) * radius;
    const x = Math.round(cx + Math.cos(angle) * dist);
    const z = Math.round(cz + Math.sin(angle) * dist);
    if (x < 1 || z < 1 || x > island.sizeX - 2 || z > island.sizeZ - 2) continue;
    const key = `${x},${z}`;
    if (used.has(key)) continue;
    if (island.groundHeight(x, z) < 1) continue;
    used.add(key);
    return { x, z, critical: false };
  }
  return null;
}

export function stageShot(game, ui, hud, scene, seed) {
  game.newRun(seed, 'play');
  const isl = game.island;
  const [cx, cz] = isl.center;
  const surfaceY = isl.surfaceOf(Math.round(cx), Math.round(cz));
  ui.show(scene === 'title' ? 'title' : 'play');

  if (scene === 'title') {
    game.state = 'title';
    game.cameraOverride = null;
    hud.setVisible(false);
    return;
  }

  game.state = 'play';

  if (scene === 'scan') {
    // Mid-run: four claims banked, integrity spent, a scan still live. One
    // flagged column is the CRITICAL, so the magenta beam reads immediately.
    const found = isl.bugList.filter((b) => b.tier === 'HIGH').slice(0, 3)
      .concat(isl.bugList.filter((b) => b.tier === 'MEDIUM').slice(0, 1));
    for (const bug of found) markFound(game, bug);
    game.integrity = 62;
    game.scans = 2;
    game.elapsed = 143;

    const used = new Set();
    const columns = [];
    const near = isl.bugList.filter((b) => Math.hypot(b.x - cx, b.z - cz) <= 8);
    for (const bug of near) {
      columns.push({ x: bug.x, z: bug.z, critical: bug.tier === 'CRITICAL' });
      used.add(`${bug.x},${bug.z}`);
    }
    for (let i = 0; i < 5; i++) {
      const col = decoyColumn(isl, seed, cx, cz, 9, used, i);
      if (col) columns.push(col);
    }
    game.scan = { until: game.elapsed + 8, columns, started: game.elapsed };
    game.target = { x: Math.round(cx) + 1, y: surfaceY, z: Math.round(cz) - 1 };

    const eye = [cx + 15.5, surfaceY + 11.5, cz + 16.5];
    lookFrom(game, eye, [cx, surfaceY - 3.5, cz]);
    game.syncHud();
    return;
  }

  if (scene === 'play') {
    const bug = isl.bugList
      .filter((b) => b.tier === 'HIGH')
      .sort((a, b) => a.depth - b.depth)[0];
    openAbove(game, bug, 3);
    game.remesh();
    game.player.spawnAt(bug.x + 0.5, bug.y + 1, bug.z + 0.5, 0);
    game.player.pitch = -1.5;
    game.elapsed = 58;
    game.aim();
    game.mineBlock();
    // Freeze a rich burst and frame the fresh claim close up.
    game.particles.spawnBounty(bug.x, bug.y, bug.z, '#ff9f43', 40);
    game.particles.update(0.12);
    const eye = [bug.x + 3.4, bug.y + 3.2, bug.z + 3.9];
    lookFrom(game, eye, [bug.x + 0.5, bug.y + 0.6, bug.z + 0.5]);
    game.player.spawnAt(eye[0], eye[1] - 1.6, eye[2], 0);
    game.target = { x: bug.x, y: bug.y, z: bug.z };
    game.shake = 0;
    game.syncHud();
    return;
  }

  if (scene === 'collapse') {
    // A late contract: two found, the rim giving way, a HIGH lost with it.
    const found = isl.bugList.filter((b) => b.tier === 'MEDIUM').slice(0, 2);
    for (const bug of found) markFound(game, bug);
    const victim = isl.bugList.find((b) => b.tier === 'HIGH' && !b.found);
    game.integrity = 6;
    game.scans = 0;
    game.collapses = 180;
    game.collapseRim(6);
    game.collapses = 3;
    // Make sure the skipped row is populated even if the peel missed that bug.
    if (victim && !victim.skipped && !victim.found) game.skipBug(victim);
    for (let i = 0; i < 18; i++) game.updateFalling(1 / 60);
    const removed = game.lastCollapse?.removed ?? [];
    let focus = null;
    for (const block of removed) {
      const d = Math.hypot(block.x - cx, block.z - cz);
      if (!focus || d > focus.d) focus = { x: block.x, y: block.y, z: block.z, d };
    }
    if (!focus) focus = { x: Math.round(cx) + 6, y: surfaceY - 4, z: Math.round(cz) + 6, d: 8 };
    const eye = [focus.x - 5.5, focus.y + 8.5, focus.z + 6.5];
    lookFrom(game, eye, [focus.x, focus.y - 2.5, focus.z]);
    game.player.spawnAt(eye[0], eye[1] - 1.6, eye[2], 0);
    game.shake = 0.55;
    game.elapsed = 204;
    game.syncHud();
    return;
  }
}

/** Render the staged frame at the fixed shot time (called from the loop). */
export function renderShot(game) {
  game.render(SHOT_TIME);
}
