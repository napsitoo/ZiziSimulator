// Seeded 2D noise + fBm + Parisian terrain, solid ramps & Open Drawbridge heightfield

function hash2(ix, iz) {
  let n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += (noise2D(x * freq, z * freq) * 2 - 1) * amp;
    norm += amp;
    freq *= 2.07;
    amp *= 0.48;
  }
  return val / norm;
}

export const ROAD_Y = 0.0;
export const WATER_Y = -2.4;
export const LAGOON_CENTER = { x: 0, z: 132 };
export const LAGOON_RX = 82;
export const LAGOON_RZ = 48;

// Open Drawbridge geometry constants (Avenue du Châtelet crossing the Lagoon!)
export const DRAWBRIDGE = {
  halfWidth: 9.2,
  northStart: 78,   // z where North leaf begins rising
  northEnd: 116,    // z tip of North leaf (raised launch lip!)
  southStart: 148,  // z tip of South leaf (landing side!)
  southEnd: 186,    // z where South leaf meets ground
  tipHeight: 8.6    // dramatic open leaf apex height!
};

// Solid wedge ramps positioned cleanly on side avenues (zero overlap with drawbridge)
export const RAMP_DEFS = [
  { x: 5.8, z: -36, width: 6.4, length: 14, height: 3.8, dirX: 0, dirZ: -1 },
  { x: 56, z: -4.5, width: 6.4, length: 14, height: 3.6, dirX: 1, dirZ: 0 },
  { x: -56, z: 4.5, width: 6.4, length: 14, height: 3.6, dirX: -1, dirZ: 0 }
];

// Multi-scale procedural Parisian topography
// Roads sit cleanly at ROAD_Y = 0.0 so the planar wet-road mirror reflection aligns pixel-perfect!
export function getTerrainHeight(x, z) {
  const bigHill = fbm(x * 0.0085 + 3.1, z * 0.0085 - 1.7, 4) * 14.0;
  const medBump = fbm(x * 0.032 - 5.2, z * 0.032 + 4.4, 3) * 2.4;
  const fineBump = fbm(x * 0.11 + 1.3, z * 0.11 + 2.9, 2) * 0.34;

  // Butte Montmartre hills rising behind Pigalle / Moulin Rouge
  const montmartre = smoothstep(-60, -210, z) * (16 + Math.max(0, fbm(x * 0.015, z * 0.015, 3)) * 12);
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimHills = smoothstep(150, 250, edgeDist) * 18;

  // Lagoon basin depression in the South (+Z)
  const ldx = (x - LAGOON_CENTER.x) / LAGOON_RX;
  const ldz = (z - LAGOON_CENTER.z) / LAGOON_RZ;
  const lagoonR = Math.sqrt(ldx * ldx + ldz * ldz);
  const lagoonMask = 1 - smoothstep(0.60, 1.16, lagoonR);

  // Road corridors flattened smoothly to ROAD_Y = 0.0 for mirror-sharp wet road reflection
  const onNS = (z < 84 || z > 180) ? (1 - smoothstep(13, 28, Math.abs(x))) : 0;
  const onEW = 1 - smoothstep(14, 30, Math.abs(z));
  const onPlaza = 1 - smoothstep(20, 36, Math.hypot(x, z));
  const onMoulinPad = 1 - smoothstep(18, 32, Math.hypot(x, z + 52));
  const roadFlatten = Math.min(1, Math.max(onNS, onEW, onPlaza, onMoulinPad));

  let h = Math.max(0.25, bigHill * 0.55 + 2.8) + medBump + fineBump + montmartre + rimHills;
  h = h * (1 - roadFlatten) + ROAD_Y * roadFlatten;

  if (lagoonMask > 0.001) {
    const basinDepth = WATER_Y - 3.6 + fbm(x * 0.06, z * 0.06, 2) * 0.6;
    h = h * (1 - lagoonMask) + basinDepth * lagoonMask;
  }

  return h;
}

