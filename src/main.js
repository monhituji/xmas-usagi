import * as THREE from 'three';
import { PlaygroundWorld, createSunriseSkyTexture } from './world.js?v=20270101ny5';
import { DustParticleSystem, ConfettiParticleSystem, FlameParticleSystem } from './particles.js?v=20270101ny5';
import { CharacterController, DEFAULT_PARAMS } from './character.js?v=20270101ny5';
import { PixelArtPipeline } from './pixel.js?v=20270101ny5';
import { PropsManager } from './props.js?v=20270101ny5';
import { NewYearCutscene } from './cutscene.js?v=20270101ny5';

// --- Scene & Renderer ---
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = createSunriseSkyTexture();
scene.fog = new THREE.Fog(0xf8d7be, 46, 112);

const perspCamera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  180
);

const aspect0 = window.innerWidth / window.innerHeight;
const orthoFrustum = 10.5;
const orthoCamera = new THREE.OrthographicCamera(
  (-orthoFrustum * aspect0) / 2,
  (orthoFrustum * aspect0) / 2,
  orthoFrustum / 2,
  -orthoFrustum / 2,
  0.1,
  180
);

let projectionMode = 'perspective'; // 'perspective' | 'ortho'
let activeCamera = perspCamera;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
container.appendChild(renderer.domElement);

// --- Cozy Warm Studio / Outdoor Lighting ---
const hemiLight = new THREE.HemisphereLight(0xfffcf5, 0xc9dcd7, 1.05);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff7ea, 1.35);
dirLight.position.set(16, 28, 18);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.near = 2;
dirLight.shadow.camera.far = 75;
const d = 28;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
dirLight.shadow.bias = -0.0006;
scene.add(dirLight);

const fillLight = new THREE.DirectionalLight(0xd9eef7, 0.45);
fillLight.position.set(-14, 10, -16);
scene.add(fillLight);

// --- World, Particles, Character, Cutscene & Pixel-Art Pipeline ---
const world = new PlaygroundWorld(scene);
const dust = new DustParticleSystem(scene);
const confetti = new ConfettiParticleSystem(scene);
const flame = new FlameParticleSystem(scene);
const props = new PropsManager(scene, world, dust, flame);
const cutscene = new NewYearCutscene(scene, world, confetti);
const character = new CharacterController(scene, world, dust, DEFAULT_PARAMS);
const pixelPipeline = new PixelArtPipeline(renderer, {
  enabled: true,
  baseHeight: 300,
  outlineStrength: 0.65,
  ditherStrength: 0.35,
});
renderer.domElement.classList.add('pixelated');

// --- Camera Controller (Third-person orbit follow + Fixed Quarter-view toggle) ---
let cameraMode = 'follow'; // 'follow' | 'fixed'
let camYaw = 0; // behind character (+Z facing -> camera sits at -Z looking at +Z? Let's put camera at +Z looking toward -Z, or standard behind)
camYaw = 0; // camera offset (sin(yaw), cos(yaw)) -> at +Z looking toward origin so we see the character's cute front on start!
let camPitch = 0.34;
let camDistance = 9.2;
const camTarget = new THREE.Vector3(0, 1.1, 0);

let isDragging = false;
let lastPointerX = 0;
let lastPointerY = 0;

renderer.domElement.addEventListener('pointerdown', (e) => {
  isDragging = true;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (!isDragging || cameraMode === 'fixed') return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;

  camYaw -= dx * 0.0065;
  camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.005, 0.08, 1.15);
});

window.addEventListener('pointerup', () => {
  isDragging = false;
});

renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    camDistance = THREE.MathUtils.clamp(camDistance + e.deltaY * 0.007, 4.5, 22);
  },
  { passive: false }
);

