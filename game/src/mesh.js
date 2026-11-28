// Voxel meshing and picking for BOUNTY HUNT.
//
// buildMesh() emits only the faces of a block that touch open space, so the
// codebase reads as solid rock instead of six quads per block. The game caches
// the mesh and rebuilds only when the grid changes (mine, place, collapse).
//
// raycast() is a DDA voxel walker shared by the aim outline, mineBlock() and
// placeBlock(); it returns the hit block, the face normal and the hit point.

import { AIR, BLOCKS, BUG } from './config.js';
import { hexToRgb } from './math.js';

// Quads counter-clockwise seen from outside; normals point out of the face.
export const FACES = [
  { n: [1, 0, 0], key: 'side', q: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], key: 'side', q: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], key: 'top', q: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [0, -1, 0], key: 'bottom', q: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], key: 'side', q: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], key: 'side', q: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];

const QUAD = [0, 1, 2, 0, 2, 3];

/** Per-kind face colours resolved once from the palette table. */
export const PALETTE = BLOCKS.map((b) => ({
  top: hexToRgb(b.top ?? b.color),
  side: hexToRgb(b.side ?? b.color),
  bottom: hexToRgb(b.bottom ?? b.color),
  emissive: b.emissive ?? 0,
}));

/** Append one cube (or a shrunken one) at x,y,z to an interleaved array. */
export function emitCube(out, x, y, z, id, size = 1) {
  const p = PALETTE[id];
  if (!p) return;
  const shift = (1 - size) / 2;
  for (const face of FACES) {
    const color = p[face.key];
    for (const i of QUAD) {
      const c = face.q[i];
      out.push(
        x + shift + c[0] * size, y + shift + c[1] * size, z + shift + c[2] * size,
        face.n[0], face.n[1], face.n[2],
        color[0], color[1], color[2], p.emissive,
      );
    }
  }
}

/**
 * Build the visible mesh for an island. A face is emitted only when the neighbour
 * on that side is not solid, which turns a 28x28x28 grid into a few tens of
 * thousands of vertices. Two passes: count, allocate once, fill.
 */
export function buildMesh(island) {
  const { sizeX, sizeY, sizeZ } = island;
  const solidAt = (x, y, z) => island.isSolid(x, y, z);
  let faces = 0;

  for (let y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++) {
        if (island.get(x, y, z) === AIR) continue;
        for (let f = 0; f < 6; f++) {
          const n = FACES[f].n;
          if (!solidAt(x + n[0], y + n[1], z + n[2])) faces++;
        }
      }
    }
  }

  const vertices = new Float32Array(faces * 6 * 10);
  let at = 0;
  for (let y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++) {
        const id = island.get(x, y, z);
        if (id === AIR) continue;
        const p = PALETTE[id];
        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const n = face.n;
          if (solidAt(x + n[0], y + n[1], z + n[2])) continue;
          const color = p[face.key];
          // A quarantined bug glows from its own cell in every direction.
          const emissive = id === BUG ? 1 : p.emissive;
          for (let v = 0; v < 6; v++) {
            const c = face.q[QUAD[v]];
            vertices[at++] = x + c[0];
            vertices[at++] = y + c[1];
            vertices[at++] = z + c[2];
            vertices[at++] = n[0];
            vertices[at++] = n[1];
            vertices[at++] = n[2];
            vertices[at++] = color[0];
            vertices[at++] = color[1];
            vertices[at++] = color[2];
            vertices[at++] = emissive;
          }
        }
      }
    }
  }
  return { vertices, faces };
}

/** Mesh for loose cubes (rim blocks tumbling past the island). */
export function buildCubeMesh(cubes) {
  const out = [];
  for (const cube of cubes) emitCube(out, cube.x, cube.y, cube.z, cube.id, cube.size ?? 1);
  return { vertices: new Float32Array(out), cubes: cubes.length };
}

export function cubeMeshFor(falling) {
  return buildCubeMesh(falling.map((f) => ({
    x: f.x + f.dx,
    y: f.y + f.dy,
    z: f.z + f.dz,
    id: f.id,
    size: f.size,
  })));
}

/**
 * Walk voxels along a ray (Amanatides & Woo) and return the first solid block.
 * `dir` should be normalised; null when nothing is within maxDist.
 */
export function raycast(island, origin, dir, maxDist = 6) {
  let x = Math.floor(origin[0]);
  let y = Math.floor(origin[1]);
  let z = Math.floor(origin[2]);
  const stepX = dir[0] > 0 ? 1 : -1;
  const stepY = dir[1] > 0 ? 1 : -1;
  const stepZ = dir[2] > 0 ? 1 : -1;
  const tDeltaX = dir[0] !== 0 ? Math.abs(1 / dir[0]) : Infinity;
  const tDeltaY = dir[1] !== 0 ? Math.abs(1 / dir[1]) : Infinity;
  const tDeltaZ = dir[2] !== 0 ? Math.abs(1 / dir[2]) : Infinity;
  const boundary = (o, cell, step) => (step > 0 ? cell + 1 - o : o - cell);
  let tMaxX = tDeltaX === Infinity ? Infinity : boundary(origin[0], x, stepX) * tDeltaX;
  let tMaxY = tDeltaY === Infinity ? Infinity : boundary(origin[1], y, stepY) * tDeltaY;
  let tMaxZ = tDeltaZ === Infinity ? Infinity : boundary(origin[2], z, stepZ) * tDeltaZ;
  let normal = [0, 0, 0];
  let t = 0;

  if (island.isSolid(x, y, z)) {
    return { x, y, z, id: island.get(x, y, z), normal, dist: 0 };
  }

  while (t <= maxDist) {
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += tDeltaX;
      normal = [-stepX, 0, 0];
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += tDeltaY;
      normal = [0, -stepY, 0];
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      normal = [0, 0, -stepZ];
    }
    if (t > maxDist) break;
    if (island.isSolid(x, y, z)) {
      return {
        x, y, z,
        id: island.get(x, y, z),
        normal,
        dist: t,
        point: [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t],
      };
    }
  }
  return null;
}
