// The codebase island: a seeded, stratified voxel body with a drill site and a
// hidden bug map. plantBugs() seeds the bounty; collapseEdge() peels rims into
// the void and hands back any bugs that went with them.

import {
  AIR, BUG, BUG_MIX, BUG_TIERS, CONFIG, CORE, DOCS, SOURCE, TEST, WORLD,
} from './config.js';
import { createRng, fbm2, hash2, hash3 } from './random.js';

export class CodebaseIsland {
  constructor(seed, sizeX, sizeY, sizeZ) {
    this.seed = seed >>> 0;
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.sizeZ = sizeZ;
    this.data = new Uint8Array(sizeX * sizeY * sizeZ);
    this.topAt = new Int16Array(sizeX * sizeZ).fill(-1);
    this.center = [(sizeX - 1) / 2, (sizeZ - 1) / 2];
    this.solid = 0;
    this.shaft = { x: 0, z: 0, top: 0, depth: 0 };
    this.bugs = new Map();
    this.bugList = [];
    this.critical = null;
  }

  index(x, y, z) {
    return x + this.sizeX * (z + this.sizeZ * y);
  }

  inBounds(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sizeX && y < this.sizeY && z < this.sizeZ;
  }

  get(x, y, z) {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[this.index(x, y, z)];
  }

  isSolid(x, y, z) {
    const id = this.get(x, y, z);
    // The bug mark is evidence, not terrain: it glows in place but never stops
    // a body or a ray.
    return id !== AIR && id !== BUG;
  }

  set(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return;
    this.data[this.index(x, y, z)] = id;
  }

  /** Remove one block, keeping the solid count honest. Returns the old id. */
  mine(x, y, z) {
    const id = this.get(x, y, z);
    if (id === AIR) return AIR;
    this.data[this.index(x, y, z)] = AIR;
    if (id !== BUG) this.solid--;
    return id;
  }

  /** Highest solid block in a column, or -1 when the column is empty. */
  groundHeight(x, z) {
    for (let y = this.sizeY - 1; y >= 0; y--) {
      if (this.isSolid(x, y, z)) return y;
    }
    return -1;
  }

  /** Depth of a cell below its column's original surface. */
  depthOf(x, y, z) {
    const top = this.topAt[z * this.sizeX + x];
    return top < 0 ? -1 : top - y;
  }

  /** Column's original surface height. */
  surfaceOf(x, z) {
    return this.topAt[z * this.sizeX + x];
  }

  distance(x, z) {
    return Math.hypot(x - this.center[0], z - this.center[1]);
  }

  bugAt(x, y, z) {
    return this.bugs.get(cellKey(x, y, z)) ?? null;
  }
}

export const cellKey = (x, y, z) => `${x},${y},${z}`;

function layerFor(depth, seed, x, z) {
  if (depth === 0) return DOCS;
  if (depth <= 3) return hash3(seed + 17, x, depth, z) < 0.12 ? TEST : SOURCE;
  if (depth <= 6) return hash3(seed + 41, x, depth, z) < 0.1 ? CONFIG : TEST;
  if (depth <= 9) return hash3(seed + 73, x, depth, z) < 0.16 ? CORE : CONFIG;
  return CORE;
}

/**
 * Build one island. Same seed, same strata and same drill site; a different
 * seed moves the outline, the drill site and every bug.
 */
