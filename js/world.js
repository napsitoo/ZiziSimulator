import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.157.0/build/three.module.js';
import {
  getTerrainHeight,
  getSurfaceNormal,
  ROAD_Y,
  WATER_Y,
  LAGOON_CENTER,
  LAGOON_RX,
  LAGOON_RZ,
  DRAWBRIDGE,
  RAMP_DEFS
} from './noise.js';
import {
  createRockPBR,
  createTerrainPBR,
  createPigalleBuildingPBR,
  createGiantScreenTexture,
  createRampTexture,
  createContactAOTexture,
  createNeonSignTexture
} from './textures.js';

// === SHARED GLSL 2D NOISE CHUNK FOR PROCEDURAL SHADER MATERIALS ===
const GLSL_NOISE_CHUNK = `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.04 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }
`;

// === WET ROAD PLANAR MIRROR REFLECTION + SHADER CRACKS, WORN LINES & PUDDLES ===
function createWetRoadSystem(sunDir) {
  const reflectionRT = new THREE.WebGLRenderTarget(512, 512, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat
  });

  const mirrorCamera = new THREE.PerspectiveCamera();
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(ROAD_Y + 0.06));
  const textureMatrix = new THREE.Matrix4();
  const biasMatrix = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1
  );

  const sharedUniforms = {
    tRoadRefl: { value: reflectionRT.texture },
    uRoadTexMatrix: { value: new THREE.Matrix4() },
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() }
  };

  // MeshStandardMaterial enhanced in GLSL with:
  // - grainy asphalt micro-noise, procedural dark crack network, worn road lines
  // - procedural puddle noise map: sharp mirror reflection in puddles, blurred stretched reflection on damp asphalt
  // - Fresnel grazing reflection boost close to the ground!
  function makeWetRoadMaterial(axis = 'NS') {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2a2c34,
      roughness: 0.72,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tRoadRefl = sharedUniforms.tRoadRefl;
      shader.uniforms.uRoadTexMatrix = sharedUniforms.uRoadTexMatrix;
      shader.uniforms.uTime = sharedUniforms.uTime;
      shader.uniforms.uSunDir = sharedUniforms.uSunDir;
      shader.uniforms.uAxisMode = { value: axis === 'NS' ? 0.0 : (axis === 'EW' ? 1.0 : 2.0) };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform mat4 uRoadTexMatrix;
           varying vec3 vRoadWorldPos;
           varying vec4 vRoadReflCoord;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 wpRoad = modelMatrix * vec4(transformed, 1.0);
           vRoadWorldPos = wpRoad.xyz;
           vRoadReflCoord = uRoadTexMatrix * wpRoad;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D tRoadRefl;
           uniform float uTime;
           uniform vec3 uSunDir;
           uniform float uAxisMode;
           varying vec3 vRoadWorldPos;
           varying vec4 vRoadReflCoord;
           ${GLSL_NOISE_CHUNK}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec2 rp = vRoadWorldPos.xz;
           // Grainy asphalt micro-texture computed in shader
           float grain = vnoise(rp * 9.5) * 0.16 + vnoise(rp * 26.0) * 0.08;
           // Procedural fissure / crack network (ridged noise!)
           float c1 = abs(fbm2(rp * 0.28) - 0.5);
           float c2 = abs(fbm2(rp * 0.65 + vec2(4.2, -3.1)) - 0.5);
           float cracks = 1.0 - smoothstep(0.0, 0.026, min(c1, c2 * 1.15));

           vec3 tarmac = vec3(0.048, 0.050, 0.062) * (0.85 + grain * 1.4);
           tarmac *= (1.0 - cracks * 0.58);

           // Worn painted road markings (faded & chipped by shader noise!)
           float wear = smoothstep(0.28, 0.72, fbm2(rp * 0.85 + vec2(2.3, 9.1)));
           if (uAxisMode < 1.5) {
             float across = uAxisMode < 0.5 ? abs(rp.x) : abs(rp.y);
             float along  = uAxisMode < 0.5 ? rp.y : rp.x;
             // Sidewalk cobble shoulders (8.2..11.0m)
             if (across > 8.2) {
               vec2 cob = fract(rp * vec2(1.4, 2.0));
               float mortar = step(0.08, cob.x) * step(0.08, cob.y);
               float cShade = 0.08 + 0.04 * hash21(floor(rp * vec2(1.4, 2.0)));
               tarmac = mix(vec3(0.03), vec3(cShade, cShade * 0.96, cShade * 1.04), mortar);
             }
             // Worn white edge line at 8.0m
             float edgeLine = smoothstep(0.20, 0.06, abs(across - 7.95)) * (0.45 + 0.55 * wear);
             tarmac = mix(tarmac, vec3(0.62, 0.59, 0.54), edgeLine * 0.78);
             // Worn golden center dashes
             float dash = step(0.45, fract(along * 0.12));
             float centerLine = smoothstep(0.22, 0.07, across) * dash * (0.4 + 0.6 * wear);
             // Suppress dashes inside roundabout
             float outPlaza = smoothstep(18.5, 20.5, length(rp));
             tarmac = mix(tarmac, vec3(0.86, 0.62, 0.14), centerLine * outPlaza * 0.88);
           } else {
             // Roundabout concentric cobbles
             float rDist = length(rp);
             float cNoise = 0.07 + 0.04 * vnoise(rp * 3.8);
             tarmac = vec3(cNoise, cNoise * 0.98, cNoise * 1.06) * (1.0 - cracks * 0.45);
             float innerRing = smoothstep(0.32, 0.08, abs(rDist - 12.0)) * (0.45 + 0.55 * wear);
             tarmac = mix(tarmac, vec3(0.75, 0.58, 0.22), innerRing * 0.65);
           }

           // Procedural puddle mask (noise decides where puddles sit!)
           float puddleField = fbm2(rp * 0.075 + vec2(1.7, -2.4));
           float puddle = smoothstep(0.46, 0.59, puddleField);
           // Wet darkening inside & around puddles
           tarmac *= mix(0.86, 0.48, puddle);
           diffuseColor.rgb = tarmac;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float pFieldR = fbm2(vRoadWorldPos.xz * 0.075 + vec2(1.7, -2.4));
           float puddleR = smoothstep(0.46, 0.59, pFieldR);
           // Mirror-smooth (0.04) inside puddles, matte-damp (0.58..0.82) outside
           roughnessFactor = mix(0.68, 0.04, puddleR);`
        )
        .replace(
          '#include <dithering_fragment>',
          `vec2 rUv = vRoadReflCoord.xy / max(0.0001, vRoadReflCoord.w);
           float pFieldF = fbm2(vRoadWorldPos.xz * 0.075 + vec2(1.7, -2.4));
           float puddleF = smoothstep(0.46, 0.59, pFieldF);

           // Grazing angle Fresnel boost (stronger reflection when looking low along the wet road!)
           vec3 Vroad = normalize(cameraPosition - vRoadWorldPos);
           float ndotv = clamp(Vroad.y, 0.0, 1.0);
           float grazing = pow(1.0 - ndotv, 2.8);

           // Sharp mirror reflection inside puddles (with tiny rain/breeze ripple)
           vec2 rip = vec2(
             sin(vRoadWorldPos.x * 1.4 + uTime * 2.2),
             cos(vRoadWorldPos.z * 1.4 - uTime * 1.8)
           ) * 0.0022;
           vec3 sharpRefl = texture2D(tRoadRefl, clamp(rUv + rip, 0.002, 0.998)).rgb;

           // Blurred & vertically stretched reflection on damp textured asphalt outside puddles!
           float grainJit = (vnoise(vRoadWorldPos.xz * 14.0) - 0.5) * 0.009;
           vec3 stretchRefl = (
             texture2D(tRoadRefl, clamp(rUv + vec2(grainJit, -0.024), 0.002, 0.998)).rgb +
             texture2D(tRoadRefl, clamp(rUv + vec2(-grainJit, -0.008), 0.002, 0.998)).rgb +
             texture2D(tRoadRefl, clamp(rUv + vec2(grainJit * 0.6, 0.010), 0.002, 0.998)).rgb +
             texture2D(tRoadRefl, clamp(rUv + vec2(-grainJit * 0.6, 0.028), 0.002, 0.998)).rgb
           ) * 0.25;

           vec3 finalRefl = mix(stretchRefl, sharpRefl, puddleF);
           float reflWeight = mix(0.14 + 0.52 * grazing, 0.52 + 0.45 * grazing, puddleF);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, finalRefl, clamp(reflWeight, 0.0, 0.92));

           // Grazing 5° sunset gold streak along wet road puddles
           vec3 Hsun = normalize(uSunDir + Vroad);
           float sunGlint = pow(max(Hsun.y, 0.0), mix(18.0, 140.0, puddleF));
           gl_FragColor.rgb += vec3(1.4, 0.72, 0.35) * sunGlint * (0.28 + 0.75 * puddleF);
           #include <dithering_fragment>`
        );
    };

    return mat;
  }

  const roadMeshes = [];

  function renderRoadReflection(renderer, scene, mainCamera) {
    roadMeshes.forEach(m => (m.visible = false));

    mirrorCamera.fov = mainCamera.fov;
    mirrorCamera.aspect = mainCamera.aspect;
    mirrorCamera.near = mainCamera.near;
    mirrorCamera.far = mainCamera.far;
    mirrorCamera.updateProjectionMatrix();

    mirrorCamera.position.copy(mainCamera.position);
    mirrorCamera.position.y = 2 * (ROAD_Y + 0.05) - mainCamera.position.y;

    const target = new THREE.Vector3(0, 0, -1).applyQuaternion(mainCamera.quaternion).add(mainCamera.position);
    target.y = 2 * (ROAD_Y + 0.05) - target.y;
    mirrorCamera.up.set(0, -1, 0);
    mirrorCamera.lookAt(target);
    mirrorCamera.updateMatrixWorld();

    textureMatrix.copy(biasMatrix);
    textureMatrix.multiply(mirrorCamera.projectionMatrix);
    textureMatrix.multiply(mirrorCamera.matrixWorldInverse);
    sharedUniforms.uRoadTexMatrix.value.copy(textureMatrix);

    const prevClip = renderer.clippingPlanes;
    const prevLocal = renderer.localClippingEnabled;
    const prevTarget = renderer.getRenderTarget();

    renderer.localClippingEnabled = true;
    renderer.clippingPlanes = [clipPlane];
    renderer.setRenderTarget(reflectionRT);
    renderer.clear();
    renderer.render(scene, mirrorCamera);

    renderer.clippingPlanes = prevClip;
    renderer.localClippingEnabled = prevLocal;
    renderer.setRenderTarget(prevTarget);

    roadMeshes.forEach(m => (m.visible = true));
  }

  return { makeWetRoadMaterial, roadMeshes, renderRoadReflection, sharedUniforms };
}

