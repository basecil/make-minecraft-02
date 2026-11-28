// Break, bounty and collapse chips. Flat, deterministic and allocation-light:
// live particles are packed into one Float32Array the renderer uploads as-is.

import { BLOCKS } from './config.js';
import { hexToRgb } from './math.js';

const STRIDE = 7; // x y z  r g b  size

export class ParticleSystem {
  constructor(capacity = 700) {
    this.capacity = capacity;
    this.items = [];
    this.data = new Float32Array(capacity * STRIDE);
    this.seed = 0x2f6b1a3d;
  }

  random() {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  clear() {
    this.items.length = 0;
  }

  push(p) {
    if (this.items.length >= this.capacity) this.items.shift();
    this.items.push(p);
  }

  /** A burst of chips where a block was just mined. */
  spawnBreak(x, y, z, id, count = 14, tint = null) {
    const block = BLOCKS[id] ?? BLOCKS[1];
    const rgb = tint ?? hexToRgb(block.top ?? block.color);
    for (let i = 0; i < count; i++) {
      const tilt = 0.85 + this.random() * 0.3;
      this.push({
        x: x + 0.15 + this.random() * 0.7,
        y: y + 0.15 + this.random() * 0.7,
        z: z + 0.15 + this.random() * 0.7,
        vx: (this.random() - 0.5) * 4.4,
        vy: 1.2 + this.random() * 3.6,
        vz: (this.random() - 0.5) * 4.4,
        r: rgb[0] * tilt,
        g: rgb[1] * tilt,
        b: rgb[2] * tilt,
        size: 0.09 + this.random() * 0.09,
        life: 0.65 + this.random() * 0.5,
        ttl: 1.15,
      });
    }
  }

  /** A tier-coloured burst when a bug is claimed: the money moment. */
  spawnBounty(x, y, z, color, count = 34) {
    const rgb = hexToRgb(color);
    for (let i = 0; i < count; i++) {
      const angle = this.random() * Math.PI * 2;
      const speed = 1.6 + this.random() * 4.2;
      this.push({
        x: x + 0.5 + (this.random() - 0.5) * 0.4,
        y: y + 0.5 + (this.random() - 0.5) * 0.4,
        z: z + 0.5 + (this.random() - 0.5) * 0.4,
        vx: Math.cos(angle) * speed,
        vy: 1.0 + this.random() * 4.4,
        vz: Math.sin(angle) * speed,
        r: rgb[0], g: rgb[1], b: rgb[2],
        size: 0.12 + this.random() * 0.12,
        life: 0.8 + this.random() * 0.7,
        ttl: 1.5,
      });
    }
  }

  /** Dust off a rim block that broke loose. */
  spawnDust(x, y, z, count = 2) {
    for (let i = 0; i < count; i++) {
      this.push({
        x: x + 0.5, y: y + 0.5, z: z + 0.5,
        vx: (this.random() - 0.5) * 1.4,
        vy: -1 - this.random() * 1.2,
        vz: (this.random() - 0.5) * 1.4,
        r: 0.3, g: 0.78, b: 0.42,
        size: 0.1 + this.random() * 0.1,
        life: 0.7 + this.random() * 0.5,
        ttl: 1.2,
      });
    }
  }

  update(dt) {
    const items = this.items;
    let write = 0;
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      p.vy -= 19 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.life -= dt;
      if (p.life > 0) items[write++] = p;
    }
    items.length = write;
  }

  get buffer() {
    const count = this.items.length;
    for (let i = 0; i < count; i++) {
      const p = this.items[i];
      const o = i * STRIDE;
      this.data[o] = p.x;
      this.data[o + 1] = p.y;
      this.data[o + 2] = p.z;
      this.data[o + 3] = p.r;
      this.data[o + 4] = p.g;
      this.data[o + 5] = p.b;
      this.data[o + 6] = p.size * Math.min(1, p.life / 0.3);
    }
    return { data: this.data, count };
  }
}