export function generateIsland(seed = 1) {
  const seed32 = seed >>> 0;
  const { sizeX, sizeY, sizeZ, surfaceY, radius, shaftDepth } = WORLD;
  const island = new CodebaseIsland(seed32, sizeX, sizeY, sizeZ);
  const shapeSeed = (seed32 ^ 0x9e3779b9) >>> 0;
  const rng = createRng(seed32 ^ 0x51ed270b);
  const [cx, cz] = island.center;

  for (let z = 0; z < sizeZ; z++) {
    for (let x = 0; x < sizeX; x++) {
      const dx = x - cx;
      const dz = z - cz;
      const dist = Math.hypot(dx, dz);
      const angle = Math.atan2(dz, dx);
      // A wobbling outline so the island never reads as a plain disc.
      const wobble = fbm2(shapeSeed, Math.cos(angle) * 2.0 + 7.1, Math.sin(angle) * 2.0 + 3.7, 3);
      const reach = radius * (0.78 + 0.32 * wobble);
      if (dist > reach) continue;

      const edge = Math.min(1, Math.max(0, 1 - dist / reach));
      const lift = Math.pow(edge, 0.55) * 2.2;
      const bump = (fbm2(shapeSeed + 77, x * 0.32, z * 0.32, 3) - 0.5) * 2.2;
      const top = Math.min(sizeY - 3, Math.max(6, Math.round(surfaceY + lift + bump)));
      // Thicker under the middle: the strata need room for a deep core.
      const thickness = Math.max(
        4,
        Math.round(3 + Math.pow(edge, 1.05) * 11 + (fbm2(shapeSeed + 211, x * 0.3, z * 0.3, 2) - 0.5) * 2),
      );
      const bottom = Math.max(1, top - thickness + 1);
      island.topAt[z * sizeX + x] = top;
      for (let y = bottom; y <= top; y++) {
        island.set(x, y, z, layerFor(top - y, shapeSeed, x, z));
      }
    }
  }

  // The drill site: a 2x2 borehole cut a few blocks down, pointing at the core
  // without exposing it. It is a landmark, not a shortcut.
  const shaftAngle = rng.range(0, Math.PI * 2);
  const shaftReach = rng.range(3.8, 6.2);
  const sx = Math.max(2, Math.min(sizeX - 3, Math.round(cx + Math.cos(shaftAngle) * shaftReach)));
  const sz = Math.max(2, Math.min(sizeZ - 3, Math.round(cz + Math.sin(shaftAngle) * shaftReach)));
  let shaftTop = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dx = 0; dx <= 1; dx++) {
      const top = island.surfaceOf(sx + dx, sz + dz);
      if (top > shaftTop) shaftTop = top;
    }
  }
  for (let d = 0; d <= shaftDepth; d++) {
    for (let dz = 0; dz <= 1; dz++) {
      for (let dx = 0; dx <= 1; dx++) {
        island.mine(sx + dx, shaftTop - d, sz + dz);
      }
    }
  }
  island.shaft = { x: sx, z: sz, top: shaftTop, depth: shaftDepth };

  // Count solids once, after the borehole.
  let solid = 0;
  for (let i = 0; i < island.data.length; i++) if (island.data[i] !== AIR) solid++;
  island.solid = solid;
  island.integrityMax = solid;

  plantBugs(island);
  return island;
}

/**
 * Plant the run's bug map: exactly the tier mix in config.BUG_MIX, tier by
 * depth, a single CRITICAL under the drill site. Every bug is a cell inside a
 * normal-looking block, so the grid never gives it away.
 */
export function plantBugs(island) {
  const rng = createRng((island.seed ^ 0x2f6b1a3d) >>> 0);
  const byTier = { LOW: [], MEDIUM: [], HIGH: [], CRITICAL: [] };
  const shaft = island.shaft;
  const cx = shaft.x + 0.5;
  const cz = shaft.z + 0.5;
  const cells = [];
  let maxDepth = 0;

  for (let z = 0; z < island.sizeZ; z++) {
    for (let x = 0; x < island.sizeX; x++) {
      for (let y = 0; y < island.sizeY; y++) {
        const id = island.get(x, y, z);
        if (id === AIR) continue;
        // Never hide a bug in the already-open borehole.
        if (x >= shaft.x && x <= shaft.x + 1 && z >= shaft.z && z <= shaft.z + 1 && y >= shaft.top - WORLD.shaftDepth) continue;
        const depth = island.depthOf(x, y, z);
        if (depth < 0) continue;
        if (depth > maxDepth) maxDepth = depth;
        cells.push({ x, y, z, depth });
      }
    }
  }

  // Tiers follow depth, with the deepest core band reserved for the single
  // CRITICAL. The thresholds scale with the island so a thin seed still has a
  // core to reach.
  const coreLine = Math.max(6, maxDepth - 2);
  const highLine = Math.max(4, Math.round(maxDepth * 0.5));
  for (const cell of cells) {
    if (cell.depth >= coreLine) byTier.CRITICAL.push(cell);
    else if (cell.depth >= highLine) byTier.HIGH.push(cell);
    else if (cell.depth >= 2) byTier.MEDIUM.push(cell);
    else byTier.LOW.push(cell);
  }

  // The CRITICAL sits deep in the core within a few columns of the borehole,
  // so the landmark is an honest lead, not an answer.
  const coreNear = byTier.CRITICAL.filter(
    (c) => Math.hypot(c.x - cx, c.z - cz) <= 4.2,
  );
  const corePool = coreNear.length ? coreNear : byTier.CRITICAL;

  island.bugs.clear();
  island.bugList = [];
  const usedColumns = new Set();
  const usedCells = new Set();

  const take = (tier, pool) => {
    const fresh = pool.filter((c) => !usedColumns.has(`${c.x},${c.z}`) && !usedCells.has(cellKey(c.x, c.y, c.z)));
    const source = fresh.length ? fresh : pool.filter((c) => !usedCells.has(cellKey(c.x, c.y, c.z)));
    if (source.length === 0) return null;
    const cell = source[rng.int(0, source.length - 1)];
    usedColumns.add(`${cell.x},${cell.z}`);
    usedCells.add(cellKey(cell.x, cell.y, cell.z));
    return { ...cell, tier };
  };

  const critical = take('CRITICAL', corePool);
  if (critical) {
    island.critical = critical;
    addBug(island, critical);
  }

  // Deepest-first HIGH picks keep the money underground; MEDIUM and LOW take
  // what is left near the surface.
  const planned = [
    ['HIGH', BUG_MIX.HIGH],
    ['MEDIUM', BUG_MIX.MEDIUM],
    ['LOW', BUG_MIX.LOW],
  ];
  for (const [tier, count] of planned) {
    const pool = [...byTier[tier]];
    if (tier === 'HIGH') pool.sort((a, b) => b.depth - a.depth);
    for (let i = 0; i < count; i++) {
      const bug = take(tier, pool);
      if (bug) addBug(island, bug);
    }
  }

  island.bugList.sort((a, b) => a.depth - b.depth);
  return island.bugList;
}

