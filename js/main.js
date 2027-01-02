import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.157.0/build/three.module.js';
import {
  getTerrainHeight,
  getDrivableSurface,
  getSurfaceNormal,
  ROAD_Y,
  WATER_Y,
  LAGOON_CENTER,
  LAGOON_RX,
  LAGOON_RZ,
  DRAWBRIDGE
} from './noise.js';
import { createSunsetHDRI } from './textures.js';
import { GoofyAudio, DANCE_TRACKS } from './audio.js';
import { CustomAudioStore } from './audioStore.js';
import { buildZizicoptereVehicle, ZIZI_PRESETS } from './vehicle.js';
import { buildParisWorld } from './world.js';
import { CinemaPostFX } from './postfx.js';

// === MOBILE & PWA DETECTION ===
const urlParams = new URLSearchParams(window.location.search);
function detectMobileDevice() {
  if (urlParams.has('mobile') || urlParams.has('pwa')) return true;
  const ua = navigator.userAgent || '';
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua);
  const coarseTouch = window.matchMedia?.('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 950;
  return uaMobile || Boolean(coarseTouch);
}

function detectStandalonePWA() {
  if (urlParams.has('pwa')) return true;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true
  );
}

const isMobile = detectMobileDevice();
const isStandalonePWA = detectStandalonePWA();
if (isMobile) document.body.classList.add('mobile-mode');
if (isStandalonePWA) document.body.classList.add('is-pwa');

// Register PWA Service Worker (relative path works both locally & on GitHub Pages!)
if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// === RENDERER ===
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.25 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

// === SCENE + 5° PINK-ORANGE SUNSET HDRI ===
const scene = new THREE.Scene();
const { envMap, sunDir } = createSunsetHDRI(renderer);
scene.environment = envMap;
scene.background = envMap;
// Golden sunset mist in the distance!
scene.fog = new THREE.FogExp2(0xe4987a, 0.0028);

// Base FOV 57° -> widens dynamically to 65° at 155 km/h!
const camera = new THREE.PerspectiveCamera(57, window.innerWidth / window.innerHeight, 0.15, 900);

// === 5° GRAZING GOLDEN SUNLIGHT + LONG SOFT SHADOWS ===
scene.add(new THREE.HemisphereLight(0xffb5c5, 0x3b2c38, 0.55));

const sun = new THREE.DirectionalLight(0xffb870, 3.4);
sun.position.copy(sunDir).multiplyScalar(190);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 5.5;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
const shadowExt = 95;
sun.shadow.camera.left = -shadowExt; sun.shadow.camera.right = shadowExt;
sun.shadow.camera.top = shadowExt; sun.shadow.camera.bottom = -shadowExt;
sun.shadow.camera.near = 20; sun.shadow.camera.far = 390;
scene.add(sun);
scene.add(sun.target);

// Cool pink-violet twilight counter-fill
const duskFill = new THREE.DirectionalLight(0x7c9bff, 0.45);
duskFill.position.set(-70, 50, 100);
scene.add(duskFill);

// === WORLD, AUDIO, CUSTOM AUDIO STORE, POST-FX & SELECTABLE VEHICLE ===
const audio = new GoofyAudio();
const audioStore = new CustomAudioStore();
const world = buildParisWorld(scene, sunDir);
const postfx = new CinemaPostFX(
  renderer,
  Math.floor(window.innerWidth * renderer.getPixelRatio()),
  Math.floor(window.innerHeight * renderer.getPixelRatio())
);

let selectedPresetId = localStorage.getItem('zizi_preset') || 'classic';
if (!ZIZI_PRESETS[selectedPresetId]) selectedPresetId = 'classic';
let vehicle = buildZizicoptereVehicle(selectedPresetId);
scene.add(vehicle.root);

function selectZiziPreset(presetId) {
  if (!ZIZI_PRESETS[presetId]) return;
  const oldPos = vehicle.root.position.clone();
  const oldRot = vehicle.root.rotation.clone();
  scene.remove(vehicle.root);
  selectedPresetId = presetId;
  localStorage.setItem('zizi_preset', presetId);
  vehicle = buildZizicoptereVehicle(presetId);
  vehicle.root.position.copy(oldPos);
  vehicle.root.rotation.copy(oldRot);
  scene.add(vehicle.root);
  updatePresetButtons();
  showToast(`${vehicle.preset.name} — ${vehicle.preset.tag} !`);
}

// === PARTICLES: FINE WET WHEEL SPRAY, DUST, LEAVES, CONFETTI & SPARKS SHOWER ===
const particles = [];
const dropGeo = new THREE.SphereGeometry(0.14, 6, 6);
const dustGeo = new THREE.SphereGeometry(0.28, 7, 7);
const sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.65);
const leafGeo = new THREE.PlaneGeometry(0.45, 0.25);
const rainbow = [0xff2a7a, 0xffcc3d, 0x4cc9f0, 0x7ef29a, 0xb5179e];
const leafCols = [0xc48b3b, 0x52993d, 0xd96b2b];

function emitParticle(pos, opts = {}) {
  if (particles.length > 340) return;
  const kind = opts.kind || 'dust';
  const geo = kind === 'spray' ? dropGeo : (kind === 'spark' ? sparkGeo : (kind === 'leaf' ? leafGeo : dustGeo));
  const mat = new THREE.MeshBasicMaterial({
    color: opts.color ?? 0xd8cec0,
    transparent: true,
    opacity: opts.opacity ?? 0.72,
    side: kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(pos);
  m.scale.setScalar(opts.scale ?? 1.0);
  if (kind === 'leaf') m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
  scene.add(m);
  particles.push({
    mesh: m,
    kind,
    vx: opts.vx ?? (Math.random() - 0.5) * 1.6,
    vy: opts.vy ?? 2.0,
    vz: opts.vz ?? (Math.random() - 0.5) * 1.6,
    spin: (Math.random() - 0.5) * 9,
    life: opts.life ?? 0.65,
    maxLife: opts.life ?? 0.65,
    baseOpacity: opts.opacity ?? 0.72
  });
}

// Fine water spray droplets streaming behind all 4 wheels on the wet Parisian boulevard!
function emitWetWheelSpray(pos, heading, speed, isBoosting, onWetRoad, onWater, countMult = 1) {
  const sinH = Math.sin(heading), cosH = Math.cos(heading);
  for (const [ox, , oz] of vehicle.wheelOffsets) {
    const wx = pos.x + ox * cosH + oz * sinH;
    const wz = pos.z - ox * sinH + oz * cosH;
    const p = new THREE.Vector3(wx, pos.y + 0.16, wz);

    for (let c = 0; c < countMult; c++) {
      if (onWetRoad || onWater) {
        // Fine glossy mist & micro water drops kicking up behind each tire!
        emitParticle(p, {
          kind: 'spray',
          color: isBoosting ? rainbow[Math.floor(Math.random() * rainbow.length)] : 0xdbeeff,
          scale: onWater ? 1.5 : (0.75 + Math.random() * 0.65),
          vx: -sinH * speed * 0.18 + (Math.random() - 0.5) * 2.2,
          vy: 1.8 + Math.min(3.5, Math.abs(speed) * 0.08) + Math.random() * 1.5,
          vz: -cosH * speed * 0.18 + (Math.random() - 0.5) * 2.2,
          life: 0.48,
          opacity: isBoosting ? 0.9 : 0.62
        });
      } else {
        emitParticle(p, {
          kind: 'dust',
          color: 0xd5c8b6,
          scale: 0.6 + Math.random() * 0.4,
          vx: -sinH * speed * 0.08 + (Math.random() - 0.5) * 1.5,
          vy: 1.5 + Math.random() * 1.4,
          vz: -cosH * speed * 0.08 + (Math.random() - 0.5) * 1.5,
          life: 0.6,
          opacity: 0.5
        });
        if (Math.random() < 0.4) {
          emitParticle(p, {
            kind: 'leaf',
            color: leafCols[Math.floor(Math.random() * leafCols.length)],
            vx: -sinH * speed * 0.14 + (Math.random() - 0.5) * 3.2,
            vy: 3.0 + Math.random() * 2.5,
            vz: -cosH * speed * 0.14 + (Math.random() - 0.5) * 3.2,
            life: 1.1,
            opacity: 0.95
          });
        }
      }
    }
  }
}

// === 3D FIREWORKS SYSTEM (Zero-overhead cached HDR BasicMaterials + framed right behind the dancing Zizi!) ===
const fireworks = [];
const fwRocketGeo = new THREE.SphereGeometry(0.32, 8, 8);
const fwSparkGeo = new THREE.SphereGeometry(0.28, 6, 6);
const fwLight = new THREE.PointLight(0xffcc3d, 0, 90, 1.2);
scene.add(fwLight);

// Cached HDR BasicMaterials (>1.0 linear RGB for crisp HDR Bloom with near-zero GPU cost!)
const FW_PALETTE = [
  { hex: 0xff2a7a, mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.35, 1.4), transparent: true }) },
  { hex: 0xffcc3d, mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.8, 2.5, 0.35), transparent: true }) },
  { hex: 0x38d9ff, mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 2.9, 3.8), transparent: true }) },
  { hex: 0x7ef29a, mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 3.4, 1.5), transparent: true }) },
  { hex: 0xd946ff, mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.55, 3.8), transparent: true }) }
];

