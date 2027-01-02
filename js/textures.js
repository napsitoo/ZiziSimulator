import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.157.0/build/three.module.js';

// === SOBEL HEIGHT-TO-NORMAL MAP GENERATOR ===
export function heightCanvasToNormalTexture(heightCanvas, strength = 2.4, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x, y) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const len = Math.hypot(dx, dy, 1.0) || 1;
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round(((1.0 / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

// === 5° LOW SUNSET HDRI DIRECTLY DOWN THE ROAD AXIS (Pink & Orange Parisian Dusk!) ===
export function createSunsetHDRI(renderer) {
  const w = 512;
  const h = 256;
  const data = new Float32Array(w * h * 4);

  // Sun laid down at EXACTLY 5 degrees above horizon, right along the main road axis (+Z / -Z)!
  // Let's place it down the -Z avenue (behind Moulin Rouge!) at slight azimuth 4° so long grazing shadows rake across Pigalle!
  const elevRad = (5.0 * Math.PI) / 180;
  const azimRad = (6.0 * Math.PI) / 180;
  const sunDir = new THREE.Vector3(
    Math.cos(elevRad) * Math.sin(azimRad),
    Math.sin(elevRad),
    -Math.cos(elevRad) * Math.cos(azimRad)
  ).normalize();

  const dir = new THREE.Vector3();

  for (let y = 0; y < h; y++) {
    const v = 1.0 - y / (h - 1);
    const theta = (1 - v) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const phi = (u - 0.5) * Math.PI * 2;
      dir.set(sinT * Math.sin(phi), cosT, -sinT * Math.cos(phi));

      const elev = dir.y;
      const sunDot = Math.max(0, dir.dot(sunDir));

      let r, g, b;
      if (elev >= 0) {
        // Pink & orange dusk sky: deep twilight plum-indigo zenith -> vivid sunset pink -> glowing tangerine-gold horizon!
        const tHorizon = Math.pow(1 - Math.min(1, elev), 3.0);
        const tPinkBand = Math.exp(-Math.pow((elev - 0.19) / 0.16, 2.0));
        const tMid = Math.pow(1 - Math.min(1, elev), 1.3);

        // Zenith deep indigo-violet -> pink mid -> orange-gold horizon
        r = 0.09 + tMid * 0.45 + tPinkBand * 0.85 + tHorizon * 1.95;
        g = 0.08 + tMid * 0.18 + tPinkBand * 0.28 + tHorizon * 0.88;
        b = 0.30 + tMid * 0.26 + tPinkBand * 0.48 + tHorizon * 0.22;

        // Intense golden-orange atmospheric scattering around the 5° sun down the road
        const sunAura = Math.pow(sunDot, 3.2) * (0.45 + 1.15 * tHorizon);
        r += sunAura * 2.8;
        g += sunAura * 1.25;
        b += sunAura * 0.42;

        // Lit pink-orange dusk cloud streaks
        const cloud = Math.sin(phi * 6.0 + elev * 15.0) * Math.cos(phi * 3.5 - elev * 10.0);
        if (elev > 0.04 && elev < 0.48 && cloud > 0.22) {
          const cf = (cloud - 0.22) * 0.7;
          r += cf * (1.6 + sunDot * 2.2);
          g += cf * (0.65 + sunDot * 1.1);
          b += cf * (0.75 + sunDot * 0.5);
        }

        // True HDR Sun Disc (> 18.0 radiance!)
        if (sunDot > 0.9972) {
          const disc = (sunDot - 0.9972) / 0.0028;
          r += 22.0 * disc;
          g += 13.0 * disc;
          b += 5.5 * disc;
        } else if (sunDot > 0.965) {
          const halo = Math.pow((sunDot - 0.965) / 0.0322, 2.4);
          r += 4.5 * halo;
          g += 2.0 * halo;
          b += 0.85 * halo;
        }
      } else {
        // Warm pink-amber neon street bounce below horizon
        const gT = Math.min(1, -elev * 2.6);
        r = 0.72 * (1 - gT) + 0.14 * gT;
        g = 0.34 * (1 - gT) + 0.10 * gT;
        b = 0.38 * (1 - gT) + 0.16 * gT;
      }

      const idx = (y * w + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const hdrTex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(hdrTex).texture;
  pmrem.dispose();

  return { hdrTex, envMap, sunDir };
}

// === HAUSSMANN FACADE WITH SKY-REFLECTING GLASS ROUGHNESS MAP + PIGALLE NEON SHOPFRONT ===
export function createPigalleBuildingPBR(shopSpec) {
  const w = 512, h = 1024;
  const colC = document.createElement('canvas'); colC.width = w; colC.height = h;
  const emiC = document.createElement('canvas'); emiC.width = w; emiC.height = h;
  const rghC = document.createElement('canvas'); rghC.width = w; rghC.height = h;
  const metC = document.createElement('canvas'); metC.width = w; metC.height = h;
  const hgtC = document.createElement('canvas'); hgtC.width = w; hgtC.height = h;

  const cc = colC.getContext('2d');
  const ec = emiC.getContext('2d');
  const rc = rghC.getContext('2d');
  const mc = metC.getContext('2d');
  const hc = hgtC.getContext('2d');

  // Haussmann stucco/plaster stone: rough matte (roughness ~0.90), non-metallic
  cc.fillStyle = shopSpec.stoneColor || '#dfd2bc'; cc.fillRect(0, 0, w, h);
  ec.fillStyle = '#000000'; ec.fillRect(0, 0, w, h);
  rc.fillStyle = '#e6e6e6'; rc.fillRect(0, 0, w, h);
  mc.fillStyle = '#0a0a0a'; mc.fillRect(0, 0, w, h);
  hc.fillStyle = '#909090'; hc.fillRect(0, 0, w, h);

  // Limestone ashlar courses
  for (let y = 0; y < 740; y += 28) {
    cc.fillStyle = 'rgba(70,58,44,0.12)'; cc.fillRect(0, y, w, 2);
    hc.fillStyle = '#626262'; hc.fillRect(0, y, w, 3);
  }

  // Tall Parisian windows: glossy sky-reflecting glass panes (roughness ~0.06, metalness ~0.85!)
  const floorYs = [70, 235, 400, 565];
  floorYs.forEach((fy, fIdx) => {
    cc.fillStyle = '#f2e8d8'; cc.fillRect(0, fy + 132, w, 12);
    hc.fillStyle = '#ececec'; hc.fillRect(0, fy + 132, w, 12);

    for (let col = 0; col < 4; col++) {
      const wx = 32 + col * 118;
      const isLit = Math.random() < 0.50;

      cc.fillStyle = '#332f2e'; cc.fillRect(wx - 4, fy - 4, 72, 118);
      hc.fillStyle = '#252525'; hc.fillRect(wx - 4, fy - 4, 72, 118);

      // Glossy glass pane reflecting pink-orange sunset sky!
      const winColor = isLit ? (Math.random() > 0.35 ? '#ffd480' : '#ff9ec4') : '#1c2436';
      cc.fillStyle = winColor; cc.fillRect(wx, fy, 64, 110);
      rc.fillStyle = '#121212'; rc.fillRect(wx, fy, 64, 110); // Mirror-smooth glass!
      mc.fillStyle = '#d8d8d8'; mc.fillRect(wx, fy, 64, 110); // Strong sky reflection!
      if (isLit) {
        ec.fillStyle = winColor;
        ec.fillRect(wx, fy, 64, 110);
      }

      // Window muntins
      cc.fillStyle = '#ebe1d3';
      cc.fillRect(wx + 30, fy, 4, 110);
      cc.fillRect(wx, fy + 38, 64, 4);
      cc.fillRect(wx, fy + 74, 64, 4);
      rc.fillStyle = '#d8d8d8';
      rc.fillRect(wx + 30, fy, 4, 110);
      rc.fillRect(wx, fy + 38, 64, 4);
      rc.fillRect(wx, fy + 74, 64, 4);
      mc.fillStyle = '#080808';
      mc.fillRect(wx + 30, fy, 4, 110);
      mc.fillRect(wx, fy + 38, 64, 4);
      mc.fillRect(wx, fy + 74, 64, 4);
      ec.fillStyle = '#000000';
      ec.fillRect(wx + 30, fy, 4, 110);
      ec.fillRect(wx, fy + 38, 64, 4);
      ec.fillRect(wx, fy + 74, 64, 4);

      if (fIdx === 1 || fIdx === 3) {
        cc.fillStyle = '#161820';
        cc.fillRect(wx - 10, fy + 74, 84, 5);
        for (let bx = wx - 8; bx <= wx + 72; bx += 10) cc.fillRect(bx, fy + 74, 3, 42);
        cc.fillRect(wx - 10, fy + 112, 84, 5);
      }
    }
  });

  // === GROUND FLOOR: PIGALLE NEON SHOPFRONT ===
  const neonMain = shopSpec.neonColor || '#ff2a7a';
  const neonSec = shopSpec.neonAlt || '#ffd447';

  cc.fillStyle = '#160914'; cc.fillRect(0, 740, w, 284);
  rc.fillStyle = '#383838'; rc.fillRect(0, 740, w, 284); // Glossy dark boutique tiles
  hc.fillStyle = '#505050'; hc.fillRect(0, 740, w, 284);

  const aoGrad = cc.createLinearGradient(0, 950, 0, 1024);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.72)');
  cc.fillStyle = aoGrad; cc.fillRect(0, 950, w, 74);

  const drawNeonBox = (ctx, x, y, bw, bh, col, lw) => {
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(x, y, bw, bh);
  };
  drawNeonBox(cc, 18, 756, w - 36, 94, neonMain, 8);
  drawNeonBox(ec, 18, 756, w - 36, 94, neonMain, 11);

  for (let bx = 28; bx <= w - 28; bx += 24) {
    cc.fillStyle = neonSec; ec.fillStyle = neonSec;
    cc.beginPath(); cc.arc(bx, 756, 4.5, 0, Math.PI * 2); cc.fill();
    ec.beginPath(); ec.arc(bx, 756, 6, 0, Math.PI * 2); ec.fill();
    cc.beginPath(); cc.arc(bx, 850, 4.5, 0, Math.PI * 2); cc.fill();
    ec.beginPath(); ec.arc(bx, 850, 6, 0, Math.PI * 2); ec.fill();
  }

  const drawSignText = (ctx, glow) => {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (glow) { ctx.shadowColor = neonMain; ctx.shadowBlur = 22; }
    ctx.fillStyle = glow ? '#ffffff' : neonSec;
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText(shopSpec.title, w / 2, 795);
    ctx.fillStyle = neonMain;
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(shopSpec.subtitle, w / 2, 830);
    ctx.restore();
  };
  drawSignText(cc, false);
  drawSignText(ec, true);

  [36, 286].forEach((vx, idx) => {
    const vg = cc.createLinearGradient(vx, 868, vx, 998);
    vg.addColorStop(0, '#5a0826'); vg.addColorStop(1, '#22030e');
    cc.fillStyle = vg; cc.fillRect(vx, 868, 190, 128);
    ec.fillStyle = '#480820'; ec.fillRect(vx, 868, 190, 128);
    rc.fillStyle = '#141414'; rc.fillRect(vx, 868, 190, 128); // Glossy vitrine glass!
    mc.fillStyle = '#a0a0a0'; mc.fillRect(vx, 868, 190, 128);

    const iconCol = idx === 0 ? neonMain : neonSec;
    const drawHeart = (ctx) => {
      ctx.save();
      ctx.translate(vx + 95, 932);
      ctx.strokeStyle = iconCol; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 26);
      ctx.bezierCurveTo(-42, -4, -36, -34, 0, -14);
      ctx.bezierCurveTo(36, -34, 42, -4, 0, 26);
      ctx.stroke();
      ctx.restore();
    };
    drawHeart(cc); drawHeart(ec);
    cc.strokeStyle = '#d4a644'; cc.lineWidth = 4; cc.strokeRect(vx, 868, 190, 128);
  });

  cc.fillStyle = '#2d0916'; cc.fillRect(234, 872, 44, 152);
  cc.fillStyle = neonSec; ec.fillStyle = neonSec;
  cc.fillRect(240, 892, 32, 16); ec.fillRect(240, 892, 32, 16);

  const map = new THREE.CanvasTexture(colC);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const emissiveMap = new THREE.CanvasTexture(emiC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rghC);
  const metalnessMap = new THREE.CanvasTexture(metC);
  const normalMap = heightCanvasToNormalTexture(hgtC, 2.0, 1, 1);

  return { map, emissiveMap, roughnessMap, metalnessMap, normalMap };
}

// === GIANT PIGALLE LED BILLBOARD SCREEN TEXTURE (HDR Emissive > 1.0!) ===
export function createGiantScreenTexture(headline, subline, bg1, bg2, accent) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 256);
  g.addColorStop(0, bg1); g.addColorStop(1, bg2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);

  // Subtle LED scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 512, 2);

  // Neon frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, 492, 236);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 62px system-ui, sans-serif';
  ctx.fillText(headline, 256, 106);

  ctx.fillStyle = accent;
  ctx.font = '800 32px system-ui, sans-serif';
  ctx.fillText(subline, 256, 174);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// === ROCK & TERRAIN & RAMP & AO ===
export function createRockPBR() {
  const w = 256, h = 256;
  const colC = document.createElement('canvas'); colC.width = w; colC.height = h;
  const hgtC = document.createElement('canvas'); hgtC.width = w; hgtC.height = h;
  const cc = colC.getContext('2d'), hc = hgtC.getContext('2d');
  cc.fillStyle = '#6c6862'; cc.fillRect(0, 0, w, h);
  hc.fillStyle = '#808080'; hc.fillRect(0, 0, w, h);
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    const rx = 6 + Math.random() * 24, ry = 5 + Math.random() * 18;
    const s = 78 + Math.floor(Math.random() * 68);
    cc.fillStyle = `rgba(${s + 6},${s + 2},${s - 2},0.55)`;
    cc.beginPath(); cc.ellipse(x, y, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2); cc.fill();
    const hv = 60 + Math.floor(Math.random() * 170);
    hc.fillStyle = `rgba(${hv},${hv},${hv},0.5)`;
    hc.beginPath(); hc.ellipse(x, y, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2); hc.fill();
  }
  const map = new THREE.CanvasTexture(colC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightCanvasToNormalTexture(hgtC, 3.8, 1, 1);
  return { map, normalMap };
}

export function createTerrainPBR() {
  const w = 256, h = 256;
  const colC = document.createElement('canvas'); colC.width = w; colC.height = h;
  const hgtC = document.createElement('canvas'); hgtC.width = w; hgtC.height = h;
  const cc = colC.getContext('2d'), hc = hgtC.getContext('2d');
  cc.fillStyle = '#4c6d42'; cc.fillRect(0, 0, w, h);
  hc.fillStyle = '#808080'; hc.fillRect(0, 0, w, h);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * w, y = Math.random() * h, t = Math.random();
    cc.fillStyle = t > 0.65 ? '#5e8249' : (t > 0.25 ? '#405e37' : '#736c51');
    cc.fillRect(x, y, 3, 3);
    const hv = 90 + Math.floor(Math.random() * 80);
    hc.fillStyle = `rgb(${hv},${hv},${hv})`; hc.fillRect(x, y, 3, 3);
  }
  const map = new THREE.CanvasTexture(colC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(42, 42); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightCanvasToNormalTexture(hgtC, 1.8, 42, 42);
  return { map, normalMap };
}

export function createRampTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1d2028'; ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = '#ffcb3c'; ctx.lineWidth = 22; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let y = 70; y < 520; y += 96) {
    ctx.beginPath(); ctx.moveTo(38, y + 36); ctx.lineTo(128, y - 24); ctx.lineTo(218, y + 36); ctx.stroke();
  }
  ctx.fillStyle = '#ff2a7a'; ctx.fillRect(0, 0, 18, 512); ctx.fillRect(238, 0, 18, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

export function createContactAOTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(6, 8, 16, 0.72)');
  g.addColorStop(0.55, 'rgba(6, 8, 16, 0.34)');
  g.addColorStop(1, 'rgba(6, 8, 16, 0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function createNeonSignTexture(text, bg, fg, border) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = border; ctx.lineWidth = 10; ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = fg; ctx.font = '800 54px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