// === PALM BARK & PALM FRONDS WITH GLSL SHADER NOISE & BACKLIT TRANSLUCENCY ===
function createPalmMaterials(sunDir) {
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x6e533c,
    roughness: 0.92,
    metalness: 0.02
  });
  barkMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBarkPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBarkPos;\n${GLSL_NOISE_CHUNK}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float rings = sin(vBarkPos.y * 12.0 + vnoise(vBarkPos.xz * 4.0) * 2.5) * 0.5 + 0.5;
         float grain = vnoise(vec2(vBarkPos.x * 8.0 + vBarkPos.z * 8.0, vBarkPos.y * 3.0));
         diffuseColor.rgb *= (0.68 + 0.34 * rings) * (0.82 + 0.30 * grain);`
      );
  };

  const frondMat = new THREE.MeshStandardMaterial({
    color: 0x2f7d38,
    roughness: 0.62,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  frondMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSunDir = { value: sunDir.clone().normalize() };
    frondMat.userData.shader = shader;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vFrondWPos;\nvarying vec2 vFrondUv;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vFrondUv = uv;
         float flutter = sin(uTime * 2.4 + position.z * 1.6) * 0.14 * uv.y;
         transformed.y += flutter;`
      )
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFrondWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSunDir;\nvarying vec3 vFrondWPos;\nvarying vec2 vFrondUv;\n${GLSL_NOISE_CHUNK}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Shader-computed feathery palm leaflet stripes + organic noise!
         float veins = sin(vFrondUv.y * 78.0) * 0.5 + 0.5;
         float n = vnoise(vFrondUv * 18.0);
         diffuseColor.rgb *= (0.78 + 0.28 * veins) * (0.88 + 0.22 * n);`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 Vp = normalize(cameraPosition - vFrondWPos);
         float backSun = pow(clamp(dot(Vp, -uSunDir), 0.0, 1.0), 2.8);
         gl_FragColor.rgb += vec3(0.95, 0.78, 0.22) * backSun * 0.72;
         #include <dithering_fragment>`
      );
  };

  return { barkMat, frondMat };
}

function buildPalmTree(x, z, barkMat, frondMat, aoMat) {
  const g = new THREE.Group();
  const baseY = getTerrainHeight(x, z);
  g.position.set(x, baseY, z);

  // Curved multi-segment palm trunk
  const height = 8.5 + Math.random() * 4.0;
  const leanX = (Math.random() - 0.5) * 1.8;
  const leanZ = (Math.random() - 0.5) * 1.8;
  const segs = 6;
  let cx = 0, cy = 0, cz = 0;

  for (let s = 0; s < segs; s++) {
    const t0 = s / segs;
    const t1 = (s + 1) / segs;
    const rBot = 0.42 - t0 * 0.16;
    const rTop = 0.42 - t1 * 0.16;
    const segH = height / segs;
    const nx = leanX * t1 * t1;
    const nz = leanZ * t1 * t1;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, segH + 0.12, 10), barkMat);
    seg.position.set((cx + nx) * 0.5, cy + segH * 0.5, (cz + nz) * 0.5);
    seg.rotation.z = -(nx - cx) * 0.55;
    seg.rotation.x = (nz - cz) * 0.55;
    seg.castShadow = seg.receiveShadow = true;
    g.add(seg);
    cx = nx; cy += segH; cz = nz;
  }

  // Crown of 9 gracefully arched palm fronds!
  const crown = new THREE.Group();
  crown.position.set(cx, cy, cz);
  const frondGeo = new THREE.PlaneGeometry(1.15, 4.6, 2, 7);
  const fp = frondGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const y = fp.getY(i) + 2.3; // 0..4.6 along frond
    const t = y / 4.6;
    // Taper tip & base, arch downward gracefully!
    const widthScale = Math.sin(t * Math.PI) * (1.15 - 0.25 * t);
    fp.setX(i, fp.getX(i) * widthScale);
    fp.setY(i, Math.sin(t * 2.15) * 1.15 - t * t * 1.35);
    fp.setZ(i, y);
  }
  frondGeo.computeVertexNormals();

  for (let f = 0; f < 9; f++) {
    const frond = new THREE.Mesh(frondGeo, frondMat);
    frond.rotation.y = (f / 9) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    frond.rotation.x = -0.18 + (f % 3) * 0.16;
    frond.castShadow = true;
    crown.add(frond);
  }
  g.add(crown);

  // Slope-aligned Contact AO shadow under palm
  const aoDisc = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 6.5), aoMat);
  const n = getSurfaceNormal(x, z);
  aoDisc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n.x, n.y, n.z));
  aoDisc.position.y = 0.14;
  g.add(aoDisc);

  return g;
}