function launchFirework(originPos) {
  const entry = FW_PALETTE[Math.floor(Math.random() * FW_PALETTE.length)];
  const mesh = new THREE.Mesh(fwRocketGeo, entry.mat);
  // Aim firework behind the dancing Zizi in the camera's forward field of view!
  const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  camFwd.y = 0;
  if (camFwd.lengthSq() < 0.01) camFwd.set(0, 0, -1);
  camFwd.normalize();
  const camRight = new THREE.Vector3(-camFwd.z, 0, camFwd.x);
  const lateral = (Math.random() - 0.5) * 22;
  const forwardDist = 14 + Math.random() * 14;
  mesh.position.set(
    originPos.x + camFwd.x * forwardDist + camRight.x * lateral,
    originPos.y + 1.2,
    originPos.z + camFwd.z * forwardDist + camRight.z * lateral
  );
  scene.add(mesh);
  fireworks.push({
    mesh,
    entry,
    vy: 22 + Math.random() * 7,
    targetY: originPos.y + 7.5 + Math.random() * 6.0 // Right in the dance camera frame!
  });
}

function explodeFirework(pos, entry) {
  audio.playFireworkPop();
  fwLight.position.copy(pos);
  fwLight.color.setHex(entry.hex);
  fwLight.intensity = 90;

  const altEntry = FW_PALETTE[Math.floor(Math.random() * FW_PALETTE.length)];
  const count = 24;
  for (let i = 0; i < count; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const spd = 7.5 + Math.random() * 6.5;
    const chosen = i % 3 === 0 ? altEntry : entry;
    const m = new THREE.Mesh(fwSparkGeo, chosen.mat);
    m.position.copy(pos);
    scene.add(m);
    particles.push({
      mesh: m,
      kind: 'firework',
      sharedMat: true,
      vx: Math.sin(phi) * Math.cos(theta) * spd,
      vy: Math.cos(phi) * spd + 1.8,
      vz: Math.sin(phi) * Math.sin(theta) * spd,
      spin: 0,
      life: 0.95 + Math.random() * 0.35,
      maxLife: 1.3,
      baseOpacity: 1.0
    });
  }
}

let fireworkTimer = 0;

// Massive fiery sparks shower ("gerbe d'étincelles") on Drawbridge landing!
function emitSparksShower(pos, heading, count = 58) {
  const sinH = Math.sin(heading), cosH = Math.cos(heading);
  const sparkPalette = [0xfff2a8, 0xffcc33, 0xff7b22, 0xff3d2e];
  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * Math.PI * 1.6;
    const spd = 7 + Math.random() * 18;
    const vx = Math.sin(heading + Math.PI + spread) * spd - sinH * 4;
    const vz = Math.cos(heading + Math.PI + spread) * spd - cosH * 4;
    emitParticle(
      new THREE.Vector3(pos.x + (Math.random() - 0.5) * 2.2, pos.y + 0.3, pos.z + (Math.random() - 0.5) * 2.2),
      {
        kind: 'spark',
        color: sparkPalette[i % sparkPalette.length],
        scale: 0.9 + Math.random() * 0.9,
        vx,
        vy: 5.5 + Math.random() * 11,
        vz,
        life: 0.75 + Math.random() * 0.55,
        opacity: 1.0
      }
    );
  }
}

// === GAME STATE ===
let gameState = 'menu';
let mode = 'car'; // 'car' | 'zizicoptere'
let score = 0;
let pinsHit = 0;
let bestScore = parseInt(localStorage.getItem('zizi_best_score') || '0', 10);
let boost = 100;
let velocityZ = 0;
let velocityY = 0;
let heading = Math.PI;
let camYaw = 0;
let camPitch = 0.22; // Lower grazing angle so wet road reflections shine dramatically!
let camShake = 0;
let wheelSprayTimer = 0;
let rampLaunchCooldown = 0;
let wasOnRamp = false;
let wasOnBridge = false;
let lastLaunchSlope = 0;
let isAirborne = false;

// Drawbridge Slow-Mo Bullet-Time state!
let drawbridgeJumpActive = false;
let timeScale = 1.0;

// TikTok Dance Emote state!
let activeDance = null;
let danceTimer = 0;
let danceConfettiTimer = 0;

const keys = {};

// === DOM ===
const mainMenu = document.getElementById('mainMenu');
const controlsPanel = document.getElementById('controlsPanel');
const audioPanel = document.getElementById('audioPanel');
const pauseMenu = document.getElementById('pauseMenu');
const hudRoot = document.getElementById('hudRoot');
const jumpscare = document.getElementById('jumpscare');
const toastEl = document.getElementById('toast');
const speedLines = document.getElementById('speedLines');
const danceCaptionEl = document.getElementById('danceCaption');
const slowMoBadge = document.getElementById('slowMoBadge');

const modeBadge = document.getElementById('modeBadge');
const hudMode = document.getElementById('hudMode');
const hudScore = document.getElementById('hudScore');
const hudPins = document.getElementById('hudPins');
const hudPresetPill = document.getElementById('hudPresetPill');
const fpsPill = document.getElementById('fpsPill');
const speedVal = document.getElementById('speedVal');
const altVal = document.getElementById('altVal');
const boostFill = document.getElementById('boostFill');
const boostPct = document.getElementById('boostPct');
const musicBtn = document.getElementById('musicBtn');
const muteBtn = document.getElementById('muteBtn');
const bestScoreMenu = document.getElementById('bestScoreMenu');
const totalCoinsMenu = document.getElementById('totalCoinsMenu');
const totalPinsMenu = document.getElementById('totalPinsMenu');
const minimapCtx = document.getElementById('minimap').getContext('2d');
const audioSlotsEl = document.getElementById('audioSlots');

let returnStateAfterAudio = 'menu';

bestScoreMenu.textContent = bestScore;
totalCoinsMenu.textContent = world.coins.length;
totalPinsMenu.textContent = world.pins.length;
hudScore.textContent = `0 / ${world.coins.length} pièces`;
hudPins.textContent = `0 / ${world.pins.length} quilles`;

let toastTimeout;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toastEl.classList.remove('show'), 2300);
}

function updatePresetButtons() {
  document.querySelectorAll('.preset-card').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.preset === selectedPresetId);
  });
  if (hudPresetPill) hudPresetPill.textContent = vehicle.preset.name;
}
document.querySelectorAll('.preset-card').forEach(btn => {
  btn.onclick = () => selectZiziPreset(btn.dataset.preset);
});
updatePresetButtons();

