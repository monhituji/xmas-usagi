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
      mesh.userData.skipNormalPass = true;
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
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 3.8));
      p.vel.y += dt * 0.6;
      p.mesh.position.addScaledVector(p.vel, dt);

      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;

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
 * Festive New Year's confetti ("紙吹雪") particle system.
 * Spawns tumbling red, white, gold, peach, and pine-green paper rectangles around the yagura!
 */
export class ConfettiParticleSystem {
  constructor(scene, maxParticles = 180) {
    this.scene = scene;
    this.particles = [];
    this.emitting = false;
    this.origin = new THREE.Vector3(0, 12, 0);
    this.spawnAccum = 0;

    const palette = [
      0xe63946, // festive red
      0xfffbf0, // crisp white
      0xf6c445, // celebratory gold
      0xff9eb5, // sakura pink
      0x52a669, // pine green
      0xffb347, // mikan orange
    ];

    const geo = new THREE.PlaneGeometry(0.18, 0.11);

    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.userData.skipNormalPass = true;
      scene.add(mesh);

      this.particles.push({
        mesh,
        active: false,
        age: 0,
        life: 3.0,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 2.0 + Math.random() * 2.5,
        swayAmp: 0.5 + Math.random() * 0.8,
      });
    }
  }

  start(origin) {
    this.origin.copy(origin);
    this.emitting = true;
    // Initial celebratory burst!
    for (let i = 0; i < 65; i++) {
      this._spawnOne(true);
    }
  }

  stop() {
    this.emitting = false;
  }

  _spawnOne(isBurst = false) {
    const p = this.particles.find((item) => !item.active);
    if (!p) return;

    p.active = true;
    p.age = 0;
    p.life = 2.6 + Math.random() * 1.8;

    const ang = Math.random() * Math.PI * 2;
    const rad = isBurst ? 0.5 + Math.random() * 3.8 : 0.4 + Math.random() * 4.8;
    const yOff = isBurst ? 0.5 + Math.random() * 3.2 : 3.2 + Math.random() * 2.8;

    p.mesh.position.set(
      this.origin.x + Math.cos(ang) * rad,
      this.origin.y + yOff,
      this.origin.z + Math.sin(ang) * rad
    );

    if (isBurst) {
      const burstSpd = 1.6 + Math.random() * 2.8;
      p.vel.set(
        Math.cos(ang) * burstSpd,
        2.2 + Math.random() * 3.4,
        Math.sin(ang) * burstSpd
      );
    } else {
      p.vel.set(
        (Math.random() - 0.5) * 0.8,
        -0.8 - Math.random() * 0.9,
        (Math.random() - 0.5) * 0.8
      );
    }

    p.spin.set(
      (Math.random() - 0.5) * 9.0,
      (Math.random() - 0.5) * 8.0,
      (Math.random() - 0.5) * 9.0
    );

    const scale = 0.75 + Math.random() * 0.7;
    p.mesh.scale.set(scale, scale * (0.7 + Math.random() * 0.6), 1);
    p.mesh.material.opacity = 1;
    p.mesh.visible = true;
  }

  update(dt, elapsed) {
    if (this.emitting) {
      this.spawnAccum += dt * 36;
      while (this.spawnAccum >= 1) {
        this.spawnAccum -= 1;
        this._spawnOne(false);
      }
    }

    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      const t = p.age / p.life;
      // Gentle air drag + paper flutter gravity
      p.vel.x *= Math.max(0, 1 - dt * 1.4);
      p.vel.z *= Math.max(0, 1 - dt * 1.4);
      p.vel.y = Math.max(-1.85, p.vel.y - 4.2 * dt);

      p.mesh.position.x += (p.vel.x + Math.sin(elapsed * p.swaySpeed + p.swayPhase) * p.swayAmp) * dt;
      p.mesh.position.y += p.vel.y * dt;
      p.mesh.position.z += (p.vel.z + Math.cos(elapsed * p.swaySpeed * 0.8 + p.swayPhase) * p.swayAmp) * dt;

      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;

      if (t > 0.78) {
        p.mesh.material.opacity = Math.max(0, 1 - (t - 0.78) / 0.22);
      }
    }
  }
}