// === HAUSSMANN FACADE WITH GLSL PLASTER NOISE + SKY-REFLECTING WINDOWS ===
function applyPlasterShaderNoise(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFacadeWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFacadeWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFacadeWPos;\n${GLSL_NOISE_CHUNK}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Procedural plaster / stucco micro-noise on Haussmann stonework!
         float stucco = fbm2(vFacadeWPos.xy * 1.4 + vFacadeWPos.zy * 1.4);
         diffuseColor.rgb *= (0.90 + 0.18 * stucco);`
      );
  };
}

// === VOLUMETRIC GOD-RAY / SPOTLIGHT SHADER ===
function createVolumetricBeamMaterial(colorHex, intensity = 0.14) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.7);
        float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float shimmer = 0.84 + 0.16 * sin(uTime * 1.1 + vUv.x * 12.0);
        gl_FragColor = vec4(uColor, edge * vertical * shimmer * uIntensity);
      }
    `
  });
}

// === PLANAR REFLECTION LAGOON WATER ===
export function createPlanarLagoonWater(sunDir) {
  const reflectionRT = new THREE.WebGLRenderTarget(384, 384, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat
  });

  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      tReflection: { value: reflectionRT.texture },
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uTextureMatrix: { value: new THREE.Matrix4() },
      uDeepColor: { value: new THREE.Color(0x0a1f36) },
      uShallowColor: { value: new THREE.Color(0x1f556e) }
    },
    vertexShader: `
      uniform mat4 uTextureMatrix;
      varying vec4 vMirrorCoord;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vMirrorCoord = uTextureMatrix * worldPos;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D tReflection;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      varying vec4 vMirrorCoord;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        float w1 = sin(p.x * 0.28 + uTime * 1.9) * cos(p.y * 0.22 - uTime * 1.4);
        float w2 = sin(p.x * 0.72 - p.y * 0.55 + uTime * 2.8) * 0.45;
        float w3 = cos(p.x * 1.45 + p.y * 1.25 - uTime * 3.4) * 0.2;
        vec2 waveOffset = vec2(w1 + w2, w2 - w3) * 0.022;

        vec2 projUv = vMirrorCoord.xy / max(0.0001, vMirrorCoord.w);
        vec3 reflCol = texture2D(tReflection, clamp(projUv + waveOffset, 0.002, 0.998)).rgb;

        vec3 N = normalize(vec3((w1 + w2) * 0.14, 1.0, (w2 - w3) * 0.14));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = clamp(0.16 + 0.84 * pow(1.0 - max(dot(N, V), 0.0), 3.0), 0.0, 1.0);

        float shore = length((vWorldPos.xz - vec2(0.0, 132.0)) / vec2(82.0, 48.0));
        vec3 waterBody = mix(uDeepColor, uShallowColor, smoothstep(0.3, 1.05, shore));

        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 100.0) * 3.2;

        vec3 col = mix(waterBody, reflCol, fresnel * 0.9) + vec3(1.2, 0.72, 0.38) * spec;
        gl_FragColor = vec4(col, 0.96);
      }
    `,
    transparent: true
  });

  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(LAGOON_RX * 2.35, LAGOON_RZ * 2.35), waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(LAGOON_CENTER.x, WATER_Y, LAGOON_CENTER.z);

  const mirrorCamera = new THREE.PerspectiveCamera();
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y + 0.05);
  const textureMatrix = new THREE.Matrix4();
  const biasMatrix = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1
  );

  function renderReflection(renderer, scene, mainCamera) {
    waterMesh.visible = false;
    mirrorCamera.fov = mainCamera.fov;
    mirrorCamera.aspect = mainCamera.aspect;
    mirrorCamera.near = mainCamera.near;
    mirrorCamera.far = mainCamera.far;
    mirrorCamera.updateProjectionMatrix();

    mirrorCamera.position.copy(mainCamera.position);
    mirrorCamera.position.y = 2 * WATER_Y - mainCamera.position.y;
    const target = new THREE.Vector3(0, 0, -1).applyQuaternion(mainCamera.quaternion).add(mainCamera.position);
    target.y = 2 * WATER_Y - target.y;
    mirrorCamera.up.set(0, -1, 0);
    mirrorCamera.lookAt(target);
    mirrorCamera.updateMatrixWorld();

    textureMatrix.copy(biasMatrix);
    textureMatrix.multiply(mirrorCamera.projectionMatrix);
    textureMatrix.multiply(mirrorCamera.matrixWorldInverse);
    waterMat.uniforms.uTextureMatrix.value.copy(textureMatrix);

    const prevClip = renderer.clippingPlanes;
    const prevLocal = renderer.localClippingEnabled;
    const prevTarget = renderer.getRenderTarget();
    renderer.localClippingEnabled = true;
    renderer.clippingPlanes = [clipPlane];
    renderer.setRenderTarget(reflectionRT);
    renderer.clear();
    renderer.render(scene, mirrorCamera);
    renderer.clippingPlanes = prevClip;
    renderer.localClippingEnabled = prevLocal;
    renderer.setRenderTarget(prevTarget);
    waterMesh.visible = true;
  }

  return { waterMesh, waterMat, renderReflection };
}

// === BUILD 2 WHITE FRENCH POLICE CARS WITH FLASHING RED/BLUE LIGHTS ===
function buildPoliceCar(startX, startZ, laneOffset) {
  const g = new THREE.Group();
  g.position.set(startX, ROAD_Y + 0.06, startZ);

  const whitePaint = new THREE.MeshPhysicalMaterial({
    color: 0xf6f8fc, roughness: 0.16, metalness: 0.1, clearcoat: 1.0, clearcoatRoughness: 0.06
  });
  const blueStripe = new THREE.MeshStandardMaterial({ color: 0x0b4fc4, roughness: 0.35 });
  const darkGlass = new THREE.MeshPhysicalMaterial({
    color: 0x090c14, roughness: 0.04, metalness: 0.2, clearcoat: 1.0, envMapIntensity: 2.0
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.92 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.08, metalness: 0.95 });

  // Lower body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.82, 4.7), whitePaint);
  chassis.position.y = 0.72; chassis.castShadow = true;
  g.add(chassis);

  // French Police blue side stripes
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.22, 4.5), blueStripe);
  stripe.position.y = 0.76;
  g.add(stripe);

  // Cabin + dark tinted windshield
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.72, 2.3), whitePaint);
  cabin.position.set(0, 1.42, -0.15); cabin.castShadow = true;
  g.add(cabin);
  const windows = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.52, 2.36), darkGlass);
  windows.position.set(0, 1.42, -0.15);
  g.add(windows);

  // Headlights (HDR bright!) & taillights
  const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0cc, emissiveIntensity: 3.5 });
  const tlMat = new THREE.MeshStandardMaterial({ color: 0xff1122, emissive: 0xff1122, emissiveIntensity: 3.0 });
  [-0.72, 0.72].forEach(x => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.20, 0.12), hlMat);
    hl.position.set(x, 0.78, 2.36);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.20, 0.12), tlMat);
    tl.position.set(x, 0.78, -2.36);
    g.add(tl);
  });

  // Roof gyrophare bar: RED + BLUE HDR emissive pods + REAL PointLights lighting the wet road!
  const redBeaconMat = new THREE.MeshStandardMaterial({ color: 0xff1133, emissive: 0xff1133, emissiveIntensity: 5.5 });
  const blueBeaconMat = new THREE.MeshStandardMaterial({ color: 0x1166ff, emissive: 0x1166ff, emissiveIntensity: 5.5 });
  const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.22, 0.34), redBeaconMat);
  redPod.position.set(-0.42, 1.88, -0.05);
  const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.22, 0.34), blueBeaconMat);
  bluePod.position.set(0.42, 1.88, -0.05);
  g.add(redPod, bluePod);

  const redLight = new THREE.PointLight(0xff1838, 26, 32, 1.6);
  redLight.position.set(-0.6, 2.2, 0);
  const blueLight = new THREE.PointLight(0x1470ff, 26, 32, 1.6);
  blueLight.position.set(0.6, 2.2, 0);
  g.add(redLight, blueLight);

  // Wheels
  const wheels = [];
  [[-1.02, 0.38, 1.45], [1.02, 0.38, 1.45], [-1.02, 0.38, -1.45], [1.02, 0.38, -1.45]].forEach(([x, y, z]) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.28, 20), tireMat);
    t.rotation.z = Math.PI / 2;
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.30, 12), chromeMat);
    r.rotation.z = Math.PI / 2;
    wg.add(t, r);
    g.add(wg);
    wheels.push(wg);
  });

  return {
    mesh: g,
    redPod, bluePod, redLight, blueLight, wheels,
    laneOffset,
    heading: 0,
    speed: 26,
    phase: Math.random() * 10
  };
}

