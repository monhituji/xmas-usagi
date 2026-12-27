import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Generates a "ゆるおしゃれ" (cozy stylish) pastel checkered canvas texture.
 */
function createCheckerTexture({
  colorA = '#fbf6ec',
  colorB = '#dce7de',
  accentLine = 'rgba(130, 148, 138, 0.14)',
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

      // Subtle warm paper-like dot grain
      ctx.fillStyle = 'rgba(120, 110, 95, 0.03)';
      for (let i = 0; i < 18; i++) {
        const rx = x * step + ((i * 37) % step);
        const ry = y * step + ((i * 53) % step);
        ctx.fillRect(rx, ry, 2, 2);
      }
    }
  }

  // Soft grid hairlines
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

    this._buildSkyDecor();
    this._buildMainIsland();
    this._buildDecorations();
  }

  _buildSkyDecor() {
    // Cozy pastel clouds floating gently around the circular island (shadeless)
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });

    const cloudConfigs = [
      { x: -34, y: 12, z: -26, s: 1.5, speed: 0.25 },
      { x: 32, y: 15, z: -22, s: 1.8, speed: 0.18 },
      { x: 0, y: 18, z: -42, s: 2.2, speed: 0.14 },
      { x: -38, y: 8, z: 18, s: 1.3, speed: 0.22 },
      { x: 36, y: 10, z: 24, s: 1.4, speed: 0.20 },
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

    // Top checkered surface (circle) - cozy winter snow & ice-blue palette
    const checkerTex = createCheckerTexture({
      colorA: '#f7fbff',
      colorB: '#dbeaf6',
      accentLine: 'rgba(130, 158, 182, 0.16)',
      squares: 2,
      size: 256,
    });
    // Repeat so each tile is ~2.0 world units
    checkerTex.repeat.set(R / 2, R / 2);

    const topGeo = new THREE.CircleGeometry(R, 72);
    topGeo.rotateX(-Math.PI / 2);
    const topMat = new THREE.MeshBasicMaterial({
      map: checkerTex,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = 0;
    this.scene.add(topMesh);

    // Subtle decorative outer ring & center circle on top of the floor (winter holly/gold & frost)
    const ringGeo = new THREE.RingGeometry(R - 0.85, R - 0.25, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd97575,
    });
    const outerRing = new THREE.Mesh(ringGeo, ringMat);
    outerRing.position.y = 0.008;
    this.scene.add(outerRing);

    const centerRingGeo = new THREE.RingGeometry(2.6, 2.82, 48);
    centerRingGeo.rotateX(-Math.PI / 2);
    const centerRingMat = new THREE.MeshBasicMaterial({
      color: 0xb9d3e8,
    });
    const centerRing = new THREE.Mesh(centerRingGeo, centerRingMat);
    centerRing.position.y = 0.006;
    this.scene.add(centerRing);

    // Cozy thick snow-frosted island base
    const rimGeo = new THREE.CylinderGeometry(R + 0.15, R - 0.6, 1.3, 72);
    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xeaf3fa,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.y = -0.66;
    this.scene.add(rimMesh);

    const underGeo = new THREE.CylinderGeometry(R - 0.6, R * 0.62, 4.5, 48);
    const underMat = new THREE.MeshBasicMaterial({
      color: 0xb8cde0,
    });
    const underMesh = new THREE.Mesh(underGeo, underMat);
    underMesh.position.y = -3.55;
    this.scene.add(underMesh);
  }

  _addCylinderPlatform({ x, z, radius, topY, bottomY = 0, colorA, colorB, sideColor }) {
    const height = Math.max(0.25, topY - bottomY);
    const checker = createCheckerTexture({
      colorA: colorA || '#fff9ef',
      colorB: colorB || '#f3d9c6',
      squares: 2,
      size: 128,
    });
    const rep = Math.max(1, radius * 0.65);
    checker.repeat.set(rep, rep);

    const group = new THREE.Group();

    const cylGeo = new THREE.CylinderGeometry(radius, radius * 1.02, height, 36);
    const sideMat = new THREE.MeshBasicMaterial({
      color: sideColor || 0xe7c7b0,
    });
    const topMat = new THREE.MeshBasicMaterial({
      map: checker,
    });
    const cyl = new THREE.Mesh(cylGeo, [sideMat, topMat, sideMat]);
    cyl.position.set(x, bottomY + height / 2, z);
    group.add(cyl);

    // Soft bevel ring on top edge
    const lipGeo = new THREE.TorusGeometry(radius - 0.04, 0.06, 8, 36);
    lipGeo.rotateX(Math.PI / 2);
    const lipMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });
    const lip = new THREE.Mesh(lipGeo, lipMat);
    lip.position.set(x, topY - 0.02, z);
    group.add(lip);

    this.scene.add(group);

    this.colliders.push({
      type: 'cylinder',
      x,
      z,
      radius,
      minY: bottomY,
      maxY: topY,
    });
  }

  _addBoxPlatform({ x, z, w, d, topY, bottomY = 0, colorA, colorB, sideColor }) {
    const height = Math.max(0.25, topY - bottomY);
    const checker = createCheckerTexture({
      colorA: colorA || '#fffaf0',
      colorB: colorB || '#d6e5ea',
      squares: 2,
      size: 128,
    });
    checker.repeat.set(w * 0.4, d * 0.4);

    const sideMat = new THREE.MeshBasicMaterial({
      color: sideColor || 0xc6d8df,
    });
    const topMat = new THREE.MeshBasicMaterial({
      map: checker,
    });

    const boxGeo = new THREE.BoxGeometry(w, height, d);
    const box = new THREE.Mesh(boxGeo, [
      sideMat,
      sideMat,
      topMat,
      sideMat,
      sideMat,
      sideMat,
    ]);
    box.position.set(x, bottomY + height / 2, z);
    this.scene.add(box);

    this.colliders.push({
      type: 'box',
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      minY: bottomY,
      maxY: topY,
    });
  }

  /**
   * Loads XmasOBJ.glb (XmasTree, snowman, presentbox_S, presentbox_L),
   * replaces all stage platforms/pedestals with scaled presentbox_L blocks,
   * and places the 2x Christmas Tree, snowmen, and extra present boxes with solid collision!
   */
  async loadChristmasProps() {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('./assets/XmasOBJ.glb');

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

    // Measure raw bounding box of presentbox_L for exact platform sizing
    const rawPresentLSize = new THREE.Vector3(1.54, 0.91, 1.54);
    if (templates.presentbox_L) {
      const tmp = templates.presentbox_L.clone(true);
      tmp.updateMatrixWorld(true);
      new THREE.Box3().setFromObject(tmp).getSize(rawPresentLSize);
    }

    const placePresentPlatform = ({ x, z, w, d, topY, bottomY = 0 }) => {
      const tpl = templates.presentbox_L;
      if (!tpl) return null;
      const height = Math.max(0.25, topY - bottomY);

      const clone = tpl.clone(true);
      const wrap = new THREE.Group();
      wrap.add(clone);
      wrap.scale.set(
        w / Math.max(0.01, rawPresentLSize.x),
        height / Math.max(0.01, rawPresentLSize.y),
        d / Math.max(0.01, rawPresentLSize.z)
      );
      wrap.position.set(0, 0, 0);
      wrap.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(wrap);
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      wrap.position.set(x - cx, bottomY - box.min.y, z - cz);
      wrap.updateMatrixWorld(true);

      this.scene.add(wrap);

      const finalBox = new THREE.Box3().setFromObject(wrap);
      this.colliders.push({
        type: 'box',
        minX: finalBox.min.x,
        maxX: finalBox.max.x,
        minZ: finalBox.min.z,
        maxZ: finalBox.max.z,
        minY: finalBox.min.y,
        maxY: finalBox.max.y,
      });
      return wrap;
    };

    const placeProp = (name, { x, y = 0, z, scale = 1, rotY = 0, collider = 'none' }) => {
      const tpl = templates[name];
      if (!tpl) return null;

      // Wrap in a group so we can normalize bottom Y = 0 and center X/Z cleanly
      const clone = tpl.clone(true);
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

    // === All Stage Pedestals / Platforms replaced with scaled presentbox_L ===
    // 1. Gentle 3-step terrace (East side)
    placePresentPlatform({ x: 9.5, z: -2.0, w: 3.4, d: 5.2, topY: 0.55 });
    placePresentPlatform({ x: 12.6, z: -2.0, w: 3.4, d: 5.2, topY: 1.15 });
    placePresentPlatform({ x: 16.0, z: -2.0, w: 4.2, d: 5.6, topY: 1.80 });

    // 2. Triple-jump challenge pedestals (North / Northwest arc: 1st -> 2nd -> 3rd jump!)
    placePresentPlatform({ x: 1.5, z: -10.5, w: 4.4, d: 4.4, topY: 1.1 });
    placePresentPlatform({ x: -4.2, z: -12.8, w: 4.2, d: 4.2, topY: 2.35 });
    placePresentPlatform({ x: -10.2, z: -11.0, w: 5.4, d: 5.4, topY: 4.0 });

    // 3. Low rhythmic stepping pedestals (Southwest)
    placePresentPlatform({ x: -11.5, z: 3.5, w: 3.3, d: 3.3, topY: 0.45 });
    placePresentPlatform({ x: -9.0, z: 8.0, w: 3.3, d: 3.3, topY: 0.90 });
    placePresentPlatform({ x: -4.5, z: 10.8, w: 3.8, d: 3.8, topY: 1.35 });

    // 4. Floating mid-air winter present pad (South-East)
    placePresentPlatform({ x: 9.2, z: 9.5, w: 4.0, d: 4.0, topY: 1.65, bottomY: 1.15 });

    // === Christmas Tree (2x size -> height ~4.0) on top of the highest lookout ===
    placeProp('XmasTree', {
      x: -10.4, y: 4.0, z: -11.6,
      scale: 3.64, rotY: 0.35,
      collider: 'cylinder',
    });

    // Small festive present next to the tree on the lookout
    placeProp('presentbox_S', {
      x: -8.6, y: 4.0, z: -11.9,
      scale: 0.85, rotY: 0.4,
      collider: 'box',
    });

    // === Extra Jumpable Present Box Clusters around the plaza ===
    // Cluster A (North-East plaza, stepping presents)
    placeProp('presentbox_L', {
      x: 5.2, y: 0, z: -6.2,
      scale: 1.05, rotY: 0,
      collider: 'box',
    });
    placeProp('presentbox_S', {
      x: 7.0, y: 0, z: -5.4,
      scale: 0.95, rotY: 0,
      collider: 'box',
    });
    placeProp('presentbox_S', {
      x: 5.2, y: 0.96, z: -6.2,
      scale: 0.78, rotY: 0,
      collider: 'box',
    });

    // Cluster B (West plaza near stepping pads)
    placeProp('presentbox_L', {
      x: -7.5, y: 0, z: -1.8,
      scale: 1.0, rotY: 0,
      collider: 'box',
    });
    placeProp('presentbox_S', {
      x: -5.8, y: 0, z: -1.2,
      scale: 0.95, rotY: 0,
      collider: 'box',
    });

    // Cluster C (East terrace top)
    placeProp('presentbox_S', {
      x: 16.6, y: 1.80, z: -3.2,
      scale: 0.95, rotY: 0,
      collider: 'box',
    });

    // Cluster D (Near the South-East arch)
    placeProp('presentbox_L', {
      x: 1.2, y: 0, z: 9.2,
      scale: 0.95, rotY: 0,
      collider: 'box',
    });

    // === Cute Snowmen around the island ===
    placeProp('snowman', {
      x: -4.2, y: 0, z: -6.5,
      scale: 1.65, rotY: 0.55,
      collider: 'cylinder',
    });
    placeProp('snowman', {
      x: 8.2, y: 0, z: 4.5,
      scale: 1.55, rotY: -0.75,
      collider: 'cylinder',
    });
    placeProp('snowman', {
      x: 15.8, y: 1.80, z: -0.6,
      scale: 1.45, rotY: -1.2,
      collider: 'cylinder',
    });
  }

  _buildDecorations() {
    // Festive winter bollards spaced loosely around the circular edge
    const bollardGeo = new THREE.CapsuleGeometry(0.24, 0.45, 6, 12);
    const palette = [0xd96c6c, 0x67a380, 0xf2cc8f, 0x9bc2e6];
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

    // Festive winter holly-red arch on the South-East path (fun to skip or roll through!)
    const archGroup = new THREE.Group();
    const archMat = new THREE.MeshBasicMaterial({ color: 0xdf8282 });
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

    // Expose arch geometry & pillar colliders for flying disc gate & bounce detection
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

  /**
   * Resolves horizontal & vertical collisions against the circular island and all platforms.
   * Returns { groundY, onGround }.
   */
  resolveCollision(pos, vel, charRadius = 0.42, charHeight = 1.85, prevY = 0) {
    let groundY = -Infinity;

    // 1. Main circular island floor (y = 0)
    const distFromCenter = Math.hypot(pos.x, pos.z);
    if (distFromCenter <= this.islandRadius + charRadius * 0.45) {
      if (prevY >= -0.35) {
        groundY = Math.max(groundY, 0);
      }
    }

    // 2. Platforms (cylinders & boxes)
    for (const c of this.colliders) {
      if (c.type === 'cylinder') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const dist = Math.hypot(dx, dz);
        const sumR = c.radius + charRadius;

        if (dist < sumR) {
          // Landing on top?
          const landingMargin = 0.32;
          if (prevY >= c.maxY - landingMargin && vel.y <= 0.1) {
            if (dist <= c.radius + charRadius * 0.55) {
              groundY = Math.max(groundY, c.maxY);
            }
          } else if (pos.y < c.maxY - 0.12 && pos.y + charHeight > c.minY + 0.05) {
            // Side wall push-out
            if (dist > 0.0001) {
              const nx = dx / dist;
              const nz = dz / dist;
              pos.x = c.x + nx * sumR;
              pos.z = c.z + nz * sumR;
              // Cancel velocity pointing into wall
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
          const landingMargin = 0.32;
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
              // Inside box horizontally; push out via nearest edge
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

  update(dt, elapsed) {
    for (const c of this.clouds) {
      c.position.y = c.userData.baseY + Math.sin(elapsed * c.userData.speed + c.userData.phase) * 0.45;
    }
    if (this._flagMesh) {
      this._flagMesh.rotation.y = Math.sin(elapsed * 3.5) * 0.18;
    }
  }
}
