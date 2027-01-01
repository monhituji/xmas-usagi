import * as THREE from 'three';

/**
 * Stylized puffy "もくもく" dust cloud particle system.
 * Uses pooled low-poly icosahedrons with soft scale-in / pop-out animation.
 */
export class DustParticleSystem {
  constructor(scene, maxParticles = 140) {
    this.scene = scene;
    this.particles = [];

    const geo = new THREE.IcosahedronGeometry(0.24, 1);

    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbf7ee,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);

      this.particles.push({
        mesh,
        active: false,
        age: 0,
        life: 0.5,
        vel: new THREE.Vector3(),
        startScale: 0.3,
        peakScale: 1.0,
        spin: new THREE.Vector3(),
      });
    }
  }

  _spawnOne({ pos, vel, life = 0.55, startScale = 0.28, peakScale = 1.05, color = 0xfaf5e8 }) {
    const p = this.particles.find((item) => !item.active);
    if (!p) return;

    p.active = true;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.peakScale = peakScale;
    p.vel.copy(vel);
    p.spin.set(
      (Math.random() - 0.5) * 3.5,
      (Math.random() - 0.5) * 3.5,
      (Math.random() - 0.5) * 3.5
    );

    p.mesh.position.copy(pos);
    p.mesh.material.color.setHex(color);
    p.mesh.material.opacity = 0.9;
    p.mesh.scale.setScalar(startScale);
    p.mesh.visible = true;
  }

  /**
   * Thick "もくもく" puffs emitted when braking / skidding!
   */
  emitBrakeDust(origin, slideDir) {
    const count = 3;
    for (let i = 0; i < count; i++) {
      const side = (Math.random() - 0.5) * 0.55;
      const pos = new THREE.Vector3(
        origin.x + (Math.random() - 0.5) * 0.38,
        origin.y + 0.12 + Math.random() * 0.12,
        origin.z + (Math.random() - 0.5) * 0.38
      );
      const vel = new THREE.Vector3(
        slideDir.x * (0.8 + Math.random() * 1.4) + side,
        1.1 + Math.random() * 1.15,
        slideDir.z * (0.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.55
      );
      this._spawnOne({
        pos,
        vel,
        life: 0.48 + Math.random() * 0.25,
        startScale: 0.35,
        peakScale: 1.15 + Math.random() * 0.55,
        color: Math.random() > 0.35 ? 0xfcf8ef : 0xefe6d5,
      });
    }
  }

  /**
   * Ring burst on jump takeoff or landing
   */
  emitRingBurst(origin, count = 7, speed = 2.0, scale = 0.85) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const pos = new THREE.Vector3(
        origin.x + Math.cos(ang) * 0.25,
        origin.y + 0.1,
        origin.z + Math.sin(ang) * 0.25
      );
      const vel = new THREE.Vector3(
        Math.cos(ang) * speed * (0.7 + Math.random() * 0.5),
        0.55 + Math.random() * 0.6,
        Math.sin(ang) * speed * (0.7 + Math.random() * 0.5)
      );
      this._spawnOne({
        pos,
        vel,
        life: 0.38 + Math.random() * 0.18,
        startScale: 0.25,
        peakScale: scale * (0.8 + Math.random() * 0.45),
        color: 0xfbf7ee,
      });
    }
  }

  /**
   * Subtle single footstep / roll puff
   */
  emitStepPuff(origin, scale = 0.65) {
    const pos = new THREE.Vector3(
      origin.x + (Math.random() - 0.5) * 0.25,
      origin.y + 0.09,
      origin.z + (Math.random() - 0.5) * 0.25
    );
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 0.6,
      0.65 + Math.random() * 0.45,
      (Math.random() - 0.5) * 0.6
    );
    this._spawnOne({
      pos,
      vel,
      life: 0.34 + Math.random() * 0.14,
      startScale: 0.2,
      peakScale: scale,
      color: 0xf7f2e7,
    });
  }

  update(dt) {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      const t = p.age / p.life;
      // Drag & gentle upward float
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 3.8));
      p.vel.y += dt * 0.6;
      p.mesh.position.addScaledVector(p.vel, dt);

      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;

      // Pop-in fast, then swell and softly fade
      let s;
      if (t < 0.22) {
        const k = t / 0.22;
        s = THREE.MathUtils.lerp(p.startScale, p.peakScale, 1 - (1 - k) * (1 - k));
      } else {
        const k = (t - 0.22) / 0.78;
        s = THREE.MathUtils.lerp(p.peakScale, p.peakScale * 1.28, k);
      }
      p.mesh.scale.setScalar(s);
      p.mesh.material.opacity = (1 - t * t) * 0.88;
    }
  }
}

/**
 * Gentle falling winter snow particle system (crisp shadeless flakes).
 */
export class SnowParticleSystem {
  constructor(scene, count = 420, radius = 29, maxHeight = 20) {
    this.count = count;
    this.radius = radius;
    this.maxHeight = maxHeight;

    const positions = new Float32Array(count * 3);
    this.speeds = new Float32Array(count);
    this.phases = new Float32Array(count);
    this.drifts = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(Math.random()) * radius;
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = Math.random() * maxHeight;
      positions[i * 3 + 2] = Math.sin(a) * r;

      this.speeds[i] = 1.05 + Math.random() * 1.15;
      this.phases[i] = Math.random() * Math.PI * 2;
      this.drifts[i] = 0.35 + Math.random() * 0.55;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.025,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  update(dt, elapsed) {
    const posAttr = this.points.geometry.getAttribute('position');
    const arr = posAttr.array;

    for (let i = 0; i < this.count; i++) {
      const idx = i * 3;
      const phase = this.phases[i];
      const drift = this.drifts[i];

      arr[idx] += Math.sin(elapsed * 0.9 + phase) * drift * dt;
      arr[idx + 1] -= this.speeds[i] * dt;
      arr[idx + 2] += Math.cos(elapsed * 0.75 + phase * 1.3) * drift * 0.7 * dt;

      if (arr[idx + 1] < -0.5) {
        const r = Math.sqrt(Math.random()) * this.radius;
        const a = Math.random() * Math.PI * 2;
        arr[idx] = Math.cos(a) * r;
        arr[idx + 1] = this.maxHeight + Math.random() * 2.5;
        arr[idx + 2] = Math.sin(a) * r;
      }
    }
    posAttr.needsUpdate = true;
  }
}
