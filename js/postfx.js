import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.157.0/build/three.module.js';

// === CINEMA POST-FX COMPOSER ===
// - TRUE 16-SAMPLE multi-instant Camera-Velocity Motion Blur (road streaks, car razor-sharp!)
// - HDR Bloom (> 1.0 neons, giant screens, police gyrophares, sunset disc bleed without burning!)
// - ACES Filmic Tone Mapping + Pink-Orange Dusk / Cool Shadow Cinema Color Grading + Slow-Mo Pulse

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Soft-knee HDR bright-pass extraction so colors > 1.0 bloom cleanly without harsh clipping
const BRIGHT_FRAG = `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(uThreshold * 0.75, uThreshold * 1.45, lum);
    vec3 bright = col * soft * min(lum, 6.0) / max(lum, 0.001);
    gl_FragColor = vec4(bright, 1.0);
  }
`;

const BLUR_FRAG = `
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
    sum += texture2D(tDiffuse, vUv + uDirection * 1.384615).rgb * 0.316216;
    sum += texture2D(tDiffuse, vUv - uDirection * 1.384615).rgb * 0.316216;
    sum += texture2D(tDiffuse, vUv + uDirection * 3.230769).rgb * 0.070270;
    sum += texture2D(tDiffuse, vUv - uDirection * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const COMPOSITE_FRAG = `
  uniform sampler2D tScene;
  uniform sampler2D tDepth;
  uniform sampler2D tBloom;
  uniform mat4 uInvViewProj;
  uniform mat4 uPrevViewProj;
  uniform float uMotionStrength;
  uniform float uSpeedFactor;
  uniform float uBloomStrength;
  uniform float uSlowMo;
  varying vec2 vUv;

  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    // === 16-SAMPLE MULTI-INSTANT MOTION BLUR ===
    float depth = texture2D(tDepth, vUv).r;
    vec4 ndc = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 worldPos = uInvViewProj * ndc;
    worldPos /= max(abs(worldPos.w), 0.0001);

    vec4 prevClip = uPrevViewProj * worldPos;
    vec2 prevUv = (prevClip.xy / max(abs(prevClip.w), 0.0001)) * 0.5 + 0.5;
    vec2 vel = (vUv - prevUv) * uMotionStrength;

    // Keep the vehicle center razor-sharp while road edges, palms & neons streak!
    float edgeMask = smoothstep(0.15, 0.50, length((vUv - vec2(0.5, 0.44)) * vec2(1.05, 1.35)));
    vec2 radial = (vUv - vec2(0.5, 0.48)) * (uSpeedFactor * 0.024);
    vec2 finalVel = (vel + radial) * edgeMask;

    float vLen = length(finalVel);
    if (vLen > 0.042) finalVel *= (0.042 / vLen);

    vec3 col = vec3(0.0);
    const int SAMPLES = 16;
    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) / float(SAMPLES - 1)) - 0.5;
      vec2 suv = clamp(vUv + finalVel * t, 0.001, 0.999);
      col += texture2D(tScene, suv).rgb;
    }
    col /= float(SAMPLES);

    // === HDR BLOOM HALO (neons & screens > 1.0 bleed gently without burning!) ===
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    col += bloom * (uBloomStrength + uSlowMo * 0.20);

    // ACES Filmic tone mapping in linear HDR space
    col = acesFilm(col * 1.05);
    col = pow(col, vec3(1.0 / 2.2));

    // Cinema Split-Toning: cool twilight indigo shadows + warm pink-gold sunset highlights
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 shadowTint = vec3(0.89, 0.94, 1.13);
    vec3 highlightTint = vec3(1.08, 0.99, 0.92);
    col *= mix(shadowTint, highlightTint, smoothstep(0.10, 0.76, lum));

    // Gentle S-curve contrast & saturation lift
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);
    float gray = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(gray), col, 1.14 + uSlowMo * 0.12);

    // Soft cinema vignette (deepens slightly during drawbridge slow-motion jump!)
    vec2 vigPos = (vUv - 0.5) * vec2(1.15, 1.0);
    float vig = 1.0 - smoothstep(0.36, 0.98, length(vigPos)) * (0.36 + uSlowMo * 0.22);
    col *= vig;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export class CinemaPostFX {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    const depthTex = new THREE.DepthTexture(width, height);
    depthTex.type = THREE.UnsignedIntType;

    this.sceneRT = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthTexture: depthTex
    });

    const bw = Math.max(64, Math.floor(width / 3));
    const bh = Math.max(64, Math.floor(height / 3));
    this.bloomRT1 = new THREE.WebGLRenderTarget(bw, bh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType
    });
    this.bloomRT2 = this.bloomRT1.clone();

    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BRIGHT_FRAG,
      uniforms: {
        tDiffuse: { value: this.sceneRT.texture },
        uThreshold: { value: 1.0 }
      }
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2(1 / bw, 0) }
      }
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tDepth: { value: this.sceneRT.depthTexture },
        tBloom: { value: this.bloomRT1.texture },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uMotionStrength: { value: 0.65 },
        uSpeedFactor: { value: 0.0 },
        uBloomStrength: { value: 0.48 },
        uSlowMo: { value: 0.0 }
      }
    });

    this.quadMesh = new THREE.Mesh(quadGeo, this.compositeMat);
    this.quadScene.add(this.quadMesh);

    this.currViewProj = new THREE.Matrix4();
    this.prevViewProj = new THREE.Matrix4();
    this.hasPrev = false;
  }

  resize(width, height) {
    const dpr = this.renderer.getPixelRatio();
    const rw = Math.max(1, Math.floor(width * dpr));
    const rh = Math.max(1, Math.floor(height * dpr));
    this.sceneRT.setSize(rw, rh);
    const bw = Math.max(64, Math.floor(rw / 3));
    const bh = Math.max(64, Math.floor(rh / 3));
    this.bloomRT1.setSize(bw, bh);
    this.bloomRT2.setSize(bw, bh);
  }

  render(scene, camera, speedFactor = 0, motionStrength = 0.65, slowMoAmount = 0) {
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    this.currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.hasPrev) {
      this.prevViewProj.copy(this.currViewProj);
      this.hasPrev = true;
    }

    this.quadMesh.material = this.brightMat;
    this.renderer.setRenderTarget(this.bloomRT1);
    this.renderer.render(this.quadScene, this.quadCam);

    const bw = this.bloomRT1.width, bh = this.bloomRT1.height;
    this.quadMesh.material = this.blurMat;
    for (let pass = 0; pass < 2; pass++) {
      const spread = pass === 0 ? 1.1 : 2.3;
      this.blurMat.uniforms.tDiffuse.value = this.bloomRT1.texture;
      this.blurMat.uniforms.uDirection.value.set(spread / bw, 0);
      this.renderer.setRenderTarget(this.bloomRT2);
      this.renderer.render(this.quadScene, this.quadCam);

      this.blurMat.uniforms.tDiffuse.value = this.bloomRT2.texture;
      this.blurMat.uniforms.uDirection.value.set(0, spread / bh);
      this.renderer.setRenderTarget(this.bloomRT1);
      this.renderer.render(this.quadScene, this.quadCam);
    }

    this.quadMesh.material = this.compositeMat;
    this.compositeMat.uniforms.uInvViewProj.value.copy(this.currViewProj).invert();
    this.compositeMat.uniforms.uPrevViewProj.value.copy(this.prevViewProj);
    this.compositeMat.uniforms.uSpeedFactor.value = speedFactor;
    this.compositeMat.uniforms.uMotionStrength.value = motionStrength;
    this.compositeMat.uniforms.uSlowMo.value = slowMoAmount;

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);

    this.prevViewProj.copy(this.currViewProj);
  }
}