// === POLICE HELICOPTER WITH SWEEPING VOLUMETRIC SEARCHLIGHT ===
function buildPoliceHelicopter(scene) {
  const g = new THREE.Group();
  g.position.set(16, 28, -12);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x13294b, roughness: 0.22, metalness: 0.45, clearcoat: 0.9
  });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.25 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1322, roughness: 0.05, metalness: 0.3, clearcoat: 1.0, envMapIntensity: 2.0
  });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x1d2028, roughness: 0.4, metalness: 0.6 });

  const fuselage = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 16), bodyMat);
  fuselage.scale.set(0.85, 0.8, 1.85);
  g.add(fuselage);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.45, 3.6), whiteMat);
  stripe.position.y = -0.15;
  g.add(stripe);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 12), glassMat);
  cockpit.position.set(0, 0.1, 2.2);
  cockpit.scale.set(0.95, 0.8, 1.2);
  g.add(cockpit);

  const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.55, 6.2, 10), bodyMat);
  tailBoom.rotation.x = Math.PI / 2;
  tailBoom.position.set(0, 0.25, -5.2);
  g.add(tailBoom);

  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.8, 1.1), whiteMat);
  tailFin.position.set(0, 0.9, -8.0);
  g.add(tailFin);

  // Main rotor
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 2.1, 0);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 9.6), bladeMat);
    b.rotation.y = (i * Math.PI) / 2;
    mainRotor.add(b);
  }
  g.add(mainRotor);

  // Tail rotor
  const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 0.22), bladeMat);
  tailRotor.position.set(0.32, 0.85, -8.1);
  g.add(tailRotor);

  // Sweeping searchlight gimbal!
  const spotlightPivot = new THREE.Group();
  spotlightPivot.position.set(0, -1.5, 2.4);
  const beamMat = createVolumetricBeamMaterial(0xfff4d6, 0.34);
  const searchCone = new THREE.Mesh(new THREE.ConeGeometry(8.5, 42, 24, 1, true), beamMat);
  searchCone.position.set(0, -21, 0);
  spotlightPivot.add(searchCone);
  g.add(spotlightPivot);

  // Real ground SpotLight illuminating Pigalle & the player!
  const spotLight = new THREE.SpotLight(0xfff2cc, 140, 85, Math.PI / 7, 0.45, 1.3);
  spotLight.position.set(0, -1.5, 2.4);
  const spotTarget = new THREE.Object3D();
  scene.add(spotTarget);
  spotLight.target = spotTarget;
  g.add(spotLight);

  scene.add(g);
  return { mesh: g, mainRotor, tailRotor, spotlightPivot, spotTarget, angle: 0 };
}