// Open Drawbridge analytical surface query (2 angled raised leaves + open gap in the middle!)
export function queryDrawbridge(x, z) {
  if (Math.abs(x) > DRAWBRIDGE.halfWidth) {
    return { onBridge: false, inGap: false, y: -999, slopeAngle: 0, dirZ: 0, nearLip: false, side: null };
  }

  // North leaf: climbs from z=78 (y=0.14) up to z=116 (y=tipHeight)
  if (z >= DRAWBRIDGE.northStart && z <= DRAWBRIDGE.northEnd) {
    const len = DRAWBRIDGE.northEnd - DRAWBRIDGE.northStart;
    const t = (z - DRAWBRIDGE.northStart) / len;
    return {
      onBridge: true,
      inGap: false,
      y: 0.14 + t * DRAWBRIDGE.tipHeight,
      slopeAngle: Math.atan2(DRAWBRIDGE.tipHeight, len),
      dirZ: 1,
      nearLip: t > 0.88,
      side: 'north'
    };
  }

  // Open gap over the lagoon! (z in 116..148)
  if (z > DRAWBRIDGE.northEnd && z < DRAWBRIDGE.southStart) {
    return {
      onBridge: false,
      inGap: true,
      y: -999,
      slopeAngle: 0,
      dirZ: 0,
      nearLip: false,
      side: 'gap'
    };
  }

  // South leaf: climbs from z=186 (y=0.14) up to z=148 (y=tipHeight)
  if (z >= DRAWBRIDGE.southStart && z <= DRAWBRIDGE.southEnd) {
    const len = DRAWBRIDGE.southEnd - DRAWBRIDGE.southStart;
    const t = (DRAWBRIDGE.southEnd - z) / len; // 0 at south shore, 1 at open lip
    return {
      onBridge: true,
      inGap: false,
      y: 0.14 + t * DRAWBRIDGE.tipHeight,
      slopeAngle: Math.atan2(DRAWBRIDGE.tipHeight, len),
      dirZ: -1,
      nearLip: t > 0.88,
      side: 'south'
    };
  }

  return { onBridge: false, inGap: false, y: -999, slopeAngle: 0, dirZ: 0, nearLip: false, side: null };
}

export function queryRampSurface(x, z) {
  for (const r of RAMP_DEFS) {
    const dx = x - r.x;
    const dz = z - r.z;
    const u = r.dirZ !== 0 ? dx : dz;
    const v = r.dirZ !== 0 ? dz * r.dirZ : dx * r.dirX;
    const hw = r.width * 0.5 + 0.45;
    const hl = r.length * 0.5;
    if (Math.abs(u) <= hw && v >= -hl && v <= hl) {
      const t = (v + hl) / r.length;
      const baseH = getTerrainHeight(r.x, r.z);
      return {
        onRamp: true,
        y: baseH + t * r.height,
        t,
        slopeAngle: Math.atan2(r.height, r.length),
        dirX: r.dirX,
        dirZ: r.dirZ,
        nearLip: t > 0.86
      };
    }
  }
  return { onRamp: false, y: -999, t: 0, slopeAngle: 0, dirX: 0, dirZ: 0, nearLip: false };
}

export function isOnWetRoad(x, z) {
  if (Math.hypot(x, z) < 20.5) return true;
  if (Math.abs(z) < 11.5 && Math.abs(x) < 170) return true;
  if (Math.abs(x) < 11.5 && ((z > -75 && z < 80) || (z > 184 && z < 230))) return true;
  return false;
}

export function getDrivableSurface(x, z) {
  const terrainY = getTerrainHeight(x, z);
  const bridge = queryDrawbridge(x, z);
  const ramp = queryRampSurface(x, z);

  let y = terrainY;
  let onBridge = false;
  let onRamp = false;
  let onWater = false;

  if (bridge.onBridge && bridge.y >= y - 0.1) {
    y = bridge.y;
    onBridge = true;
  }
  if (ramp.onRamp && ramp.y >= y - 0.1) {
    y = ramp.y;
    onRamp = true;
    onBridge = false;
  }
  if (!onBridge && !onRamp && y < WATER_Y + 0.05) {
    onWater = true;
  }

  return {
    y,
    terrainY,
    onBridge,
    bridge,
    onRamp,
    ramp,
    onWater,
    onWetRoad: !onWater && !onRamp && !onBridge && isOnWetRoad(x, z)
  };
}

export function getSurfaceNormal(x, z) {
  const eps = 0.6;
  const hL = getDrivableSurface(x - eps, z).y;
  const hR = getDrivableSurface(x + eps, z).y;
  const hD = getDrivableSurface(x, z - eps).y;
  const hU = getDrivableSurface(x, z + eps).y;
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}
