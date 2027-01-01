import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Creates a crisp Mario-1UP-style pixel-art billboard Sprite texture.
 * Easily swappable with an external pixel-art PNG later if desired.
 */
function createPopupSpriteTexture(text, {
  fillTop = '#fff59d',
  fillBottom = '#ff9800',
  strokeColor = '#3b2416',
  shadowColor = '#000000',
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.font = '900 34px "Hiragino Maru Gothic ProN", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const cx = canvas.width / 2;
  const cy = canvas.height / 2 + 2;

  // Hard pixel-style drop shadow
  ctx.fillStyle = shadowColor;
  ctx.fillText(text, cx + 3, cy + 4);

  // Thick outline
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeColor;
  ctx.strokeText(text, cx, cy);

  // Bright vertical gradient fill
  const grad = ctx.createLinearGradient(0, cy - 18, 0, cy + 18);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBottom);
  ctx.fillStyle = grad;
  ctx.fillText(text, cx, cy);

  // Inner highlight dot/sheen
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(cx - 82, cy - 15, 164, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Floating billboard popups ("PowerUP!", "Nice Throw!") that rise like Mario's 1UP text.
 */
export class PopupBillboardManager {
  constructor(scene) {
    this.scene = scene;
    this.popups = [];
    this.textures = {
      powerup: createPopupSpriteTexture('PowerUP!', {
        fillTop: '#fff59d',
        fillBottom: '#ff7043',
        strokeColor: '#4a1d0c',
      }),
      nicethrow: createPopupSpriteTexture('Nice Throw!', {
        fillTop: '#e0fff4',
        fillBottom: '#34d399',
        strokeColor: '#134e4a',
      }),
      flamethrow: createPopupSpriteTexture('FLAME THROW!', {
        fillTop: '#fff9c4',
        fillBottom: '#ff3d00',
        strokeColor: '#4e0d04',
      }),
    };
  }

  spawn(kind, worldPos) {
    const tex = this.textures[kind] || this.textures.powerup;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(worldPos);
    sprite.scale.set(2.8, 0.78, 1);
    sprite.renderOrder = 999;
    this.scene.add(sprite);

    this.popups.push({
      sprite,
      startY: worldPos.y,
      age: 0,
      duration: 1.35,
    });
  }

  update(dt) {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.age += dt;
      if (p.age >= p.duration) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.popups.splice(i, 1);
        continue;
      }

      const t = p.age / p.duration;
      // Mario 1UP rise: quick ease-out upward, then gentle float
      const rise = 1.65 * (1 - Math.pow(1 - Math.min(1, t * 1.45), 3));
      p.sprite.position.y = p.startY + rise;

      // Pop-in scale bounce
      let s = 1.0;
      if (t < 0.14) {
        const k = t / 0.14;
        s = 0.35 + 0.8 * (1 - (1 - k) * (1 - k));
      } else if (t < 0.24) {
        const k = (t - 0.14) / 0.1;
        s = THREE.MathUtils.lerp(1.15, 1.0, k);
      }
      p.sprite.scale.set(2.8 * s, 0.78 * s, 1);

      // Blink & fade near end
      if (t > 0.72) {
        const blink = Math.floor(p.age * 18) % 2 === 0;
        p.sprite.visible = blink;
        p.sprite.material.opacity = Math.max(0, 1 - (t - 0.72) / 0.28);
      } else {
        p.sprite.visible = true;
        p.sprite.material.opacity = 1;
      }
    }
  }
}

/**
 * Manages interactive props loaded from props_obj.glb:
 * - 5 half-buried Carrots that pop up to character height, show "PowerUP!", blink & boost jump
 * - 1 Flying Disc near the arch foot that can be picked up, aimed (A/D), thrown (Space), cancelled (X),
 *   passes through the arch for "Nice Throw!", bounces off solid obstacles, and respawns!
 */