function addBug(island, cell) {
  const bug = {
    id: island.bugList.length,
    x: cell.x,
    y: cell.y,
    z: cell.z,
    depth: cell.depth,
    tier: cell.tier,
    pay: BUG_TIERS[cell.tier].pay,
    found: false,
    skipped: false,
    key: cellKey(cell.x, cell.y, cell.z),
  };
  island.bugs.set(bug.key, bug);
  island.bugList.push(bug);
  return bug;
}

/**
 * Peel the current outermost band off the island, one whole column at a time.
 * Returns the removed blocks (for the dislodged-block animation) and the untouched bugs
 * that were in those columns (the game records them as skipped). A wide enough
 * band can take the core column, which is exactly how a CRITICAL can be lost.
 */
export function collapseEdge(island, options = {}) {
  const bandWidth = options.bandWidth ?? 1.05;
  const maxBlocks = options.maxBlocks ?? 90;
  const { sizeX, sizeZ } = island;
  const [cx, cz] = island.center;
  const rim = [];
  let farthest = 0;
  for (let z = 0; z < sizeZ; z++) {
    for (let x = 0; x < sizeX; x++) {
      if (island.groundHeight(x, z) < 0) continue;
      const dist = Math.hypot(x - cx, z - cz);
      if (dist > farthest) farthest = dist;
      rim.push({ x, z, dist });
    }
  }
  if (farthest === 0) return { removed: [], columns: 0, bugs: [] };

  const limit = farthest - bandWidth;
  rim.sort((a, b) => b.dist - a.dist);
  const removed = [];
  const lostBugs = [];
  let columns = 0;

  for (const column of rim) {
    if (column.dist < limit) break;
    let height = 0;
    for (let y = island.sizeY - 1; y >= 0; y--) if (island.get(column.x, y, column.z) !== AIR) height++;
    if (removed.length > 0 && removed.length + height > maxBlocks) continue;
    columns++;
    for (let y = island.sizeY - 1; y >= 0; y--) {
      const id = island.get(column.x, y, column.z);
      if (id === AIR) continue;
      const bug = island.bugAt(column.x, y, column.z);
      if (bug && !bug.found && !bug.skipped) lostBugs.push(bug);
      island.mine(column.x, y, column.z);
      removed.push({ x: column.x, y, z: column.z, id });
    }
    island.topAt[column.z * sizeX + column.x] = island.groundHeight(column.x, column.z);
  }

  return { removed, columns, bugs: lostBugs, farthest };
}

/** Pick a spawn: high, flat ground near the borehole, looking at the drill site. */
export function findSpawn(island) {
  const cx = island.center[0];
  const cz = island.center[1];
  const shaft = island.shaft;
  let best = null;
  for (let z = 0; z < island.sizeZ; z++) {
    for (let x = 0; x < island.sizeX; x++) {
      const dist = Math.hypot(x - cx, z - cz);
      if (dist < 5.2 || dist > 8.6) continue;
      const top = island.groundHeight(x, z);
      if (top < 2) continue;
      if (island.isSolid(x, top + 1, z) || island.isSolid(x, top + 2, z)) continue;
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .filter(([dx, dz]) => !island.isSolid(x + dx, top + 1, z + dz)).length;
      const toShaft = Math.hypot(x + 0.5 - (shaft.x + 1), z + 0.5 - (shaft.z + 1));
      const score = top * 2 + open * 3 - toShaft * 1.5;
      if (!best || score > best.score) best = { x, y: top + 1, z, score };
    }
  }
  if (!best) {
    const top = island.groundHeight(Math.round(cx), Math.round(cz));
    return { x: cx + 0.5, y: Math.max(4, top + 1), z: cz + 0.5, yaw: 0 };
  }
  const dx = shaft.x + 1 - (best.x + 0.5);
  const dz = shaft.z + 1 - (best.z + 0.5);
  return { x: best.x + 0.5, y: best.y, z: best.z + 0.5, yaw: Math.atan2(-dx, -dz) };
}
