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
  sidestep: { label: 'SIDE STEP!!', color: '#f59e0b', clip: 'animation.side-step' },
  disc_pickup: { label: 'PICK UP', color: '#ec4899', clip: 'animation.pickup' },
  disc_aim: { label: 'AIM (A/D • Space • X)', color: '#ec4899', clip: 'animation.throw' },
  disc_throw: { label: 'THROW !!', color: '#10b981', clip: 'animation.throw' },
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
    this.jumpMultiplier = 1.0;

    // Roll state
    this.rollTimer = 0;
    this.rollDuration = 1.18; // blend out cleanly near recovery
    this.rollDir = new THREE.Vector3(0, 0, 1);

    // Side-step Easter egg state (rapid A/D alternation while running: adadad = 6 taps / 3 round-trips)
    this.runRecentTimer = 0;
    this.lastCameraYaw = 0;
    this.lastSideStepDir = 0; // -1 left, +1 right
    this.lastSideStepTapTime = 0;
    this.sideStepAltCount = 0;
    this.sideStepTimer = 0;
    this.sideStepTotalDuration = 3.0; // 3 full 1.0s cycles
    this.sideStepLockDuration = 1.0;  // 1st cycle cannot be cancelled!
    this.sideStepDustIndex = 0;

    // Flying disc state
    this.discActionTimer = 0;
    this.discActionDuration = 1.0;
    this.discPickupSpeed = 1.45;
    this.discThrowSpeed = 1.15;
    this.leftHandBone = null;
    this.rightHandBone = null;
    this._handTmpL = new THREE.Vector3();
    this._handTmpR = new THREE.Vector3();

    // Virtual touch Shift toggle & key-change listener
    this.touchShiftToggle = false;
    this.onKeyStateChange = null;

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
    grad.addColorStop(0, 'rgba(92, 68, 52, 0.30)');
    grad.addColorStop(0.65, 'rgba(92, 68, 52, 0.13)');
    grad.addColorStop(1, 'rgba(92, 68, 52, 0.0)');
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
    mesh.userData.skipNormalPass = true;
    return mesh;
  }

  _bindInput() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') e.preventDefault();
      if (!e.repeat) {
        this.pressVirtualKey(e.code);
      } else {
        this.keys.add(e.code);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.releaseVirtualKey(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.spaceHeld = false;
      this.runLatched = false;
      if (this.onKeyStateChange) this.onKeyStateChange();
    });
  }

  pressVirtualKey(code) {
    const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    const wasDown = this.keys.has(code);
    this.keys.add(code);

    if (code === 'Space') {
      if (!wasDown) {
        if (this.state === 'disc_aim') {
          this._startDiscThrow();
        } else if (this.state !== 'disc_pickup' && this.state !== 'disc_throw') {
          this.jumpBufferTimer = 0.14;
        }
      }
      this.spaceHeld = true;
    }

    if (code === 'KeyX' && !wasDown) {
      if (this.state === 'disc_aim') {
        this._cancelDiscAim();
      } else if (this.state !== 'disc_pickup' && this.state !== 'disc_throw') {
        this._tryStartRoll();
      }
    }

    // Detect rapid left/right alternation (adadad / dadada = 3 round-trips = 6 alternating presses) during run!
    if (!wasDown && (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyD' || code === 'ArrowRight')) {
      const dir = (code === 'KeyA' || code === 'ArrowLeft') ? -1 : 1;
      if (this.onGround && this.runRecentTimer > 0 && this.state !== 'sidestep' && !this._isDiscState()) {
        const now = performance.now() / 1000;
        if (this.lastSideStepDir !== 0 && dir !== this.lastSideStepDir && now - this.lastSideStepTapTime <= 0.55) {
          this.sideStepAltCount += 1;
          // Keep the run window alive while actively wiggling A/D so braking doesn't drop the combo
          this.runRecentTimer = Math.max(this.runRecentTimer, 0.75);
        } else {
          this.sideStepAltCount = 1;
        }
        this.lastSideStepDir = dir;
        this.lastSideStepTapTime = now;

        if (this.sideStepAltCount >= 6) {
          this.sideStepAltCount = 0;
          this.lastSideStepDir = 0;
          this._startSideStep();
        }
      } else {
        this.sideStepAltCount = 0;
        this.lastSideStepDir = 0;
      }
    }

    // Double-tap same direction -> Run!
    if (moveKeys.includes(code) && !wasDown) {
      const now = performance.now() / 1000;
      const prev = this.lastTapTime[code] || 0;
      if (now - prev <= this.doubleTapWindow) {
        this.runLatched = true;
      }
      this.lastTapTime[code] = now;
    }

    if (this.onKeyStateChange) this.onKeyStateChange();
  }

  releaseVirtualKey(code) {
    if (code === 'Space') {
      this.spaceHeld = false;
    }
    this.keys.delete(code);
    if (this.onKeyStateChange) this.onKeyStateChange();
  }

  toggleTouchShift() {
    this.touchShiftToggle = !this.touchShiftToggle;
    if (this.onKeyStateChange) this.onKeyStateChange();
    return this.touchShiftToggle;
  }

  setJumpMultiplier(mult) {
    this.jumpMultiplier = mult;
  }

  _isDiscState() {
    return this.state === 'disc_pickup' || this.state === 'disc_aim' || this.state === 'disc_throw';
  }

  canStartDiscPickup() {
    return (
      this.onGround &&
      (this.state === 'idle1' ||
        this.state === 'idle2' ||
        this.state === 'walk' ||
        this.state === 'skip' ||
        this.state === 'run')
    );
  }

  startDiscPickup(discPos, archCenter) {
    this.state = 'disc_pickup';
    this.vel.set(0, 0, 0);
    this.runLatched = false;
    this.sameDirTimer = 0;
    this.brakeTimer = 0;
    this.rollTimer = 0;
    this.idleTimer = 0;
    this.discActionTimer = 0;

    // Face the disc (or arch if almost on top of it)
    const dx = discPos.x - this.pos.x;
    const dz = discPos.z - this.pos.z;
    if (dx * dx + dz * dz > 0.04) {
      this.facingYaw = Math.atan2(dx, dz);
    } else if (archCenter) {
      this.facingYaw = Math.atan2(archCenter.x - this.pos.x, archCenter.z - this.pos.z);
    }

    const action = this.actions['animation.pickup'];
    const clipDur = action ? action.getClip().duration : 1.667;
    this.discActionDuration = clipDur / this.discPickupSpeed;
    this._playClip('animation.pickup', 0.1, true, this.discPickupSpeed);
  }

  _enterDiscAim() {
    this.state = 'disc_aim';
    this.vel.set(0, 0, 0);
    this.discActionTimer = 0;
    // Hold the exact start pose of animation.throw (= end pose of animation.pickup)
    const throwAction = this.actions['animation.throw'];
    if (throwAction) {
      this._playClip('animation.throw', 0.08, true, 0);
      throwAction.time = 0;
    }
  }

  _startDiscThrow() {
    this.state = 'disc_throw';
    this.vel.set(0, 0, 0);
    this.discActionTimer = 0;
    const action = this.actions['animation.throw'];
    const clipDur = action ? action.getClip().duration : 1.0;
    this.discActionDuration = clipDur / this.discThrowSpeed;
    this._playClip('animation.throw', 0.04, true, this.discThrowSpeed);
  }

  _cancelDiscAim() {
    this.state = 'idle1';
    this.idleTimer = 0;
    this._playClip('animation.idle1', 0.14, true, 1.0);
  }

  getDiscActionProgress() {
    if (this.discActionDuration <= 0.001) return 0;
    return THREE.MathUtils.clamp(this.discActionTimer / this.discActionDuration, 0, 1);
  }

  getDiscHoldWorldPosition(bothHands = true, out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    const fwdX = Math.sin(this.facingYaw);
    const fwdZ = Math.cos(this.facingYaw);

    if (bothHands && this.leftHandBone && this.rightHandBone) {
      this.leftHandBone.getWorldPosition(this._handTmpL);
      this.rightHandBone.getWorldPosition(this._handTmpR);
      out.copy(this._handTmpL).add(this._handTmpR).multiplyScalar(0.5);
      out.x += fwdX * 0.18;
      out.z += fwdZ * 0.18;
      out.y -= 0.04;
      return out;
    }
    if (this.rightHandBone) {
      this.rightHandBone.getWorldPosition(out);
      out.x += fwdX * 0.15;
      out.z += fwdZ * 0.15;
      return out;
    }
    return out.set(this.pos.x + fwdX * 0.5, this.pos.y + 1.0, this.pos.z + fwdZ * 0.5);
  }

  _startSideStep() {
    this.state = 'sidestep';
    this.sideStepTimer = 0;
    this.sideStepDustIndex = 0;
    this.brakeTimer = 0;
    this.rollTimer = 0;
    this.idleTimer = 0;
    this.sameDirTimer = 0;
    this.runLatched = false;
    // Turn 90 degrees from left/right running so character faces straight toward the camera (front-on!)
    this.facingYaw = this.lastCameraYaw;
    this.vel.x *= 0.2;
    this.vel.z *= 0.2;
    this.dust.emitRingBurst(this.pos, 7, 1.9, 0.75);
    this._playClip('animation.side-step', 0.08, true, 1.0);
  }

  async load() {
    const loader = new GLTFLoader();
    const [mainGltf, idleGltf] = await Promise.all([
      loader.loadAsync('./assets/character.glb'),
      loader.loadAsync('./assets/character_idle2.glb'),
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
    this.leftHandBone = model.getObjectByName('Left_Hand');
    this.rightHandBone = model.getObjectByName('Right_Hand');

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
      'animation.pickup',
      'animation.throw',
    ]);

    const ikBakedIdleClips = new Set([
      'animation.idle1',
      'animation.idle2',
      'animation.side-step',
      'animation.pickup',
      'animation.throw',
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
    if (this.state === 'roll' || this._isDiscState()) return;
    if (this.state === 'sidestep' && this.sideStepTimer < this.sideStepLockDuration) return;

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
    this.vel.y = this.params.jumpForce * mult * this.jumpMultiplier;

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
    this.lastCameraYaw = cameraYaw;
    const inputDir = this._getDesiredInputVector(cameraYaw);
    const hasInput = inputDir.lengthSq() > 0.001;
    const shiftHeld =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touchShiftToggle;

    // Track recent running window for side-step Easter egg
    if (this.state === 'run') {
      this.runRecentTimer = 0.55;
    } else if (this.runRecentTimer > 0) {
      this.runRecentTimer = Math.max(0, this.runRecentTimer - safeDt);
    }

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

    const sideStepLocked = this.state === 'sidestep' && this.sideStepTimer < this.sideStepLockDuration;

    // Jump execution (with jump buffer + coyote time)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && !sideStepLocked && !this._isDiscState()) {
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
    if (this.state === 'disc_pickup') {
      this.vel.x = 0;
      this.vel.z = 0;
      this.discActionTimer += safeDt;
      if (this.discActionTimer >= this.discActionDuration) {
        this._enterDiscAim();
      }
    } else if (this.state === 'disc_aim') {
      this.vel.x = 0;
      this.vel.z = 0;
      this.discActionTimer += safeDt;
      // Rotate facing direction with A / D (or Left / Right)
      const turnRate = 2.0;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) {
        this.facingYaw += turnRate * safeDt;
      }
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) {
        this.facingYaw -= turnRate * safeDt;
      }
    } else if (this.state === 'disc_throw') {
      this.vel.x = 0;
      this.vel.z = 0;
      this.discActionTimer += safeDt;
      if (this.discActionTimer >= this.discActionDuration) {
        this.state = 'idle1';
        this.idleTimer = 0;
        this._playClip('animation.idle1', 0.14, true, 1.0);
      }
    } else if (this.state === 'sidestep') {
      this.sideStepTimer += safeDt;
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, 0, Math.min(1, safeDt * 12));
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, 0, Math.min(1, safeDt * 12));

      // Emit little footstep puffs on each side-step land (0.25, 0.75, 1.25, ...)
      const hopStep = Math.floor((this.sideStepTimer + 0.25) / 0.5);
      if (hopStep > this.sideStepDustIndex) {
        this.sideStepDustIndex = hopStep;
        this.dust.emitStepPuff(this.pos, 0.62);
      }

      // 1st cycle (0..1.0s) is UNCANCELLABLE; after 1.0s movement can cancel, or finishes at 3.0s
      if (this.sideStepTimer >= this.sideStepTotalDuration) {
        this.state = hasInput ? (wantsRun ? 'run' : 'walk') : 'idle1';
      } else if (this.sideStepTimer >= this.sideStepLockDuration && hasInput) {
        this.state = wantsRun ? 'run' : 'walk';
      }
    } else if (this.state === 'roll') {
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
      case 'sidestep':
      case 'disc_pickup':
      case 'disc_aim':
      case 'disc_throw':
        // Driven by one-shot / explicit trigger calls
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
