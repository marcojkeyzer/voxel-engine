import { clamp } from './math.js';

const GRAVITY = 23;
const JUMP_SPEED = 7.6;
const EYE_HEIGHT = 1.72;
const PLAYER_RADIUS = 0.42;

export class Player {
  constructor(terrain, foliage, settings, spawn) {
    this.terrain = terrain;
    this.foliage = foliage;
    this.settings = settings;

    this.position = [spawn.x, this.terrain.heightAt(spawn.x, spawn.z), spawn.z];
    this.velocity = [0, 0, 0];
    this.yaw = spawn.yaw ?? 0;
    this.pitch = -0.05;
    this.onGround = true;
    this.swimming = false;
    this.fly = false;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.eyeHeight = EYE_HEIGHT;

    this.forward = [0, 0, -1];
    this.right = [1, 0, 0];
  }

  respawn(spawn) {
    this.position = [spawn.x, this.terrain.heightAt(spawn.x, spawn.z), spawn.z];
    this.velocity = [0, 0, 0];
    this.yaw = spawn.yaw ?? 0;
    this.pitch = -0.05;
    this.onGround = true;
    this.swimming = false;
  }

  update(dt, input, time) {
    const [dx, dy] = input.consumeMouse();
    this.yaw += dx * input.sensitivity;
    this.pitch = clamp(this.pitch - dy * input.sensitivity, -1.48, 1.48);

    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    this.forward = [
      Math.sin(this.yaw) * cosPitch,
      sinPitch,
      -Math.cos(this.yaw) * cosPitch,
    ];
    this.right = [Math.cos(this.yaw), 0, Math.sin(this.yaw)];

    let forwardInput = 0;
    let rightInput = 0;
    if (input.isDown('KeyW') || input.isDown('ArrowUp')) forwardInput += 1;
    if (input.isDown('KeyS') || input.isDown('ArrowDown')) forwardInput -= 1;
    if (input.isDown('KeyD') || input.isDown('ArrowRight')) rightInput += 1;
    if (input.isDown('KeyA') || input.isDown('ArrowLeft')) rightInput -= 1;

    const sprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const ground = this.terrain.heightAt(this.position[0], this.position[2]);
    this.swimming = ground < this.terrain.seaLevel - 0.7 && this.position[1] < this.terrain.seaLevel + 0.2;

    if (this.fly) {
      const speed = sprint ? 34 : 16;
      const wx = this.forward[0] * forwardInput + this.right[0] * rightInput;
      const wz = this.forward[2] * forwardInput + this.right[2] * rightInput;
      const len = Math.hypot(wx, wz);
      const nx = len > 0 ? wx / len : 0;
      const nz = len > 0 ? wz / len : 0;
      this.velocity[0] = nx * speed;
      this.velocity[2] = nz * speed;
      this.velocity[1] = 0;
      if (input.isDown('Space')) this.velocity[1] += speed * 0.75;
      if (input.isDown('KeyC') || input.isDown('ControlLeft')) this.velocity[1] -= speed * 0.75;
      this.onGround = false;
    } else {
      const speed = this.swimming ? 2.6 : sprint ? 8.2 : 4.4;
      const wx = this.forward[0] * forwardInput + this.right[0] * rightInput;
      const wz = this.forward[2] * forwardInput + this.right[2] * rightInput;
      const len = Math.hypot(wx, wz);
      const nx = len > 0 ? wx / len : 0;
      const nz = len > 0 ? wz / len : 0;

      const accel = this.onGround ? 48 : 14;
      this.velocity[0] += (nx * speed - this.velocity[0]) * Math.min(1, accel * dt);
      this.velocity[2] += (nz * speed - this.velocity[2]) * Math.min(1, accel * dt);

      if (this.swimming) {
        this.velocity[1] = 0;
        this.position[1] = this.terrain.seaLevel - 0.35;
        this.onGround = false;
      } else {
        this.velocity[1] -= GRAVITY * dt;
        if (this.onGround && input.isDown('Space')) {
          this.velocity[1] = JUMP_SPEED;
          this.onGround = false;
        }
      }
    }

    this.position[0] += this.velocity[0] * dt;
    this.position[1] += this.velocity[1] * dt;
    this.position[2] += this.velocity[2] * dt;

    if (!this.fly && !this.swimming) {
      const h = this.terrain.heightAt(this.position[0], this.position[2]);
      if (this.position[1] <= h) {
        this.position[1] = h;
        this.velocity[1] = 0;
        this.onGround = true;
      } else if (this.position[1] > h + 0.15) {
        this.onGround = false;
      }
    }

    // Trunk collision.
    const [pushX, pushZ] = this.foliage.treeCollision(this.position[0], this.position[2], PLAYER_RADIUS);
    if (pushX !== 0 || pushZ !== 0) {
      this.position[0] += pushX * 1.2;
      this.position[2] += pushZ * 1.2;
      this.velocity[0] *= 0.35;
      this.velocity[2] *= 0.35;
    }

    const limit = this.terrain.worldSize * 0.485;
    this.position[0] = clamp(this.position[0], -limit, limit);
    this.position[2] = clamp(this.position[2], -limit, limit);

    const horizSpeed = Math.hypot(this.velocity[0], this.velocity[2]);
    if (this.onGround && horizSpeed > 0.4) {
      this.bobPhase += dt * (7.5 + horizSpeed * 0.65);
      this.bobAmount += (Math.min(1, horizSpeed / 8) * 0.045 - this.bobAmount) * Math.min(1, dt * 6);
    } else {
      this.bobAmount += (0 - this.bobAmount) * Math.min(1, dt * 4);
    }

    // Keep the camera above the ground even while swimming/flying.
    if (this.fly) {
      const h = this.terrain.heightAt(this.position[0], this.position[2]);
      if (this.position[1] < h + 0.4) this.position[1] = h + 0.4;
    }
  }

  get eyePosition() {
    const bob = Math.sin(this.bobPhase) * this.bobAmount;
    return [this.position[0], this.position[1] + this.eyeHeight + bob, this.position[2]];
  }

  get velocity3() {
    return this.velocity;
  }
}
