// First-person controller: a small AABB with a constant downward pull, jump,
// and axis-separated collision against the voxel grid. No DOM here, so the
// staged screenshot scenes drive exactly the same controller as the player.

import { PLAYER } from './config.js';
import { clamp } from './math.js';

const EPS = 0.001;
const MAX_STEP = 0.22;

export class Player {
  constructor() {
    this.pos = [0, 0, 0]; // centre of the feet, in block units
    this.vel = [0, 0, 0];
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.height = PLAYER.height;
    this.width = PLAYER.width;
  }

  spawnAt(x, y, z, yaw = 0) {
    this.pos = [x, y, z];
    this.vel = [0, 0, 0];
    this.yaw = yaw;
    this.pitch = -0.12;
    this.onGround = true;
  }

  /** Eye position: the renderer and the raycast both start here. */
  get eye() {
    return [this.pos[0], this.pos[1] + PLAYER.eyeHeight, this.pos[2]];
  }

  /** Forward vector, matching viewMatrix() in math.js. */
  get forward() {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  look(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch = clamp(this.pitch - dy * sensitivity, -1.52, 1.52);
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  /** Does the body box overlap any solid voxel at this position? */
  blocked(island, pos = this.pos) {
    const hw = this.width / 2 - EPS;
    const x0 = Math.floor(pos[0] - hw);
    const x1 = Math.floor(pos[0] + hw);
    const y0 = Math.floor(pos[1] + EPS);
    const y1 = Math.floor(pos[1] + this.height - EPS);
    const z0 = Math.floor(pos[2] - hw);
    const z1 = Math.floor(pos[2] + hw);
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (island.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  /** Move along one axis in small steps, stopping at the first collision. */
  moveAxis(island, axis, amount) {
    if (amount === 0) return false;
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / MAX_STEP));
    const step = amount / steps;
    for (let i = 0; i < steps; i++) {
      const next = [this.pos[0], this.pos[1], this.pos[2]];
      next[axis] += step;
      if (this.blocked(island, next)) return false;
      this.pos = next;
    }
    return true;
  }

  /**
   * One physics step. `cmd` is { forward, strafe, jump } in -1..1; forward is
   * +1 for W. Returns true when the player is standing on something.
   */
  update(dt, island, cmd) {
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let wx = fx * cmd.forward + rx * cmd.strafe;
    let wz = fz * cmd.forward + rz * cmd.strafe;
    const len = Math.hypot(wx, wz);
    if (len > 1e-6) {
      wx /= len;
      wz /= len;
    } else {
      wx = 0;
      wz = 0;
    }

    const targetX = wx * PLAYER.walkSpeed;
    const targetZ = wz * PLAYER.walkSpeed;
    // Snappy on the ground, floaty in the air: no instant direction changes
    // mid-jump.
    const grip = this.onGround ? 1 - Math.exp(-PLAYER.accel * dt) : 1 - Math.exp(-4.5 * dt);
    this.vel[0] += (targetX - this.vel[0]) * grip;
    this.vel[2] += (targetZ - this.vel[2]) * grip;

    if (this.onGround && cmd.jump) {
      this.vel[1] = PLAYER.jumpSpeed;
      this.onGround = false;
    }
    this.vel[1] = Math.max(this.vel[1] - PLAYER.pull * dt, -42);

    this.moveAxis(island, 0, this.vel[0] * dt);
    this.moveAxis(island, 2, this.vel[2] * dt);
    const moved = this.moveAxis(island, 1, this.vel[1] * dt);

    if (!moved) {
      if (this.vel[1] < 0) this.onGround = true;
      this.vel[1] = 0;
    } else {
      this.onGround = false;
      const probe = [this.pos[0], this.pos[1] - 0.02, this.pos[2]];
      if (this.vel[1] <= 0 && this.blocked(island, probe)) {
        this.onGround = true;
        this.vel[1] = 0;
      }
    }
    return this.onGround;
  }
}
