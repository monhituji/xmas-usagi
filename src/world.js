import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Generates a warm sunrise vertical gradient background texture (初日の出イメージ).
 */
export function createSunriseSkyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#fbf6d2');
  grad.addColorStop(0.35, '#fae6c3');
  grad.addColorStop(0.68, '#f8cdb0');
  grad.addColorStop(1.0, '#f2a896');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a cozy warm cream & beige checkered canvas texture for the New Year island.
 */
function createCheckerTexture({
  colorA = '#fffbf2',
  colorB = '#f4dec0',
  accentLine = 'rgba(186, 152, 114, 0.14)',
  squares = 2,
  size = 256,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const step = size / squares;
  for (let y = 0; y < squares; y++) {
    for (let x = 0; x < squares; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? colorA : colorB;
      ctx.fillRect(x * step, y * step, step, step);

      ctx.fillStyle = 'rgba(160, 125, 85, 0.03)';
      for (let i = 0; i < 18; i++) {
        const rx = x * step + ((i * 37) % step);
        const ry = y * step + ((i * 53) % step);
        ctx.fillRect(rx, ry, 2, 2);
      }
    }
  }

  ctx.strokeStyle = accentLine;
  ctx.lineWidth = 2;
  for (let i = 0; i <= squares; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export class PlaygroundWorld {
  constructor(scene) {
    this.scene = scene;
    this.islandRadius = 24;
    this.colliders = []; // { type: 'cylinder' | 'box', ... }
    this.clouds = [];
    this.mochiPlatforms = []; // { group, baseScale: Vector3, baseY, minX, maxX, minZ, maxZ, topY, jiggleT, jiggleAmp, phaseOffset }
    this.kadomatuSpot = null; // { pos: Vector3, rotY: number, outerRing, innerRing }

    this._buildSkyDecor();
    this._buildMainIsland();
    this._buildDecorations();
  }

  _buildSkyDecor() {
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xfffaf2,
    });

    const cloudConfigs = [
      { x: -34, y: 13, z: -26, s: 1.5, speed: 0.25 },
      { x: 32, y: 16, z: -22, s: 1.8, speed: 0.18 },
      { x: 0, y: 19, z: -42, s: 2.2, speed: 0.14 },
      { x: -38, y: 9, z: 18, s: 1.3, speed: 0.22 },
      { x: 36, y: 11, z: 24, s: 1.4, speed: 0.20 },
    ];

    const sphereGeo = new THREE.SphereGeometry(1.6, 16, 14);

    for (const cfg of cloudConfigs) {
      const g = new THREE.Group();
      const puffs = [
        [0, 0, 0, 1.15],
        [-1.3, -0.2, 0.2, 0.85],
        [1.35, -0.15, -0.1, 0.9],
        [0.4, 0.55, 0.15, 0.78],
        [-0.55, 0.45, -0.2, 0.72],
      ];
      for (const [px, py, pz, ps] of puffs) {
        const m = new THREE.Mesh(sphereGeo, cloudMat);
        m.position.set(px, py, pz);
        m.scale.set(ps * 1.1, ps * 0.78, ps);
        g.add(m);
      }
      g.position.set(cfg.x, cfg.y, cfg.z);
      g.scale.setScalar(cfg.s);
      g.userData = {
        baseY: cfg.y,
        phase: Math.random() * Math.PI * 2,
        speed: cfg.speed,
      };
      this.scene.add(g);
      this.clouds.push(g);
    }
  }

  _buildMainIsland() {
    const R = this.islandRadius;

    // Warm New Year cream & sand-beige checker floor
    const checkerTex = createCheckerTexture({
      colorA: '#fffbf2',
      colorB: '#f4dec0',
      accentLine: 'rgba(186, 152, 114, 0.14)',
      squares: 2,
      size: 256,
    });
    checkerTex.repeat.set(R / 2, R / 2);

    const topGeo = new THREE.CircleGeometry(R, 72);
    topGeo.rotateX(-Math.PI / 2);
    const topMat = new THREE.MeshBasicMaterial({ map: checkerTex });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = 0;
    this.scene.add(topMesh);

    // Festive kohaku-red outer border ring & warm gold center ring
    const ringGeo = new THREE.RingGeometry(R - 0.85, R - 0.25, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xd94b43 });
    const outerRing = new THREE.Mesh(ringGeo, ringMat);
    outerRing.position.y = 0.008;
    this.scene.add(outerRing);

    const centerRingGeo = new THREE.RingGeometry(2.6, 2.84, 48);
    centerRingGeo.rotateX(-Math.PI / 2);
    const centerRingMat = new THREE.MeshBasicMaterial({ color: 0xe6bc6a });
    const centerRing = new THREE.Mesh(centerRingGeo, centerRingMat);
    centerRing.position.y = 0.006;
    this.scene.add(centerRing);

    // Warm cream & terracotta island base
    const rimGeo = new THREE.CylinderGeometry(R + 0.15, R - 0.6, 1.3, 72);
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xfbf0dc });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.y = -0.66;
    this.scene.add(rimMesh);

    const underGeo = new THREE.CylinderGeometry(R - 0.6, R * 0.62, 4.5, 48);
    const underMat = new THREE.MeshBasicMaterial({ color: 0xd9b391 });
    const underMesh = new THREE.Mesh(underGeo, underMat);
    underMesh.position.y = -3.55;
    this.scene.add(underMesh);
  }

  /**
   * Loads props_obj_newyear.glb (mochi, kadomatu, mochi_stage, yagura),
   * replaces present platforms with mochi_stage (2-tier stacked for taller pedestals!),
   * replaces snowmen with kagami-mochi (mochi),
   * and places the isolated high Yagura + Kadomatsu + standing spot ring!
   */
  async loadNewYearProps() {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('./assets/props_obj_newyear.glb');

    const templates = {};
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
        templates[child.name] = child;
      }
    }

    // Measure raw bounding box of mochi_stage for exact platform sizing
    const rawMochiStageSize = new THREE.Vector3(14.69, 8.25, 15.69);
    if (templates.mochi_stage) {
      const tmp = templates.mochi_stage.clone(true);
      tmp.updateMatrixWorld(true);
      new THREE.Box3().setFromObject(tmp).getSize(rawMochiStageSize);
    }

    const placeSingleMochiTier = ({ x, z, w, d, topY, bottomY = 0, jiggleMult = 1.0 }) => {
      const tpl = templates.mochi_stage;
      if (!tpl) return null;
      const height = Math.max(0.25, topY - bottomY);

      // Inner mesh wrapper normalized so its bottom is at local y = 0, centered at (0, 0)
      const clone = tpl.clone(true);
      const inner = new THREE.Group();
      inner.add(clone);
      inner.scale.set(
        w / Math.max(0.01, rawMochiStageSize.x),
        height / Math.max(0.01, rawMochiStageSize.y),
        d / Math.max(0.01, rawMochiStageSize.z)
      );
      inner.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(inner);
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      inner.position.set(-cx, -box.min.y, -cz);

      // Outer pivot sits at (x, bottomY, z) so scaling Y squashes cleanly from the bottom!
      const pivot = new THREE.Group();
      pivot.add(inner);
      pivot.position.set(x, bottomY, z);
      pivot.updateMatrixWorld(true);

      this.scene.add(pivot);

      const finalBox = new THREE.Box3().setFromObject(pivot);
      this.colliders.push({
        type: 'box',
        minX: finalBox.min.x,
        maxX: finalBox.max.x,
        minZ: finalBox.min.z,
        maxZ: finalBox.max.z,
        minY: finalBox.min.y,
        maxY: finalBox.max.y,
      });

      this.mochiPlatforms.push({
        pivot,
        minX: finalBox.min.x,
        maxX: finalBox.max.x,
        minZ: finalBox.min.z,
        maxZ: finalBox.max.z,
        topY: finalBox.max.y,
        jiggleT: 99,
        jiggleAmp: 0,
        jiggleMult,
      });
      return pivot;
    };

    /**
     * Places a mochi_stage platform.
     * Taller pedestals (stacked: true) are built as a cute 2-tier kagami-mochi stack
     * with a slightly smaller upper mochi tier!
     */
    const placeMochiPlatform = ({ x, z, w, d, topY, bottomY = 0, stacked = false }) => {
      if (!stacked) {
        return placeSingleMochiTier({ x, z, w, d, topY, bottomY, jiggleMult: 1.0 });
      }
      const totalH = topY - bottomY;
      const midY = bottomY + totalH * 0.54;
      placeSingleMochiTier({ x, z, w, d, topY: midY, bottomY, jiggleMult: 0.75 });
      placeSingleMochiTier({
        x,
        z,
        w: w * 0.78,
        d: d * 0.78,
        topY,
        bottomY: midY - 0.04,
        jiggleMult: 1.15,
      });
    };

    const placeProp = (name, { x, y = 0, z, scale = 1, rotY = 0, collider = 'none' }) => {
      const tpl = templates[name];
      if (!tpl) return null;

      const clone = tpl.clone(true);
      // Skip opaque normal-outline pass on alpha-cutout props (kagami-mochi carrot leaves, etc.)
      if (name === 'mochi' || name === 'kadomatu') {
        clone.traverse((o) => {
          if (o.isMesh) o.userData.skipNormalPass = true;
        });
      }
      const wrap = new THREE.Group();
      wrap.add(clone);
      wrap.scale.setScalar(scale);
      wrap.rotation.y = rotY;
      wrap.position.set(0, 0, 0);
      wrap.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(wrap);
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      wrap.position.set(x - cx, y - box.min.y, z - cz);
      wrap.updateMatrixWorld(true);

      this.scene.add(wrap);

      const finalBox = new THREE.Box3().setFromObject(wrap);
      if (collider === 'box') {
        this.colliders.push({
          type: 'box',
          minX: finalBox.min.x,
          maxX: finalBox.max.x,
          minZ: finalBox.min.z,
          maxZ: finalBox.max.z,
          minY: finalBox.min.y,
          maxY: finalBox.max.y,
        });
      } else if (collider === 'cylinder') {
        const rx = (finalBox.max.x - finalBox.min.x) * 0.36;
        const rz = (finalBox.max.z - finalBox.min.z) * 0.36;
        this.colliders.push({
          type: 'cylinder',
          x: (finalBox.min.x + finalBox.max.x) / 2,
          z: (finalBox.min.z + finalBox.max.z) / 2,
          radius: Math.max(rx, rz),
          minY: finalBox.min.y,
          maxY: finalBox.max.y,
        });
      }
      return wrap;
    };

    // === 1. Gentle 3-step Mochi Terrace (East side) ===
    placeMochiPlatform({ x: 9.5, z: -2.0, w: 3.4, d: 5.2, topY: 0.55 });
    placeMochiPlatform({ x: 12.6, z: -2.0, w: 3.4, d: 5.2, topY: 1.15 });
    placeMochiPlatform({ x: 16.0, z: -2.0, w: 4.2, d: 5.6, topY: 1.80, stacked: true });

    // === 2. North Mochi Challenge Pedestals (kept well away from isolated Yagura!) ===
    placeMochiPlatform({ x: 1.8, z: -10.5, w: 4.2, d: 4.2, topY: 1.10 });
    placeMochiPlatform({ x: 7.2, z: -12.6, w: 4.0, d: 4.0, topY: 2.35, stacked: true });

    // === 3. Low Rhythmic Stepping Mochi Pedestals (Southwest) ===
    placeMochiPlatform({ x: -11.5, z: 3.5, w: 3.3, d: 3.3, topY: 0.45 });
    placeMochiPlatform({ x: -9.0, z: 8.0, w: 3.3, d: 3.3, topY: 0.90 });
    placeMochiPlatform({ x: -4.5, z: 10.8, w: 3.8, d: 3.8, topY: 1.35 });

    // === 4. Floating Mid-Air Mochi Pad (South-East) ===
    placeMochiPlatform({ x: 9.2, z: 9.5, w: 4.0, d: 4.0, topY: 1.65, bottomY: 1.15 });

    // === 5. Extra Decorative Jumpable Mochi Clusters (replacing present clusters) ===
    placeMochiPlatform({ x: 5.4, z: -6.0, w: 1.8, d: 1.8, topY: 0.95 });
    placeMochiPlatform({ x: 7.2, z: -5.2, w: 1.5, d: 1.5, topY: 0.65 });
    placeMochiPlatform({ x: -7.5, z: -1.4, w: 1.7, d: 1.7, topY: 0.85 });
    placeMochiPlatform({ x: 1.2, z: 9.2, w: 1.6, d: 1.6, topY: 0.80 });

    // === 6. Cute Kagami-Mochi with Carrot ("mochi", replacing snowmen!) ===
    placeProp('mochi', {
      x: -3.2, y: 0, z: -6.2,
      scale: 0.82, rotY: 0.45,
      collider: 'cylinder',
    });
    placeProp('mochi', {
      x: 8.2, y: 0, z: 4.5,
      scale: 0.78, rotY: -0.75,
      collider: 'cylinder',
    });
    placeProp('mochi', {
      x: 16.0, y: 1.80, z: -0.4,
      scale: 0.72, rotY: -1.2,
      collider: 'cylinder',
    });

    // === 7. Isolated High Festival Yagura + Kadomatsu (requires ALL 6/6 power-ups!) ===
    // 5/6 power-ups 3rd-jump apex = 8.93 (too short!)
    // 6/6 power-ups 3rd-jump apex = 10.16 (clears 9.45 cleanly!)
    this._placeYaguraWithKadomatsu(templates, {
      x: -11.5,
      z: -11.5,
      targetDeckY: 9.45,
      yaguraScale: 0.42,
      rotY: 0.65, // Facing gracefully toward the plaza center!
    });
  }

  _placeYaguraWithKadomatsu(templates, { x, z, targetDeckY, yaguraScale, rotY }) {
    const yTpl = templates.yagura;
    if (!yTpl) return;

    const yClone = yTpl.clone(true);
    const wrap = new THREE.Group();
    wrap.add(yClone);
    wrap.scale.setScalar(yaguraScale);
    wrap.position.set(0, 0, 0);
    wrap.updateMatrixWorld(true);

    // Normalize bottom of stagelegs to y = 0 and center horizontally on (0, 0)
    const legsObj = yClone.getObjectByName('stagelegs') || yClone;
    const legsBox = new THREE.Box3().setFromObject(legsObj);
    const legCx = (legsBox.min.x + legsBox.max.x) / 2;
    const legCz = (legsBox.min.z + legsBox.max.z) / 2;
    yClone.position.x -= legCx / yaguraScale;
    yClone.position.y -= legsBox.min.y / yaguraScale;
    yClone.position.z -= legCz / yaguraScale;
    wrap.updateMatrixWorld(true);

    // Find sudare_deck group and slide it vertically so its top deck surface sits at exact targetDeckY!
    const deckGroup = yClone.getObjectByName('sudare_deck');
    if (deckGroup) {
      // Measure top of ALL sudare_deck* slab meshes (GLTFLoader may suffix duplicates!)
      let deckTopY = null;
      deckGroup.traverse((child) => {
        if (child.isMesh && child.name && child.name.startsWith('sudare_deck')) {
          const b = new THREE.Box3().setFromObject(child);
          if (deckTopY === null || b.max.y > deckTopY) deckTopY = b.max.y;
        }
      });
      if (deckTopY === null) {
        const b = new THREE.Box3().setFromObject(deckGroup);
        deckTopY = b.min.y + (b.max.y - b.min.y) * 0.5;
      }
      const deltaWorldY = targetDeckY - deckTopY;
      deckGroup.position.y += deltaWorldY / yaguraScale;
      wrap.updateMatrixWorld(true);
    }

    // Place yagura in world space
    wrap.position.set(x, 0, z);
    wrap.rotation.y = rotY;
    wrap.updateMatrixWorld(true);
    this.scene.add(wrap);

    // Solid walkable platform collider for the yagura deck (axis-aligned or slightly inset box)
    const deckWorldBox = new THREE.Box3().setFromObject(legsObj);
    const halfW = (deckWorldBox.max.x - deckWorldBox.min.x) * 0.48;
    const halfD = (deckWorldBox.max.z - deckWorldBox.min.z) * 0.48;
    const rDeck = Math.max(halfW, halfD) * 0.96;
    this.colliders.push({
      type: 'cylinder',
      x,
      z,
      radius: rDeck,
      minY: 0,
      maxY: targetDeckY,
    });

    // Place Kadomatsu pair on top of the Yagura deck!
    if (templates.kadomatu) {
      const kClone = templates.kadomatu.clone(true);
      kClone.traverse((o) => {
        if (o.isMesh) o.userData.skipNormalPass = true;
      });
      const kWrap = new THREE.Group();
      kWrap.add(kClone);
      const kScale = 0.40;
      kWrap.scale.setScalar(kScale);
      kWrap.rotation.y = rotY;
      kWrap.position.set(0, 0, 0);
      kWrap.updateMatrixWorld(true);

      const kBox = new THREE.Box3().setFromObject(kWrap);
      const kCx = (kBox.min.x + kBox.max.x) / 2;
      const kCz = (kBox.min.z + kBox.max.z) / 2;

      // Slightly toward the back of the yagura deck so there's nice standing room in front/center
      const backX = -Math.sin(rotY) * 0.35;
      const backZ = -Math.cos(rotY) * 0.35;
      kWrap.position.set(x + backX - kCx, targetDeckY - kBox.min.y, z + backZ - kCz);
      kWrap.updateMatrixWorld(true);
      this.scene.add(kWrap);
    }

    // Pulsing standing-spot suggestion ring right between the Kadomatsu pair!
    const spotPos = new THREE.Vector3(x, targetDeckY, z);
    const outerGeo = new THREE.RingGeometry(0.68, 0.88, 28);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xffd15c,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(outerGeo, outerMat);
    outerRing.position.set(spotPos.x, targetDeckY + 0.04, spotPos.z);
    this.scene.add(outerRing);

    const innerGeo = new THREE.RingGeometry(0.32, 0.46, 24);
    innerGeo.rotateX(-Math.PI / 2);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xff5e57,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const innerRing = new THREE.Mesh(innerGeo, innerMat);
    innerRing.position.set(spotPos.x, targetDeckY + 0.045, spotPos.z);
    this.scene.add(innerRing);

    this.kadomatuSpot = {
      pos: spotPos,
      rotY,
      deckY: targetDeckY,
      outerRing,
      innerRing,
    };
  }

  _buildDecorations() {
    // Festive New Year bollards around the circular edge (red, white, gold, pine)
    const bollardGeo = new THREE.CapsuleGeometry(0.24, 0.45, 6, 12);
    const palette = [0xd94b43, 0xfff8ef, 0xe8b954, 0x4d8c57];
    const count = 16;
    const R = this.islandRadius - 0.55;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
      });
      const m = new THREE.Mesh(bollardGeo, mat);
      m.position.set(Math.cos(ang) * R, 0.42, Math.sin(ang) * R);
      this.scene.add(m);
    }

    // Festive vermilion Torii-red arch on the South-East path (for flying disc power-up!)
    const archGroup = new THREE.Group();
    const archMat = new THREE.MeshBasicMaterial({ color: 0xd94f43 });
    const archTorus = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.24, 12, 32, Math.PI),
      archMat
    );
    archTorus.position.y = 1.6;
    archGroup.add(archTorus);

    const pillarGeo = new THREE.CylinderGeometry(0.24, 0.28, 1.6, 12);
    const leftP = new THREE.Mesh(pillarGeo, archMat);
    leftP.position.set(-2.3, 0.8, 0);
    const rightP = new THREE.Mesh(pillarGeo, archMat);
    rightP.position.set(2.3, 0.8, 0);
    archGroup.add(leftP, rightP);

    archGroup.position.set(4.5, 0, 12.5);
    archGroup.rotation.y = -0.35;
    this.scene.add(archGroup);

    const archCenter = new THREE.Vector3(4.5, 0, 12.5);
    const archRotY = -0.35;
    const rightVec = new THREE.Vector3(Math.cos(archRotY), 0, -Math.sin(archRotY));
    const normalVec = new THREE.Vector3(Math.sin(archRotY), 0, Math.cos(archRotY));
    const leftPillarPos = archCenter.clone().addScaledVector(rightVec, -2.3);
    const rightPillarPos = archCenter.clone().addScaledVector(rightVec, 2.3);

    this.archInfo = {
      center: archCenter,
      rotY: archRotY,
      right: rightVec,
      normal: normalVec,
      halfWidth: 2.15,
      minY: 0.15,
      maxY: 3.75,
      pillars: [
        { x: leftPillarPos.x, z: leftPillarPos.z, radius: 0.34, minY: 0, maxY: 2.1 },
        { x: rightPillarPos.x, z: rightPillarPos.z, radius: 0.34, minY: 0, maxY: 2.1 },
      ],
    };
  }

  resolveCollision(pos, vel, charRadius = 0.42, charHeight = 1.85, prevY = 0) {
    let groundY = -Infinity;

    const distFromCenter = Math.hypot(pos.x, pos.z);
    if (distFromCenter <= this.islandRadius + charRadius * 0.45) {
      if (prevY >= -0.35) {
        groundY = Math.max(groundY, 0);
      }
    }

    for (const c of this.colliders) {
      if (c.type === 'cylinder') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const dist = Math.hypot(dx, dz);
        const sumR = c.radius + charRadius;

        if (dist < sumR) {
          const landingMargin = 0.34;
          if (prevY >= c.maxY - landingMargin && vel.y <= 0.1) {
            if (dist <= c.radius + charRadius * 0.55) {
              groundY = Math.max(groundY, c.maxY);
            }
          } else if (pos.y < c.maxY - 0.12 && pos.y + charHeight > c.minY + 0.05) {
            if (dist > 0.0001) {
              const nx = dx / dist;
              const nz = dz / dist;
              pos.x = c.x + nx * sumR;
              pos.z = c.z + nz * sumR;
              const vn = vel.x * nx + vel.z * nz;
              if (vn < 0) {
                vel.x -= vn * nx;
                vel.z -= vn * nz;
              }
            }
          }
        }
      } else if (c.type === 'box') {
        const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
        const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < charRadius * charRadius) {
          const landingMargin = 0.34;
          if (prevY >= c.maxY - landingMargin && vel.y <= 0.1) {
            groundY = Math.max(groundY, c.maxY);
          } else if (pos.y < c.maxY - 0.12 && pos.y + charHeight > c.minY + 0.05) {
            const dist = Math.sqrt(distSq);
            if (dist > 0.0001) {
              const nx = dx / dist;
              const nz = dz / dist;
              pos.x = closestX + nx * charRadius;
              pos.z = closestZ + nz * charRadius;
              const vn = vel.x * nx + vel.z * nz;
              if (vn < 0) {
                vel.x -= vn * nx;
                vel.z -= vn * nz;
              }
            } else {
              const penLeft = Math.abs(pos.x - c.minX);
              const penRight = Math.abs(c.maxX - pos.x);
              const penFront = Math.abs(pos.z - c.minZ);
              const penBack = Math.abs(c.maxZ - pos.z);
              const m = Math.min(penLeft, penRight, penFront, penBack);
              if (m === penLeft) pos.x = c.minX - charRadius;
              else if (m === penRight) pos.x = c.maxX + charRadius;
              else if (m === penFront) pos.z = c.minZ - charRadius;
              else pos.z = c.maxZ + charRadius;
            }
          }
        }
      }
    }

    let onGround = false;
    if (pos.y <= groundY && vel.y <= 0) {
      pos.y = groundY;
      vel.y = 0;
      onGround = true;
    }

    return { groundY, onGround };
  }

  /**
   * Triggers a soft, volume-preserving "プルッ" wobble on any mochi platform under (x, y, z).
   */
  triggerMochiJiggleAt(x, y, z, strength = 1.0) {
    const pad = 0.55;
    for (const mp of this.mochiPlatforms) {
      if (
        x >= mp.minX - pad &&
        x <= mp.maxX + pad &&
        z >= mp.minZ - pad &&
        z <= mp.maxZ + pad &&
        Math.abs(y - mp.topY) < 0.85
      ) {
        mp.jiggleT = 0;
        mp.jiggleAmp = Math.min(0.14, 0.085 * strength * mp.jiggleMult);
      } else if (
        x >= mp.minX - pad &&
        x <= mp.maxX + pad &&
        z >= mp.minZ - pad &&
        z <= mp.maxZ + pad &&
        y > mp.topY &&
        y - mp.topY < 1.5
      ) {
        // Lower tier of a 2-tier stacked mochi jiggles softly too!
        mp.jiggleT = 0.04;
        mp.jiggleAmp = Math.min(0.09, 0.055 * strength * mp.jiggleMult);
      }
    }
  }

  update(dt, elapsed) {
    for (const c of this.clouds) {
      c.position.y = c.userData.baseY + Math.sin(elapsed * c.userData.speed + c.userData.phase) * 0.45;
    }
    if (this.kadomatuSpot) {
      const s = 1 + Math.sin(elapsed * 3.4) * 0.09;
      this.kadomatuSpot.outerRing.scale.setScalar(s);
      this.kadomatuSpot.innerRing.scale.setScalar(1 + Math.cos(elapsed * 3.4) * 0.12);
    }
    for (const mp of this.mochiPlatforms) {
      if (mp.jiggleAmp <= 0.0005) continue;
      mp.jiggleT += dt;
      const decay = Math.exp(-6.2 * mp.jiggleT);
      if (decay < 0.01) {
        mp.jiggleAmp = 0;
        mp.pivot.scale.set(1, 1, 1);
        continue;
      }
      const wave = Math.sin(mp.jiggleT * 21.0);
      const sY = 1.0 - mp.jiggleAmp * decay * wave;
      const sXZ = 1.0 / Math.sqrt(Math.max(0.75, sY));
      mp.pivot.scale.set(sXZ, sY, sXZ);
    }
  }
}
