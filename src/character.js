import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const DEFAULT_PARAMS = {
  walkSpeed: 2.0,
  skipSpeed: 4.0,
  runSpeed: 8.0,
  skipDelay: 1.6,
  inertia: 0.2,
  leanAmount: 1.0,
  jumpForce: 9.2,
  gravity: 24.0,
  blendTime: 0.14,
  idle2Delay: 5.0,
};

const STATE_META = {
  idle1: { label: 'IDLE 1', color: '#81b29a', clip: 'animation.idle1' },
  idle2: { label: 'IDLE 2', color: '#6ba3be', clip: 'animation.idle2' },
  walk: { label: 'WALK', color: '#81b29a', clip: 'animation.walk_upbeat' },
  skip: { label: 'SKIP ♪', color: '#f2a65a', clip: 'animation.skip' },
  run: { label: 'RUN !!', color: '#e07a5f', clip: 'animation.run' },
  braking: { label: 'BRAKE !!', color: '#d95d5d', clip: 'animation.braking' },
  roll: { label: 'ROLL', color: '#9b72aa', clip: 'animation.forward_roll' },
  jump1: { label: 'JUMP 1', color: '#5fa8d3', clip: 'animation.jump_hop' },
  jump2: { label: 'JUMP 2', color: '#3b82f6', clip: 'animation.jump_hop_2' },
  jump3: { label: 'JUMP 3 ★', color: '#e07a5f', clip: 'animation.jump_big' },
};

export class CharacterController {
  constructor(scene, world, dust, params) {
    this.scene = scene;
    this.world = world;
    this.dust = dust;
    this.params = { ...DEFAULT_PARAMS, ...params };

    // Hierarchy: root (world position) -> yawPivot (facing Y) -> leanPivot (procedural pitch/roll/squash) -> model
    this.root = new THREE.Group();
    this.yawPivot = new THREE.Group();
    this.leanPivot = new THREE.Group();
    this.root.add(this.yawPivot);
    this.yawPivot.add(this.leanPivot);
    this.scene.add(this.root);

    // Ground contact shadow blob (crucial for platforming depth perception!)
    this.dropShadow = this._createDropShadow();
    this.scene.add(this.dropShadow);

    // Physics state
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.facingYaw = 0; // +Z is character forward in Blockbench glTF
    this.onGround = true;
    this.lastGroundY = 0;
    this.coyoteTimer = 0;

    // Movement & action state
    this.state = 'idle1';
    this.idleTimer = 0;
    this.sameDirTimer = 0;
    this.smoothedInputDir = new THREE.Vector3();
    this.runLatched = false;
    this.brakeTimer = 0;
    this.brakeDustTimer = 0;
    this.stepDustTimer = 0;

    // Jump combo state
    this.jumpStage = 0; // 0, 1, 2, 3
    this.jumpComboWindow = 0;
    this.jumpBufferTimer = 0;
    this.spaceHeld = false;

    // Roll state
    this.rollTimer = 0;
    this.rollDuration = 1.18; // blend out cleanly near recovery
    this.rollDir = new THREE.Vector3(0, 0, 1);

    // Procedural lean & squash-stretch
    this.curPitch = 0;
    this.curRoll = 0;
    this.squashY = 1.0;
    this.squashVel = 0;

    // Animation system
    this.mixer = null;
    this.actions = {};
    this.activeAction = null;
    this.activeClipName = '';
    this.modelMeshes = [];
    this.shadingMode = 'unlit'; // 'unlit' | 'soft'

    // Input tracking
    this.keys = new Set();
    this.lastTapTime = {};
    this.doubleTapWindow = 0.32;

    this._bindInput();
  }

  _createDropShadow() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(55, 62, 72, 0.38)');
    grad.addColorStop(0.65, 'rgba(55, 62, 72, 0.16)');
    grad.addColorStop(1, 'rgba(55, 62, 72, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    const tex = new THREE.CanvasTexture(canvas);
    const geo = new THREE.PlaneGeometry(1.35, 1.35);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.015;
    return mesh;
  }

  _bindInput() {
    const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

      const code = e.code;
      if (code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          this.jumpBufferTimer = 0.14;
        }
        this.spaceHeld = true;
      }