function updateCamera(dt) {
  if (cutscene.active) {
    perspCamera.position.lerp(cutscene.camPosWorld, 1 - Math.exp(-7.5 * dt));
    camTarget.lerp(cutscene.camTargetWorld, 1 - Math.exp(-7.5 * dt));
    perspCamera.lookAt(camTarget);
    return;
  }

  const desiredTarget = new THREE.Vector3(
    character.pos.x,
    character.pos.y + 1.05,
    character.pos.z
  );
  camTarget.lerp(desiredTarget, 1 - Math.exp(-9.5 * dt));

  const useYaw = cameraMode === 'fixed' ? 0 : camYaw;
  const usePitch = cameraMode === 'fixed' ? 0.56 : camPitch;
  const useDist = cameraMode === 'fixed' ? Math.max(camDistance, 11.5) : camDistance;

  const horiz = Math.cos(usePitch) * useDist;
  const vert = Math.sin(usePitch) * useDist;

  const desiredCamPos = new THREE.Vector3(
    camTarget.x + Math.sin(useYaw) * horiz,
    camTarget.y + vert,
    camTarget.z + Math.cos(useYaw) * horiz
  );

  perspCamera.position.lerp(desiredCamPos, 1 - Math.exp(-12 * dt));
  perspCamera.lookAt(camTarget);

  // Sync Orthographic camera (further back along same ray so nothing clips near plane)
  const orthoDist = 36;
  const orthoHoriz = Math.cos(usePitch) * orthoDist;
  const orthoVert = Math.sin(usePitch) * orthoDist;
  const desiredOrthoPos = new THREE.Vector3(
    camTarget.x + Math.sin(useYaw) * orthoHoriz,
    camTarget.y + orthoVert,
    camTarget.z + Math.cos(useYaw) * orthoHoriz
  );
  orthoCamera.position.lerp(desiredOrthoPos, 1 - Math.exp(-12 * dt));
  orthoCamera.lookAt(camTarget);

  const zoom = THREE.MathUtils.clamp(9.2 / useDist, 0.45, 2.2);
  if (Math.abs(orthoCamera.zoom - zoom) > 0.001) {
    orthoCamera.zoom = zoom;
    orthoCamera.updateProjectionMatrix();
  }
}

// --- HUD & Tuning Panel Wiring ---
const stateDot = document.getElementById('state-dot');
const stateLabel = document.getElementById('state-label');
const clipLabel = document.getElementById('clip-label');
const speedChip = document.getElementById('speed-chip');
const jumpChip = document.getElementById('jump-chip');
const groundChip = document.getElementById('ground-chip');
const carrotChip = document.getElementById('carrot-chip');

// --- Multi-touch Interactive Controls Wiring ---
const kbdButtons = Array.from(document.querySelectorAll('.kbd-btn[data-key]'));
const shiftToggleBtn = document.querySelector('.kbd-btn[data-toggle-shift]');
const activePointers = new Map(); // pointerId -> { code, btn }

function syncKbdHighlights() {
  for (const btn of kbdButtons) {
    const code = btn.dataset.key;
    const isDown = character.keys.has(code);
    btn.classList.toggle('pressed', isDown);
  }
  if (shiftToggleBtn) {
    const shiftActive =
      character.touchShiftToggle ||
      character.keys.has('ShiftLeft') ||
      character.keys.has('ShiftRight');
    shiftToggleBtn.classList.toggle('toggled', shiftActive);
  }
}

character.onKeyStateChange = syncKbdHighlights;

const releasePointerById = (pointerId) => {
  const entry = activePointers.get(pointerId);
  if (!entry) return;
  activePointers.delete(pointerId);
  let stillHeld = false;
  for (const v of activePointers.values()) {
    if (v.code === entry.code) {
      stillHeld = true;
      break;
    }
  }
  if (!stillHeld) {
    character.releaseVirtualKey(entry.code);
  }
};

const releaseAllVirtualKeys = () => {
  if (activePointers.size === 0) return;
  const codes = new Set();
  for (const v of activePointers.values()) codes.add(v.code);
  activePointers.clear();
  for (const code of codes) {
    character.releaseVirtualKey(code);
  }
};

for (const btn of kbdButtons) {
  const code = btn.dataset.key;

  // Block iOS Safari long-press text selection & context menu
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('selectstart', (e) => e.preventDefault());
  btn.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (code === 'KeyX' && cutscene.active) {
      cutscene.stop(character);
      return;
    }
    if (btn.setPointerCapture) {
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
    }
    activePointers.set(e.pointerId, { code, btn, pointerType: e.pointerType });
    character.pressVirtualKey(code);
  });

  const releasePointer = (e) => releasePointerById(e.pointerId);
  btn.addEventListener('pointerup', releasePointer);
  btn.addEventListener('pointercancel', releasePointer);
  btn.addEventListener('lostpointercapture', releasePointer);
}