// === CABINE DJ : DRAG & DROP AUDIO SLOTS (5 danses TikTok) ===
function renderAudioSlots() {
  audioSlotsEl.innerHTML = '';
  DANCE_TRACKS.forEach(track => {
    const slot = document.createElement('div');
    slot.className = 'audio-slot';
    slot.dataset.trackId = track.id;

    const statusId = `audio-status-${track.id}`;
    const inputId = `audio-input-${track.id}`;
    const currentName = audioStore.getTrackName(track.id);

    slot.innerHTML = `
      <div class="audio-slot-top">
        <div class="audio-slot-title">
          <span class="key-tag">${track.key}</span>
          <span>${track.name}</span>
        </div>
        <div class="audio-slot-controls">
          <label class="file-trigger" for="${inputId}">
            <span>Choisir ou glisser un audio</span>
            <input id="${inputId}" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" aria-describedby="${statusId}" />
          </label>
          <button type="button" class="slot-btn-sm" data-action="preview">Écouter</button>
          <button type="button" class="slot-btn-sm" data-action="reset">Son par défaut</button>
        </div>
      </div>
      <p id="${statusId}" class="audio-slot-status ${currentName ? 'is-custom' : ''}" role="status" aria-live="polite">
        ${currentName ? `Son perso chargé : ${currentName}` : 'Son intégré actif — glisse un .mp3, .wav, .m4a ou .ogg sur cette ligne.'}
      </p>
    `;

    const fileInput = slot.querySelector('input[type="file"]');
    const statusEl = slot.querySelector(`#${statusId}`);
    const previewBtn = slot.querySelector('[data-action="preview"]');
    const resetBtn = slot.querySelector('[data-action="reset"]');

    const handleFile = async (file) => {
      if (!file) return;
      try {
        const saved = await audioStore.saveTrackFile(track.id, file);
        statusEl.textContent = `Son perso chargé : ${saved.name}`;
        statusEl.className = 'audio-slot-status is-custom';
        fileInput.removeAttribute('aria-invalid');
        showToast(`Audio associé à « ${track.name} »`);
      } catch (err) {
        statusEl.textContent = err.message;
        statusEl.className = 'audio-slot-status is-error';
        fileInput.setAttribute('aria-invalid', 'true');
        fileInput.focus();
      }
    };

    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
      fileInput.value = '';
    });

    slot.addEventListener('dragover', (e) => {
      e.preventDefault();
      slot.classList.add('drag-over');
    });
    slot.addEventListener('dragleave', () => slot.classList.remove('drag-over'));
    slot.addEventListener('drop', (e) => {
      e.preventDefault();
      slot.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFile(file);
    });

    previewBtn.addEventListener('click', () => {
      audio.startDanceTrack(track, audioStore.getTrackUrl(track.id));
      statusEl.textContent = `Lecture de « ${audioStore.getTrackName(track.id) || track.name} »…`;
    });

    resetBtn.addEventListener('click', async () => {
      audio.stopDanceAudio();
      await audioStore.removeTrack(track.id);
      statusEl.textContent = 'Son intégré actif — glisse un .mp3, .wav, .m4a ou .ogg sur cette ligne.';
      statusEl.className = 'audio-slot-status';
    });

    audioSlotsEl.appendChild(slot);
  });
}

// Load saved custom audio from IndexedDB + ./audio/manifest.json on startup
audioStore.loadAll().then(renderAudioSlots);

function openAudioPanel(fromState) {
  returnStateAfterAudio = fromState;
  if (document.pointerLockElement) document.exitPointerLock();
  audio.stopDanceAudio();
  renderAudioSlots();
  setOverlay('audio');
}

function closeAudioPanel() {
  audio.stopDanceAudio();
  setOverlay(returnStateAfterAudio);
  if (returnStateAfterAudio === 'playing') safePointerLock();
}

// Dance buttons in HUD
const danceBar = document.getElementById('danceBar');
DANCE_TRACKS.forEach(track => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'dance-btn';
  b.dataset.danceId = track.id;
  b.innerHTML = `<span class="dance-key">${track.key}</span><span>${track.name}</span>`;
  b.onclick = () => triggerDance(track);
  danceBar.appendChild(b);
});

function triggerDance(track) {
  if (gameState !== 'playing') return;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  activeDance = track;
  danceTimer = track.duration;
  fireworkTimer = 0.05; // Launch immediate celebratory fireworks!
  velocityZ = 0;
  velocityY = 0;
  mode = 'car';
  if (modeBadge) modeBadge.classList.remove('helico');
  hudMode.textContent = `Danse · ${track.name}`;
  // Show ONLY the BIG bold dance title!
  danceCaptionEl.textContent = track.caption;
  danceCaptionEl.classList.remove('show');
  void danceCaptionEl.offsetWidth;
  danceCaptionEl.classList.add('show');
  document.querySelectorAll('.dance-btn').forEach(b => b.classList.toggle('active', b.dataset.danceId === track.id));
  audio.startDanceTrack(track, audioStore.getTrackUrl(track.id));
  launchFirework(vehicle.root.position);
}

function stopDance() {
  if (!activeDance) return;
  activeDance = null;
  danceTimer = 0;
  vehicle.exitDancePose();
  audio.stopDanceAudio();
  danceCaptionEl.classList.remove('show');
  document.querySelectorAll('.dance-btn').forEach(b => b.classList.remove('active'));
  hudMode.textContent = mode === 'zizicoptere' ? 'Zizicoptère' : 'Voiture';
}

function setOverlay(state) {
  gameState = state;
  mainMenu.classList.toggle('visible', state === 'menu');
  controlsPanel.classList.toggle('visible', state === 'controls');
  audioPanel.classList.toggle('visible', state === 'audio');
  pauseMenu.classList.toggle('visible', state === 'paused');
  hudRoot.classList.toggle('visible', state === 'playing' || state === 'paused');
  if (state !== 'playing') {
    speedLines.classList.remove('active');
    slowMoBadge.classList.remove('show');
    stopDance();
  }
}

function safePointerLock() {
  try {
    const res = renderer.domElement.requestPointerLock?.();
    if (res && typeof res.catch === 'function') res.catch(() => {});
  } catch {}
}

// === PWA INSTALL GATE + LANDSCAPE ROTATION CHECK + MULTI-TOUCH VIRTUAL CONTROLS ===
const pwaInstallOverlay = document.getElementById('pwaInstallOverlay');
const rotateOverlay = document.getElementById('rotateOverlay');
const nativeInstallBtn = document.getElementById('nativeInstallBtn');
const skipPwaBtn = document.getElementById('skipPwaBtn');
const touchHeliRow = document.getElementById('touchHeliRow');
const touchModeBtn = document.getElementById('touchModeBtn');

let bypassInstallPrompt = sessionStorage.getItem('zizi_skip_pwa') === '1';
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  nativeInstallBtn.classList.add('available');
});

window.addEventListener('appinstalled', () => {
  document.body.classList.add('is-pwa');
  bypassInstallPrompt = true;
  updateMobileGate();
});

nativeInstallBtn.onclick = async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  try {
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') bypassInstallPrompt = true;
  } catch {}
  deferredInstallPrompt = null;
  nativeInstallBtn.classList.remove('available');
  updateMobileGate();
};

skipPwaBtn.onclick = () => {
  bypassInstallPrompt = true;
  sessionStorage.setItem('zizi_skip_pwa', '1');
  updateMobileGate();
};

function updateMobileGate() {
  if (!isMobile) {
    pwaInstallOverlay.classList.remove('visible');
    rotateOverlay.classList.remove('visible');
    return;
  }
  const installedNow = detectStandalonePWA();
  if (installedNow) document.body.classList.add('is-pwa');

  const needInstall = !installedNow && !bypassInstallPrompt;
  const isPortrait = window.innerHeight > window.innerWidth;

  pwaInstallOverlay.classList.toggle('visible', needInstall);
  rotateOverlay.classList.toggle('visible', !needInstall && isPortrait);
}
updateMobileGate();
window.addEventListener('orientationchange', () => setTimeout(updateMobileGate, 120));

// Multi-touch virtual inputs merged seamlessly with keyboard controls!
const touchInput = {
  steer: 0,      // -1 right .. +1 left
  joyThrottle: 0, // -1 back .. +1 forward
  gas: false,
  brake: false,
  turbo: false,
  up: false,
  down: false
};

// Virtual Analog Joystick (pointer-ID tracked so right-hand buttons work simultaneously!)
const joyZone = document.getElementById('touchJoystick');
const joyKnob = document.getElementById('touchJoystickKnob');
let joyPointerId = null;

function updateJoystickFromPoint(clientX, clientY) {
  const rect = joyZone.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  const nx = dx / maxR; // -1 left, +1 right
  const ny = dy / maxR; // -1 up (forward), +1 down (reverse)
  touchInput.steer = Math.abs(nx) > 0.12 ? -nx : 0;
  touchInput.joyThrottle = Math.abs(ny) > 0.22 ? -ny : 0;
}

function resetJoystick() {
  joyPointerId = null;
  joyKnob.style.transform = 'translate(0px, 0px)';
  touchInput.steer = 0;
  touchInput.joyThrottle = 0;
}

joyZone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  joyPointerId = e.pointerId;
  joyZone.setPointerCapture?.(e.pointerId);
  updateJoystickFromPoint(e.clientX, e.clientY);
});
joyZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointerId) return;
  e.preventDefault();
  updateJoystickFromPoint(e.clientX, e.clientY);
});
joyZone.addEventListener('pointerup', (e) => { if (e.pointerId === joyPointerId) resetJoystick(); });
joyZone.addEventListener('pointercancel', (e) => { if (e.pointerId === joyPointerId) resetJoystick(); });