      if (code === 'KeyX' && !e.repeat) {
        this._tryStartRoll();
      }

      // Double-tap same direction -> Run!
      if (moveKeys.includes(code) && !e.repeat) {
        const now = performance.now() / 1000;
        const prev = this.lastTapTime[code] || 0;
        if (now - prev <= this.doubleTapWindow) {
          this.runLatched = true;
        }
        this.lastTapTime[code] = now;
      }

      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      if (code === 'Space') {
        this.spaceHeld = false;
      }
      this.keys.delete(code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.spaceHeld = false;
      this.runLatched = false;
    });
  }

  async load() {
    const loader = new GLTFLoader();
    const [mainGltf, idleGltf] = await Promise.all([
      loader.loadAsync('./assets/character.glb'),
      loader.loadAsync('./assets/character_idle.glb'),
    ]);

    const model = mainGltf.scene;
    model.scale.setScalar(0.18);

    // Apply crisp pixel-art texture filtering & prepare material variants
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
        const srcMat = obj.material;
        const map = srcMat.map || null;
        if (map) {
          map.magFilter = THREE.NearestFilter;
          map.minFilter = THREE.NearestFilter;
          map.generateMipmaps = false;
          map.colorSpace = THREE.SRGBColorSpace;
          map.needsUpdate = true;
        }

        const softMat = new THREE.MeshStandardMaterial({
          map,
          roughness: 0.92,
          metalness: 0.0,
          alphaTest: 0.05,
          transparent: false,
          side: THREE.DoubleSide,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: map,
          emissiveIntensity: 0.24,
        });

        const unlitMat = new THREE.MeshBasicMaterial({
          map,
          alphaTest: 0.05,
          transparent: false,
          side: THREE.DoubleSide,
        });

        obj.material = this.shadingMode === 'unlit' ? unlitMat : softMat;
        this.modelMeshes.push({ mesh: obj, softMat, unlitMat });
      }
    });

    this.leanPivot.add(model);

    // Merge animation clips from both GLB files
    this.mixer = new THREE.AnimationMixer(model);
    const allClips = [...mainGltf.animations, ...idleGltf.animations];

    const jumpClipNames = new Set([
      'animation.jump_hop',
      'animation.jump_hop_2',
      'animation.jump_big',
    ]);

    const oneShotClips = new Set([
      'animation.jump_hop',
      'animation.jump_hop_2',
      'animation.jump_big',
      'animation.forward_roll',
      'animation.braking',
    ]);

    const ikBakedIdleClips = new Set([
      'animation.idle1',
      'animation.idle2',
    ]);

    for (const rawClip of allClips) {
      let clip = rawClip;
      // For jump clips, keep crouch/landing squash below rest Hips Y (2.25),
      // while letting real 3D physics drive the vertical flight arc!
      if (jumpClipNames.has(clip.name)) {
        clip = this._normalizeJumpClipHips(clip, 2.25);
      }
      // Fix Blockbench glTF IK-baking sign inversion on Left_UpperLeg / Right_UpperLeg
      // for Foot-IK idle clips so feet stay firmly grounded without exaggerated stepping!
      if (ikBakedIdleClips.has(clip.name)) {
        clip = this._fixBlockbenchIkUpperLeg(clip, model);
      }

      const action = this.mixer.clipAction(clip);
      if (oneShotClips.has(clip.name)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
      }
      this.actions[clip.name] = action;
    }

    // Start in idle1
    this._playClip('animation.idle1', 0.01, true);
  }

  /**
   * Fixes Blockbench glTF export IK-baking sign inversion on Left_UpperLeg / Right_UpperLeg
   * (caused by 180-deg Z-flipped rest rotation of upper leg bones).
   * Conjugates the delta quaternion relative to rest pose: q_fixed = rest * (rest^-1 * q)^-1.
   */
  _fixBlockbenchIkUpperLeg(clip, model) {
    const cloned = clip.clone();
    const targetBones = ['Left_UpperLeg', 'Right_UpperLeg'];
    const restQuats = {};

    for (const name of targetBones) {
      const bone = model.getObjectByName(name);
      if (bone) {
        restQuats[name] = bone.quaternion.clone();
      }
    }

    const qRestInv = new THREE.Quaternion();
    const qKey = new THREE.Quaternion();
    const qDelta = new THREE.Quaternion();
    const qFixed = new THREE.Quaternion();

    for (const track of cloned.tracks) {
      for (const boneName of targetBones) {
        if (track.name.endsWith(`${boneName}.quaternion`) && restQuats[boneName]) {
          const restQ = restQuats[boneName];
          qRestInv.copy(restQ).invert();
          const vals = track.values;
          for (let i = 0; i < vals.length; i += 4) {
            qKey.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]);
            qDelta.copy(qRestInv).multiply(qKey);
            // Only negate X (pitch) delta; keep Y and Z intact so lateral hip sway stays foot-locked!
            qDelta.x = -qDelta.x;
            qFixed.copy(restQ).multiply(qDelta).normalize();
            vals[i] = qFixed.x;
            vals[i + 1] = qFixed.y;
            vals[i + 2] = qFixed.z;
            vals[i + 3] = qFixed.w;
          }
        }
      }
    }
    return cloned;
  }

  /**
   * Clamps baked upward Hips Y movement above restY so physics Y controls jump height cleanly,
   * while preserving anticipation crouch and landing cushion below restY.
   */
  _normalizeJumpClipHips(clip, restY = 2.25) {
    const cloned = clip.clone();
    for (const track of cloned.tracks) {
      if (track.name.endsWith('Hips.position')) {
        const vals = track.values;
        for (let i = 1; i < vals.length; i += 3) {
          if (vals[i] > restY) {
            // Keep a subtle 12% vertical flourish for liveliness, let physics do the rest
            vals[i] = restY + (vals[i] - restY) * 0.12;
          }
        }
      }
    }
    return cloned;
  }

  setShadingMode(mode) {
    this.shadingMode = mode;
    for (const item of this.modelMeshes) {
      item.mesh.material = mode === 'unlit' ? item.unlitMat : item.softMat;
    }
  }

  resetPosition() {
    this.pos.set(0, 0.2, 0);
    this.vel.set(0, 0, 0);
    this.facingYaw = 0;
    this.state = 'idle1';
    this.runLatched = false;
    this.jumpStage = 0;
    this.idleTimer = 0;
    this.rollTimer = 0;
    this.brakeTimer = 0;
    this._playClip('animation.idle1', 0.12, true);
  }

  _playClip(clipName, fadeDuration = null, forceRestart = false, timeScale = 1.0) {
    const next = this.actions[clipName];
    if (!next) return;

    const fade = fadeDuration !== null ? fadeDuration : this.params.blendTime;

    if (this.activeAction === next && !forceRestart) {
      next.setEffectiveTimeScale(timeScale);
      return;
    }

    next.enabled = true;
    next.setEffectiveTimeScale(timeScale);
    next.setEffectiveWeight(1.0);
    next.reset();
    next.play();

    if (this.activeAction && this.activeAction !== next) {
      this.activeAction.crossFadeTo(next, fade, false);
    } else if (fade > 0) {
      next.fadeIn(fade);
    }

    this.activeAction = next;
    this.activeClipName = clipName;
  }

  _getDesiredInputVector(cameraYaw) {
    let ix = 0;
    let iz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

    if (ix === 0 && iz === 0) return new THREE.Vector3(0, 0, 0);

    const len = Math.hypot(ix, iz);
    ix /= len;
    iz /= len;

    // Rotate by camera yaw so W always moves forward relative to camera
    const cos = Math.cos(cameraYaw);
    const sin = Math.sin(cameraYaw);
    return new THREE.Vector3(ix * cos + iz * sin, 0, -ix * sin + iz * cos);
  }

  _tryStartRoll() {
    if (!this.onGround) return;
    if (this.state === 'roll') return;

    this.state = 'roll';
    this.rollTimer = 0;
    this.idleTimer = 0;
    this.sameDirTimer = 0;
    this.brakeTimer = 0;

    // Roll in current facing direction
    this.rollDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw)).normalize();
    const boost = Math.max(Math.hypot(this.vel.x, this.vel.z), this.params.runSpeed * 0.86);
    this.vel.x = this.rollDir.x * boost;
    this.vel.z = this.rollDir.z * boost;

    this.dust.emitRingBurst(this.pos, 6, 1.8, 0.72);
    this._playClip('animation.forward_roll', 0.06, true, 1.15);
  }

  _executeJump() {
    this.jumpBufferTimer = 0;
    this.onGround = false;
    this.coyoteTimer = 0;
    this.idleTimer = 0;
    this.brakeTimer = 0;
    this.rollTimer = 0;

    // Advance 3-stage jump combo if within combo window!
    if (this.jumpComboWindow > 0 && this.jumpStage < 3) {
      this.jumpStage += 1;
    } else {
      this.jumpStage = 1;
    }
    this.jumpComboWindow = 0;

    const mults = [1.0, 1.0, 1.22, 1.50];
    const mult = mults[this.jumpStage] || 1.0;
    this.vel.y = this.params.jumpForce * mult;

    // Slight forward pop on 2nd / 3rd jump
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.jumpStage === 3 && horizSpeed > 1.0) {
      this.vel.x *= 1.1;
      this.vel.z *= 1.1;
    }

    // Stretch effect & dust burst
    this.squashY = 1.18 + this.jumpStage * 0.04;
    this.squashVel = 0;

    const burstCount = this.jumpStage === 3 ? 11 : this.jumpStage === 2 ? 8 : 6;
    const burstScale = this.jumpStage === 3 ? 1.1 : 0.8;
    this.dust.emitRingBurst(this.pos, burstCount, 1.8 + this.jumpStage * 0.4, burstScale);

    if (this.jumpStage === 1) {
      this.state = 'jump1';
      this._playClip('animation.jump_hop', 0.06, true, 1.05);
    } else if (this.jumpStage === 2) {
      this.state = 'jump2';
      this._playClip('animation.jump_hop_2', 0.06, true, 1.0);
    } else {
      this.state = 'jump3';
      this._playClip('animation.jump_big', 0.06, true, 0.95);
    }
  }

  update(dt, cameraYaw) {
    const safeDt = Math.min(dt, 0.05);
    const inputDir = this._getDesiredInputVector(cameraYaw);
    const hasInput = inputDir.lengthSq() > 0.001;
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Timers
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= safeDt;
    if (this.jumpComboWindow > 0) {
      this.jumpComboWindow -= safeDt;
      if (this.jumpComboWindow <= 0 && this.onGround) {
        this.jumpStage = 0;
      }
    }
    if (this.onGround) {
      this.coyoteTimer = 0.10;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - safeDt);
    }

    // Release latched run if player stops pressing movement keys & slows down
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (!hasInput && horizSpeed < 1.2) {
      this.runLatched = false;
    }

    const wantsRun = shiftHeld || this.runLatched;

    // Jump execution (with jump buffer + coyote time)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this._executeJump();
    }

    // Variable jump height (short hop when Space released early)
    if (!this.onGround && !this.spaceHeld && this.vel.y > 2.5) {
      this.vel.y -= this.params.gravity * 0.75 * safeDt;
    }

    // Physics parameters derived from inertia slider (0.1 snappy -> 0.9 slippery)
    const inertia = this.params.inertia;
    const groundAccel = THREE.MathUtils.lerp(42, 14, inertia);
    const groundFriction = THREE.MathUtils.lerp(28, 7.5, inertia);
    const airAccel = groundAccel * 0.45;

    let yawRate = 0;

    // --- State-specific horizontal velocity & transitions ---
    if (this.state === 'roll') {
      this.rollTimer += safeDt;
      // Smoothly decelerate forward roll burst
      const rollFactor = Math.max(0, 1 - this.rollTimer / this.rollDuration);
      const targetRollSpeed = this.params.walkSpeed * 0.55 + this.params.runSpeed * 0.55 * rollFactor;
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, this.rollDir.x * targetRollSpeed, safeDt * 5.0);
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, this.rollDir.z * targetRollSpeed, safeDt * 5.0);

      this.stepDustTimer -= safeDt;
      if (this.stepDustTimer <= 0 && this.rollTimer < 0.75) {
        this.dust.emitStepPuff(this.pos, 0.75);
        this.stepDustTimer = 0.10;
      }

      // Allow smooth exit near recovery tail
      if (this.rollTimer >= this.rollDuration || (this.rollTimer > 0.92 && hasInput)) {
        this.state = hasInput ? (wantsRun ? 'run' : 'walk') : 'idle1';
      }
    } else if (this.state === 'braking' && this.onGround) {
      this.brakeTimer += safeDt;

      // Strong skid deceleration
      const skidDecel = THREE.MathUtils.lerp(26, 15, inertia);
      const newSpeed = Math.max(0, horizSpeed - skidDecel * safeDt);
      if (horizSpeed > 0.001) {
        const s = newSpeed / horizSpeed;
        this.vel.x *= s;
        this.vel.z *= s;
      }

      // Emit thick "もくもく" braking dust clouds!
      this.brakeDustTimer -= safeDt;
      if (this.brakeDustTimer <= 0 && horizSpeed > 1.2) {
        const slideDir = new THREE.Vector3(this.vel.x, 0, this.vel.z).normalize();
        this.dust.emitBrakeDust(this.pos, slideDir);
        this.brakeDustTimer = 0.055;
      }

      // Exit braking when slowed down or duration complete
      if (newSpeed < 1.35 || this.brakeTimer > 0.48) {
        this.runLatched = false;
        this.sameDirTimer = 0;
        if (hasInput) {
          this.state = shiftHeld ? 'run' : 'walk';
        } else {
          this.state = 'idle1';
        }
      }
    } else {
      // Standard ground or air movement
      if (hasInput) {
        this.idleTimer = 0;

        // Check for sharp reverse braking on ground!
        if (this.onGround && horizSpeed > this.params.walkSpeed * 1.18) {
          const velDirX = this.vel.x / horizSpeed;
          const velDirZ = this.vel.z / horizSpeed;
          const dot = velDirX * inputDir.x + velDirZ * inputDir.z;
          if (dot < -0.45) {
            this._enterBraking();
          }
        }

        if (this.state !== 'braking') {
          // Track consistent direction for Walk -> Skip transition
          if (this.onGround && !wantsRun) {
            if (this.smoothedInputDir.lengthSq() < 0.01) {
              this.smoothedInputDir.copy(inputDir);
            }
            const dirDot = this.smoothedInputDir.dot(inputDir);
            if (dirDot > 0.78) {
              this.sameDirTimer += safeDt;
            } else {
              this.sameDirTimer = 0;
            }
            this.smoothedInputDir.lerp(inputDir, Math.min(1, safeDt * 4.5)).normalize();
          } else {
            this.sameDirTimer = 0;
          }

          // Determine target speed & ground state
          let targetSpeed = this.params.walkSpeed;
          if (this.onGround) {
            if (wantsRun) {
              this.state = 'run';
              targetSpeed = this.params.runSpeed;
            } else if (this.sameDirTimer >= this.params.skipDelay) {
              this.state = 'skip';
              targetSpeed = this.params.skipSpeed;
            } else {
              this.state = 'walk';
              targetSpeed = this.params.walkSpeed;
            }
          } else {
            // Preserve horizontal top speed in air
            targetSpeed = Math.max(
              wantsRun ? this.params.runSpeed : this.params.skipSpeed,
              horizSpeed
            );
          }

          const accel = this.onGround ? groundAccel : airAccel;
          const targetVx = inputDir.x * targetSpeed;
          const targetVz = inputDir.z * targetSpeed;

          const blend = 1 - Math.exp(-accel * 0.25 * safeDt);
          this.vel.x = THREE.MathUtils.lerp(this.vel.x, targetVx, blend);
          this.vel.z = THREE.MathUtils.lerp(this.vel.z, targetVz, blend);

          // Rotate smoothly toward input direction & measure yawRate for banking lean
          const targetYaw = Math.atan2(inputDir.x, inputDir.z);
          let diff = targetYaw - this.facingYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;

          const turnSpeed = this.onGround ? (this.state === 'run' ? 9.5 : 12.5) : 6.0;
          const deltaYaw = diff * Math.min(1, turnSpeed * safeDt);
          this.facingYaw += deltaYaw;
          yawRate = deltaYaw / Math.max(safeDt, 0.001);

          // Footstep dust puffs when running or skipping
          if (this.onGround && (this.state === 'run' || this.state === 'skip')) {
            this.stepDustTimer -= safeDt;
            if (this.stepDustTimer <= 0) {
              this.dust.emitStepPuff(this.pos, this.state === 'run' ? 0.68 : 0.5);
              this.stepDustTimer = this.state === 'run' ? 0.16 : 0.28;
            }
          }
        }
      } else {
        // No movement keys pressed
        this.sameDirTimer = 0;
        this.smoothedInputDir.set(0, 0, 0);

        // Sudden release from high-speed sprint also triggers a brief crisp brake!
        if (this.onGround && horizSpeed > this.params.runSpeed * 0.78 && this.state === 'run') {
          this._enterBraking();
        } else if (this.onGround) {
          const decel = groundFriction * safeDt;
          const newSpeed = Math.max(0, horizSpeed - decel);
          if (horizSpeed > 0.001) {
            const s = newSpeed / horizSpeed;
            this.vel.x *= s;
            this.vel.z *= s;
          } else {
            this.vel.x = 0;
            this.vel.z = 0;
          }

          if (newSpeed < 0.25) {
            this.idleTimer += safeDt;
            this.state = this.idleTimer >= this.params.idle2Delay ? 'idle2' : 'idle1';
          }
        }
      }
    }

    // --- Gravity & Vertical Integration ---
    const prevY = this.pos.y;
    const wasOnGround = this.onGround;
    this.vel.y -= this.params.gravity * safeDt;

    this.pos.x += this.vel.x * safeDt;
    this.pos.y += this.vel.y * safeDt;
    this.pos.z += this.vel.z * safeDt;

    const col = this.world.resolveCollision(this.pos, this.vel, 0.42, 1.85, prevY);
    this.onGround = col.onGround;
    if (col.groundY > -Infinity) {
      this.lastGroundY = col.groundY;
    }

    // Landing transition!
    if (!wasOnGround && this.onGround) {
      this.jumpComboWindow = this.jumpStage >= 3 ? 0 : 0.36;
      if (this.jumpStage >= 3) this.jumpStage = 0;

      this.squashY = 0.80;
      this.squashVel = 0;
      this.dust.emitRingBurst(this.pos, 6, 1.6, 0.72);

      // Immediately transition smoothly into ground movement or idle
      if (hasInput) {
        this.state = wantsRun ? 'run' : 'walk';
      } else {
        this.state = 'idle1';
      }
    }

    // Respawn softly if fallen off the circular island
    if (this.pos.y < -8.5) {
      this.resetPosition();
      this.dust.emitRingBurst(this.pos, 10, 2.2, 0.9);
    }

    // --- Sync Animation Clips smoothly ---
    this._syncAnimation(horizSpeed);

    // --- Procedural Inertial Lean, Banking & Squash-Stretch (Additive Feel!) ---
    this._updateProceduralMotion(safeDt, horizSpeed, yawRate);

    // Update transforms
    this.root.position.copy(this.pos);
    this.yawPivot.rotation.y = this.facingYaw;

    // Update ground-projected drop shadow
    const shadowY = col.groundY > -Infinity ? col.groundY : -100;
    if (shadowY > -50) {
      this.dropShadow.visible = true;
      const hAbove = Math.max(0, this.pos.y - shadowY);
      const scale = Math.max(0.42, 1.0 - hAbove * 0.11);
      this.dropShadow.position.set(this.pos.x, shadowY + 0.018, this.pos.z);
      this.dropShadow.scale.setScalar(scale);
      this.dropShadow.material.opacity = Math.max(0.18, 1.0 - hAbove * 0.14);
    } else {
      this.dropShadow.visible = false;
    }

    if (this.mixer) {
      this.mixer.update(safeDt);
    }
  }

  _enterBraking() {
    this.state = 'braking';
    this.brakeTimer = 0;
    this.brakeDustTimer = 0;
    const slideDir = new THREE.Vector3(this.vel.x, 0, this.vel.z).normalize();
    this.dust.emitBrakeDust(this.pos, slideDir);
    this._playClip('animation.braking', 0.07, true, 1.0);
  }

  _syncAnimation(horizSpeed) {
    if (!this.mixer) return;
    const baseBlend = this.params.blendTime;

    switch (this.state) {
      case 'idle1':
        this._playClip('animation.idle1', baseBlend + 0.06, false, 1.0);
        break;
      case 'idle2':
        this._playClip('animation.idle2', 0.35, false, 1.0);
        break;
      case 'walk': {
        const rate = THREE.MathUtils.clamp(horizSpeed / Math.max(1.8, this.params.walkSpeed * 0.95), 0.85, 1.35);
        this._playClip('animation.walk_upbeat', baseBlend, false, rate);
        break;
      }
      case 'skip': {
        const rate = THREE.MathUtils.clamp(horizSpeed / Math.max(3.2, this.params.skipSpeed * 0.95), 0.9, 1.3);
        this._playClip('animation.skip', baseBlend + 0.08, false, rate);
        break;
      }
      case 'run': {
        const rate = THREE.MathUtils.clamp(horizSpeed / Math.max(6.0, this.params.runSpeed * 0.92), 0.95, 1.45);
        this._playClip('animation.run', Math.max(0.08, baseBlend * 0.85), false, rate);
        break;
      }
      case 'braking':
      case 'roll':
      case 'jump1':
      case 'jump2':
      case 'jump3':
        // Driven by one-shot trigger calls
        break;
    }
  }

  _updateProceduralMotion(dt, horizSpeed, yawRate) {
    const leanAmt = this.params.leanAmount;

    // Target forward/back pitch & lateral banking roll
    let targetPitch = 0;
    let targetRoll = 0;

    if (this.state === 'braking') {
      targetPitch = -0.20 * leanAmt;
    } else if (this.state === 'run') {
      targetPitch = 0.14 * leanAmt;
      targetRoll = THREE.MathUtils.clamp(-yawRate * 0.055 * leanAmt, -0.34, 0.34);
    } else if (this.state === 'skip') {
      targetPitch = 0.06 * leanAmt;
      targetRoll = THREE.MathUtils.clamp(-yawRate * 0.04 * leanAmt, -0.24, 0.24);
    } else if (this.state === 'walk') {
      targetPitch = 0.03 * leanAmt;
      targetRoll = THREE.MathUtils.clamp(-yawRate * 0.025 * leanAmt, -0.15, 0.15);
    } else if (!this.onGround) {
      targetPitch = THREE.MathUtils.clamp(-this.vel.y * 0.012 * leanAmt, -0.14, 0.14);
      targetRoll = THREE.MathUtils.clamp(-yawRate * 0.035 * leanAmt, -0.2, 0.2);
    }

    const leanLerp = 1 - Math.exp(-12 * dt);
    this.curPitch = THREE.MathUtils.lerp(this.curPitch, targetPitch, leanLerp);
    this.curRoll = THREE.MathUtils.lerp(this.curRoll, targetRoll, leanLerp);

    this.leanPivot.rotation.x = this.curPitch;
    this.leanPivot.rotation.z = this.curRoll;

    // Spring-damper squash & stretch on jump/landing
    const springK = 160;
    const damp = 14;
    const force = (1.0 - this.squashY) * springK;
    this.squashVel += force * dt;
    this.squashVel *= Math.exp(-damp * dt);
    this.squashY += this.squashVel * dt;

    const invXZ = 1 / Math.sqrt(Math.max(0.5, this.squashY));
    this.leanPivot.scale.set(invXZ, this.squashY, invXZ);
  }

  getHudInfo() {
    const meta = STATE_META[this.state] || STATE_META.idle1;
    return {
      label: meta.label,
      color: meta.color,
      clip: this.activeClipName || meta.clip,
      speed: Math.hypot(this.vel.x, this.vel.z),
      jumpStage: this.jumpStage,
      onGround: this.onGround,
    };
  }
}