// Global safety releases (fixes iOS Safari dropped element pointerup after long-press)
window.addEventListener('pointerup', (e) => releasePointerById(e.pointerId));
window.addEventListener('pointercancel', (e) => releasePointerById(e.pointerId));
window.addEventListener('touchend', (e) => {
  if (e.touches.length === 0) releaseAllVirtualKeys();
});
window.addEventListener('touchcancel', (e) => {
  if (e.touches.length === 0) releaseAllVirtualKeys();
});
window.addEventListener('blur', releaseAllVirtualKeys);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllVirtualKeys();
});

if (shiftToggleBtn) {
  shiftToggleBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  shiftToggleBtn.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  shiftToggleBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    character.toggleTouchShift();
  });
}

const btnPixelMode = document.getElementById('btn-pixel-mode');
const btnProjMode = document.getElementById('btn-proj-mode');
const btnCameraMode = document.getElementById('btn-camera-mode');
const btnShadingMode = document.getElementById('btn-shading-mode');
const btnResetPos = document.getElementById('btn-reset-pos');
const btnTogglePanel = document.getElementById('btn-toggle-panel');
const btnResetParams = document.getElementById('btn-reset-params');
const tuningPanel = document.getElementById('tuning-panel');

btnPixelMode.addEventListener('click', () => {
  pixelPipeline.enabled = !pixelPipeline.enabled;
  btnPixelMode.textContent = pixelPipeline.enabled ? '👾 ドット絵: ON' : '👾 ドット絵: OFF';
  btnPixelMode.classList.toggle('active', pixelPipeline.enabled);
  renderer.domElement.classList.toggle('pixelated', pixelPipeline.enabled);
});

btnProjMode.addEventListener('click', () => {
  projectionMode = projectionMode === 'perspective' ? 'ortho' : 'perspective';
  activeCamera = projectionMode === 'ortho' ? orthoCamera : perspCamera;
  btnProjMode.textContent = projectionMode === 'ortho' ? '📐 平行投影' : '📐 透視投影';
  btnProjMode.classList.toggle('active', projectionMode === 'ortho');
});

btnCameraMode.addEventListener('click', () => {
  cameraMode = cameraMode === 'follow' ? 'fixed' : 'follow';
  btnCameraMode.textContent = cameraMode === 'follow' ? '📷 追従カメラ' : '📷 固定見下ろし';
});

btnShadingMode.addEventListener('click', () => {
  const next = character.shadingMode === 'unlit' ? 'soft' : 'unlit';
  character.setShadingMode(next);
  btnShadingMode.textContent = next === 'unlit' ? '🎨 シェードレス' : '✨ ソフト陰影';
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyX' && cutscene.active) {
    e.preventDefault();
    cutscene.stop(character);
  }
});

btnResetPos.addEventListener('click', () => {
  if (cutscene.active) cutscene.stop(character);
  character.resetPosition();
});

btnTogglePanel.addEventListener('click', () => {
  tuningPanel.classList.toggle('collapsed');
});

const paramKeys = Object.keys(DEFAULT_PARAMS);
for (const key of paramKeys) {
  const input = document.getElementById(`param-${key}`);
  const valEl = document.getElementById(`val-${key}`);
  if (!input || !valEl) continue;

  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    character.params[key] = v;
    valEl.textContent = v.toFixed(key === 'blendTime' || key === 'inertia' ? 2 : 1);
  });
}

// Pixel mode tuning sliders
const pixelHeightInput = document.getElementById('param-pixelHeight');
const pixelHeightVal = document.getElementById('val-pixelHeight');
if (pixelHeightInput) {
  pixelHeightInput.addEventListener('input', () => {
    const v = parseInt(pixelHeightInput.value, 10);
    pixelPipeline.setBaseHeight(v);
    if (pixelHeightVal) pixelHeightVal.textContent = String(v);
  });
}

const outlineInput = document.getElementById('param-outlineStrength');
const outlineVal = document.getElementById('val-outlineStrength');
if (outlineInput) {
  outlineInput.addEventListener('input', () => {
    const v = parseFloat(outlineInput.value);
    pixelPipeline.outlineStrength = v;
    if (outlineVal) outlineVal.textContent = v.toFixed(2);
  });
}