// Holdable right-hand touch buttons
function bindHoldTouchButton(id, prop) {
  const el = document.getElementById(id);
  if (!el) return;
  const setDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    touchInput[prop] = true;
    el.classList.add('pressed');
    el.setPointerCapture?.(e.pointerId);
  };
  const setUp = (e) => {
    e.preventDefault();
    touchInput[prop] = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('pointerdown', setDown);
  el.addEventListener('pointerup', setUp);
  el.addEventListener('pointercancel', setUp);
  el.addEventListener('lostpointercapture', setUp);
}
bindHoldTouchButton('touchGasBtn', 'gas');
bindHoldTouchButton('touchBrakeBtn', 'brake');
bindHoldTouchButton('touchTurboBtn', 'turbo');
bindHoldTouchButton('touchUpBtn', 'up');
bindHoldTouchButton('touchDownBtn', 'down');

document.getElementById('touchModeBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  if (gameState === 'playing') toggleVehicleMode();
});
document.getElementById('touchHornBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  if (gameState === 'playing') triggerHorn();
});
document.getElementById('touchBridgeBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  if (gameState === 'playing') warpToDrawbridge();
});

// Touch camera drag on open 3D canvas area (ignores joystick/button touches!)
let camTouchId = null;
let lastTouchX = 0, lastTouchY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (gameState !== 'playing' || e.pointerType !== 'touch') return;
  camTouchId = e.pointerId;
  lastTouchX = e.clientX;
  lastTouchY = e.clientY;
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerId !== camTouchId || gameState !== 'playing') return;
  const dx = e.clientX - lastTouchX;
  const dy = e.clientY - lastTouchY;
  lastTouchX = e.clientX;
  lastTouchY = e.clientY;
  camYaw -= dx * 0.0055;
  camPitch = Math.max(0.06, Math.min(1.12, camPitch + dy * 0.0045));
});
window.addEventListener('pointerup', (e) => { if (e.pointerId === camTouchId) camTouchId = null; });
window.addEventListener('pointercancel', (e) => { if (e.pointerId === camTouchId) camTouchId = null; });

function warpToDrawbridge() {
  stopDance();
  mode = 'car';
  if (modeBadge) modeBadge.classList.remove('helico');
  hudMode.textContent = 'Voiture';
  updateMobileModeUI();
  vehicle.root.position.set(0, ROAD_Y + 0.14, 34);
  heading = 0;
  velocityZ = 34; velocityY = 0; camYaw = 0; camPitch = 0.2;
  showToast('Cap sur le pont-levis ouvert — active le turbo !');
}

function updateMobileModeUI() {
  const isHeli = mode === 'zizicoptere';
  if (touchHeliRow) touchHeliRow.classList.toggle('visible', isHeli);
  if (touchModeBtn) touchModeBtn.textContent = isHeli ? 'VOITURE' : 'HÉLICO';
}

function toggleVehicleMode() {
  stopDance();
  mode = mode === 'car' ? 'zizicoptere' : 'car';
  audio.playSwitch(mode === 'zizicoptere');
  if (modeBadge) modeBadge.classList.toggle('helico', mode === 'zizicoptere');
  hudMode.textContent = mode === 'zizicoptere' ? 'Zizicoptère' : 'Voiture';
  updateMobileModeUI();
  showToast(mode === 'zizicoptere'
    ? (isMobile ? 'Zizicoptère activé — utilise MONTER / DESC.' : 'Zizicoptère activé — A monter, E descendre')
    : 'Retour sur le bitume mouillé');
}

function triggerHorn() {
  audio.playHorn();
  vehicle.bodyPivot.position.y = 0.28;
  showToast('POUET POUET !');
}

function cyclePresetInGame() {
  const order = ['mini', 'classic', 'titan'];
  const next = order[(order.indexOf(selectedPresetId) + 1) % order.length];
  stopDance();
  selectZiziPreset(next);
}

function resetPlayer(fullReset = false) {
  stopDance();
  drawbridgeJumpActive = false;
  timeScale = 1.0;
  slowMoBadge.classList.remove('show');

  vehicle.root.position.set(0, ROAD_Y + 0.14, 14);
  heading = Math.PI;
  velocityZ = 0; velocityY = 0;
  camYaw = 0; camPitch = 0.22;
  boost = 100; mode = 'car';
  isAirborne = false; wasOnRamp = false; wasOnBridge = false;

  vehicle.shaftRotor.position.set(0, 0.98, -1.02);
  vehicle.shaftRotor.rotation.set(0, 0, 0);
  vehicle.rotorBlurDisc.visible = false;
  vehicle.flames.visible = false;
  if (modeBadge) modeBadge.classList.remove('helico');
  hudMode.textContent = 'Voiture';

  if (fullReset) {
    score = 0; pinsHit = 0;
    world.spawnCoins(); world.spawnPins();
    hudScore.textContent = `0 / ${world.coins.length} pièces`;
    hudPins.textContent = `0 / ${world.pins.length} quilles`;
  }
}

function startGame() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  audio.init();
  audio.startMusic();
  resetPlayer(false);
  updateMobileModeUI();
  setOverlay('playing');
  if (isMobile) {
    try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch {}
    showToast('Joystick gauche · Gaz/Turbo à droite · Danses en bas');
  } else {
    showToast('1 à 3 : Danses TikTok · C : Modèle · P : Pont-levis');
    safePointerLock();
  }
}

// === UI EVENTS ===
document.getElementById('playBtn').onclick = () => {
  audio.init();
  audio.startMusic();
  if (isMobile) {
    startGame(); // On mobile, jump straight into action with visual touch controls!
  } else {
    setOverlay('controls');
  }
};
document.getElementById('audioOpenBtn').onclick = () => openAudioPanel('menu');
document.getElementById('pauseAudioBtn').onclick = () => openAudioPanel('paused');
document.getElementById('hudAudioBtn').onclick = () => openAudioPanel('playing');
document.getElementById('audioCloseBtn').onclick = closeAudioPanel;
document.getElementById('audioDoneBtn').onclick = closeAudioPanel;
document.getElementById('controlsOpenBtn').onclick = () => setOverlay('controls');
document.getElementById('controlsBackBtn').onclick = () => setOverlay('menu');
document.getElementById('startGameBtn').onclick = startGame;
document.getElementById('quitBtn').onclick = () => {
  jumpscare.classList.add('visible');
  audio.playJumpscare();
  setTimeout(() => jumpscare.classList.remove('visible'), 1700);
};
document.getElementById('resumeBtn').onclick = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  setOverlay('playing'); safePointerLock();
};
document.getElementById('resetRunBtn').onclick = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  resetPlayer(true); setOverlay('playing'); showToast('C’est reparti sur Pigalle !'); safePointerLock();
};
document.getElementById('quitBtnPause').onclick = () => {
  if (document.pointerLockElement) document.exitPointerLock();
  audio.updateEngine(0, false, false);
  setOverlay('menu'); bestScoreMenu.textContent = bestScore;
};
document.getElementById('pauseBtn').onclick = () => {
  if (gameState !== 'playing') return;
  if (document.pointerLockElement) document.exitPointerLock();
  setOverlay('paused');
};
hudPresetPill.onclick = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  cyclePresetInGame();
};
musicBtn.onclick = () => {
  audio.init(); audio.setMusicEnabled(!audio.musicEnabled);
  musicBtn.textContent = audio.musicEnabled ? 'Musique ON' : 'Musique OFF';
};
muteBtn.onclick = () => {
  audio.init(); audio.setMuted(!audio.muted);
  muteBtn.textContent = audio.muted ? 'Son OFF' : 'Son ON';
};

