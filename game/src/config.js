// BOUNTY HUNT tuning: the codebase palette, bug tiers, scan budget and the
// island's integrity budget. Everything a balance pass would touch lives here.

export const AIR = 0;

// The codebase is made of five strata plus the bug mark. Bug blocks live in the
// same grid as ordinary blocks but are only revealed by a scan or a dig.
export const DOCS = 1;
export const SOURCE = 2;
export const TEST = 3;
export const CONFIG = 4;
export const CORE = 5;
export const BUG = 6;

/**
 * Indexed by block id. `color` is the base, `top`/`side`/`bottom` are the
 * per-face colours, and `emissive` (0..1) makes a kind glow through shading.
 * The palette is a terminal CRT: near-black, phosphor greens, amber config and
 * make.fun magenta saved for the bug mark.
 */
export const BLOCKS = [
  { id: AIR, key: 'air', name: 'Empty', color: '#000000', emissive: 0, solid: false },
  {
    id: DOCS, key: 'docs', name: 'Docs', color: '#a9f0b8',
    top: '#c6ffcf', side: '#9ce8ad', bottom: '#7fcc90', emissive: 0.02, solid: true,
  },
  {
    id: SOURCE, key: 'source', name: 'Source', color: '#33ff66',
    top: '#5cff82', side: '#2ee85c', bottom: '#1fbf49', emissive: 0.04, solid: true,
  },
  {
    id: TEST, key: 'test', name: 'Test', color: '#19c96b',
    top: '#2ee07d', side: '#17b461', bottom: '#118f4d', emissive: 0.03, solid: true,
  },
  {
    id: CONFIG, key: 'config', name: 'Config', color: '#c8d96a',
    top: '#e0ee84', side: '#b8cb5c', bottom: '#97a948', emissive: 0.02, solid: true,
  },
  {
    id: CORE, key: 'core', name: 'Core', color: '#0f6b46',
    top: '#168a58', side: '#0d5c3c', bottom: '#09472e', emissive: 0.05, solid: true,
  },
  {
    // A quarantined bug: solid in the mesh, never solid to the player's ray, so
    // it stays visible as glowing evidence where it was found.
    id: BUG, key: 'bug', name: 'Bug', color: '#ff2bd0',
    top: '#ff7ae0', side: '#ff2bd0', bottom: '#cc1aa6', emissive: 1, solid: false,
  },
];

/** Kinds the player can hold and place: every mined stratum, never the bug. */
export const HOLDABLE = [DOCS, SOURCE, TEST, CONFIG, CORE];

/**
 * Bug tiers by depth. Shallow bugs pay a token, the core's single CRITICAL pays
 * the most; the dollar value is also the number the hunter board reports.
 */
export const BUG_TIERS = {
  LOW: { name: 'LOW', pay: 5, color: '#7dffb0', key: 0 },
  MEDIUM: { name: 'MEDIUM', pay: 15, color: '#ffd166', key: 1 },
  HIGH: { name: 'HIGH', pay: 40, color: '#ff9f43', key: 2 },
  CRITICAL: { name: 'CRITICAL', pay: 150, color: '#ff2bd0', key: 3 },
};

export const BUG_ORDER = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/**
 * How many bugs one island hides, and the exact tier mix planted per run.
 * The mix caps the run at $505: 1x5 + 2x15 + 8x40 + 1x150.
 */
export const BUG_COUNT = 12;
export const BUG_MIX = { LOW: 1, MEDIUM: 2, HIGH: 8, CRITICAL: 1 };
export const BUG_MAX_BOUNTY = Object.entries(BUG_MIX).reduce(
  (sum, [tier, count]) => sum + (BUG_TIERS[tier]?.pay ?? 0) * count,
  0,
);
export const SCAN_CHARGES = 3;
export const SCAN_SECONDS = 8;
export const SCAN_RADIUS = 10;

/** Bounty target: collect this much and the contract closes in your favour. */
export const BOUNTY_TARGET = 500;

export const WORLD = {
  sizeX: 28,
  sizeZ: 28,
  sizeY: 28,
  /** Highest surface layer before the centre lift. */
  surfaceY: 17,
  /** Distance from the centre where the island ends. */
  radius: 12.4,
  /** Depth bands, measured from a column's own surface. */
  bands: { docs: 0, source: 3, test: 6, config: 9, core: 10 },
  /** The drill site: a 2x2 borehole that exposes the first few strata. */
  shaftDepth: 5,
  shaftRadius: 2.6,
};

/** Integrity units: one mined block costs exactly one. Never refunded. */
export const INTEGRITY = 100;

/** Integrity percentages that peel a rim band off the island. */
export const COLLAPSE_THRESHOLDS = [82, 69, 57, 46, 36, 27, 19, 13, 8, 4];

export const PLAYER = {
  width: 0.62,
  height: 1.76,
  eyeHeight: 1.6,
  walkSpeed: 4.8,
  accel: 30,
  jumpSpeed: 8.2,
  pull: 24,
  reach: 6.2,
  killY: -24,
  spawnClearance: 2,
};

export const SHOT_SCENES = ['title', 'play', 'scan', 'collapse'];

export const SHOT_TIME = 2.4;