export class PropsManager {
  constructor(scene, world, dust, flame = null) {
    this.scene = scene;
    this.world = world;
    this.dust = dust;
    this.flame = flame;
    this.popups = new PopupBillboardManager(scene);

    this.templates = {};
    this.carrots = [];
    this.carrotsCollected = 0;
    this.totalCarrots = 5;
    this.discPowerupClaimed = false;
    this.totalPowerups = 6;

    // Flying disc state
    this.disc = null;
    this.discState = 'idle'; // 'idle' | 'picking_up' | 'aiming' | 'throwing' | 'flying' | 'bouncing' | 'respawning'
    this.discSpawnPos = new THREE.Vector3(3.3, 0.02, 9.0);
    this.discPos = this.discSpawnPos.clone();
    this.discPrevPos = this.discSpawnPos.clone();
    this.discVel = new THREE.Vector3();
    this.discTimer = 0;
    this.discRespawnTimer = 0;
    this.discPickupCooldown = 0;
    this.discPassedArch = false;
    this.discReleased = false;
    this.discGrabbed = false;
    this.discBounceSpin = new THREE.Vector3();
    this.aimGuide = null;
    this.discSpawnRing = null;

    // 1/256 "Red Hadouken" flaming disc Easter egg! (?flame=1 forces 100% for testing)
    this.flameDiscChance = 1 / 256;
    this.forceFlameDisc =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('flame') === '1';
    this.discIsFlaming = false;
    this.discMeshes = [];
    this.discFlameAura = null;
    this.discFlameOuter = null;
    this.discFlameCore = null;
    this.discFlameTrailAccum = 0;

    // Reusable vectors
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
  }

  async load() {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('./assets/props_obj_newyear.glb');

    gltf.scene.traverse((obj) => {
      if (obj.isMesh) {
        const srcMat = obj.material;
        const map = srcMat && srcMat.map ? srcMat.map : null;
        if (map) {
          map.magFilter = THREE.NearestFilter;
          map.minFilter = THREE.NearestFilter;
          map.generateMipmaps = false;
          map.colorSpace = THREE.SRGBColorSpace;
          map.needsUpdate = true;
        }
        obj.material = new THREE.MeshBasicMaterial({
          map,
          alphaTest: 0.05,
          transparent: false,
          side: THREE.DoubleSide,
        });
      }
    });

    for (const child of gltf.scene.children) {
      if (child.name) {
        this.templates[child.name] = child;
      }
    }

    this._setupCarrots();
    this._setupFlyingDisc();
  }

  _createNormalizedProp(name, targetScale) {
    const tpl = this.templates[name];
    if (!tpl) return null;

    const clone = tpl.clone(true);
    clone.position.set(0, 0, 0);
    const inner = new THREE.Group();
    inner.add(clone);
    inner.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(inner);
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const minY = box.min.y;
    const height = Math.max(0.01, box.max.y - box.min.y);

    clone.position.set(-cx, -minY, -cz);

    const root = new THREE.Group();
    root.add(inner);
    root.scale.setScalar(targetScale);
    root.userData.rawHeight = height;
    root.userData.worldHeight = height * targetScale;
    return root;
  }

