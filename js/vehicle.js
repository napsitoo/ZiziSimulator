import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.157.0/build/three.module.js';
import { createContactAOTexture } from './textures.js';

// === 3 PLAYABLE ZIZI BUILDS (Sports-car tuner archetypes!) ===
export const ZIZI_PRESETS = {
  mini: {
    id: 'mini',
    name: 'Le Mini-Turbo',
    tag: 'Petit & Surpuissant',
    desc: 'Format compact jaune-or, accélération fusée, 165 km/h en turbo.',
    bodyColor: 0xffd23f,
    headColor: 0xff9f1c,
    accentColor: 0xff427e,
    shaftLen: 2.35,
    shaftRadius: 0.44,
    headRadius: 0.60,
    ballRadius: 0.44,
    cruiseSpeed: 34.0,   // ~105 km/h
    turboSpeed: 53.5,    // ~165 km/h
    accelMult: 1.45,
    turnMult: 1.18,
    boostDrainMult: 0.72,
    torqueKnock: 1.05
  },
  classic: {
    id: 'classic',
    name: 'Le Classique',
    tag: 'Moyen & Équilibré',
    desc: 'Carrosserie blanc-nacré verni, 95 à 155 km/h, tenue de route idéale.',
    bodyColor: 0xfff0f3,
    headColor: 0xffcc3d,
    accentColor: 0xff6b9d,
    shaftLen: 3.30,
    shaftRadius: 0.48,
    headRadius: 0.67,
    ballRadius: 0.50,
    cruiseSpeed: 30.8,   // 95 km/h
    turboSpeed: 50.0,    // 155 km/h
    accelMult: 1.05,
    turnMult: 1.0,
    boostDrainMult: 1.0,
    torqueKnock: 1.15
  },
  titan: {
    id: 'titan',
    name: 'Le Titan',
    tag: 'Grand & Coupleux',
    desc: 'Châssis noir-obsidienne géant, couple monstrueux qui envoie tout valser.',
    bodyColor: 0x1c1e29,
    headColor: 0xffb703,
    accentColor: 0x4cc9f0,
    shaftLen: 4.35,
    shaftRadius: 0.56,
    headRadius: 0.76,
    ballRadius: 0.58,
    cruiseSpeed: 29.8,   // ~92 km/h
    turboSpeed: 48.5,    // ~150 km/h
    accelMult: 1.28,     // huge low-end torque launch!
    turnMult: 0.88,
    boostDrainMult: 0.92,
    torqueKnock: 1.85
  }
};

