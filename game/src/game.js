// BOUNTY HUNT run state: the codebase, the player, the aimed block and the
// verbs that define the game. mineBlock() takes a block out of the world and
// checks what was hiding in it; claimBounty() pays a bug; skipBug() records one
// lost to a collapse; collapseEdge() lives in world.js.

import {
  BLOCKS, BOUNTY_TARGET, BUG, BUG_ORDER, BUG_TIERS, COLLAPSE_THRESHOLDS, HOLDABLE,
  INTEGRITY, PLAYER, SCAN_CHARGES, SCAN_RADIUS, SCAN_SECONDS,
} from './config.js';
import { buildMesh, cubeMeshFor, raycast } from './mesh.js';
import { ParticleSystem } from './particles.js';
import { Player } from './player.js';
import { collapseEdge, findSpawn, generateIsland } from './world.js';

const EMPTY_MESH = { vertices: new Float32Array(0) };

export class Game {
  constructor({ renderer, hud = null, audio = null, seed = 7 } = {}) {
    this.renderer = renderer;
    this.hud = hud;
    this.audio = audio;
    this.particles = new ParticleSystem();
    this.player = new Player();
    this.seed = seed >>> 0;
    this.builds = 0;
    this.state = 'title';
    this.newRun(this.seed, 'title');
  }