/**
 * Blazing pixel-style flame & ember particle system for the 1/256 "Red Hadouken" Flaming Disc!
 */
export class FlameParticleSystem {
  constructor(scene, maxParticles = 160) {
    this.scene = scene;
    this.particles = [];

    const geo = new THREE.OctahedronGeometry(0.18, 0);

    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff9800,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.userData.skipNormalPass = true;
      scene.add(mesh);

      this.particles.push({
        mesh,
        active: false,
        age: 0,
        life: 0.4,
        vel: new THREE.Vector3(),
        startScale: 0.7,
        endScale: 0.1,
        spin: new THREE.Vector3(),
        hotColor: new THREE.Color(0xfff59d),
        midColor: new THREE.Color(0xff6d00),
        coolColor: new THREE.Color(0xd50000),
      });
    }
  }

  _spawnOne({ pos, vel, life = 0.36, startScale = 0.85, endScale = 0.12 }) {
    const p = this.particles.find((item) => !item.active);
    if (!p) return;

    p.active = true;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.vel.copy(vel);
    p.spin.set(
      (Math.random() - 0.5) * 10,
      (Math.random() - 0.5) * 10,
      (Math.random() - 0.5) * 10
    );

    p.mesh.position.copy(pos);
    p.mesh.material.color.copy(p.hotColor);
    p.mesh.material.opacity = 0.96;
    p.mesh.scale.setScalar(startScale);
    p.mesh.visible = true;
  }

  emitTrail(origin, discVel) {
    for (let i = 0; i < 3; i++) {
      const pos = new THREE.Vector3(
        origin.x + (Math.random() - 0.5) * 0.42,
        origin.y + (Math.random() - 0.5) * 0.22,
        origin.z + (Math.random() - 0.5) * 0.42
      );
      const vel = new THREE.Vector3(
        -discVel.x * (0.08 + Math.random() * 0.14) + (Math.random() - 0.5) * 1.4,
        1.2 + Math.random() * 2.0,
        -discVel.z * (0.08 + Math.random() * 0.14) + (Math.random() - 0.5) * 1.4
      );
      this._spawnOne({
        pos,
        vel,
        life: 0.24 + Math.random() * 0.22,
        startScale: 0.65 + Math.random() * 0.55,
        endScale: 0.08,
      });
    }
  }

  emitBurst(origin, count = 18, speed = 3.8, scale = 1.15) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const elev = (Math.random() - 0.2) * 2.4;
      const spd = speed * (0.55 + Math.random() * 0.75);
      const pos = new THREE.Vector3(
        origin.x + Math.cos(ang) * 0.2,
        origin.y + (Math.random() - 0.5) * 0.2,
        origin.z + Math.sin(ang) * 0.2
      );
      const vel = new THREE.Vector3(
        Math.cos(ang) * spd,
        1.4 + elev,
        Math.sin(ang) * spd
      );
      this._spawnOne({
        pos,
        vel,
        life: 0.34 + Math.random() * 0.28,
        startScale: scale * (0.75 + Math.random() * 0.5),
        endScale: 0.08,
      });
    }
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
      p.vel.x *= Math.max(0, 1 - dt * 2.6);
      p.vel.z *= Math.max(0, 1 - dt * 2.6);
      p.vel.y += dt * 2.2; // buoyant rising heat
      p.mesh.position.addScaledVector(p.vel, dt);

      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;

      // Color ramp: white-yellow -> blazing orange -> deep crimson
      if (t < 0.35) {
        p.mesh.material.color.lerpColors(p.hotColor, p.midColor, t / 0.35);
      } else {
        p.mesh.material.color.lerpColors(p.midColor, p.coolColor, (t - 0.35) / 0.65);
      }

      const s = THREE.MathUtils.lerp(p.startScale, p.endScale, t * t);
      p.mesh.scale.setScalar(s);
      p.mesh.material.opacity = (1 - t * t) * 0.94;
    }
  }
}
