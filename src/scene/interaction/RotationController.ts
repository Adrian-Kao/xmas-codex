import type { RotationProfile } from './rotationConfig';

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

export class RotationController {
  yaw = 0;
  targetYaw = 0;
  velocity = 0;
  dragging = false;
  private held = false;
  private lastMotionTime = -Infinity;

  constructor(readonly profile: RotationProfile) {}

  grab() {
    this.held = true;
    this.dragging = false;
    this.targetYaw = this.yaw;
    this.velocity = 0;
    this.lastMotionTime = -Infinity;
  }

  drag(deltaPixels: number, sampleSeconds: number, time: number, reduced: boolean) {
    this.dragging = true;
    const delta = deltaPixels * this.profile.radiansPerPixel;
    this.targetYaw += delta;
    if (delta === 0) return;
    const dt = Math.max(sampleSeconds, this.profile.minSampleSeconds);
    const raw = clamp(delta / dt, this.profile.maxVelocity);
    const smoothing = this.profile.velocitySmoothingSeconds;
    const alpha = smoothing ? 1 - Math.exp(-dt / smoothing) : 1;
    // Reverse immediately rather than blending yesterday's direction into today's flick.
    this.velocity = reduced ? 0 : Math.sign(raw) !== Math.sign(this.velocity) ? raw : this.velocity + (raw - this.velocity) * alpha;
    this.lastMotionTime = time;
  }

  release(time: number, wasDrag: boolean, reduced: boolean) {
    this.held = false;
    this.dragging = false;
    if (!wasDrag || reduced || time - this.lastMotionTime > 100) { this.velocity = 0; return; }
    if (this.profile.inertia === 'target-impulse') {
      if (Math.abs(this.velocity) > this.profile.minReleaseVelocity) this.targetYaw += clamp(this.velocity * this.profile.impulseFactor, this.profile.maxImpulse);
      this.velocity = 0;
    }
  }

  update(seconds: number, reduced: boolean) {
    const dt = Math.min(Math.max(seconds, 0), .05);
    if (!this.held && !reduced && this.profile.inertia === 'velocity-decay') {
      this.targetYaw += this.velocity * dt;
      this.velocity *= Math.exp(-this.profile.velocityDecay * dt);
      if (Math.abs(this.velocity) < .0001) this.velocity = 0;
    }
    const damping = this.dragging ? this.profile.dragDamping : this.profile.releaseDamping;
    this.yaw += (this.targetYaw - this.yaw) * (reduced ? 1 : -Math.expm1(-damping * dt));
    if (Math.abs(this.targetYaw - this.yaw) < .0001) this.yaw = this.targetYaw;
  }

  cancel() {
    this.held = false;
    this.dragging = false;
    this.velocity = 0;
    this.targetYaw = this.yaw;
  }
}