  _setupCarrots() {
    const spots = [
      { x: -2.8, y: 0, z: 4.5 },        // South-West open plaza (easy 1st carrot!)
      { x: 6.2, y: 0, z: -2.2 },        // East plaza near terrace
      { x: -7.8, y: 0, z: 2.8 },        // West plaza near stepping pads
      { x: 1.8, y: 1.1, z: -10.5 },     // 1st North mochi pedestal
      { x: 12.6, y: 1.15, z: -2.0 },    // 2nd East mochi terrace step
    ];

    this.totalCarrots = spots.length;

    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      const mesh = this._createNormalizedProp('carrot', 0.95);
      if (!mesh) continue;
      // Exclude alpha-cutout leaf quads from opaque normal-outline pass so no faint box border appears
      mesh.traverse((o) => {
        if (o.isMesh) o.userData.skipNormalPass = true;
      });

      const worldH = mesh.userData.worldHeight || 1.0;
      // Half-buried in the ground (only upper orange shoulder + leafy top peeking out!)
      const buriedY = spot.y - worldH * 0.44;
      mesh.position.set(spot.x, buriedY, spot.z);
      mesh.rotation.y = i * 1.25;
      this.scene.add(mesh);

      this.carrots.push({
        mesh,
        groundPos: new THREE.Vector3(spot.x, spot.y, spot.z),
        buriedY,
        popPeakY: spot.y + 1.85, // Character height (~1.85–2.0 units)
        state: 'buried', // 'buried' | 'popping' | 'blinking' | 'collected'
        timer: 0,
        phase: i * 1.37,
        baseRotY: i * 1.25,
      });
    }
  }

  _setupFlyingDisc() {
    // Position right in front of the arch foot (arch center is at (4.5, 0, 12.5))
    if (this.world.archInfo) {
      const { center, normal } = this.world.archInfo;
      // Arch normal points outward (+Zish); place disc ~3.7 units inward toward center
      this.discSpawnPos.set(
        center.x - normal.x * 3.7,
        0.02,
        center.z - normal.z * 3.7
      );
    }

    const mesh = this._createNormalizedProp('flyingdisc', 0.34);
    if (!mesh) return;

    this.disc = mesh;
    this.discMeshes = [];
    this.disc.traverse((o) => {
      if (o.isMesh) {
        // Clone material so flame tinting only affects the flying disc
        o.material = o.material.clone();
        this.discMeshes.push(o);
      }
    });

    // Blazing multi-layer flame aura attached to the disc (hidden unless 1/256 triggers!)
    this.discFlameAura = new THREE.Group();
    const outerGeo = new THREE.OctahedronGeometry(1.75, 1);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xff4500,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.discFlameOuter = new THREE.Mesh(outerGeo, outerMat);
    this.discFlameOuter.scale.set(1.25, 0.55, 1.25);
    this.discFlameOuter.userData.skipNormalPass = true;

    const coreGeo = new THREE.OctahedronGeometry(1.25, 0);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffea00,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.discFlameCore = new THREE.Mesh(coreGeo, coreMat);
    this.discFlameCore.scale.set(1.15, 0.48, 1.15);
    this.discFlameCore.userData.skipNormalPass = true;

    this.discFlameAura.add(this.discFlameOuter, this.discFlameCore);
    this.discFlameAura.position.y = 0.25;
    this.discFlameAura.visible = false;
    this.disc.add(this.discFlameAura);

    this.discPos.copy(this.discSpawnPos);
    this.disc.position.copy(this.discPos);
    this.scene.add(this.disc);

    // Subtle ground highlight ring under idle disc
    const ringGeo = new THREE.RingGeometry(0.48, 0.62, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffa8b8,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    this.discSpawnRing = new THREE.Mesh(ringGeo, ringMat);
    this.discSpawnRing.position.set(this.discSpawnPos.x, 0.025, this.discSpawnPos.z);
    this.scene.add(this.discSpawnRing);

    // Dotted aiming guide shown during 'aiming' state
    this.aimGuide = new THREE.Group();
    const dotGeo = new THREE.CircleGeometry(0.11, 10);
    dotGeo.rotateX(-Math.PI / 2);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xff7b93,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    });
    for (let i = 1; i <= 7; i++) {
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.set(0, 0.06, i * 0.95);
      const s = 1.0 - i * 0.06;
      dot.scale.setScalar(s);
      this.aimGuide.add(dot);
    }
    this.aimGuide.visible = false;
    this.scene.add(this.aimGuide);
  }

  getPowerupCount() {
    return this.carrotsCollected + (this.discPowerupClaimed ? 1 : 0);
  }

  getJumpBoostMultiplier() {
    // +10% jump force per power-up (5 carrots + 1 disc throw = up to +60% at 6/6!)
    return 1.0 + this.getPowerupCount() * 0.10;
  }

  update(dt, elapsed, character) {
    this.popups.update(dt);
    this._updateCarrots(dt, elapsed, character);
    this._updateFlyingDisc(dt, elapsed, character);
  }

  _updateCarrots(dt, elapsed, character) {
    for (const c of this.carrots) {
      if (c.state === 'collected') continue;

      if (c.state === 'buried') {
        // Cute gentle wiggle in the ground
        c.mesh.rotation.z = Math.sin(elapsed * 2.6 + c.phase) * 0.07;
        c.mesh.position.y = c.buriedY + Math.sin(elapsed * 2.1 + c.phase) * 0.02;

        // Check proximity to character
        const dx = character.pos.x - c.groundPos.x;
        const dz = character.pos.z - c.groundPos.z;
        const dy = Math.abs(character.pos.y - c.groundPos.y);
        if (dx * dx + dz * dz < 1.15 * 1.15 && dy < 1.35) {
          c.state = 'popping';
          c.timer = 0;
          c.mesh.rotation.z = 0;
          this.carrotsCollected += 1;
          character.setJumpMultiplier(this.getJumpBoostMultiplier());
          this.dust.emitRingBurst(c.groundPos, 8, 2.0, 0.85);
          this.popups.spawn(
            'powerup',
            new THREE.Vector3(c.groundPos.x, c.popPeakY + 0.65, c.groundPos.z)
          );
        }
      } else if (c.state === 'popping') {
        c.timer += dt;
        const popDur = 0.42;
        const t = Math.min(1, c.timer / popDur);
        // Springy ease-out overshoot ("ぴょこんと"!)
        const easeOutBack = 1 + 1.35 * Math.pow(t - 1, 3) + 0.35 * Math.pow(t - 1, 2);
        c.mesh.position.y = THREE.MathUtils.lerp(c.buriedY, c.popPeakY, easeOutBack);
        c.mesh.rotation.y = c.baseRotY + t * Math.PI * 3.0;
        const stretch = 1 + Math.sin(t * Math.PI) * 0.22;
        c.mesh.scale.set(0.95 / Math.sqrt(stretch), 0.95 * stretch, 0.95 / Math.sqrt(stretch));

        if (c.timer >= popDur) {
          c.state = 'blinking';
          c.timer = 0;
          c.mesh.scale.setScalar(0.95);
        }
      } else if (c.state === 'blinking') {
        c.timer += dt;
        c.mesh.rotation.y += dt * 6.5;
        c.mesh.position.y = c.popPeakY + Math.sin(c.timer * 10) * 0.06;

        // Blink rapidly then vanish
        const blinkDur = 0.68;
        c.mesh.visible = Math.floor(c.timer * 18) % 2 === 0;

        if (c.timer >= blinkDur) {
          c.state = 'collected';
          c.mesh.visible = false;
        }
      }
    }
  }

  _updateFlyingDisc(dt, elapsed, character) {
    if (!this.disc) return;

    if (this.discPickupCooldown > 0) {
      this.discPickupCooldown = Math.max(0, this.discPickupCooldown - dt);
    }

    // Idle spawn ring pulse
    if (this.discSpawnRing) {
      this.discSpawnRing.visible = this.discState === 'idle';
      if (this.discState === 'idle') {
        const s = 1 + Math.sin(elapsed * 3.2) * 0.08;
        this.discSpawnRing.scale.setScalar(s);
      }
    }

    // Aim guide visibility
    if (this.aimGuide) {
      this.aimGuide.visible = this.discState === 'aiming';
      if (this.discState === 'aiming') {
        this.aimGuide.position.set(character.pos.x, character.pos.y, character.pos.z);
        this.aimGuide.rotation.y = character.facingYaw;
      }
    }

    if (this.discState === 'idle') {
      this.disc.visible = true;
      this.disc.position.set(
        this.discSpawnPos.x,
        this.discSpawnPos.y + Math.sin(elapsed * 2.4) * 0.015,
        this.discSpawnPos.z
      );
      this.disc.rotation.set(0, elapsed * 0.35, 0);
      this.disc.scale.setScalar(0.34);

      // Trigger pickup when character approaches on ground
      if (
        this.discPickupCooldown <= 0 &&
        character.canStartDiscPickup()
      ) {
        const dx = character.pos.x - this.discSpawnPos.x;
        const dz = character.pos.z - this.discSpawnPos.z;
        const dy = Math.abs(character.pos.y - this.discSpawnPos.y);
        if (dx * dx + dz * dz < 1.25 * 1.25 && dy < 0.8) {
          this.discState = 'picking_up';
          this.discGrabbed = false;
          this.discReleased = false;
          this.discPassedArch = false;
          const archCenter = this.world.archInfo ? this.world.archInfo.center : null;
          character.startDiscPickup(this.discSpawnPos, archCenter);
        }
      }
    } else if (this.discState === 'picking_up') {
      // Check if character finished pickup or cancelled
      if (character.state === 'disc_aim') {
        this.discState = 'aiming';
        this.discGrabbed = true;
      } else if (character.state !== 'disc_pickup') {
        this._returnDiscToIdle(1.5);
        return;
      }

      // Grab moment: ~44% through pickup clip (~0.74s of 1.667s clip)
      if (!this.discGrabbed && character.getDiscActionProgress() >= 0.44) {
        this.discGrabbed = true;
        this.dust.emitStepPuff(this.discSpawnPos, 0.55);
      }

      if (this.discGrabbed) {
        this._attachDiscToHands(character, true);
      }
    } else if (this.discState === 'aiming') {
      if (character.state === 'disc_throw') {
        this.discState = 'throwing';
        this.discReleased = false;
      } else if (character.state !== 'disc_aim') {
        // Cancelled by X key or reset!
        this._returnDiscToIdle(1.8);
        return;
      }
      this._attachDiscToHands(character, true);
    } else if (this.discState === 'throwing') {
      if (character.state !== 'disc_throw' && !this.discReleased) {
        this._releaseDisc(character);
      }

      if (!this.discReleased) {
        this._attachDiscToRightHand(character);
        // Release right at the snap frame (~58% of 1.0s throw clip)
        if (character.getDiscActionProgress() >= 0.58) {
          this._releaseDisc(character);
        }
      }
    } else if (this.discState === 'flying') {
      this.discTimer += dt;
      this.discPrevPos.copy(this.discPos);
      this.discPos.addScaledVector(this.discVel, dt);
      this.disc.position.copy(this.discPos);
      this.disc.rotation.y += dt * (this.discIsFlaming ? 26.0 : 18.0);
      this.disc.rotation.x = 0;
      this.disc.rotation.z = 0;

      if (this.discIsFlaming) {
        this._updateFlameVisuals(dt, elapsed, true);
      }

      // 1. Check Arch Gate Pass!
      if (!this.discPassedArch && this._checkArchPass(this.discPrevPos, this.discPos)) {
        this.discPassedArch = true;
        const archCenter = this.world.archInfo.center;
        if (!this.discPowerupClaimed) {
          this.discPowerupClaimed = true;
          character.setJumpMultiplier(this.getJumpBoostMultiplier());
          this.popups.spawn(
            'powerup',
            new THREE.Vector3(archCenter.x, 3.6, archCenter.z)
          );
        } else {
          this.popups.spawn(
            this.discIsFlaming ? 'flamethrow' : 'nicethrow',
            new THREE.Vector3(archCenter.x, 3.6, archCenter.z)
          );
        }
        if (this.discIsFlaming && this.flame) {
          this.flame.emitBurst(new THREE.Vector3(archCenter.x, 1.8, archCenter.z), 28, 4.8, 1.35);
        } else {
          this.dust.emitRingBurst(
            new THREE.Vector3(archCenter.x, 1.8, archCenter.z),
            12,
            2.6,
            1.0
          );
        }
      }

      // 2. Check collision with solid obstacles & arch pillars
      const hit = this._checkDiscObstacleHit(this.discPos);
      if (hit) {
        this.discState = 'bouncing';
        this.discTimer = 0;
        // Reflect velocity off hit normal + upward pop
        const vn = this.discVel.x * hit.nx + this.discVel.z * hit.nz;
        if (vn < 0) {
          this.discVel.x -= 1.65 * vn * hit.nx;
          this.discVel.z -= 1.65 * vn * hit.nz;
        } else {
          this.discVel.x *= -0.45;
          this.discVel.z *= -0.45;
        }
        this.discVel.x *= 0.48;
        this.discVel.z *= 0.48;
        this.discVel.y = 3.8;
        this.discBounceSpin.set(
          (Math.random() - 0.5) * 14,
          12,
          (Math.random() - 0.5) * 14
        );
        if (this.discIsFlaming && this.flame) {
          this.flame.emitBurst(this.discPos, 20, 4.2, 1.15);
        } else {
          this.dust.emitRingBurst(this.discPos, 7, 1.9, 0.75);
        }
        return;
      }

      // 3. Despawn when far away from the island without hitting anything
      const distFromCenter = Math.hypot(this.discPos.x, this.discPos.z);
      if (distFromCenter > this.world.islandRadius + 16 || this.discTimer > 4.2) {
        this._startRespawn();
      }
    } else if (this.discState === 'bouncing') {
      this.discTimer += dt;
      this.discVel.y -= 18.0 * dt;
      this.discPos.addScaledVector(this.discVel, dt);
      if (this.discPos.y < 0.08) {
        this.discPos.y = 0.08;
        this.discVel.y = Math.abs(this.discVel.y) * 0.45;
        this.discVel.x *= 0.72;
        this.discVel.z *= 0.72;
      }
      this.disc.position.copy(this.discPos);
      this.disc.rotation.x += this.discBounceSpin.x * dt;
      this.disc.rotation.y += this.discBounceSpin.y * dt;
      this.disc.rotation.z += this.discBounceSpin.z * dt;
      if (this.discIsFlaming) {
        this._updateFlameVisuals(dt, elapsed, true);
      }

      // Blink near end of bounce before disappearing
      if (this.discTimer > 0.45) {
        this.disc.visible = Math.floor(this.discTimer * 20) % 2 === 0;
      }
      if (this.discTimer >= 0.85) {
        this._startRespawn();
      }
    } else if (this.discState === 'respawning') {
      this.discRespawnTimer -= dt;
      if (this.discRespawnTimer <= 0) {
        this.discState = 'idle';
        this.disc.visible = true;
        this.discPos.copy(this.discSpawnPos);
        this.disc.position.copy(this.discPos);
        this.disc.rotation.set(0, 0, 0);
        this.dust.emitRingBurst(this.discSpawnPos, 6, 1.3, 0.55);
      }
    }
  }

  _attachDiscToHands(character, bothHands = true) {
    const pos = character.getDiscHoldWorldPosition(bothHands, this._tmpA);
    this.disc.position.copy(pos);
    this.disc.rotation.set(0, character.facingYaw, 0);
    this.disc.visible = true;
  }

  _attachDiscToRightHand(character) {
    const pos = character.getDiscHoldWorldPosition(false, this._tmpA);
    this.disc.position.copy(pos);
    this.disc.rotation.set(0, character.facingYaw, 0);
    this.disc.visible = true;
  }

  _setDiscFlameState(active) {
    this.discIsFlaming = active;
    if (this.discFlameAura) {
      this.discFlameAura.visible = active;
    }
    for (const m of this.discMeshes) {
      m.material.color.setHex(active ? 0xff5a28 : 0xffffff);
    }
  }

  _updateFlameVisuals(dt, elapsed, emitTrail) {
    const flicker = 0.5 + 0.5 * Math.sin(elapsed * 42.0);
    for (const m of this.discMeshes) {
      m.material.color.setHex(flicker > 0.5 ? 0xff6e2b : 0xff3b18);
    }
    if (this.discFlameOuter && this.discFlameCore) {
      const pulse = 1.0 + Math.sin(elapsed * 34.0) * 0.16;
      this.discFlameOuter.scale.set(1.25 * pulse, 0.55 * pulse, 1.25 * pulse);
      this.discFlameOuter.rotation.y = -elapsed * 14.0;
      const corePulse = 1.0 + Math.cos(elapsed * 40.0) * 0.14;
      this.discFlameCore.scale.set(1.12 * corePulse, 0.48 * corePulse, 1.12 * corePulse);
      this.discFlameCore.rotation.y = elapsed * 18.0;
    }
    if (emitTrail && this.flame) {
      this.discFlameTrailAccum += dt * 45;
      while (this.discFlameTrailAccum >= 1) {
        this.discFlameTrailAccum -= 1;
        this.flame.emitTrail(this.discPos, this.discVel);
      }
    }
  }

  _releaseDisc(character) {
    this.discReleased = true;
    this.discState = 'flying';
    this.discTimer = 0;
    this.discFlameTrailAccum = 0;

    // 1/256 chance for the "Red Hadouken" Flaming Disc!
    const isFlaming = this.forceFlameDisc || Math.random() < this.flameDiscChance;
    this._setDiscFlameState(isFlaming);

    // Launch cleanly from chest/hand height straight along character facing
    const fwdX = Math.sin(character.facingYaw);
    const fwdZ = Math.cos(character.facingYaw);
    this.discPos.set(
      character.pos.x + fwdX * 0.65,
      character.pos.y + 1.15,
      character.pos.z + fwdZ * 0.65
    );
    this.discPrevPos.copy(this.discPos);
    const throwSpeed = isFlaming ? 16.5 : 14.5;
    this.discVel.set(fwdX * throwSpeed, 0, fwdZ * throwSpeed);
    this.disc.position.copy(this.discPos);
    if (isFlaming && this.flame) {
      this.flame.emitBurst(this.discPos, 18, 3.6, 1.15);
    } else {
      this.dust.emitStepPuff(this.discPos, 0.65);
    }
  }

  _returnDiscToIdle(cooldown = 1.6) {
    this._setDiscFlameState(false);
    this.discState = 'idle';
    this.discPickupCooldown = cooldown;
    this.discPos.copy(this.discSpawnPos);
    this.disc.position.copy(this.discPos);
    this.disc.rotation.set(0, 0, 0);
    this.disc.visible = true;
  }

  _startRespawn() {
    this._setDiscFlameState(false);
    this.discState = 'respawning';
    this.discRespawnTimer = 1.6;
    this.disc.visible = false;
  }

  _checkArchPass(prevPos, curPos) {
    const arch = this.world.archInfo;
    if (!arch) return false;

    const dPrev =
      (prevPos.x - arch.center.x) * arch.normal.x +
      (prevPos.z - arch.center.z) * arch.normal.z;
    const dCur =
      (curPos.x - arch.center.x) * arch.normal.x +
      (curPos.z - arch.center.z) * arch.normal.z;

    // Did segment cross the arch plane (from either direction)?
    if ((dPrev <= 0 && dCur > 0) || (dPrev >= 0 && dCur < 0)) {
      const denom = dCur - dPrev;
      const t = Math.abs(denom) > 1e-5 ? -dPrev / denom : 0.5;
      const ix = THREE.MathUtils.lerp(prevPos.x, curPos.x, t);
      const iy = THREE.MathUtils.lerp(prevPos.y, curPos.y, t);
      const iz = THREE.MathUtils.lerp(prevPos.z, curPos.z, t);

      const localX =
        (ix - arch.center.x) * arch.right.x +
        (iz - arch.center.z) * arch.right.z;

      if (
        Math.abs(localX) <= arch.halfWidth &&
        iy >= arch.minY &&
        iy <= arch.maxY
      ) {
        return true;
      }
    }
    return false;
  }

  _checkDiscObstacleHit(pos) {
    const r = 0.36;

    // Check arch pillars first
    if (this.world.archInfo) {
      for (const p of this.world.archInfo.pillars) {
        if (pos.y < p.minY - 0.1 || pos.y > p.maxY + 0.2) continue;
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < p.radius + r) {
          const inv = dist > 1e-4 ? 1 / dist : 1;
          return { nx: dx * inv, nz: dz * inv };
        }
      }
    }

    // Check all world colliders (boxes & cylinders)
    for (const c of this.world.colliders) {
      if (pos.y < c.minY - 0.15 || pos.y > c.maxY + 0.15) continue;

      if (c.type === 'cylinder') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist < c.radius + r) {
          const inv = dist > 1e-4 ? 1 / dist : 1;
          return { nx: dx * inv, nz: dz * inv };
        }
      } else if (c.type === 'box') {
        const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
        const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < r * r) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-4) {
            return { nx: dx / dist, nz: dz / dist };
          }
          return { nx: -this.discVel.x, nz: -this.discVel.z };
        }
      }
    }

    return null;
  }

  getHudInfo() {
    return {
      carrotsCollected: this.carrotsCollected,
      totalCarrots: this.totalCarrots,
      discPowerupClaimed: this.discPowerupClaimed,
      powerups: this.getPowerupCount(),
      totalPowerups: this.totalPowerups,
      discState: this.discState,
    };
  }
}
