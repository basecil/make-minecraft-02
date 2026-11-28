// Deterministic randomness for the codebase island. Pure functions and one
// seeded stream, so the same seed gives the same world and the same bug map in
// every browser and in the verification harness.

/** A small, fast, seedable generator (mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of column coordinates and a seed, in [0, 1). */
export function hash2(seed, x, z) {
  let h = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h ^= h >>> 16;
  return h / 4294967296;
}

/** Integer hash of a cell and a seed, in [0, 1). */
export function hash3(seed, x, y, z) {
  let h = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 2246822519) ^ Math.imul(z | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  h ^= h >>> 16;
  return h / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Bilinear value noise over an integer lattice, in [0, 1). */
export function valueNoise2(seed, x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = smooth(x - x0);
  const fz = smooth(z - z0);
  const a = hash2(seed, x0, z0);
  const b = hash2(seed, x0 + 1, z0);
  const c = hash2(seed, x0, z0 + 1);
  const d = hash2(seed, x0 + 1, z0 + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}

/** Fractal value noise: octaves of valueNoise2, normalised to [0, 1). */
export function fbm2(seed, x, z, octaves = 3) {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let fx = x;
  let fz = z;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2(seed + o * 131, fx, fz) * amp;
    total += amp;
    amp *= 0.5;
    fx *= 2.02;
    fz *= 2.02;
  }
  return sum / total;
}

/** One seeded stream with the helpers generation wants. */
export function createRng(seed) {
  const next = mulberry32(seed >>> 0);
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
  };
}