// === BUILD ENTIRE PARIS PIGALLE / CHÂTELET / MOULIN ROUGE / DRAWBRIDGE WORLD ===
export function buildParisWorld(scene, sunDir) {
  const buildings = [];
  const animated = {
    moulinSails: null,
    clouds: [],
    balloons: [],
    godRayMat: null,
    palmFrondMat: null,
    giantScreenMats: [],
    drawbridgeBeacons: []
  };

  const aoTex = createContactAOTexture();
  const aoMatShared = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.65, depthWrite: false });

  // === 1. MULTI-SCALE PROCEDURAL NOISE TERRAIN ===
  const terrainPBR = createTerrainPBR();
  const terrainGeo = new THREE.PlaneGeometry(520, 520, 140, 140);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrass = new THREE.Color(0x4c703e);
  const cRock = new THREE.Color(0x787066);
  const cSand = new THREE.Color(0xb09872);
  const cDarkCrevice = new THREE.Color(0x222c20);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i), z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    const hAvg = (getTerrainHeight(x + 2, z) + getTerrainHeight(x - 2, z) + getTerrainHeight(x, z + 2) + getTerrainHeight(x, z - 2)) * 0.25;
    const cavity = Math.max(0, Math.min(1, (hAvg - y) * 0.65));
    const ao = 1.0 - cavity * 0.45;

    if (y < WATER_Y + 0.8) tmpColor.copy(cSand);
    else if (y > 9.5) tmpColor.copy(cGrass).lerp(cRock, Math.min(1, (y - 9.5) / 14));
    else tmpColor.copy(cGrass);
    tmpColor.lerp(cDarkCrevice, cavity * 0.35).multiplyScalar(ao);
    colors[i * 3] = tmpColor.r; colors[i * 3 + 1] = tmpColor.g; colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      map: terrainPBR.map, normalMap: terrainPBR.normalMap, normalScale: new THREE.Vector2(1.2, 1.2),
      vertexColors: true, roughness: 0.94
    })
  );
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // === 2. WET PIGALLE BOULEVARDS WITH PLANAR MIRROR REFLECTION + SHADER CRACKS & PUDDLES ===
  const wetRoad = createWetRoadSystem(sunDir);

  function addWetRoadMesh(w, l, cx, cz, axis, yOffset) {
    const geo = new THREE.PlaneGeometry(w, l, 4, 24);
    geo.rotateX(-Math.PI / 2);
    if (axis === 'EW') geo.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, wetRoad.makeWetRoadMaterial(axis));
    mesh.position.set(cx, ROAD_Y + yOffset, cz);
    mesh.receiveShadow = true;
    scene.add(mesh);
    wetRoad.roadMeshes.push(mesh);
    return mesh;
  }

  // Avenue du Châtelet North (Moulin Rouge -> Drawbridge entry at z=80)
  addWetRoadMesh(22, 148, 0, 6, 'NS', 0.08);
  // Avenue South beyond the Open Drawbridge (z=184 -> 240)
  addWetRoadMesh(22, 62, 0, 214, 'NS', 0.08);
  // Boulevard de Clichy / Pigalle (East-West)
  addWetRoadMesh(22, 340, 0, 0, 'EW', 0.06);

  // Roundabout Plaza (flat wet cobble disc at y=0.11 -> ZERO bleeding!)
  const plazaGeo = new THREE.CircleGeometry(19.6, 56);
  plazaGeo.rotateX(-Math.PI / 2);
  const plazaMesh = new THREE.Mesh(plazaGeo, wetRoad.makeWetRoadMaterial('PLAZA'));
  plazaMesh.position.set(0, ROAD_Y + 0.11, 0);
  plazaMesh.receiveShadow = true;
  scene.add(plazaMesh);
  wetRoad.roadMeshes.push(plazaMesh);

  const plazaRing = new THREE.Mesh(
    new THREE.TorusGeometry(19.5, 0.34, 14, 64),
    new THREE.MeshStandardMaterial({ color: 0xffcc3d, emissive: 0x442800, emissiveIntensity: 0.4, metalness: 0.92, roughness: 0.14 })
  );
  plazaRing.rotation.x = Math.PI / 2;
  plazaRing.position.set(0, ROAD_Y + 0.28, 0);
  scene.add(plazaRing);

  // === 3. DRAMATIC OPEN DRAWBRIDGE (PONT-LEVIS OUVERT OVER THE LAGOON!) ===
  const rockPBR = createRockPBR();
  const bridgeSteelMat = new THREE.MeshStandardMaterial({ color: 0x262c38, metalness: 0.72, roughness: 0.38 });
  const bridgeRoadMat = new THREE.MeshStandardMaterial({
    map: createRampTexture(),
    roughness: 0.58,
    metalness: 0.18
  });
  const warnRedMat = new THREE.MeshStandardMaterial({ color: 0xff2244, emissive: 0xff1838, emissiveIntensity: 3.8 });

  function buildDrawbridgeLeaf(zStart, zEnd, dirZ) {
    const len = Math.abs(zEnd - zStart);
    const slopeLen = Math.hypot(len, DRAWBRIDGE.tipHeight);
    const slopeAngle = Math.atan2(DRAWBRIDGE.tipHeight, len);
    const midZ = (zStart + zEnd) * 0.5;
    const midY = 0.14 + DRAWBRIDGE.tipHeight * 0.5;

    const leaf = new THREE.Group();
    leaf.position.set(0, midY, midZ);
    leaf.rotation.x = dirZ > 0 ? -slopeAngle : slopeAngle;

    // Thick steel bridge deck slab
    const slab = new THREE.Mesh(new THREE.BoxGeometry(DRAWBRIDGE.halfWidth * 2, 1.1, slopeLen), bridgeSteelMat);
    slab.position.y = -0.55;
    slab.castShadow = slab.receiveShadow = true;
    leaf.add(slab);

    // Chevron launch surface on top
    const top = new THREE.Mesh(new THREE.PlaneGeometry(DRAWBRIDGE.halfWidth * 2 - 0.8, slopeLen), bridgeRoadMat);
    top.rotation.x = -Math.PI / 2;
    if (dirZ < 0) top.rotation.z = Math.PI;
    top.position.y = 0.03;
    top.receiveShadow = true;
    leaf.add(top);

    // Steel side trusses + red flashing warning lamps at tip!
    [-DRAWBRIDGE.halfWidth, DRAWBRIDGE.halfWidth].forEach(sx => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.8, slopeLen), bridgeSteelMat);
      rail.position.set(sx, 0.8, 0);
      rail.castShadow = true;
      leaf.add(rail);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 12), warnRedMat);
      beacon.position.set(sx, 2.0, dirZ > 0 ? slopeLen / 2 - 0.6 : -slopeLen / 2 + 0.6);
      leaf.add(beacon);
      animated.drawbridgeBeacons.push(beacon);
    });

    scene.add(leaf);

    // Twin Parisian bridge towers at hinge base!
    const hingeZ = dirZ > 0 ? zStart : zEnd;
    [-DRAWBRIDGE.halfWidth - 1.2, DRAWBRIDGE.halfWidth + 1.2].forEach(tx => {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(2.4, 15, 3.2), new THREE.MeshStandardMaterial({
        color: 0xd6c6ae, map: rockPBR.map, normalMap: rockPBR.normalMap, roughness: 0.85
      }));
      tower.position.set(tx, 6.5, hingeZ);
      tower.castShadow = tower.receiveShadow = true;
      scene.add(tower);

      const topLamp = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 12), warnRedMat);
      topLamp.position.set(tx, 14.5, hingeZ);
      scene.add(topLamp);
      animated.drawbridgeBeacons.push(topLamp);
    });
  }

  buildDrawbridgeLeaf(DRAWBRIDGE.northStart, DRAWBRIDGE.northEnd, 1);
  buildDrawbridgeLeaf(DRAWBRIDGE.southStart, DRAWBRIDGE.southEnd, -1);

  // === 4. MOULIN ROUGE (Place Blanche, z = -58) ===
  function buildMoulinRouge() {
    const g = new THREE.Group();
    g.position.set(0, ROAD_Y, -58);

    const crimsonMat = new THREE.MeshStandardMaterial({ color: 0xa8102a, roughness: 0.45, metalness: 0.12 });
    const neonRedMat = new THREE.MeshStandardMaterial({ color: 0xff2255, emissive: 0xff1648, emissiveIntensity: 3.4, roughness: 0.2 });
    const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xffcc3d, emissive: 0x663800, emissiveIntensity: 0.65, metalness: 0.92, roughness: 0.14 });

    const hall = new THREE.Mesh(new THREE.BoxGeometry(28, 16, 18), crimsonMat);
    hall.position.set(0, 8, 0); hall.castShadow = hall.receiveShadow = true;
    g.add(hall);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(29.2, 0.9, 19.2), goldTrimMat);
    cornice.position.set(0, 16.1, 0); g.add(cornice);
    [-12.5, -7.8, 7.8, 12.5].forEach(px => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 15.6, 12), goldTrimMat);
      col.position.set(px, 7.8, 9.1); g.add(col);
    });

    const foyer = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 5.0, 0.6),
      new THREE.MeshStandardMaterial({ color: 0xffd27d, emissive: 0xffaa33, emissiveIntensity: 2.2 })
    );
    foyer.position.set(0, 2.5, 9.1); g.add(foyer);

    const mrTex = createNeonSignTexture('MOULIN ROUGE', '#26030c', '#ffdd55', '#ff2255');
    const marquee = new THREE.Mesh(
      new THREE.BoxGeometry(20, 4.2, 1.2),
      new THREE.MeshStandardMaterial({ map: mrTex, emissiveMap: mrTex, emissive: 0xffffff, emissiveIntensity: 2.6 })
    );
    marquee.position.set(0, 12.2, 9.5); g.add(marquee);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 1.2, 4.2), neonRedMat);
    canopy.position.set(0, 5.2, 10.6); g.add(canopy);

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.2, 13, 24), crimsonMat);
    tower.position.set(0, 22, 2); tower.castShadow = true; g.add(tower);

    const roofCone = new THREE.Mesh(new THREE.ConeGeometry(4.2, 4.5, 24), goldTrimMat);
    roofCone.position.set(0, 30.5, 2); roofCone.castShadow = true; g.add(roofCone);

    const sails = new THREE.Group();
    sails.position.set(0, 25.5, 6.2);
    sails.add(new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 16), goldTrimMat));
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 11.5, 0.35), neonRedMat);
      spar.position.y = 5.75; arm.add(spar);
      const lattice = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.6, 0.2), crimsonMat);
      lattice.position.set(1.2, 6.6, 0); arm.add(lattice);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.32, 0.32), goldTrimMat);
      trim.position.set(1.2, 10.9, 0.15); arm.add(trim);
      const trim2 = trim.clone(); trim2.position.y = 2.4; arm.add(trim2);
      for (let b = 3; b <= 10; b += 2.2) {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), neonRedMat);
        bulb.position.set(2.45, b, 0.2); arm.add(bulb);
      }
      sails.add(arm);
    }
    g.add(sails);
    animated.moulinSails = sails;

    const mrLight = new THREE.PointLight(0xff2a66, 36, 52, 1.5);
    mrLight.position.set(0, 14, 16); g.add(mrLight);

    scene.add(g);
    buildings.push({ x: 0, z: -58, hw: 14.5, hd: 10.5, h: 32 });
  }
  buildMoulinRouge();

  // === 5. HAUSSMANN PIGALLE SEX-SHOPS, CABARETS & GIANT LED SCREENS (HDR Emissive > 1.0!) ===
  const shopCatalog = [
    { title: 'SEX SHOP 24/24', subtitle: 'PIGALLE · LINGERIE & CO', neonColor: '#ff2a7a', neonAlt: '#ffd447', stoneColor: '#dfd2bc' },
    { title: 'CABARET DU ZIZI', subtitle: 'SPECTACLE · CHAMPAGNE', neonColor: '#ff4252', neonAlt: '#ffe066', stoneColor: '#e4d7c2' },
    { title: 'LOVE BOUTIQUE', subtitle: 'CHÂTELET · PLAISIRS', neonColor: '#ff48c4', neonAlt: '#4cc9f0', stoneColor: '#d9cbb4' },
    { title: 'PIGALLE FOLLIES', subtitle: 'REVUE PARISIENNE', neonColor: '#ff9f1c', neonAlt: '#ff2a7a', stoneColor: '#e2d3bd' },
    { title: 'EROTIKA PARIS', subtitle: 'VIDÉOS · GADGETS · FUN', neonColor: '#e040fb', neonAlt: '#ffea00', stoneColor: '#d6c8b2' },
    { title: 'PEEP & CHIC', subtitle: 'BOULEVARD DE CLICHY', neonColor: '#ff2965', neonAlt: '#70f8ff', stoneColor: '#e0d3be' },
    { title: 'PINK PALACE', subtitle: 'CLUB PRIVÉ · CABARET', neonColor: '#ff66a3', neonAlt: '#ffd166', stoneColor: '#dbd0bc' },
    { title: 'LE CHÂTELET HOT', subtitle: 'OUVERT TOUTE LA NUIT', neonColor: '#ff3b5c', neonAlt: '#fff07c', stoneColor: '#e3d5bf' },
    { title: 'CUPIDON SHOP', subtitle: 'AMOUR · NEON · PARIS', neonColor: '#ff52b8', neonAlt: '#ffcf40', stoneColor: '#dcd0bb' }
  ];

  const shopPBRs = shopCatalog.map(spec => ({ spec, pbr: createPigalleBuildingPBR(spec) }));
  const zincRoofMat = new THREE.MeshStandardMaterial({ color: 0x454d5c, roughness: 0.36, metalness: 0.65 });

  // Giant glowing Pigalle LED billboard screens (HDR emissiveIntensity = 2.6!)
  const giantScreensData = [
    ['ZIZI SIMULATOR', 'CRÉÉ PAR NAPSITOO', '#380528', '#ff1f71', '#ffdf4d'],
    ['PARIS BY NIGHT', 'PIGALLE · BY NAPSITOO', '#14083b', '#8338ec', '#4cc9f0'],
    ['ALLÔ DOUDOU ?', 'TIKTOK DANCE ARENA', '#3d0814', '#ff4d6d', '#ffe066'],
    ['MOULIN SHOW', 'PLACE BLANCHE · PARIS', '#2b0616', '#d90429', '#ffb703']
  ];
  const giantScreenTexs = giantScreensData.map(args => createGiantScreenTexture(...args));

  let shopCounter = 0;
  function addHaussmannShop(x, z, w, d, h, rotY = 0) {
    const pick = shopPBRs[shopCounter % shopPBRs.length];
    shopCounter++;
    const baseY = getTerrainHeight(x, z);
    const g = new THREE.Group();
    g.position.set(x, baseY, z);
    g.rotation.y = rotY;

    const facadeMat = new THREE.MeshStandardMaterial({
      map: pick.pbr.map,
      emissiveMap: pick.pbr.emissiveMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 2.3, // HDR > 1.0 so neons bloom softly!
      roughnessMap: pick.pbr.roughnessMap,
      metalnessMap: pick.pbr.metalnessMap,
      normalMap: pick.pbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 1.5
    });
    applyPlasterShaderNoise(facadeMat);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      [facadeMat, facadeMat, zincRoofMat, zincRoofMat, facadeMat, facadeMat]
    );
    body.position.y = h / 2;
    body.castShadow = body.receiveShadow = true;
    g.add(body);

    const mansard = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.46, w * 0.68, 4.2, 4), zincRoofMat);
    mansard.rotation.y = Math.PI / 4;
    mansard.scale.set(1, 1, d / w);
    mansard.position.y = h + 2.1; mansard.castShadow = true;
    g.add(mansard);

    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.88, 0.45, 2.3),
      new THREE.MeshStandardMaterial({ color: pick.spec.neonColor, roughness: 0.55 })
    );
    awning.position.set(0, 4.9, d / 2 + 1.0); awning.rotation.x = 0.28; awning.castShadow = true;
    g.add(awning);

    const bladeMat = new THREE.MeshStandardMaterial({
      color: pick.spec.neonColor, emissive: new THREE.Color(pick.spec.neonColor), emissiveIntensity: 3.4, roughness: 0.2
    });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.8, 1.5), bladeMat);
    blade.position.set(w * 0.44, 7.6, d / 2 + 0.85);
    g.add(blade);

    // Mount a Giant Animated LED Screen on every 3rd Pigalle building!
    if (shopCounter % 3 === 0) {
      const sTex = giantScreenTexs[shopCounter % giantScreenTexs.length];
      const screenMat = new THREE.MeshStandardMaterial({
        map: sTex,
        emissiveMap: sTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 2.8, // HDR > 1.0!
        roughness: 0.15
      });
      const screen = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 6.2, 0.45), screenMat);
      screen.position.set(0, h * 0.62, d / 2 + 0.3);
      g.add(screen);
      animated.giantScreenMats.push(screenMat);
    }

    scene.add(g);
    const effW = Math.abs(Math.cos(rotY)) * w + Math.abs(Math.sin(rotY)) * d;
    const effD = Math.abs(Math.sin(rotY)) * w + Math.abs(Math.cos(rotY)) * d;
    buildings.push({ x, z, hw: effW / 2, hd: effD / 2, h: baseY + h + 4 });
  }

  [-116, -86, -56, -32, 32, 56, 86, 116].forEach(bx => {
    const w = 18 + Math.random() * 4, d = 14 + Math.random() * 3, h = 22 + Math.random() * 14;
    addHaussmannShop(bx, -23.5, w, d, h, 0);
    addHaussmannShop(bx, 23.5, w, d, h + (Math.random() - 0.5) * 6, Math.PI);
  });
  [54].forEach(bz => {
    addHaussmannShop(-24, bz, 18, 14, 24, Math.PI / 2);
    addHaussmannShop(24, bz, 18, 14, 26, -Math.PI / 2);
  });
  [-88, -56, 56, 88].forEach(bx => addHaussmannShop(bx, -66, 20, 15, 28 + Math.random() * 12, 0));

  // === 6. MÉTRO GUIMARD, MORRIS COLUMNS & STREETLAMPS ===
  const metroGreenMat = new THREE.MeshStandardMaterial({ color: 0x1e6b4a, roughness: 0.36, metalness: 0.45 });
  const metroTex = createNeonSignTexture('MÉTROPOLITAIN · PIGALLE', '#144932', '#ffe99c', '#f5b82e');
  const metroArch = new THREE.Group();
  metroArch.position.set(17.5, ROAD_Y, -16);
  metroArch.rotation.y = -Math.PI / 4;
  [-2.8, 2.8].forEach(x => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 4.6, 10), metroGreenMat);
    p.position.set(x, 2.3, 0); p.castShadow = true; metroArch.add(p);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xffaa44, emissive: 0xff8822, emissiveIntensity: 3.0 })
    );
    orb.position.set(x, 4.75, 0); metroArch.add(orb);
  });
  const metroSign = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 1.35, 0.28),
    new THREE.MeshStandardMaterial({ map: metroTex, emissiveMap: metroTex, emissive: 0xffffff, emissiveIntensity: 1.9 })
  );
  metroSign.position.set(0, 4.1, 0); metroArch.add(metroSign);
  scene.add(metroArch);

  [[-16, -16], [-16, 16], [16, 16], [-44, -14], [44, 14]].forEach(([mx, mz]) => {
    const col = new THREE.Group();
    col.position.set(mx, ROAD_Y, mz);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 4.4, 18), new THREE.MeshStandardMaterial({ color: 0xff5a87, roughness: 0.45 }));
    cyl.position.y = 2.2; cyl.castShadow = true;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), metroGreenMat);
    dome.position.y = 4.4;
    const ao = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), aoMatShared);
    ao.rotation.x = -Math.PI / 2; ao.position.y = 0.08;
    col.add(cyl, dome, ao);
    scene.add(col);
  });

  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x1d2924, metalness: 0.72, roughness: 0.32 });
  const lampGlobeMat = new THREE.MeshStandardMaterial({ color: 0xfff0c4, emissive: 0xffbb55, emissiveIntensity: 3.4 });
  const lampSpots = [];
  for (let x = -125; x <= 125; x += 28) { if (Math.abs(x) >= 22) lampSpots.push([x, -12.2], [x, 12.2]); }
  for (let z = -34; z <= 70; z += 26) { if (Math.abs(z) >= 22) lampSpots.push([-12.2, z], [12.2, z]); }
  lampSpots.forEach(([lx, lz]) => {
    const g = new THREE.Group();
    g.position.set(lx, ROAD_Y, lz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.22, 7.6, 10), lampPoleMat);
    pole.position.y = 3.8; pole.castShadow = true;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12), lampGlobeMat);
    globe.position.y = 7.8;
    g.add(pole, globe);
    scene.add(g);
  });

  // === 7. SOLID WEDGE JUMP RAMPS ===
  const rampTex = createRampTexture();
  const rampTopMat = new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.55, metalness: 0.25 });
  const rampSideMat = new THREE.MeshStandardMaterial({ color: 0x252834, roughness: 0.75, metalness: 0.35 });

  RAMP_DEFS.forEach(r => {
    const baseY = getTerrainHeight(r.x, r.z);
    const g = new THREE.Group();
    g.position.set(r.x, baseY, r.z);
    g.rotation.y = Math.atan2(r.dirX, r.dirZ);

    const hw = r.width / 2, hl = r.length / 2, h = r.height;
    const shape = new THREE.Shape();
    shape.moveTo(-hl, -1.0); shape.lineTo(hl, -1.0); shape.lineTo(hl, h); shape.lineTo(-hl, 0.04); shape.closePath();
    const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: r.width, bevelEnabled: false });
    wedgeGeo.translate(0, 0, -hw); wedgeGeo.rotateY(-Math.PI / 2);
    const wedgeMesh = new THREE.Mesh(wedgeGeo, rampSideMat);
    wedgeMesh.castShadow = wedgeMesh.receiveShadow = true;
    g.add(wedgeMesh);

    const slopeLen = Math.hypot(r.length, h);
    const slopeAngle = Math.atan2(h, r.length);
    const topSurface = new THREE.Mesh(new THREE.PlaneGeometry(r.width - 0.06, slopeLen), rampTopMat);
    topSurface.rotation.x = -Math.PI / 2 - slopeAngle;
    topSurface.position.set(0, h / 2 + 0.05, 0);
    topSurface.receiveShadow = true;
    g.add(topSurface);
    scene.add(g);
  });

  // === 8. PALM TREES WITH SHADER BARK & TRANSLUCENT SWAYING FRONDS ===
  const { barkMat, frondMat } = createPalmMaterials(sunDir);
  animated.palmFrondMat = frondMat;

  // Palms lining Pigalle promenade & Châtelet waterfront!
  const palmCoords = [
    [-14.5, -36], [14.5, -36], [-14.5, 36], [14.5, 36],
    [-14.5, 68], [14.5, 68], [-38, 14.5], [38, 14.5],
    [-72, -14.5], [72, -14.5], [-104, 14.5], [104, 14.5]
  ];
  // Plus scenic palms around the Lagoon shoreline & Montmartre hills!
  for (let i = 0; i < 36; i++) {
    const px = (Math.random() - 0.5) * 280;
    const pz = (Math.random() - 0.5) * 280;
    if (Math.abs(px) < 22 || Math.abs(pz) < 22) continue;
    if (getTerrainHeight(px, pz) < WATER_Y + 0.8) continue;
    let hit = false;
    for (const b of buildings) {
      if (Math.abs(px - b.x) < b.hw + 5 && Math.abs(pz - b.z) < b.hd + 5) { hit = true; break; }
    }
    if (!hit) palmCoords.push([px, pz]);
  }
  palmCoords.forEach(([px, pz]) => scene.add(buildPalmTree(px, pz, barkMat, frondMat, aoMatShared)));

  // === 9. VOLUMETRIC 5° SUNSET GOD-RAYS ===
  const godRayMat = createVolumetricBeamMaterial(0xffaa66, 0.14);
  animated.godRayMat = godRayMat;
  [[-26, 10, -8], [26, 10, -8], [-15, 12, 42], [15, 12, 42], [0, 14, -30], [44, 12, 80], [-44, 12, 80]].forEach(([rx, ry, rz]) => {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 11.0, 78, 16, 1, true), godRayMat);
    beam.position.set(rx, ry + 14, rz);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir.clone().normalize());
    scene.add(beam);
  });

  // === 10. 2 WHITE POLICE CARS + POLICE HELICOPTER ===
  const policeCars = [
    buildPoliceCar(-4.8, -16, -4.8),
    buildPoliceCar(4.8, 42, 4.8)
  ];
  policeCars.forEach(pc => scene.add(pc.mesh));
  const policeHeli = buildPoliceHelicopter(scene);

  // === 11. CLOUDS, BALLOONS & LAGOON WATER ===
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffcfb8, emissive: 0x7a3438, emissiveIntensity: 0.3, roughness: 1 });
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group();
    for (let p = 0; p < 4; p++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(5 + Math.random() * 5, 14, 10), cloudMat);
      m.position.set((p - 1.5) * 6.5, (Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 4);
      m.scale.set(1.3, 0.55, 0.9); g.add(m);
    }
    g.position.set((Math.random() - 0.5) * 420, 68 + Math.random() * 44, (Math.random() - 0.5) * 420);
    scene.add(g);
    animated.clouds.push({ group: g, speed: 1.4 + Math.random() * 2.2 });
  }

  const lagoon = createPlanarLagoonWater(sunDir);
  scene.add(lagoon.waterMesh);

  // === 12. COLLECTIBLES: BOWLING PINS, COINS, SKY RINGS ===
  const pins = [];
  const pinWhite = new THREE.MeshStandardMaterial({ color: 0xfff8ee, roughness: 0.3 });
  const pinRed = new THREE.MeshStandardMaterial({ color: 0xff2a6d, roughness: 0.3 });
  function spawnPins() {
    pins.forEach(p => scene.remove(p.mesh));
    pins.length = 0;
    [[0, 58], [-76, 0], [76, 0]].forEach(([cx, cz]) => {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col <= row; col++) {
          const x = cx + (col - row / 2) * 2.5, z = cz + row * 2.3;
          const g = new THREE.Group();
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.78, 2.6, 16), pinWhite); b.position.y = 1.3; b.castShadow = true;
          const s = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 0.42, 16), pinRed); s.position.y = 2.0;
          const n = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 0.85, 16), pinWhite); n.position.y = 2.95;
          const c = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), pinWhite); c.position.y = 3.55; c.castShadow = true;
          g.add(b, s, n, c);
          g.position.set(x, getTerrainHeight(x, z) + 0.14, z);
          scene.add(g);
          pins.push({ mesh: g, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, hit: false });
        }
      }
    });
  }
  spawnPins();

  const coins = [];
  const coinGeo = new THREE.CylinderGeometry(1.3, 1.3, 0.32, 24);
  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xffcc3d, emissive: 0x884c00, emissiveIntensity: 0.9, metalness: 0.94, roughness: 0.12
  });
  function spawnCoins() {
    coins.forEach(c => scene.remove(c.mesh));
    coins.length = 0;
    const spots = [];
    for (let x = -120; x <= 120; x += 30) { if (Math.abs(x) >= 22) spots.push([x, ROAD_Y + 2.2, 0]); }
    // Dramatic mid-air coin arc right across the OPEN DRAWBRIDGE GAP!
    spots.push([0, 9.5, 118], [0, 12.2, 132], [0, 9.5, 146]);
    spots.push([0, ROAD_Y + 2.2, -28], [0, ROAD_Y + 2.2, 32], [0, ROAD_Y + 2.2, 200]);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, rad = 52 + (i % 2) * 36;
      spots.push([Math.cos(a) * rad, 20 + (i % 3) * 11, Math.sin(a) * rad + 20]);
    }
    spots.forEach(([x, y, z], idx) => {
      const mesh = new THREE.Mesh(coinGeo, coinMat);
      mesh.rotation.z = Math.PI / 2; mesh.position.set(x, y, z); mesh.castShadow = true;
      scene.add(mesh);
      coins.push({ mesh, baseY: y, phase: idx * 0.6, collected: false });
    });
  }
  spawnCoins();

  const boostRings = [];
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xff48c4, emissive: 0xff2a7a, emissiveIntensity: 2.6, metalness: 0.7, roughness: 0.18
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, rad = 68;
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.55, 14, 36), ringMat);
    mesh.position.set(Math.cos(a) * rad, 24 + (i % 2) * 11, Math.sin(a) * rad + 28);
    mesh.rotation.y = -a; scene.add(mesh);
    boostRings.push({ mesh, cooldown: 0 });
  }

  // === UPDATE WORLD + POLICE CHASE + HELICOPTER SPOTLIGHT ===
  function updateWorld(dt, elapsed, playerPos, isPlaying) {
    if (animated.moulinSails) animated.moulinSails.rotation.z -= 0.75 * dt;
    animated.clouds.forEach(cl => {
      cl.group.position.x += cl.speed * dt;
      if (cl.group.position.x > 250) cl.group.position.x = -250;
    });
    if (animated.palmFrondMat?.userData.shader) animated.palmFrondMat.userData.shader.uniforms.uTime.value = elapsed;
    if (animated.godRayMat) animated.godRayMat.uniforms.uTime.value = elapsed;
    wetRoad.sharedUniforms.uTime.value = elapsed;
    lagoon.waterMat.uniforms.uTime.value = elapsed;

    // Pulse giant LED screens & drawbridge warning beacons
    const pulse = 0.8 + 0.25 * Math.sin(elapsed * 4.5);
    animated.giantScreenMats.forEach((m, i) => {
      m.emissiveIntensity = 2.4 + 0.65 * Math.sin(elapsed * 3.2 + i * 1.4);
    });
    warnRedMat.emissiveIntensity = 1.6 + 3.2 * (Math.sin(elapsed * 7.5) * 0.5 + 0.5);
    void pulse;

    // Update 2 White Police Cars: patrol / chase along Pigalle & flash Red/Blue lights!
    let closestPoliceDist = 999;
    policeCars.forEach((pc, idx) => {
      const flash = Math.floor(elapsed * 9 + idx * 1.5) % 2 === 0;
      pc.redLight.intensity = flash ? 38 : 2;
      pc.blueLight.intensity = flash ? 2 : 38;
      pc.redPod.material.emissiveIntensity = flash ? 6.5 : 0.4;
      pc.bluePod.material.emissiveIntensity = flash ? 0.4 : 6.5;

      if (isPlaying && playerPos && playerPos.z < 76) {
        // Active dramatic pursuit on the Pigalle avenues!
        const targetX = playerPos.x + (idx === 0 ? -4.5 : 4.5);
        const targetZ = playerPos.z + (idx === 0 ? -11.0 : -18.0);
        const dx = targetX - pc.mesh.position.x;
        const dz = targetZ - pc.mesh.position.z;
        const dist = Math.hypot(dx, dz);
        const desiredHeading = Math.atan2(dx, dz);
        const diff = ((desiredHeading - pc.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        pc.heading += Math.max(-2.6 * dt, Math.min(2.6 * dt, diff));
        const spd = dist > 9 ? 28 : Math.max(8, dist * 2.4);
        pc.mesh.position.x += Math.sin(pc.heading) * spd * dt;
        pc.mesh.position.z += Math.cos(pc.heading) * spd * dt;
        // Keep police cars out of the lagoon water
        pc.mesh.position.z = Math.min(74, Math.max(-44, pc.mesh.position.z));
        pc.mesh.position.x = Math.min(125, Math.max(-125, pc.mesh.position.x));
        pc.mesh.position.y = getTerrainHeight(pc.mesh.position.x, pc.mesh.position.z) + 0.08;
        pc.mesh.rotation.y = pc.heading;
        pc.wheels.forEach(w => (w.rotation.x += (spd / 0.38) * dt));
        closestPoliceDist = Math.min(closestPoliceDist, Math.hypot(playerPos.x - pc.mesh.position.x, playerPos.z - pc.mesh.position.z));
      } else {
        // Scenic boulevard patrol on menu / when player is across the drawbridge
        const t = elapsed * 0.45 + idx * Math.PI;
        const px = idx === 0 ? Math.sin(t) * 65 : -5.5;
        const pz = idx === 0 ? 5.2 : Math.cos(t) * 32;
        const dx = px - pc.mesh.position.x, dz = pz - pc.mesh.position.z;
        pc.heading = Math.atan2(dx, dz);
        pc.mesh.position.set(px, ROAD_Y + 0.08, pz);
        pc.mesh.rotation.y = pc.heading;
        pc.wheels.forEach(w => (w.rotation.x += 18 * dt));
      }
    });

    // Update Police Helicopter circling overhead & tracking player with sweeping searchlight!
    policeHeli.mainRotor.rotation.y += 28 * dt;
    policeHeli.tailRotor.rotation.x += 34 * dt;
    policeHeli.angle += 0.42 * dt;
    const focusX = (isPlaying && playerPos) ? playerPos.x : 0;
    const focusZ = (isPlaying && playerPos) ? playerPos.z : -10;
    const hx = focusX + Math.cos(policeHeli.angle) * 20;
    const hz = focusZ + Math.sin(policeHeli.angle) * 20;
    const hy = Math.max(19, ((isPlaying && playerPos) ? playerPos.y : 0) + 18) + Math.sin(elapsed * 1.4) * 1.5;
    policeHeli.mesh.position.lerp(new THREE.Vector3(hx, hy, hz), 2.5 * dt);
    policeHeli.mesh.lookAt(focusX, hy - 3, focusZ);

    // Aim volumetric spotlight cone & real SpotLight directly onto the player!
    const aimPos = new THREE.Vector3(
      focusX + Math.sin(elapsed * 1.8) * 2.5,
      (isPlaying && playerPos) ? playerPos.y : 0,
      focusZ + Math.cos(elapsed * 1.5) * 2.5
    );
    policeHeli.spotTarget.position.copy(aimPos);
    const localAim = policeHeli.mesh.worldToLocal(aimPos.clone()).sub(policeHeli.spotlightPivot.position).normalize();
    policeHeli.spotlightPivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), localAim);

    return Math.max(0, 1 - closestPoliceDist / 48);
  }

  return {
    buildings,
    pins,
    coins,
    boostRings,
    spawnPins,
    spawnCoins,
    lagoon,
    wetRoad,
    policeCars,
    policeHeli,
    updateWorld
  };
}