let isDraggingCam = false;
renderer.domElement.addEventListener('mousedown', () => {
  if (gameState === 'playing') { isDraggingCam = true; safePointerLock(); }
});
window.addEventListener('mouseup', () => { isDraggingCam = false; });
document.addEventListener('mousemove', e => {
  if (gameState === 'playing' && (document.pointerLockElement === renderer.domElement || isDraggingCam)) {
    camYaw -= e.movementX * 0.0028;
    camPitch = Math.max(0.06, Math.min(1.12, camPitch + e.movementY * 0.0024));
  }
});

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (gameState === 'playing') {
    if (k === ' ') {
      e.preventDefault();
      if (!e.repeat) toggleVehicleMode();
    }
    if (k === 'h' && !e.repeat) triggerHorn();
    if (k === 'c' && !e.repeat) cyclePresetInGame();
    if (k === 'r' && !e.repeat) { resetPlayer(false); showToast('Retour Place Blanche'); }
    // Quick teleport right in front of the Open Drawbridge with 'p' (Pont-levis)!
    if (k === 'p' && !e.repeat) {
      warpToDrawbridge();
    }
    // TikTok Dance hotkeys 1..3 (works on both AZERTY top row & numpad!)
    const digitMap = { '1': 0, '&': 0, '2': 1, 'é': 1, '3': 2, '"': 2 };
    if (!e.repeat && digitMap[k] !== undefined && DANCE_TRACKS[digitMap[k]]) {
      triggerDance(DANCE_TRACKS[digitMap[k]]);
    }
  }
  if (k === 'escape') {
    if (gameState === 'audio') closeAudioPanel();
    else if (gameState === 'playing') {
      if (document.pointerLockElement) document.exitPointerLock();
      setOverlay('paused');
    } else if (gameState === 'paused') setOverlay('playing');
    else if (gameState === 'controls') setOverlay('menu');
  }
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  postfx.resize(window.innerWidth, window.innerHeight);
  updateMobileGate();
});

// === COLLISIONS ===
function resolveCollisions(pos) {
  const radius = 2.1;
  for (const b of world.buildings) {
    if (pos.y > b.h + 0.2) continue;
    const dx = pos.x - b.x, dz = pos.z - b.z;
    const px = b.hw + radius - Math.abs(dx), pz = b.hd + radius - Math.abs(dz);
    if (px > 0 && pz > 0) {
      if (px < pz) pos.x += dx > 0 ? px : -px;
      else pos.z += dz > 0 ? pz : -pz;
      velocityZ *= -0.35;
      camShake = Math.max(camShake, 0.32);
    }
  }
  pos.x = Math.max(-225, Math.min(225, pos.x));
  pos.z = Math.max(-225, Math.min(235, pos.z));
}