const ditherInput = document.getElementById('param-ditherStrength');
const ditherVal = document.getElementById('val-ditherStrength');
if (ditherInput) {
  ditherInput.addEventListener('input', () => {
    const v = parseFloat(ditherInput.value);
    pixelPipeline.ditherStrength = v;
    if (ditherVal) ditherVal.textContent = v.toFixed(2);
  });
}

btnResetParams.addEventListener('click', () => {
  for (const key of paramKeys) {
    const def = DEFAULT_PARAMS[key];
    character.params[key] = def;
    const input = document.getElementById(`param-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    if (input) input.value = String(def);
    if (valEl) valEl.textContent = def.toFixed(key === 'blendTime' || key === 'inertia' ? 2 : 1);
  }
  // Reset pixel params too
  pixelPipeline.setBaseHeight(300);
  pixelPipeline.outlineStrength = 0.65;
  pixelPipeline.ditherStrength = 0.35;
  if (pixelHeightInput) pixelHeightInput.value = '300';
  if (pixelHeightVal) pixelHeightVal.textContent = '300';
  if (outlineInput) outlineInput.value = '0.65';
  if (outlineVal) outlineVal.textContent = '0.65';
  if (ditherInput) ditherInput.value = '0.35';
  if (ditherVal) ditherVal.textContent = '0.35';
});

// --- Resize ---
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / Math.max(1, h);

  perspCamera.aspect = aspect;
  perspCamera.updateProjectionMatrix();

  orthoCamera.left = (-orthoFrustum * aspect) / 2;
  orthoCamera.right = (orthoFrustum * aspect) / 2;
  orthoCamera.top = orthoFrustum / 2;
  orthoCamera.bottom = -orthoFrustum / 2;
  orthoCamera.updateProjectionMatrix();

  renderer.setSize(w, h);
  pixelPipeline.resize(w, h);
});

// --- Boot & Main Loop ---
const clock = new THREE.Clock();
let elapsed = 0;
let prevOnGround = true;
let prevCharY = 0;

async function init() {
  try {
    await Promise.all([
      character.load(),
      world.loadNewYearProps(),
      props.load(),
      cutscene.load(),
    ]);
    document.getElementById('loading-overlay').classList.add('hidden');
    animate();
  } catch (err) {
    console.error('Failed to load assets:', err);
    document.querySelector('.loading-text').textContent =
      'モデルの読み込みに失敗しました: ' + err.message;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  if (!cutscene.active) {
    const activeYaw = cameraMode === 'fixed' ? 0 : camYaw;
    character.update(dt, activeYaw);
    props.update(dt, elapsed, character);

    // Trigger soft mochi platform "プルッ" jiggle on landing or jumping off!
    if (!prevOnGround && character.onGround && character.pos.y > 0.2) {
      world.triggerMochiJiggleAt(character.pos.x, character.pos.y, character.pos.z, 1.05);
    } else if (prevOnGround && !character.onGround && prevCharY > 0.2 && character.vel.y > 2.0) {
      world.triggerMochiJiggleAt(character.pos.x, prevCharY, character.pos.z, 0.72);
    }
    prevOnGround = character.onGround;
    prevCharY = character.pos.y;
  }
  cutscene.update(dt, character);
  world.update(dt, elapsed);
  dust.update(dt);
  confetti.update(dt, elapsed);
  flame.update(dt);
  updateCamera(dt);

  // Update HUD
  const hud = character.getHudInfo();
  const propHud = props.getHudInfo();
  stateDot.style.background = cutscene.active ? '#ff5e57' : hud.color;
  stateLabel.textContent = cutscene.active ? 'MOCHITUKI!' : hud.label;
  clipLabel.textContent = cutscene.active ? 'animation.mochituki' : hud.clip;
  speedChip.textContent = `Speed: ${hud.speed.toFixed(1)}`;
  jumpChip.textContent = `Jump: ${hud.jumpStage}/3`;
  groundChip.textContent = hud.onGround ? 'Ground' : 'Air';
  if (carrotChip) {
    const isMax = propHud.powerups >= propHud.totalPowerups;
    carrotChip.textContent = isMax
      ? `✨ ${propHud.powerups}/${propHud.totalPowerups} MAX!`
      : `✨ ${propHud.powerups}/${propHud.totalPowerups}`;
    carrotChip.classList.toggle('power-max', isMax);
  }

  const renderCam = cutscene.active ? perspCamera : activeCamera;
  pixelPipeline.render(scene, renderCam);
}

init();