  /** Fresh contract: new island, new bug map, new counters. */
  newRun(seed, phase = 'play') {
    this.seed = seed >>> 0;
    this.island = generateIsland(this.seed);
    const spawn = findSpawn(this.island);
    this.spawn = spawn;
    this.player.spawnAt(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.particles.clear();
    this.target = null;
    this.inventory = {};
    for (const id of HOLDABLE) this.inventory[id] = 0;
    this.selected = HOLDABLE[1];
    this.integrity = INTEGRITY;
    this.integrityMax = INTEGRITY;
    this.scans = SCAN_CHARGES;
    this.bounty = 0;
    this.collapses = 0;
    this.collapsedThresholds = new Set();
    this.debris = [];
    this.shake = 0;
    this.elapsed = 0;
    this.endInfo = null;
    this.cameraOverride = null;
    this.scan = null;
    this.found = [];
    this.skipped = [];
    this.bugs = this.island.bugList;
    this.critical = this.island.critical;
    this.state = phase;
    this.rebuild();
    this.syncHud();
  }

  get integrityPercent() {
    return Math.max(0, Math.min(100, Math.floor((100 * this.integrity) / this.integrityMax)));
  }

  get bugsTotal() {
    return this.bugs.length;
  }

  get bugsFound() {
    return this.found.length;
  }

  get skippedTotal() {
    return this.skipped.reduce((sum, b) => sum + b.pay, 0);
  }

  get foundTotal() {
    return this.found.reduce((sum, b) => sum + b.pay, 0);
  }

  /** How many blocks below its column's surface the CRITICAL sits. */
  get coreDepth() {
    const c = this.critical;
    if (!c) return 0;
    return Math.max(0, this.island.surfaceOf(c.x, c.z) - c.y);
  }

  /** Remaining bugs by tier: the harness and the HUD both read this. */
  get bugTierCounts() {
    const counts = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
    for (const bug of this.bugs) {
      if (!bug.found && !bug.skipped) counts[bug.tier]++;
    }
    return counts;
  }

  get score() {
    return this.foundTotal + this.bugsFound * 25 + this.collapses * 10;
  }

  start() {
    if (this.state === 'title') this.state = 'play';
    this.syncHud();
  }

  pause() {
    if (this.state !== 'play') return false;
    this.state = 'paused';
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this.state = 'play';
    return true;
  }

  restart() {
    // A restart is a new contract: a fresh seed, island and bug map. The next
    // seed is mixed from the current one so restarts walk a long, distinct
    // chain rather than reusing an island.
    let next = (Math.imul(this.seed ^ 0x9e3779b1, 1664525) + 1013904223) >>> 0;
    if (next === this.seed) next = (next + 1) >>> 0;
    this.newRun(next, 'play');
    return this.seed;
  }

  end(kind, reason) {
    if (this.state !== 'play') return null;
    this.state = kind;
    if (kind === 'win') this.audio?.win();
    else this.audio?.fail();
    this.endInfo = {
      kind,
      reason,
      bounty: this.foundTotal,
      bugsFound: this.bugsFound,
      bugsTotal: this.bugsTotal,
      skipped: this.skippedTotal,
      skippedBugs: this.skipped.length,
      integrity: this.integrityPercent,
      elapsed: this.elapsed,
      collapses: this.collapses,
    };
    this.onEnd?.(this.endInfo);
    return this.endInfo;
  }

  /** Rebuild and upload the visible mesh; only called when the grid changes. */
  rebuild() {
    this.builds++;
    this.mesh = buildMesh(this.island);
    this.renderer?.setMesh(this.mesh);
    return this.mesh;
  }

  remesh() {
    return this.rebuild();
  }

  aim() {
    const eye = this.player.eye;
    this.target = raycast(this.island, eye, this.player.forward, PLAYER.reach);
    return this.target;
  }

  mineBlock() {
    if (this.state !== 'play') return null;
    const hit = this.aim();
    if (!hit) return null;
    const bug = this.island.bugAt(hit.x, hit.y, hit.z);
    const id = this.island.mine(hit.x, hit.y, hit.z);
    if (id === 0) return null;
    this.lastMined = { ...hit, id };

    if (bug && !bug.found && !bug.skipped) {
      this.claimBounty(bug, hit);
      this.remesh();
      this.syncHud();
      return this.lastMined;
    }

    this.particles.spawnBreak(hit.x, hit.y, hit.z, id);
    this.audio?.mine();
    if (HOLDABLE.includes(id)) {
      this.inventory[id] = (this.inventory[id] ?? 0) + 1;
      this.selected = id;
    }
    this.spendIntegrity(1);
    this.remesh();
    this.syncHud();
    this.checkFail();
    return this.lastMined;
  }

  /** A bug is found: pay it, leave a glowing mark and celebrate by tier. */
  claimBounty(bug, hit) {
    bug.found = true;
    this.found.push(bug);
    this.island.set(bug.x, bug.y, bug.z, BUG);
    this.integrity = Math.max(0, this.integrity - 1);
    this.particles.spawnBounty(bug.x, bug.y, bug.z, BUG_TIERS[bug.tier].color, bug.tier === 'CRITICAL' ? 48 : 30);
    this.audio?.tier(bug.tier);
    this.hud?.showToast({ tier: bug.tier, message: 'bug found', pay: bug.pay, ms: 2400 });
    this.hud?.flash(bug.pay);
    this.lastClaim = bug;
    if (this.foundTotal >= BOUNTY_TARGET) {
      this.end('win', 'target');
    } else if (bug.tier === 'CRITICAL') {
      this.end('win', 'critical');
    }
    return bug;
  }

  /** A collapse took a bug with it: named, dollar-valued, gone for good. */
  skipBug(bug) {
    if (bug.found || bug.skipped) return null;
    bug.skipped = true;
    this.skipped.push(bug);
    this.audio?.skip();
    this.lastSkip = bug;
    if (bug.tier === 'CRITICAL') {
      this.end('fail', 'critical-skipped');
    } else {
      this.hud?.showToast({
        tier: bug.tier,
        message: `skipped · total -$${this.skippedTotal}`,
        pay: bug.pay,
        ms: 2800,
        warn: true,
      });
    }
    return bug;
  }

  spendIntegrity(amount) {
    this.integrity = Math.max(0, this.integrity - amount);
    const pct = this.integrityPercent;
    for (const threshold of COLLAPSE_THRESHOLDS) {
      if (pct <= threshold && !this.collapsedThresholds.has(threshold)) {
        this.collapsedThresholds.add(threshold);
        this.collapseRim(threshold);
        break;
      }
    }
  }

  collapseRim(threshold) {
    const result = collapseEdge(this.island, {
      bandWidth: 1.0 + this.collapses * 0.12,
      maxBlocks: 110,
    });
    this.collapses++;
    this.lastCollapse = { threshold, ...result };
    if (result.removed.length > 0) {
      this.audio?.collapse();
      this.spawnDebris(result.removed);
      this.shake = 1;
      this.remesh();
      const lost = result.bugs.filter((b) => !b.found && !b.skipped);
      if (lost.length > 0) {
        for (const bug of lost) this.skipBug(bug);
      } else {
        this.hud?.toast(`RIM COLLAPSE — INTEGRITY ${this.integrityPercent}%`, 2000);
      }
      this.syncHud();
    }
    return result;
  }

  spawnDebris(removed, limit = 84) {
    const step = Math.max(1, Math.ceil(removed.length / limit));
    for (let i = 0; i < removed.length; i += step) {
      const b = removed[i];
      const jitter = (n) => (((b.x * 73 + b.y * 131 + b.z * 17 + n) % 11) / 11 - 0.5);
      this.debris.push({
        x: b.x, y: b.y, z: b.z, id: b.id,
        dx: 0, dy: 0, dz: 0,
        vx: jitter(1) * 1.7,
        vy: -0.5 - Math.abs(jitter(2)) * 1.4,
        vz: jitter(3) * 1.7,
        size: 1,
        life: 2.6,
        ttl: 2.6,
      });
    }
  }

  updateDebris(dt) {
    if (this.debris.length === 0) return;
    let write = 0;
    for (const f of this.debris) {
      f.vy -= 14 * dt;
      f.dx += f.vx * dt;
      f.dy += f.vy * dt;
      f.dz += f.vz * dt;
      f.life -= dt;
      f.size = Math.max(0.2, f.life / f.ttl);
      if (f.life > 0 && f.y + f.dy > -20) this.debris[write++] = f;
      else this.particles.spawnDust(f.x + f.dx, f.y + f.dy, f.z + f.dz, 1);
    }
    this.debris.length = write;
  }

  /** Spend one scan charge on the columns around the player. Information, not
   * an answer: real bug columns and seeded decoys light up together. */
  scanColumns() {
    if (this.state !== 'play') return null;
    if (this.scans <= 0) {
      this.hud?.toast('NO SCANS LEFT', 1500);
      return null;
    }
    this.scans--;
    this.audio?.scan();
    const isl = this.island;
    const px = Math.round(this.player.pos[0]);
    const pz = Math.round(this.player.pos[2]);
    const columns = [];
    const seen = new Set();
    const add = (x, z) => {
      if (x < 1 || z < 1 || x > isl.sizeX - 2 || z > isl.sizeZ - 2) return;
      const key = `${x},${z}`;
      if (seen.has(key)) return;
      seen.add(key);
      const critical = isl.bugList.some((b) => b.x === x && b.z === z && b.tier === 'CRITICAL' && !b.found && !b.skipped);
      columns.push({ x, z, critical });
    };
    for (const bug of isl.bugList) {
      if (bug.found || bug.skipped) continue;
      if (Math.hypot(bug.x - px, bug.z - pz) <= SCAN_RADIUS) add(bug.x, bug.z);
    }
    // Decoys: columns that look suspicious but may hold nothing at all.
    let decoys = 0;
    for (let i = 0; i < 90 && decoys < 7; i++) {
      const x = px + Math.round((Math.random() - 0.5) * SCAN_RADIUS * 2);
      const z = pz + Math.round((Math.random() - 0.5) * SCAN_RADIUS * 2);
      if (Math.hypot(x - px, z - pz) > SCAN_RADIUS) continue;
      if (seen.has(`${x},${z}`)) continue;
      if (isl.groundHeight(x, z) < 1) continue;
      add(x, z);
      decoys++;
    }
    this.scan = { until: this.elapsed + SCAN_SECONDS, columns, started: this.elapsed };
    this.hud?.toast(`SCAN — ${columns.length} COLUMNS FLAGGED`, 1800);
    this.syncHud();
    return this.scan;
  }

  placeBlock() {
    if (this.state !== 'play') return null;
    const kind = this.selected;
    const have = this.inventory[kind] ?? 0;
    if (have <= 0) {
      this.hud?.toast(`NO ${this.blockName(kind).toUpperCase()} LEFT`, 1400);
      return null;
    }
    const hit = this.aim();
    if (!hit) return null;
    const x = hit.x + hit.normal[0];
    const y = hit.y + hit.normal[1];
    const z = hit.z + hit.normal[2];
    if (!this.island.inBounds(x, y, z) || this.island.isSolid(x, y, z)) return null;
    if (this.playerOverlaps(x, y, z)) {
      this.hud?.toast('TOO CLOSE TO PLACE', 1400);
      return null;
    }
    this.island.set(x, y, z, kind);
    this.island.solid++;
    this.inventory[kind] = have - 1;
    // Placement never gives integrity back: the contract only goes one way.
    this.particles.spawnBreak(x + 0.5, y + 0.5, z + 0.5, kind, 5);
    this.audio?.place();
    this.remesh();
    this.lastPlaced = { x, y, z, id: kind };
    this.syncHud();
    return this.lastPlaced;
  }

  playerOverlaps(x, y, z) {
    const p = this.player.pos;
    const hw = this.player.width / 2;
    return (
      p[0] + hw > x && p[0] - hw < x + 1 &&
      p[1] + this.player.height > y && p[1] < y + 1 &&
      p[2] + hw > z && p[2] - hw < z + 1
    );
  }

  selectKind(id) {
    if (!HOLDABLE.includes(id)) return;
    this.selected = id;
    this.syncHud();
  }

  cycleSelected(direction) {
    const at = HOLDABLE.indexOf(this.selected);
    const next = (at + direction + HOLDABLE.length) % HOLDABLE.length;
    this.selectKind(HOLDABLE[next]);
  }

  blockName(id) {
    return BLOCKS[id]?.name ?? 'Block';
  }

  checkFail() {
    if (this.state !== 'play') return;
    if (this.integrityPercent <= 0) this.end('fail', 'integrity');
    else if (this.player.pos[1] < PLAYER.killY) this.end('fail', 'void');
  }

  update(dt, cmd = {}) {
    if (this.state !== 'play') return;
    this.elapsed += dt;
    this.player.update(dt, this.island, { forward: 0, strafe: 0, jump: false, ...cmd });
    this.particles.update(dt);
    this.updateDebris(dt);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    if (this.scan && this.elapsed > this.scan.until) this.scan = null;
    this.aim();
    this.syncHud();
    this.checkFail();
  }

  syncHud() {
    if (!this.hud) return;
    this.hud.render({
      bounty: this.foundTotal,
      target: BOUNTY_TARGET,
      bugsFound: this.bugsFound,
      bugsTotal: this.bugsTotal,
      integrity: this.integrityPercent,
      blocksSpent: this.integrityMax - this.integrity,
      scans: this.scans,
      scanActive: Boolean(this.scan),
      skippedTotal: this.skippedTotal,
      seed: this.seed,
      clock: this.hud.formatTime(this.elapsed),
      inventory: this.inventory,
      selected: this.selected,
      board: {
        found: this.found.slice().sort((a, b) => BUG_ORDER.indexOf(b.tier) - BUG_ORDER.indexOf(a.tier)),
        skipped: this.skipped.slice().sort((a, b) => b.pay - a.pay),
        target: BOUNTY_TARGET,
      },
    });
  }

  render(time) {
    const r = this.renderer;
    if (!r) return;
    const cam = this.cameraOverride;
    let eye = cam ? cam.eye : this.player.eye;
    let yaw = cam ? cam.yaw : this.player.yaw;
    let pitch = cam ? cam.pitch : this.player.pitch;
    if (this.shake > 0 && !cam) {
      const s = this.shake * this.shake;
      eye = [eye[0] + Math.sin(time * 61) * 0.08 * s, eye[1] + Math.sin(time * 47) * 0.1 * s, eye[2]];
      yaw += Math.sin(time * 53) * 0.01 * s;
    }
    r.setCamera(eye, yaw, pitch);
    r.frame(time);
    r.clear();
    r.drawVoid();
    r.drawWorld();
    if (this.debris.length > 0) {
      r.setGhostMesh(cubeMeshFor(this.debris));
      r.drawGhost();
      this.ghostWasDrawn = true;
    } else if (this.ghostWasDrawn) {
      r.setGhostMesh(EMPTY_MESH);
      this.ghostWasDrawn = false;
    }
    if (this.target) r.drawHighlight([this.target.x, this.target.y, this.target.z], [0.2, 1.0, 0.45]);
    if (this.scan) this.drawScanBeams(time);
    if (this.critical && !this.critical.found && !this.critical.skipped) this.drawCriticalGlow(time);
    const particles = this.particles.buffer;
    r.drawParticles(particles.data, particles.count);
  }

  /** Vertical additive beams over the scanned columns: green normally, the
   * CRITICAL column magenta. Drawn over the world so a scan reads through rock. */
  drawScanBeams(time) {
    const isl = this.island;
    const fade = Math.min(1, Math.max(0, (this.scan.until - this.elapsed) / 1.2));
    const points = [];
    const critical = [];
    for (const col of this.scan.columns) {
      const top = isl.surfaceOf(col.x, col.z);
      if (top < 0) continue;
      const color = col.critical ? [1.0, 0.08, 0.78] : [0.16, 0.95, 0.36];
      const size = col.critical ? 1.05 : 0.62;
      for (let y = Math.max(1, top - 12); y <= top + 0.6; y += 0.5) {
        const wobble = 1 + 0.16 * Math.sin(time * 4 + y * 1.7);
        const point = [col.x + 0.5, y, col.z + 0.5, color[0] * fade, color[1] * fade, color[2] * fade, size * wobble];
        if (col.critical) critical.push(...point);
        else points.push(...point);
      }
    }
    // Green columns glow additively; the CRITICAL core is drawn opaque so its
    // magenta survives over the island instead of adding up to white.
    if (points.length) this.renderer.drawGlow(new Float32Array(points), false);
    if (critical.length) this.renderer.drawGlow(new Float32Array(critical), false, true);
  }

  drawCriticalGlow(time) {
    const b = this.critical;
    const pulse = 0.85 + 0.15 * Math.sin(time * 2.6);
    this.renderer.drawGlow(new Float32Array([
      b.x + 0.5, b.y + 0.5, b.z + 0.5, 0.5 * pulse, 0.03 * pulse, 0.36 * pulse, 1.1,
    ]));
  }
}
