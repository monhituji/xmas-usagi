import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Manages the New Year's reward mochi-pounding cutscene (animation_newyear.glb)
 * triggered when standing between the Kadomatsu on top of the high Yagura!
 *
 * Uses the exact Blockbench viewport camera angle recorded from Humanoid_MCP_animation_newyear:
 *   fov: 45
 *   position (BB): [27.395, 13.771, 43.395]
 *   target   (BB): [-0.417,  9.478,  3.823]
 */
const BB_CAMERA_POS = new THREE.Vector3(27.395, 13.771, 43.395);
const BB_CAMERA_TARGET = new THREE.Vector3(-0.417, 9.478, 3.823);

export class NewYearCutscene {
  constructor(scene, world, confetti) {
    this.scene = scene;
    this.world = world;
    this.confetti = confetti;

    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.mixer = null;
    this.action = null;
    this.loaded = false;
    this.active = false;
    this.retriggerCooldown = 0;
    this.bbToWorldScale = 1 / 8; // Computed precisely on load from model height

    this.camPosWorld = new THREE.Vector3();
    this.camTargetWorld = new THREE.Vector3();
    this.bannerEl = document.getElementById('newyear-banner');
  }

  async load() {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('./assets/animation_newyear.glb');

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

    // Normalize character scale to match playable character height (~2.02 world units)
    // In animation_newyear.glb, feet (Left_leg_J) and usu bottom are already at y ≈ 0.003..0.020!
    const model = gltf.scene;
    model.updateMatrixWorld(true);
    const charNode = model.getObjectByName('all') || model;
    const rawBox = new THREE.Box3().setFromObject(charNode);
    const rawHeight = Math.max(0.1, rawBox.max.y - rawBox.min.y);
    const targetHeight = 2.02;
    const modelScale = targetHeight / rawHeight;

    // 1 BB unit in world space = modelScale * 0.5 (glTF export is 0.5x BB units)
    this.bbToWorldScale = modelScale * 0.5;

    model.scale.setScalar(modelScale);
    model.position.set(0, 0.02, 0);
    model.updateMatrixWorld(true);

    this.root.add(model);

    if (gltf.animations && gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      const clip =
        gltf.animations.find((a) => a.name.includes('mochituki')) ||
        gltf.animations[0];
      this.action = this.mixer.clipAction(clip);
      this.action.setLoop(THREE.LoopRepeat, Infinity);
    }

    this.loaded = true;
    this._syncTransformToYagura();
  }

  _syncTransformToYagura() {
    const spot = this.world.kadomatuSpot;
    if (!spot) return;

    this.root.position.copy(spot.pos);
    this.root.rotation.y = spot.rotY;
    this.root.updateMatrixWorld(true);

    // Transform recorded Blockbench viewport camera into world space around the yagura!
    const localCam = BB_CAMERA_POS.clone().multiplyScalar(this.bbToWorldScale);
    const localTgt = BB_CAMERA_TARGET.clone().multiplyScalar(this.bbToWorldScale);

    const rotMat = new THREE.Matrix4().makeRotationY(spot.rotY);
    localCam.applyMatrix4(rotMat).add(spot.pos);
    localTgt.applyMatrix4(rotMat).add(spot.pos);

    this.camPosWorld.copy(localCam);
    this.camTargetWorld.copy(localTgt);
  }

  start(character) {
    if (!this.loaded || this.active) return;
    this._syncTransformToYagura();

    this.active = true;
    this.root.visible = true;
    if (character.root) character.root.visible = false;
    if (this.world.kadomatuSpot) {
      this.world.kadomatuSpot.outerRing.visible = false;
      this.world.kadomatuSpot.innerRing.visible = false;
    }

    if (this.action) {
      this.action.reset();
      this.action.play();
    }

    if (this.confetti && this.world.kadomatuSpot) {
      this.confetti.start(this.world.kadomatuSpot.pos);
    }
    if (this.bannerEl) {
      this.bannerEl.classList.add('visible');
    }
  }

  stop(character) {
    if (!this.active) return;
    this.active = false;
    this.retriggerCooldown = 2.5;
    this.root.visible = false;

    if (this.action) {
      this.action.stop();
    }
    if (this.confetti) {
      this.confetti.stop();
    }
    if (this.bannerEl) {
      this.bannerEl.classList.remove('visible');
    }
    if (this.world.kadomatuSpot) {
      this.world.kadomatuSpot.outerRing.visible = true;
      this.world.kadomatuSpot.innerRing.visible = true;
      // Place player slightly forward on the deck so they can walk around cleanly
      const spot = this.world.kadomatuSpot;
      character.pos.set(
        spot.pos.x + Math.sin(spot.rotY) * 1.35,
        spot.deckY,
        spot.pos.z + Math.cos(spot.rotY) * 1.35
      );
      character.vel.set(0, 0, 0);
      character.onGround = true;
      character.facingYaw = spot.rotY;
    }
    if (character.root) character.root.visible = true;
  }

  update(dt, character) {
    if (this.retriggerCooldown > 0) {
      this.retriggerCooldown = Math.max(0, this.retriggerCooldown - dt);
    }

    if (this.active) {
      if (this.mixer) this.mixer.update(dt);
      return;
    }

    // Check trigger: standing inside the pulsing ring between the Kadomatsu on the Yagura!
    if (!this.loaded || this.retriggerCooldown > 0) return;
    const spot = this.world.kadomatuSpot;
    if (!spot || !character.onGround) return;

    const dx = character.pos.x - spot.pos.x;
    const dz = character.pos.z - spot.pos.z;
    const dy = Math.abs(character.pos.y - spot.deckY);
    if (dx * dx + dz * dz < 1.05 * 1.05 && dy < 0.75) {
      this.start(character);
    }
  }
}
