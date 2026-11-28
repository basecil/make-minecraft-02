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
    if (isl.critical && !used.has(`${isl.critical.x},${isl.critical.z}`)) {
      columns.push({ x: isl.critical.x, z: isl.critical.z, critical: true });
      used.add(`${isl.critical.x},${isl.critical.z}`);
    }
    for (let i = 0; i < 5; i++) {
      const col = decoyColumn(isl, seed, cx, cz, 9, used, i);
      if (col) columns.push(col);
    }
    game.scan = { until: game.elapsed + 8, columns, started: game.elapsed };
    game.target = { x: Math.round(cx) + 1, y: surfaceY, z: Math.round(cz) - 1 };

    const eye = [cx + 12.2, surfaceY + 8.6, cz + 13.4];
    lookFrom(game, eye, [cx, surfaceY - 5.5, cz]);
    game.syncHud();
    return;
  }

  if (scene === 'play') {
    const bug = isl.bugList
      .filter((b) => b.tier === 'MEDIUM')
      .sort((a, b) => a.depth - b.depth)[0];
    // A real dig: a 3x3 shaft down to the suspect block, open to the void.
    for (let dy = 1; dy <= 4; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) isl.mine(bug.x + dx, bug.y + dy, bug.z + dz);
      }
    }
    game.remesh();
    game.player.spawnAt(bug.x + 0.5, bug.y + 1, bug.z + 0.5, 0);
    game.player.pitch = -1.5;
    game.elapsed = 58;
    game.aim();
    game.mineBlock();
    // Freeze a rich burst and frame the fresh claim close up.
    game.particles.spawnBounty(bug.x, bug.y, bug.z, '#ff9f43', 40);
    game.particles.update(0.12);
    for (const p of game.particles.items) {
      p.size = Math.max(p.size, 0.14) * 1.5;
      p.life = p.ttl;
    }
    const localTop = isl.surfaceOf(bug.x, bug.z);
    const eye = [bug.x + 8.4, localTop + 11.2, bug.z + 9.2];
    lookFrom(game, eye, [bug.x + 0.5, bug.y + 0.4, bug.z + 0.5]);
    game.player.spawnAt(eye[0], eye[1] - 1.6, eye[2], 0);
    game.target = { x: bug.x, y: bug.y, z: bug.z };
    game.shake = 0;
    game.syncHud();
    // Captures can take a few seconds; keep the claim toast on screen.
    hud.showToast({ tier: bug.tier, message: 'bug found', pay: bug.pay, ms: 60000 });
    return;
  }

  if (scene === 'collapse') {
    // A late contract: two found, the rim giving way, a HIGH lost with it.
    const found = isl.bugList.filter((b) => b.tier === 'MEDIUM').slice(0, 2);
    for (const bug of found) markFound(game, bug);
    const victim = isl.bugList.find((b) => b.tier === 'HIGH' && !b.found);
    game.integrity = 6;
    game.scans = 0;
    game.collapses = 3;
    game.collapseRim(6);
    game.collapses = 3;
    // Make sure the skipped row is populated even if the peel missed that bug.
    if (victim && !victim.skipped && !victim.found) game.skipBug(victim);
    for (let i = 0; i < 6; i++) game.updateDebris(1 / 60);
    const removed = game.lastCollapse?.removed ?? [];
    let focus = null;
    for (const block of removed) {
      const d = Math.hypot(block.x - cx, block.z - cz);
      if (!focus || d > focus.d) focus = { x: block.x, y: block.y, z: block.z, d };
    }
    if (!focus) focus = { x: Math.round(cx) + 6, y: surfaceY - 4, z: Math.round(cz) + 6, d: 8 };
    // Stand outside the bite and look along the collapsing edge, so the void,
    // the loose cubes and the missing rim are all in frame.
    const ox = focus.x - cx;
    const oz = focus.z - cz;
    const ol = Math.hypot(ox, oz) || 1;
    const eye = [focus.x + (ox / ol) * 7.5, focus.y + 5.2, focus.z + (oz / ol) * 7.5];
    lookFrom(game, eye, [focus.x - (ox / ol) * 4.0, focus.y - 3.2, focus.z - (oz / ol) * 4.0]);
    game.player.spawnAt(eye[0], eye[1] - 1.6, eye[2], 0);
    game.shake = 0.55;
    game.elapsed = 204;
    // Float a handful of real removed cubes out over the void, so the collapse
    // is visible in the still as dislodged blocks rather than a missing band.
    const pool = game.debris.slice(0, 14);
    for (const f of pool) {
      const fx = f.x - cx;
      const fz = f.z - cz;
      const fl = Math.hypot(fx, fz) || 1;
      f.dx += (fx / fl) * 2.6;
      f.dz += (fz / fl) * 2.6;
      f.dy += 1.4;
      f.size = 1;
      f.life = 60;
      f.ttl = 60;
    }
    game.syncHud();
    hud.showToast({ tier: victim.tier, message: `skipped · total -$${game.skippedTotal}`, pay: victim.pay, ms: 60000, warn: true });
    return;
  }
}

/** Render the staged frame at the fixed shot time (called from the loop). */
export function renderShot(game) {
  game.render(SHOT_TIME);
}
