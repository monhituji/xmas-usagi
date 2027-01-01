import * as THREE from 'three';

/**
 * Lightweight 3D-to-Pixel-Art post-processing pipeline inspired by
 * "Pixel Art Lightning Farm" (~190 lines):
 * 1. Low-resolution offscreen rendering (short side ~200-440px, NearestFilter)
 * 2. Depth + Normal edge detection (far-side silhouette outline so thin parts stay crisp)
 * 3. Optional 4x4 Bayer ordered dithering + retro color quantization
 */
export class PixelArtPipeline {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.enabled = options.enabled ?? false;
    this.baseHeight = options.baseHeight ?? 300; // low-res short side in px
    this.outlineStrength = options.outlineStrength ?? 0.65;
    this.ditherStrength = options.ditherStrength ?? 0.35;
    this.colorSteps = options.colorSteps ?? 20.0; // levels per channel (cozy retro)

    this.lowW = 320;
    this.lowH = 180;

    this.colorTarget = null;
    this.normalTarget = null;
    this.normalMaterial = new THREE.MeshNormalMaterial({
      side: THREE.DoubleSide,
    });

    // Fullscreen post-process quad
    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.postMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        tNormal: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 320, 1 / 180) },
        uNear: { value: 0.1 },
        uFar: { value: 180.0 },
        uIsOrtho: { value: 0.0 },
        uOutlineStrength: { value: this.outlineStrength },
        uDitherStrength: { value: this.ditherStrength },
        uColorSteps: { value: this.colorSteps },
        uOutlineColor: { value: new THREE.Color(0x3a3545) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform sampler2D tNormal;
        uniform vec2 uTexelSize;
        uniform float uNear;
        uniform float uFar;
        uniform float uIsOrtho;
        uniform float uOutlineStrength;
        uniform float uDitherStrength;
        uniform float uColorSteps;
        uniform vec3 uOutlineColor;

        varying vec2 vUv;

        float linearizeDepth(float d) {
          if (uIsOrtho > 0.5) {
            return mix(uNear, uFar, d);
          }
          float z = d * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
        }

        // 4x4 Bayer ordered dither matrix normalized to [-0.5, 0.5]
        float bayer4x4(vec2 pixelCoord) {
          int x = int(mod(floor(pixelCoord.x), 4.0));
          int y = int(mod(floor(pixelCoord.y), 4.0));
          int idx = y * 4 + x;
          float m = 0.0;
          if (idx == 0) m = 0.0;
          else if (idx == 1) m = 8.0;
          else if (idx == 2) m = 2.0;
          else if (idx == 3) m = 10.0;
          else if (idx == 4) m = 12.0;
          else if (idx == 5) m = 4.0;
          else if (idx == 6) m = 14.0;
          else if (idx == 7) m = 6.0;
          else if (idx == 8) m = 3.0;
          else if (idx == 9) m = 11.0;
          else if (idx == 10) m = 1.0;
          else if (idx == 11) m = 9.0;
          else if (idx == 12) m = 15.0;
          else if (idx == 13) m = 7.0;
          else if (idx == 14) m = 13.0;
          else m = 5.0;
          return (m / 16.0) - 0.5;
        }

        void main() {
          // Snap UV to exact low-res pixel centers
          vec2 lowRes = 1.0 / uTexelSize;
          vec2 snappedUv = (floor(vUv * lowRes) + 0.5) * uTexelSize;

          vec4 baseCol = texture2D(tDiffuse, snappedUv);
          vec3 col = baseCol.rgb;

          if (uOutlineStrength > 0.001) {
            float dC = linearizeDepth(texture2D(tDepth, snappedUv).r);
            float dL = linearizeDepth(texture2D(tDepth, snappedUv + vec2(-uTexelSize.x, 0.0)).r);
            float dR = linearizeDepth(texture2D(tDepth, snappedUv + vec2( uTexelSize.x, 0.0)).r);
            float dU = linearizeDepth(texture2D(tDepth, snappedUv + vec2(0.0,  uTexelSize.y)).r);
            float dD = linearizeDepth(texture2D(tDepth, snappedUv + vec2(0.0, -uTexelSize.y)).r);

            // Far-side silhouette detection: only darken the pixel that is FURTHER away
            // so thin foreground features (ears, hair, poles) never get crushed!
            float maxDiff = max(
              max(dC - dL, dC - dR),
              max(dC - dU, dC - dD)
            );
            float depthThresh = mix(0.32, 0.95, clamp(dC / 45.0, 0.0, 1.0));
            float silEdge = smoothstep(depthThresh, depthThresh * 1.9, maxDiff);

            // Normal crease detection on convex/step edges
            vec3 nC = texture2D(tNormal, snappedUv).rgb * 2.0 - 1.0;
            vec3 nL = texture2D(tNormal, snappedUv + vec2(-uTexelSize.x, 0.0)).rgb * 2.0 - 1.0;
            vec3 nR = texture2D(tNormal, snappedUv + vec2( uTexelSize.x, 0.0)).rgb * 2.0 - 1.0;
            vec3 nU = texture2D(tNormal, snappedUv + vec2(0.0,  uTexelSize.y)).rgb * 2.0 - 1.0;
            vec3 nD = texture2D(tNormal, snappedUv + vec2(0.0, -uTexelSize.y)).rgb * 2.0 - 1.0;

            float nDiff = max(
              max(length(nC - nL), length(nC - nR)),
              max(length(nC - nU), length(nC - nD))
            );
            // Ignore sky/background for normal crease
            float isForeground = step(dC, uFar * 0.92);
            float creaseEdge = smoothstep(0.52, 0.95, nDiff) * isForeground * 0.45;

            float edge = clamp(max(silEdge, creaseEdge), 0.0, 1.0) * uOutlineStrength;
            vec3 creaseCol = mix(col * 0.72, uOutlineColor, silEdge);
            col = mix(col, creaseCol, edge);
          }

          // 4x4 Bayer ordered dither + soft retro color quantization
          if (uDitherStrength > 0.001) {
            float bayer = bayer4x4(vUv * lowRes);
            float steps = max(4.0, uColorSteps);
            vec3 dithered = col + (bayer * uDitherStrength) / steps;
            vec3 quant = floor(clamp(dithered, 0.0, 1.0) * steps + 0.5) / steps;
            col = mix(col, quant, clamp(uDitherStrength * 1.35, 0.0, 1.0));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.postScene.add(quad);

    this.resize(window.innerWidth, window.innerHeight);
  }

  _allocateTargets(w, h) {
    if (this.colorTarget) this.colorTarget.dispose();
    if (this.normalTarget) this.normalTarget.dispose();

    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    this.colorTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: true,
      depthTexture,
    });
    this.colorTarget.texture.colorSpace = THREE.SRGBColorSpace;

    this.normalTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: true,
    });

    this.postMaterial.uniforms.tDiffuse.value = this.colorTarget.texture;
    this.postMaterial.uniforms.tDepth.value = depthTexture;
    this.postMaterial.uniforms.tNormal.value = this.normalTarget.texture;
    this.postMaterial.uniforms.uTexelSize.value.set(1 / w, 1 / h);
  }

  setBaseHeight(px) {
    this.baseHeight = Math.max(120, Math.min(600, Math.round(px)));
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(viewW, viewH) {
    const aspect = viewW / Math.max(1, viewH);
    let lowH, lowW;
    if (viewW >= viewH) {
      lowH = this.baseHeight;
      lowW = Math.max(1, Math.round(lowH * aspect));
    } else {
      lowW = this.baseHeight;
      lowH = Math.max(1, Math.round(lowW / aspect));
    }
    this.lowW = lowW;
    this.lowH = lowH;
    this._allocateTargets(lowW, lowH);
  }

  render(scene, camera) {
    if (!this.enabled) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }

    // Sync uniforms
    const u = this.postMaterial.uniforms;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uIsOrtho.value = camera.isOrthographicCamera ? 1.0 : 0.0;
    u.uOutlineStrength.value = this.outlineStrength;
    u.uDitherStrength.value = this.ditherStrength;
    u.uColorSteps.value = this.colorSteps;

    // 1. Render scene color + depth at low resolution
    this.renderer.setRenderTarget(this.colorTarget);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // 2. Render scene normals at low resolution (for crisp step/corner lines)
    if (this.outlineStrength > 0.001) {
      const hiddenForNormals = [];
      scene.traverse((obj) => {
        if (!obj.visible) return;
        const mat = obj.material;
        const isTransparent = Array.isArray(mat)
          ? mat.some((m) => m && m.transparent)
          : !!(mat && mat.transparent);
        if (obj.isSprite || obj.userData?.skipNormalPass || isTransparent) {
          obj.visible = false;
          hiddenForNormals.push(obj);
        }
      });

      const prevBg = scene.background;
      const prevOverride = scene.overrideMaterial;
      scene.background = null;
      scene.overrideMaterial = this.normalMaterial;
      this.renderer.setRenderTarget(this.normalTarget);
      this.renderer.setClearColor(0x8080ff, 1);
      this.renderer.clear();
      this.renderer.render(scene, camera);
      scene.overrideMaterial = prevOverride;
      scene.background = prevBg;

      for (const obj of hiddenForNormals) {
        obj.visible = true;
      }
    }

    // 3. Blit to full-screen with nearest pixel snapping, outlines, and Bayer dither
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }
}