// === MINIMAP ===
function drawMinimap() {
  const ctx = minimapCtx;
  const w = 116, h = 116, scale = 0.24;
  const cx = w / 2, cy = h / 2;
  const px = vehicle.root.position.x, pz = vehicle.root.position.z;

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, 56, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#18221e'; ctx.fillRect(0, 0, w, h);

  // Lagoon
  ctx.fillStyle = '#195472';
  ctx.beginPath();
  ctx.ellipse(cx + (LAGOON_CENTER.x - px) * scale, cy + (LAGOON_CENTER.z - pz) * scale, LAGOON_RX * scale, LAGOON_RZ * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Boulevards
  ctx.fillStyle = '#3b404d';
  ctx.fillRect(cx - px * scale - 3, 0, 6, h);
  ctx.fillRect(0, cy - pz * scale - 3, w, 6);

  // Moulin Rouge
  ctx.fillStyle = '#ff2255';
  ctx.fillRect(cx + (0 - px) * scale - 4, cy + (-58 - pz) * scale - 3, 8, 6);

  // Police cars pulsing blue/red dots!
  world.policeCars.forEach((pc, idx) => {
    ctx.fillStyle = Math.floor(performance.now() * 0.008 + idx) % 2 === 0 ? '#1177ff' : '#ff2244';
    ctx.beginPath();
    ctx.arc(cx + (pc.mesh.position.x - px) * scale, cy + (pc.mesh.position.z - pz) * scale, 3.0, 0, Math.PI * 2);
    ctx.fill();
  });

  // Coins & Pins
  ctx.fillStyle = '#ffcc3d';
  for (const c of world.coins) {
    if (c.collected) continue;
    ctx.beginPath();
    ctx.arc(cx + (c.mesh.position.x - px) * scale, cy + (c.mesh.position.z - pz) * scale, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(cx, cy);
  ctx.rotate(-heading);
  ctx.fillStyle = '#ff8fab';
  ctx.beginPath(); ctx.moveTo(0, 6.5); ctx.lineTo(-4.5, -5); ctx.lineTo(4.5, -5); ctx.closePath(); ctx.fill();
  ctx.restore();
}

// === MAIN LOOP ===
const clock = new THREE.Clock();
let elapsed = 0;
let fpsCount = 0, fpsLast = performance.now();

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);

  // Smooth bullet-time slow-motion scaling during the Open Drawbridge jump!
  const targetTimeScale = drawbridgeJumpActive ? 0.28 : 1.0;
  timeScale = THREE.MathUtils.lerp(timeScale, targetTimeScale, Math.min(1, rawDt * 7.5));
  const dt = rawDt * timeScale;
  elapsed += dt;

  const now = performance.now();
  fpsCount++;
  if (now - fpsLast >= 600) {
    fpsPill.textContent = `${Math.round((fpsCount * 1000) / (now - fpsLast))} FPS`;
    fpsCount = 0; fpsLast = now;
  }

  const policeProx = world.updateWorld(dt, elapsed, vehicle.root.position, gameState === 'playing');

  // Coins & Rings
  for (const c of world.coins) {
    if (c.collected) continue;
    c.mesh.rotation.y += 2.3 * dt;
    c.mesh.position.y = c.baseY + Math.sin(elapsed * 3.4 + c.phase) * 0.42;
  }
  for (const r of world.boostRings) {
    r.mesh.rotation.z += 1.4 * dt;
    if (r.cooldown > 0) r.cooldown -= dt;
  }

  // Bowling pins
  for (const p of world.pins) {
    if (!p.hit) continue;
    p.vy -= 28 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    p.mesh.rotation.x += p.rx * dt;
    p.mesh.rotation.z += p.rz * dt;
    const floorY = getTerrainHeight(p.mesh.position.x, p.mesh.position.z) + 0.4;
    if (p.mesh.position.y < floorY) {
      p.mesh.position.y = floorY; p.vy *= -0.35;
      p.vx *= 0.91; p.vz *= 0.91; p.rx *= 0.91; p.rz *= 0.91;
    }
  }

  // Update rising firework rockets!
  fwLight.intensity = THREE.MathUtils.lerp(fwLight.intensity, 0, Math.min(1, rawDt * 6));
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const fw = fireworks[i];
    fw.mesh.position.y += fw.vy * rawDt;
    if (Math.random() < 0.45) {
      emitParticle(fw.mesh.position, { color: fw.entry.hex, scale: 0.42, vy: -2, life: 0.28, opacity: 0.85 });
    }
    if (fw.mesh.position.y >= fw.targetY) {
      explodeFirework(fw.mesh.position.clone(), fw.entry);
      scene.remove(fw.mesh);
      fireworks.splice(i, 1);
    }
  }

  // Particles (spray, dust, leaves, bouncing sparks, HDR firework bursts!)
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      if (!p.sharedMat) p.mesh.material.dispose();
      particles.splice(i, 1);
      continue;
    }
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;

    if (p.kind === 'firework') {
      p.vy -= 8.5 * dt;
      p.vx *= Math.pow(0.28, dt);
      p.vz *= Math.pow(0.28, dt);
      const frac = Math.max(0.05, p.life / p.maxLife);
      p.mesh.scale.setScalar(frac * 1.35);
    } else if (p.kind === 'spark') {
      p.vy -= 24 * dt;
      p.mesh.lookAt(p.mesh.position.x + p.vx, p.mesh.position.y + p.vy, p.mesh.position.z + p.vz);
      const fy = getDrivableSurface(p.mesh.position.x, p.mesh.position.z).y + 0.15;
      if (p.mesh.position.y < fy) {
        p.mesh.position.y = fy;
        p.vy *= -0.52;
        p.vx *= 0.8; p.vz *= 0.8;
      }
    } else if (p.kind === 'spray') {
      p.vy -= 14 * dt;
      p.mesh.scale.addScalar(dt * 0.5);
    } else if (p.kind === 'leaf') {
      p.vy -= 5.8 * dt;
      p.mesh.rotation.x += p.spin * dt;
      p.mesh.rotation.y += p.spin * 0.7 * dt;
    } else {
      p.mesh.scale.addScalar(dt * 1.4);
    }
    if (!p.sharedMat) p.mesh.material.opacity = (p.life / p.maxLife) * p.baseOpacity;
  }

  let speedFactor = 0;
  let motionStrength = 0.0;

  if (gameState === 'menu' || gameState === 'controls' || gameState === 'audio') {
    // Low grazing menu camera showing wet road puddle reflections, 5° pink-orange sunset & Moulin Rouge!
    vehicle.root.position.set(3.4, ROAD_Y + 0.14 + Math.sin(elapsed * 2.2) * 0.06, -8.5);
    vehicle.root.rotation.set(0, -0.45 + Math.sin(elapsed * 0.65) * 0.22, 0);
    vehicle.bodyPivot.rotation.set(0, 0, Math.sin(elapsed * 2.2) * 0.03);
    vehicle.wheels.forEach(w => (w.rotation.x += 1.4 * dt));
    vehicle.shaftRotor.position.set(0, 0.98, -1.02);
    vehicle.shaftRotor.rotation.set(0, Math.sin(elapsed * 1.4) * 0.2, 0);
    vehicle.rotorBlurDisc.visible = false;
    vehicle.headlightBeams.visible = true;
    vehicle.contactAO.visible = true;
    vehicle.pupils.forEach(p => {
      p.mesh.position.x = p.baseX + Math.sin(elapsed * 3.6) * 0.06;
      p.mesh.position.y = p.baseY + Math.cos(elapsed * 2.8) * 0.04;
    });

    camera.fov = 57;
    camera.updateProjectionMatrix();
    camera.position.set(-2.4 + Math.sin(elapsed * 0.3) * 0.7, 2.85, 3.6 + Math.cos(elapsed * 0.3) * 0.5);
    camera.lookAt(0.8, 3.6, -24.0);
    audio.updateEngine(0, false, false);
  } else if (gameState === 'playing') {
    if (rampLaunchCooldown > 0) rampLaunchCooldown -= dt;

    // === AUDIO-SYNCED TIKTOK DANCE EMOTE MODE + FIREWORKS & CONCERT LIGHT SHOW ===
    if (activeDance) {
      danceTimer -= rawDt;
      const danceElapsed = activeDance.duration - danceTimer;
      const metrics = audio.getDanceMetrics(danceElapsed);
      const { cameraView } = vehicle.applyDanceAnimation(activeDance.id, metrics, rawDt);

      // Launch celebratory 3D HDR fireworks in the Pigalle sky!
      fireworkTimer -= rawDt;
      if (fireworkTimer <= 0) {
        launchFirework(vehicle.root.position);
        fireworkTimer = 0.65 + Math.random() * 0.55;
      }

      // Beat-triggered disco confetti shower!
      danceConfettiTimer += rawDt;
      const confRate = metrics.kick > 0.35 ? 0.04 : 0.1;
      if (danceConfettiTimer > confRate) {
        danceConfettiTimer = 0;
        const a = Math.random() * Math.PI * 2;
        emitParticle(
          vehicle.root.position.clone().add(new THREE.Vector3(Math.cos(a) * 2.2, 4.4, Math.sin(a) * 2.2)),
          { kind: 'leaf', color: rainbow[Math.floor(Math.random() * rainbow.length)], vy: 1.8 + metrics.bass * 2.5, life: 1.1, opacity: 1.0 }
        );
      }

      // Camera choreography synced to the song phase & live bass (frames whole Zizi + Pigalle sky fireworks!)
      let camDirAngle = heading + Math.PI + Math.sin(metrics.currentTime * 1.1) * 0.42;
      let camDist = 9.8;
      let camH = 2.6;
      let lookY = 3.2;

      if (cameraView === 'twerk-rear') {
        camDirAngle = heading + Math.PI + 0.34 + Math.sin(metrics.currentTime * 2.4) * 0.32;
        camDist = 9.2 - metrics.kick * 0.6;
        camH = 2.1 + metrics.bass * 0.25;
        lookY = 2.8;
      } else if (cameraView === 'twerk-rear-close') {
        camDirAngle = heading + Math.PI + Math.sin(metrics.currentTime * 4.5) * 0.50;
        camDist = 8.4 - metrics.kick * 0.7;
        camH = 2.0 + metrics.kick * 0.28;
        lookY = 2.6;
      } else if (cameraView === 'front-punch') {
        camDirAngle = heading + Math.PI + Math.sin(metrics.currentTime * 2.4) * 0.32;
        camDist = 9.2 - metrics.kick * 1.0;
        camH = 2.5;
      } else if (cameraView === 'orbit-fast') {
        camDirAngle = heading + Math.PI + metrics.currentTime * 1.9;
        camDist = 9.8 - metrics.kick * 0.85;
        camH = 2.8 + Math.sin(metrics.currentTime * 3) * 0.5;
      } else if (cameraView === 'front-smooth') {
        camDirAngle = heading + Math.PI + Math.sin(metrics.currentTime * 0.95) * 0.52;
        camDist = 9.6 - metrics.bass * 0.45;
        camH = 2.6;
      }

      const dCam = new THREE.Vector3(
        vehicle.root.position.x + Math.sin(camDirAngle) * camDist,
        vehicle.root.position.y + camH,
        vehicle.root.position.z + Math.cos(camDirAngle) * camDist
      );

      camera.position.lerp(dCam, Math.min(1, 8.0 * rawDt));
      camera.lookAt(vehicle.root.position.x, vehicle.root.position.y + lookY, vehicle.root.position.z);
      camera.fov = THREE.MathUtils.lerp(camera.fov, 54 - metrics.kick * 4.0, 8 * rawDt);
      camera.updateProjectionMatrix();

      // Any movement key or mobile joystick/gas cancels dance early, or auto-finishes when song ends
      if (danceTimer <= 0 || keys['z'] || keys['w'] || keys['s'] || touchInput.gas || touchInput.brake || Math.abs(touchInput.joyThrottle) > 0.35) {
        stopDance();
      }
      audio.updateEngine(0, false, false);
      drawMinimap();
    } else {
      // === NORMAL DRIVING / ZIZICOPTÈRE FLIGHT (Keyboard + Mobile Touch Controls!) ===
      const P = vehicle.preset;
      const kbForward = (keys['z'] || keys['w']) ? 1 : 0;
      const kbBackward = keys['s'] ? 1 : 0;
      const kbLeft = (keys['q'] || (keys['a'] && mode === 'car')) ? 1 : 0;
      const kbRight = keys['d'] ? 1 : 0;

      const forward = (kbForward || touchInput.gas || touchInput.joyThrottle > 0.22) ? 1 : 0;
      const backward = (kbBackward || touchInput.brake || touchInput.joyThrottle < -0.22) ? 1 : 0;
      const boosting = Boolean(keys['shift'] || touchInput.turbo) && boost > 1;

      vehicle.bodyPivot.position.y = THREE.MathUtils.lerp(vehicle.bodyPivot.position.y, 0, 10 * dt);

      if (boosting && (forward || backward)) boost = Math.max(0, boost - 28 * P.boostDrainMult * dt);
      else boost = Math.min(100, boost + 18 * dt);
      boostFill.style.transform = `scaleX(${boost / 100})`;
      boostPct.textContent = `${Math.round(boost)}\u00A0%`;
      vehicle.flames.visible = boosting && (forward || backward);
      speedLines.classList.toggle('active', boosting && Math.abs(velocityZ) > 30);

      // Speed calibrated to 95 km/h normal -> 155 km/h turbo (speedKmh = velocityZ * 3.1)
      let inputThrottle = kbForward - kbBackward;
      if (touchInput.gas) inputThrottle = 1;
      else if (touchInput.brake) inputThrottle = -1;
      else if (Math.abs(touchInput.joyThrottle) > 0.22) inputThrottle = touchInput.joyThrottle;

      const maxSpeed = mode === 'zizicoptere'
        ? (boosting ? P.turboSpeed * 1.05 : P.cruiseSpeed * 1.15)
        : (boosting ? P.turboSpeed : P.cruiseSpeed);
      const accel = (boosting ? 44 : 26) * P.accelMult;

      if (Math.abs(inputThrottle) > 0.05) velocityZ += inputThrottle * accel * dt;
      else velocityZ *= Math.pow(0.24, dt);
      velocityZ = Math.max(-maxSpeed * 0.5, Math.min(maxSpeed, velocityZ));

      const steerInput = THREE.MathUtils.clamp((kbLeft - kbRight) + touchInput.steer, -1, 1);
      const turnSpeed = (mode === 'zizicoptere' ? 2.45 : 2.35 * (0.45 + 0.55 * Math.min(1, Math.abs(velocityZ) / 14))) * P.turnMult;
      const dirSign = (mode === 'car' && velocityZ < -0.5) ? -1 : 1;
      heading += steerInput * turnSpeed * dirSign * dt;

      vehicle.pupils.forEach((p, idx) => {
        const tx = p.baseX + steerInput * 0.09 + (idx === 0 ? 0.03 : -0.03) * (boosting ? 1.5 : 0);
        p.mesh.position.x = THREE.MathUtils.lerp(p.mesh.position.x, tx, 10 * dt);
        p.mesh.position.y = THREE.MathUtils.lerp(p.mesh.position.y, p.baseY + (boosting ? 0.04 : 0), 10 * dt);
      });

      vehicle.root.position.x += Math.sin(heading) * velocityZ * dt;
      vehicle.root.position.z += Math.cos(heading) * velocityZ * dt;
      vehicle.root.rotation.y = heading;

      const surface = getDrivableSurface(vehicle.root.position.x, vehicle.root.position.z);
      const groundY = surface.onWater ? WATER_Y - 0.15 : surface.y + 0.12;

      if (mode === 'car') {
        vehicle.shaftRotor.position.y = THREE.MathUtils.lerp(vehicle.shaftRotor.position.y, 0.98, 9 * dt);
        vehicle.shaftRotor.position.z = THREE.MathUtils.lerp(vehicle.shaftRotor.position.z, -1.02, 9 * dt);
        vehicle.shaftRotor.rotation.x = THREE.MathUtils.lerp(vehicle.shaftRotor.rotation.x, 0, 10 * dt);
        const curA = ((vehicle.shaftRotor.rotation.y % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
        vehicle.shaftRotor.rotation.y = THREE.MathUtils.lerp(curA, 0, 10 * dt);
        vehicle.rotorBlurDisc.visible = false;
        vehicle.headlightBeams.visible = true;

        // Climbing either a regular Ramp OR the raised OPEN DRAWBRIDGE leaf!
        const onSlopedDeck = surface.onRamp || surface.onBridge;
        if (onSlopedDeck && vehicle.root.position.y <= groundY + 1.0 && velocityY <= 2) {
          vehicle.root.position.y = groundY;
          velocityY = 0;
          isAirborne = false;

          // If we just landed from the Drawbridge Bullet-Time Jump onto the far bridge leaf -> SPARKS SHOWER!!
          if (drawbridgeJumpActive && surface.onBridge) {
            drawbridgeJumpActive = false;
            slowMoBadge.classList.remove('show');
            camShake = 0.55;
            audio.playSparksCrash();
            emitSparksShower(vehicle.root.position, heading, 62);
            showToast('Saut du pont-levis réussi !');
          }

          wasOnRamp = surface.onRamp;
          wasOnBridge = surface.onBridge;
          lastLaunchSlope = surface.onBridge ? surface.bridge.slopeAngle : surface.ramp.slopeAngle;

          // Launch off the Open Drawbridge tip! -> ACTIVATE BULLET-TIME SLOW-MO!
          if (surface.onBridge && surface.bridge.nearLip && rampLaunchCooldown <= 0 && Math.abs(velocityZ) > 14) {
            const alignedOut = Math.cos(heading) * surface.bridge.dirZ > 0.35;
            if (alignedOut) {
              velocityZ = Math.max(velocityZ, 38); // Ensure dramatic leap across the 32m gap!
              velocityY = 15.5 + Math.abs(velocityZ) * Math.sin(surface.bridge.slopeAngle) * 0.65;
              isAirborne = true;
              drawbridgeJumpActive = true;
              rampLaunchCooldown = 1.2;
              camShake = 0.28;
              slowMoBadge.classList.add('show');
              audio.playSlowMoWhoosh();
              showToast('PONT-LEVIS OUVERT — RALENTI CINÉMA !');
            }
          } else if (surface.onRamp && surface.ramp.nearLip && rampLaunchCooldown <= 0 && Math.abs(velocityZ) > 12) {
            velocityY = 14 + Math.abs(velocityZ) * Math.sin(surface.ramp.slopeAngle) * 1.45;
            isAirborne = true;
            rampLaunchCooldown = 0.8;
            camShake = 0.24;
            audio.playBoing();
            showToast('BOING ! ENVOL PARISIEN !');
          }
        } else {
          // Drove off top edge of drawbridge or ramp at speed
          if (wasOnBridge && surface.bridge.inGap && rampLaunchCooldown <= 0 && Math.abs(velocityZ) > 12) {
            velocityZ = Math.max(velocityZ, 38);
            velocityY = Math.max(velocityY, 15.5);
            isAirborne = true;
            drawbridgeJumpActive = true;
            rampLaunchCooldown = 1.2;
            slowMoBadge.classList.add('show');
            audio.playSlowMoWhoosh();
            showToast('PONT-LEVIS OUVERT — RALENTI CINÉMA !');
          } else if (wasOnRamp && rampLaunchCooldown <= 0 && Math.abs(velocityZ) > 10) {
            velocityY = Math.max(velocityY, 12 + Math.abs(velocityZ) * Math.sin(lastLaunchSlope) * 1.3);
            isAirborne = true;
            rampLaunchCooldown = 0.7;
            audio.playBoing();
          }
          wasOnRamp = false;
          wasOnBridge = false;

          if (isAirborne || vehicle.root.position.y > groundY + 0.14) {
            velocityY -= 27 * dt;
            vehicle.root.position.y += velocityY * dt;
            if (vehicle.root.position.y <= groundY) {
              vehicle.root.position.y = groundY;
              const wasSlowMo = drawbridgeJumpActive;
              drawbridgeJumpActive = false;
              slowMoBadge.classList.remove('show');
              if (wasSlowMo || velocityY < -9) {
                camShake = wasSlowMo ? 0.55 : 0.34;
                if (wasSlowMo && !surface.onWater) {
                  audio.playSparksCrash();
                  emitSparksShower(vehicle.root.position, heading, 64);
                  showToast('Atterrissage en gerbe d’étincelles !');
                } else {
                  emitWetWheelSpray(vehicle.root.position, heading, Math.abs(velocityZ) + 14, false, surface.onWetRoad, surface.onWater, 3);
                  showToast(surface.onWater ? 'SPLASH DANS LA LAGUNE !' : 'BOUM ! ATTERRISSAGE !');
                }
              }
              velocityY = 0;
              isAirborne = false;
            }
          } else {
            vehicle.root.position.y = THREE.MathUtils.lerp(vehicle.root.position.y, groundY, Math.min(1, 18 * dt));
            velocityY = 0;
          }
        }

        vehicle.wheels.forEach(w => (w.rotation.x += (velocityZ / 0.52) * dt));

        // Pitch along slope / drawbridge / airborne arc
        let targetPitch = -inputThrottle * 0.05;
        if (surface.onBridge) {
          targetPitch = -Math.cos(heading) * surface.bridge.dirZ * surface.bridge.slopeAngle;
        } else if (surface.onRamp) {
          const align = Math.sin(heading) * surface.ramp.dirX + Math.cos(heading) * surface.ramp.dirZ;
          targetPitch = -align * surface.ramp.slopeAngle;
        } else if (!isAirborne) {
          const n = getSurfaceNormal(vehicle.root.position.x, vehicle.root.position.z);
          targetPitch = (n.x * Math.sin(heading) + n.z * Math.cos(heading)) * 0.7 - inputThrottle * 0.045;
        } else {
          targetPitch = THREE.MathUtils.clamp(-velocityY * 0.022, -0.38, 0.38);
        }
        vehicle.bodyPivot.rotation.x = THREE.MathUtils.lerp(vehicle.bodyPivot.rotation.x, targetPitch, 9 * dt);
        vehicle.bodyPivot.rotation.z = THREE.MathUtils.lerp(vehicle.bodyPivot.rotation.z, steerInput * 0.1 * Math.min(1, Math.abs(velocityZ) / 18), 8 * dt);

        const clearance = Math.max(0, vehicle.root.position.y - groundY);
        vehicle.contactAO.visible = clearance < 6;
        vehicle.contactAO.material.opacity = Math.max(0, 0.78 - clearance * 0.14);

        // Fine water spray droplets behind all 4 wheels on the wet boulevard!
        wheelSprayTimer += dt;
        const sprayRate = boosting ? 0.022 : (Math.abs(velocityZ) > 14 ? 0.045 : 0.11);
        if (!isAirborne && Math.abs(velocityZ) > 4.0 && wheelSprayTimer >= sprayRate) {
          wheelSprayTimer = 0;
          emitWetWheelSpray(vehicle.root.position, heading, velocityZ, boosting, surface.onWetRoad, surface.onWater, boosting ? 2 : 1);
        }
      } else {
        // === ZIZICOPTÈRE MODE ===
        drawbridgeJumpActive = false;
        slowMoBadge.classList.remove('show');
        wasOnRamp = false; wasOnBridge = false; isAirborne = true;

        vehicle.shaftRotor.position.y = THREE.MathUtils.lerp(vehicle.shaftRotor.position.y, 1.58, 8 * dt);
        vehicle.shaftRotor.position.z = THREE.MathUtils.lerp(vehicle.shaftRotor.position.z, -1.35, 8 * dt);
        vehicle.shaftRotor.rotation.x = THREE.MathUtils.lerp(vehicle.shaftRotor.rotation.x, 0, 8 * dt);
        vehicle.shaftRotor.rotation.y += (boosting ? 34 : 21) * dt;
        vehicle.rotorBlurDisc.visible = true;
        vehicle.rotorBlurDisc.rotation.z += 12 * dt;
        vehicle.headlightBeams.visible = true;

        const targetVy = ((keys['a'] || touchInput.up) ? 21 : 0) - ((keys['e'] || touchInput.down) ? 21 : 0);
        velocityY = THREE.MathUtils.lerp(velocityY, targetVy, 5 * dt);
        vehicle.root.position.y = Math.max(groundY + 0.35, Math.min(98, vehicle.root.position.y + velocityY * dt));
        vehicle.bodyPivot.rotation.x = THREE.MathUtils.lerp(vehicle.bodyPivot.rotation.x, (velocityZ / maxSpeed) * 0.22, 6 * dt);
        vehicle.bodyPivot.rotation.z = THREE.MathUtils.lerp(vehicle.bodyPivot.rotation.z, steerInput * 0.22, 6 * dt);

        const clearance = Math.max(0, vehicle.root.position.y - groundY);
        vehicle.contactAO.visible = clearance < 8;
        vehicle.contactAO.material.opacity = Math.max(0, 0.72 - clearance * 0.09);

        wheelSprayTimer += dt;
        if (clearance < 8 && wheelSprayTimer > 0.06) {
          wheelSprayTimer = 0;
          const a = Math.random() * Math.PI * 2, r = 1.6 + Math.random() * 2.4;
          emitParticle(
            new THREE.Vector3(vehicle.root.position.x + Math.cos(a) * r, groundY + 0.15, vehicle.root.position.z + Math.sin(a) * r),
            { kind: 'spray', color: 0xdbeeff, scale: 1.1, vx: Math.cos(a) * 5.5, vy: 1.5, vz: Math.sin(a) * 5.5, life: 0.5 }
          );
        }
      }

      resolveCollisions(vehicle.root.position);

      // Bowling pins (scaled by vehicle torqueKnock — Titan sends them into orbit!)
      for (const p of world.pins) {
        if (p.hit) continue;
        const dx = vehicle.root.position.x - p.mesh.position.x;
        const dz = vehicle.root.position.z - p.mesh.position.z;
        if (Math.hypot(dx, dz) < 3.2 && Math.abs(vehicle.root.position.y - p.mesh.position.y) < 4.2) {
          p.hit = true;
          pinsHit++;
          const push = Math.max(18, Math.abs(velocityZ) * 1.25) * vehicle.preset.torqueKnock;
          p.vx = (p.mesh.position.x - vehicle.root.position.x) * 4.5 + Math.sin(heading) * push;
          p.vz = (p.mesh.position.z - vehicle.root.position.z) * 4.5 + Math.cos(heading) * push;
          p.vy = (14 + Math.random() * 10) * Math.min(1.4, vehicle.preset.torqueKnock);
          p.rx = (Math.random() - 0.5) * 18; p.rz = (Math.random() - 0.5) * 18;
          camShake = Math.max(camShake, 0.22);
          audio.playPinHit();
          hudPins.textContent = `${pinsHit} / ${world.pins.length} quilles`;
          for (let k = 0; k < 5; k++) emitParticle(p.mesh.position, { color: rainbow[k % rainbow.length], scale: 0.9, vy: 4 + Math.random() * 3 });
          if (pinsHit === world.pins.length) { audio.playVictory(); showToast('STRIKE ABSOLU À PIGALLE !'); }
          else if (pinsHit % 3 === 0) showToast('STRIKE À PIGALLE !');
        }
      }

      // Sky neon boost rings
      for (const r of world.boostRings) {
        if (r.cooldown > 0) continue;
        if (vehicle.root.position.distanceTo(r.mesh.position) < 7.4) {
          r.cooldown = 3; boost = 100; velocityZ = Math.max(velocityZ, P.turboSpeed);
          camShake = 0.25; audio.playRing(); showToast('HYPER-BOOST CÉLESTE !');
        }
      }

      // Coins
      for (const c of world.coins) {
        if (c.collected) continue;
        if (vehicle.root.position.distanceTo(c.mesh.position) < 3.6) {
          c.collected = true; c.mesh.visible = false; score++;
          if (score > bestScore) { bestScore = score; localStorage.setItem('zizi_best_score', String(bestScore)); }
          hudScore.textContent = `${score} / ${world.coins.length} pièces`;
          audio.playCoin();
          for (let k = 0; k < 6; k++) emitParticle(c.mesh.position, { color: 0xffcc3d, scale: 0.9, vy: 2.5 + Math.random() * 2.5 });
          if (score === world.coins.length) { audio.playVictory(); showToast('TOUTES LES PIÈCES ! ROI DE PARIS !'); }
        }
      }

      // Speed telemetry (95 -> 155 km/h) & FOV widening (57° -> 65°)!
      const kmh = Math.round(Math.abs(velocityZ) * 3.1);
      speedVal.textContent = kmh;
      altVal.textContent = Math.max(0, Math.round(vehicle.root.position.y));

      const speedNorm = THREE.MathUtils.clamp((kmh - 95) / 60, 0, 1); // 0 below 95 km/h -> 1 at 155 km/h
      const targetFov = drawbridgeJumpActive ? 67 : (57 + speedNorm * 8.0); // EXACTLY 57° -> 65°!
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 6 * rawDt);
      camera.updateProjectionMatrix();

      speedFactor = Math.min(1, kmh / 155);
      motionStrength = boosting ? 1.05 : (0.35 + speedFactor * 0.55);
      audio.updateEngine(speedFactor, mode === 'zizicoptere', true, boosting, policeProx, timeScale);

      // Camera: dramatic cinematic side-angle swing during Drawbridge Slow-Mo jump!
      const extraYaw = drawbridgeJumpActive ? 0.58 : 0;
      const followAngle = heading + camYaw + extraYaw;
      const dist = drawbridgeJumpActive ? 15.5 : (mode === 'zizicoptere' ? 14.5 : 11.4);
      const desiredCam = new THREE.Vector3(
        vehicle.root.position.x - Math.sin(followAngle) * dist * Math.cos(camPitch),
        Math.max(groundY + 1.5, vehicle.root.position.y + 2.5 + dist * Math.sin(camPitch)),
        vehicle.root.position.z - Math.cos(followAngle) * dist * Math.cos(camPitch)
      );
      camera.position.lerp(desiredCam, 1 - Math.pow(0.004, rawDt));

      if (camShake > 0) {
        camera.position.x += (Math.random() - 0.5) * camShake;
        camera.position.y += (Math.random() - 0.5) * camShake;
        camShake = Math.max(0, camShake - rawDt * 1.4);
      }
      camera.lookAt(vehicle.root.position.clone().add(new THREE.Vector3(0, 1.5, 0)));

      sun.target.position.set(vehicle.root.position.x, 0, vehicle.root.position.z);
      sun.position.copy(sun.target.position).addScaledVector(sunDir, 190);
      drawMinimap();
    }
  } else {
    audio.updateEngine(0, false, false);
  }

  // === PASS 1: PLANAR MIRROR REFLECTIONS ===
  // Wet road mirror reflection (when on/near Pigalle & Châtelet avenues)
  if (camera.position.z < 92 || camera.position.z > 172) {
    world.wetRoad.renderRoadReflection(renderer, scene, camera);
  }
  // Lagoon water planar reflection (when looking at / flying over the Lagoon & Drawbridge!)
  if (camera.position.z > 32) {
    world.lagoon.renderReflection(renderer, scene, camera);
  }

  // === PASS 2: HDR SCENE + 16-SAMPLE MOTION BLUR + BLOOM HALO + ACES CINEMA GRADING ===
  const slowMoGlow = THREE.MathUtils.clamp((1.0 - timeScale) / 0.72, 0, 1);
  postfx.render(scene, camera, speedFactor, motionStrength, slowMoGlow);
}

animate();