function createVolumetricBeamMaterial(colorHex = 0xffe4a3) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 0.44 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPosition.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float along = smoothstep(0.0, 0.85, vUv.y);
        float tipFade = smoothstep(1.0, 0.88, vUv.y);
        vec3 viewDir = normalize(vViewPos);
        float edge = pow(abs(dot(normalize(vNormalView), viewDir)), 1.6);
        gl_FragColor = vec4(uColor, along * tipFade * edge * uIntensity);
      }
    `
  });
}

export function buildZizicoptereVehicle(presetId = 'classic') {
  const preset = ZIZI_PRESETS[presetId] || ZIZI_PRESETS.classic;

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // === MESHPHYSICALMATERIAL WITH CLEARCOAT 1.0 + DARK GLOSSY WINDOWS + SKY ENVMAP ===
  const bodyPaintMat = new THREE.MeshPhysicalMaterial({
    color: preset.bodyColor,
    roughness: 0.18,
    metalness: presetId === 'titan' ? 0.35 : 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 1.0,
    envMapIntensity: 1.55
  });

  const headGoldMat = new THREE.MeshPhysicalMaterial({
    color: preset.headColor,
    emissive: 0x3b2000,
    emissiveIntensity: 0.22,
    roughness: 0.10,
    metalness: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.75
  });

  // Dark tinted automotive glass visor/windshield reflecting the pink-orange sunset sky!
  const darkGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0d16,
    roughness: 0.04,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
    envMapIntensity: 2.2
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6fa,
    roughness: 0.05,
    metalness: 0.98,
    envMapIntensity: 1.75
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    roughness: 0.92,
    metalness: 0.02
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35
  });

  const L = preset.shaftLen;
  const R = preset.shaftRadius;
  const HR = preset.headRadius;
  const BR = preset.ballRadius;

  // === STATIONARY BASE: THE TWO SPHERES (NEVER SPIN IN ZIZICOPTÈRE, BOUNCE & TWERK IN ALLÔ DOUDOU!) ===
  const ballsBase = new THREE.Group();
  bodyPivot.add(ballsBase);

  const ballBaseY = BR + 0.38;
  const ballBaseZ = -1.45;
  const ballL = new THREE.Mesh(new THREE.SphereGeometry(BR, 36, 28), bodyPaintMat);
  ballL.position.set(-BR * 1.02, ballBaseY, ballBaseZ);
  ballL.castShadow = true; ballL.receiveShadow = true;
  ballsBase.add(ballL);

  const ballR = new THREE.Mesh(new THREE.SphereGeometry(BR, 36, 28), bodyPaintMat);
  ballR.position.set(BR * 1.02, ballBaseY, ballBaseZ);
  ballR.castShadow = true; ballR.receiveShadow = true;
  ballsBase.add(ballR);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(R * 1.08, 0.10, 16, 32), chromeMat);
  collar.position.set(0, 0.96, -1.05);
  collar.castShadow = true;
  ballsBase.add(collar);

  // Twin chrome exhausts + turbo flames
  const flames = new THREE.Group();
  const flameMatL = new THREE.MeshBasicMaterial({ color: 0xff2a7a });
  const flameMatR = new THREE.MeshBasicMaterial({ color: 0xffd23f });
  [-BR * 0.95, BR * 0.95].forEach((x, idx) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.55, 16), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(x, 0.52, -1.95);
    ballsBase.add(pipe);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.5, 12), idx === 0 ? flameMatL : flameMatR);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(x, 0.52, -2.85);
    flames.add(cone);
  });
  flames.visible = false;
  ballsBase.add(flames);

  // === SHAFT ROTOR ASSEMBLY (Spins 360° in Zizicoptère mode, Stands UPRIGHT in TikTok Dance mode!) ===
  const shaftRotor = new THREE.Group();
  shaftRotor.position.set(0, 0.98, -1.02);
  bodyPivot.add(shaftRotor);

  // Main vernished cylindrical body extending forward along +Z
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.04, R * 0.94, L, 48), bodyPaintMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0, L * 0.48);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  shaftRotor.add(shaft);

  // Dark tinted cockpit windshield / wraparound racing visor on top of shaft (reflects HDRI sky!)
  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(R * 1.55, R * 0.62, L * 0.34),
    darkGlassMat
  );
  windshield.position.set(0, R * 0.86, L * 0.52);
  windshield.rotation.x = 0.22;
  windshield.castShadow = true;
  shaftRotor.add(windshield);

  // Chrome rear racing spoiler strip on shaft
  const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(R * 2.1, 0.08, L * 0.55), chromeMat);
  sideStripe.position.set(0, 0.05, L * 0.46);
  shaftRotor.add(sideStripe);

  // Shiny golden nose / head
  const headZ = L + 0.04;
  const head = new THREE.Mesh(new THREE.SphereGeometry(HR, 48, 36), headGoldMat);
  head.scale.set(1, 0.96, 1.15);
  head.position.set(0, 0, headZ);
  head.castShadow = true;
  shaftRotor.add(head);

  // Giant goofy googly eyes
  const pupils = [];
  [-HR * 0.40, HR * 0.40].forEach(x => {
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(HR * 0.35, 24, 20),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.14 })
    );
    sclera.position.set(x, HR * 0.58, headZ + HR * 0.50);
    shaftRotor.add(sclera);

    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(HR * 0.16, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x0d0f14 })
    );
    pupil.position.set(x, HR * 0.58, headZ + HR * 0.78);
    shaftRotor.add(pupil);
    pupils.push({ mesh: pupil, baseX: x, baseY: HR * 0.58, baseZ: headZ + HR * 0.78 });
  });

  // Royal golden crown
  const crown = new THREE.Group();
  crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.24, 6), headGoldMat));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 6), headGoldMat);
    spike.position.set(Math.cos(a) * 0.24, 0.2, Math.sin(a) * 0.24);
    crown.add(spike);
  }
  crown.position.set(0, HR * 1.08, headZ - 0.15);
  crown.rotation.x = -0.14;
  shaftRotor.add(crown);

  // === CARTOON DANCING ARMS (Pop out during TikTok Dance Emotes!) ===
  const danceArms = new THREE.Group();
  danceArms.position.set(0, 0, L * 0.68);
  danceArms.visible = false;

  function makeArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (R + 0.05), 0, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 1.25, 12), bodyPaintMat);
    arm.rotation.z = side * Math.PI / 2;
    arm.position.set(side * 0.62, 0, 0);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), gloveMat);
    hand.position.set(side * 1.28, 0, 0);
    shoulder.add(arm, hand);
    return shoulder;
  }
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  danceArms.add(leftArm, rightArm);
  shaftRotor.add(danceArms);

  // Headlights + Volumetric light beams
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
  const beamMat = createVolumetricBeamMaterial(0xffe4a3);
  const headlightBeams = new THREE.Group();
  [-HR * 0.46, HR * 0.46].forEach(x => {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 14), lampBulbMat);
    bulb.position.set(x, -0.05, headZ + HR * 0.92);
    shaftRotor.add(bulb);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 17, 24, 1, true), beamMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(x, -0.15, headZ + HR * 0.95 + 8.5);
    headlightBeams.add(cone);
  });
  shaftRotor.add(headlightBeams);

  // Rotor blur disc for Zizicoptère mode
  const rotorBlurDisc = new THREE.Mesh(
    new THREE.RingGeometry(0.7, L + 0.9, 48),
    new THREE.MeshBasicMaterial({
      color: preset.accentColor,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  rotorBlurDisc.rotation.x = -Math.PI / 2;
  rotorBlurDisc.position.set(0, 1.62, -1.35);
  rotorBlurDisc.visible = false;
  bodyPivot.add(rotorBlurDisc);

  // === CONCERT LIGHT SHOW RIG (Sweeping neon laser beams + pulsing floor ring + dual RGB lights!) ===
  const danceLightRig = new THREE.Group();
  danceLightRig.visible = false;
  root.add(danceLightRig);

  const danceSpot = new THREE.PointLight(preset.accentColor, 0, 28, 1.4);
  danceSpot.position.set(0, L + 3.0, 0);
  danceLightRig.add(danceSpot);

  const clubLightL = new THREE.PointLight(0xff2a7a, 0, 32, 1.4);
  clubLightL.position.set(-4.2, 3.2, -1.0);
  const clubLightR = new THREE.PointLight(0x38d9ff, 0, 32, 1.4);
  clubLightR.position.set(4.2, 3.2, -1.0);
  danceLightRig.add(clubLightL, clubLightR);

  // Glowing HDR neon stage ring on the wet pavement under the dancing Zizi!
  const discoRingMat = new THREE.MeshStandardMaterial({
    color: 0xff2a7a,
    emissive: new THREE.Color(0xff2a7a),
    emissiveIntensity: 3.8,
    roughness: 0.2
  });
  const discoRing = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.12, 12, 48), discoRingMat);
  discoRing.rotation.x = Math.PI / 2;
  discoRing.position.set(0, 0.14, -1.1);
  danceLightRig.add(discoRing);

  // 4 Sweeping Volumetric Concert Laser Beams shooting into the sky!
  const laserBeams = [];
  const laserColors = [0xff2a7a, 0xffcc3d, 0x38d9ff, 0xc74dff];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    pivot.position.set(Math.cos(ang) * 4.8, 0.2, -1.1 + Math.sin(ang) * 4.8);
    const lMat = createVolumetricBeamMaterial(laserColors[i]);
    lMat.uniforms.uIntensity.value = 0.22;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.0, 28, 16, 1, true), lMat);
    cone.rotation.x = Math.PI;
    cone.position.y = 14;
    pivot.add(cone);
    danceLightRig.add(pivot);
    laserBeams.push({ pivot, mat: lMat, baseAngle: ang });
  }

  // === WHEELS ===
  const wheels = [];
  const wheelZFront = Math.max(0.75, L * 0.45);
  const wheelX = R + 0.44;
  const wheelOffsets = [
    [-wheelX, 0.52, wheelZFront],
    [wheelX, 0.52, wheelZFront],
    [-wheelX, 0.52, -1.25],
    [wheelX, 0.52, -1.25]
  ];
  wheelOffsets.forEach(([x, y, z]) => {
    const wGroup = new THREE.Group();
    wGroup.position.set(x, y, z);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.38, 32), tireMat);
    tire.rotation.z = Math.PI / 2; tire.castShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.40, 16), chromeMat);
    rim.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.43, 12), headGoldMat);
    hub.rotation.z = Math.PI / 2;
    wGroup.add(tire, rim, hub);
    root.add(wGroup);
    wheels.push(wGroup);
  });

  // Contact AO shadow
  const aoTex = createContactAOTexture();
  const contactAO = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, L + 3.0),
    new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.78, depthWrite: false })
  );
  contactAO.rotation.x = -Math.PI / 2;
  contactAO.position.set(0, 0.06, L * 0.15);
  root.add(contactAO);

  // === AUDIO-REACTIVE TIKTOK CHOREOGRAPHIES (Synced to exact MP3 timestamps + real-time FFT bass/kick!) ===
  function applyDanceAnimation(danceId, metrics, dt) {
    const t = metrics.currentTime;
    const bass = metrics.bass;
    const mid = metrics.mid;
    const kick = metrics.kick;

    danceArms.visible = true;
    danceLightRig.visible = true;
    rotorBlurDisc.visible = false;
    headlightBeams.visible = false;
    wheels.forEach(w => (w.visible = false));

    // Animate sweeping concert laser beams, pulsing neon floor ring & dual RGB lights on the beat!
    const hueA = (t * 0.45) % 1;
    const hueB = (t * 0.45 + 0.5) % 1;
    clubLightL.color.setHSL(hueA, 1.0, 0.56);
    clubLightR.color.setHSL(hueB, 1.0, 0.56);
    clubLightL.intensity = 28 + kick * 42 + bass * 18;
    clubLightR.intensity = 28 + bass * 38 + kick * 22;
    discoRingMat.emissive.setHSL((t * 0.7) % 1, 1.0, 0.55);
    discoRingMat.emissiveIntensity = 2.8 + kick * 4.5;
    const ringScale = 1.0 + kick * 0.16;
    discoRing.scale.set(ringScale, ringScale, 1);

    laserBeams.forEach((lb, idx) => {
      const sway = Math.sin(t * (2.6 + idx * 0.45) + idx * 1.5) * 0.52;
      const tilt = 0.28 + Math.cos(t * 2.1 + idx) * 0.2;
      lb.pivot.rotation.y = lb.baseAngle + sway;
      lb.pivot.rotation.z = tilt;
      lb.mat.uniforms.uColor.value.setHSL((t * 0.5 + idx * 0.25) % 1, 1.0, 0.62);
      lb.mat.uniforms.uIntensity.value = 0.14 + bass * 0.14 + kick * 0.12;
    });

    // Reset sphere defaults each frame before applying choreography-specific bounce
    ballL.position.set(-BR * 1.02, ballBaseY, ballBaseZ);
    ballR.position.set(BR * 1.02, ballBaseY, ballBaseZ);
    ballL.scale.set(1, 1, 1);
    ballR.scale.set(1, 1, 1);
    ballsBase.rotation.set(0, 0, 0);
    ballsBase.position.set(0, 0, 0);

    let cameraView = 'front';

    if (danceId === 'allo-doudou') {
      if (t < 2.55) {
        cameraView = 'front';
        const beat = t * 7.2;
        shaftRotor.position.y = THREE.MathUtils.lerp(shaftRotor.position.y, 1.05, 12 * dt);
        shaftRotor.position.z = THREE.MathUtils.lerp(shaftRotor.position.z, -1.42, 12 * dt);
        shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -Math.PI / 2, 12 * dt);
        shaftRotor.rotation.z = Math.sin(beat) * (0.14 + bass * 0.16);
        shaftRotor.rotation.y = Math.sin(beat * 0.5) * 0.28;
        bodyPivot.position.x = 0;
        bodyPivot.position.y = Math.abs(Math.sin(beat)) * (0.28 + bass * 0.4);
        rightArm.rotation.z = -1.35 + kick * 0.18;
        rightArm.rotation.y = 0.72;
        leftArm.rotation.z = -0.35 + Math.sin(beat) * 0.55;
        leftArm.rotation.y = Math.cos(beat) * 0.35;
        const j = 1 + kick * 0.14;
        ballL.scale.set(j, 1 / Math.sqrt(j), j);
        ballR.scale.set(j, 1 / Math.sqrt(j), j);
        danceSpot.intensity = 24 + kick * 22;
        danceSpot.color.setHex(0xff387d);
      } else {
        const hyper = t >= 8.2;
        cameraView = hyper ? 'twerk-rear-close' : 'twerk-rear';

        const freq = hyper ? 24.0 : 14.5;
        const waveL = Math.sin(t * freq);
        const waveR = Math.sin(t * freq + Math.PI * 0.75);
        const twerkPop = Math.abs(Math.sin(t * freq * 0.5)) * (0.45 + bass * 0.85) + kick * 0.42;

        const amp = hyper ? 0.34 : 0.25;
        const bounceL = Math.max(0, waveL) * (amp + bass * 0.22);
        const bounceR = Math.max(0, waveR) * (amp + bass * 0.22);

        shaftRotor.position.y = THREE.MathUtils.lerp(shaftRotor.position.y, ballBaseY + 0.12 + (bounceL + bounceR) * 0.45, 16 * dt);
        shaftRotor.position.z = THREE.MathUtils.lerp(shaftRotor.position.z, ballBaseZ + 0.30, 14 * dt);
        shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -0.92 - twerkPop * 0.22, 14 * dt);
        shaftRotor.rotation.z = Math.sin(t * (hyper ? 12 : 7)) * 0.18;
        shaftRotor.rotation.y = Math.sin(t * 4.5) * 0.16;

        leftArm.rotation.z = 0.85 + waveL * 0.22;
        rightArm.rotation.z = -0.85 + waveR * 0.22;
        leftArm.rotation.y = -0.45;
        rightArm.rotation.y = 0.45;

        bodyPivot.position.x = Math.sin(t * (hyper ? 10 : 5)) * 0.35;
        bodyPivot.position.y = 0.28 + twerkPop * 0.45;

        const sqL = Math.min(0.42, (Math.abs(waveL) * 0.20 + kick * 0.22) * (hyper ? 1.35 : 1.0));
        const sqR = Math.min(0.42, (Math.abs(waveR) * 0.20 + kick * 0.22) * (hyper ? 1.35 : 1.0));

        ballL.position.set(-BR * (1.0 + sqL * 0.2), ballBaseY + bounceL * 1.15, ballBaseZ - bounceL * 0.32);
        ballR.position.set(BR * (1.0 + sqR * 0.2), ballBaseY + bounceR * 1.15, ballBaseZ - bounceR * 0.32);
        ballL.scale.set(1 + sqL, 1 - sqL * 0.65, 1 + sqL * 0.9);
        ballR.scale.set(1 + sqR, 1 - sqR * 0.65, 1 + sqR * 0.9);
        ballsBase.rotation.set(0, 0, (waveL - waveR) * 0.12);

        danceSpot.intensity = 30 + kick * 30;
        danceSpot.color.setHSL((t * (hyper ? 1.8 : 0.85)) % 1, 0.95, 0.58);
      }
    } else if (danceId === 'hush-hush') {
      // HUSH HUSH HUSH — Punchy 10-second cut!
      shaftRotor.position.y = THREE.MathUtils.lerp(shaftRotor.position.y, 1.05, 12 * dt);
      shaftRotor.position.z = THREE.MathUtils.lerp(shaftRotor.position.z, -1.42, 12 * dt);

      if (t < 2.15) {
        cameraView = 'front';
        shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -Math.PI / 2 + 0.24, 8 * dt);
        shaftRotor.rotation.y = Math.sin(t * 2.8) * 0.38;
        shaftRotor.rotation.z = 0.08;
        bodyPivot.position.set(0, 0, 0);
        leftArm.rotation.set(0, 0.6, 0.9);
        rightArm.rotation.set(0, -0.6, -0.9);
        danceSpot.intensity = 18;
        danceSpot.color.setHex(0x3a6cff);
      } else if (t < 4.0) {
        cameraView = 'front-punch';
        const snap = Math.sign(Math.sin((t - 2.15) * 14.5));
        shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -Math.PI / 2, 18 * dt);
        shaftRotor.rotation.z = snap * (0.24 + kick * 0.16);
        shaftRotor.rotation.y = snap * 0.35;
        bodyPivot.position.x = snap * 0.32;
        bodyPivot.position.y = kick * 0.52;
        rightArm.rotation.set(0, 0.9, -1.42);
        leftArm.rotation.set(0, 0, -0.6 + snap * 0.85);
        danceSpot.intensity = 30 + kick * 28;
        danceSpot.color.setHex(0xff2a7a);
      } else if (t < 7.2) {
        cameraView = 'front-punch';
        const step = t * 17.2;
        shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -Math.PI / 2, 14 * dt);
        shaftRotor.rotation.z = Math.sin(step * 0.5) * (0.26 + bass * 0.18);
        shaftRotor.rotation.y = Math.sin(step * 0.25) * 0.65;
        bodyPivot.position.x = Math.sin(step * 0.5) * 0.72;
        bodyPivot.position.y = Math.abs(Math.sin(step)) * (0.38 + bass * 0.55);
        ballL.position.y = ballBaseY + Math.max(0, Math.sin(step)) * 0.38;
        ballR.position.y = ballBaseY + Math.max(0, -Math.sin(step)) * 0.38;
        leftArm.rotation.z = Math.sin(step) * 1.15;
        rightArm.rotation.z = -Math.sin(step) * 1.15;
        leftArm.rotation.y = Math.cos(step) * 0.5;
        rightArm.rotation.y = -Math.cos(step) * 0.5;
        danceSpot.intensity = 34 + kick * 28;
        danceSpot.color.setHSL((t * 1.2) % 1, 0.95, 0.58);
      } else {
        cameraView = 'orbit-fast';
        const fast = t * 20.5;
        shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -Math.PI / 2, 14 * dt);
        shaftRotor.rotation.z = Math.sin(fast * 0.5) * 0.34;
        shaftRotor.rotation.y += (8.5 + bass * 6.5) * dt;
        bodyPivot.position.x = Math.sin(fast * 0.25) * 0.85;
        bodyPivot.position.y = Math.abs(Math.sin(fast * 0.5)) * (0.65 + bass * 0.7);
        const sPop = 1 + kick * 0.25;
        ballL.scale.set(sPop, 1 / Math.sqrt(sPop), sPop);
        ballR.scale.set(sPop, 1 / Math.sqrt(sPop), sPop);
        leftArm.rotation.z = Math.sin(fast) * 1.35;
        rightArm.rotation.z = -Math.sin(fast) * 1.35;
        danceSpot.intensity = 40 + kick * 32;
        danceSpot.color.setHSL((t * 2.2) % 1, 1.0, 0.6);
      }
    } else {
      cameraView = 'front-smooth';
      const groove = t * 6.18;
      shaftRotor.position.y = THREE.MathUtils.lerp(shaftRotor.position.y, 1.05, 12 * dt);
      shaftRotor.position.z = THREE.MathUtils.lerp(shaftRotor.position.z, -1.42, 12 * dt);
      shaftRotor.rotation.x = THREE.MathUtils.lerp(shaftRotor.rotation.x, -Math.PI / 2, 12 * dt);
      bodyPivot.position.x = Math.sin(groove) * 0.95;
      bodyPivot.position.y = Math.abs(Math.sin(groove * 2)) * (0.22 + bass * 0.35);
      shaftRotor.rotation.z = -Math.cos(groove) * 0.26;
      if (t >= 2.95 && t <= 3.85) {
        shaftRotor.rotation.y = ((t - 2.95) / 0.9) * Math.PI * 2;
      } else {
        shaftRotor.rotation.y = Math.sin(groove) * 0.45;
      }
      leftArm.rotation.z = 0.55 + Math.sin(groove * 2) * 0.68;
      rightArm.rotation.z = -0.55 + Math.sin(groove * 2 + 1.2) * 0.68;
      leftArm.rotation.y = Math.cos(groove) * 0.45;
      rightArm.rotation.y = -Math.cos(groove) * 0.45;
      const gPop = 1 + bass * 0.18;
      ballL.position.y = ballBaseY + Math.max(0, Math.sin(groove * 2)) * 0.22;
      ballR.position.y = ballBaseY + Math.max(0, -Math.sin(groove * 2)) * 0.22;
      ballL.scale.set(gPop, 1 - bass * 0.12, gPop);
      ballR.scale.set(gPop, 1 - bass * 0.12, gPop);
      danceSpot.intensity = 26 + bass * 20;
      danceSpot.color.setHSL(0.86 + Math.sin(groove) * 0.08, 0.9, 0.6);
    }

    pupils.forEach((p, idx) => {
      p.mesh.position.x = p.baseX + Math.sin(t * 9 + idx * 1.6) * (0.05 + mid * 0.07);
      p.mesh.position.y = p.baseY + Math.cos(t * 11) * (0.04 + kick * 0.06);
    });

    return { cameraView };
  }

  function exitDancePose() {
    danceArms.visible = false;
    danceLightRig.visible = false;
    danceSpot.intensity = 0;
    clubLightL.intensity = 0;
    clubLightR.intensity = 0;
    wheels.forEach(w => (w.visible = true));
    shaftRotor.rotation.x = 0;
    bodyPivot.position.set(0, 0, 0);
    ballL.position.set(-BR * 1.02, ballBaseY, ballBaseZ);
    ballR.position.set(BR * 1.02, ballBaseY, ballBaseZ);
    ballL.scale.set(1, 1, 1);
    ballR.scale.set(1, 1, 1);
    ballsBase.rotation.set(0, 0, 0);
    ballsBase.position.set(0, 0, 0);
  }

  return {
    preset,
    root,
    bodyPivot,
    ballsBase,
    ballL,
    ballR,
    shaftRotor,
    rotorBlurDisc,
    headlightBeams,
    danceArms,
    danceSpot,
    wheels,
    wheelOffsets,
    flames,
    pupils,
    crown,
    contactAO,
    applyDanceAnimation,
    exitDancePose
  };
}
