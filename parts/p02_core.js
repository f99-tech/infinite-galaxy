/* =====================================================================
   PART 1 — CORE: imports, seeded randomness, names, quality presets,
   renderer, shared GLSL, the 3D noise texture and shared uniforms.
   ===================================================================== */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ---------- Seeded random numbers ----------
   mulberry32 is small, fast and fully deterministic: the same seed always
   produces the same sequence, which makes universes shareable by seed.   */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashInts(a, b) { // combine two integers into a well-mixed 32-bit seed
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
class RNG {
  constructor(seed) { this.f = mulberry32(seed >>> 0); }
  next() { return this.f(); }
  range(a, b) { return a + (b - a) * this.f(); }
  int(a, b) { return Math.floor(a + (b - a + 1) * this.f()); }
  pick(arr) { return arr[Math.floor(this.f() * arr.length)]; }
  chance(p) { return this.f() < p; }
  gauss() { const u = Math.max(this.f(), 1e-9), v = this.f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }
}

/* ---------- Procedural names ---------- */
const SYL_A = ['ka', 've', 'lor', 'tha', 'ze', 'ny', 'or', 'cy', 'lu', 'ix', 'mor', 'sel', 'ery', 'vo', 'qua', 'tri', 'ael', 'dra',
  'phe', 'ru', 'gal', 'os', 'ira', 'um', 'xe', 'no', 'ta', 'syr', 'bel', 'cor', 'dy', 'eph', 'han', 'ki', 'mi', 'sa', 'tor', 'ul'];
const SYL_B = ['n', 'r', 'th', 's', 'x', 'l', 'm', 'ra', 'on', 'is', 'ar', 'el', 'us', 'ia', 'or', 'ion', 'ae', 'ys'];
const GREEK = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Sigma', 'Tau', 'Omega'];
function properName(rng) {
  let s = '';
  const n = rng.int(2, 3);
  for (let i = 0; i < n; i++) s += rng.pick(SYL_A);
  if (rng.chance(0.55)) s += rng.pick(SYL_B);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function starName(rng) {
  const r = rng.next();
  if (r < 0.45) return properName(rng);
  if (r < 0.7) return GREEK[rng.int(0, GREEK.length - 1)] + ' ' + properName(rng);
  return 'IGX-' + rng.int(1000, 99999);
}
function galaxyName(rng) { return rng.chance(0.5) ? 'IGC ' + rng.int(100, 9999) : properName(rng) + ' ' + rng.pick(['Cloud', 'Spiral', 'Cluster', 'Wheel', 'Veil', 'Drift']); }
function nebulaName(rng) { return properName(rng) + ' ' + rng.pick(['Nebula', 'Cloud', 'Veil', 'Pillars', 'Rift', 'Bloom']); }

/* ---------- Blackbody colour (Kelvin → linear RGB), CPU twin of the GLSL ---------- */
function blackbody(tK, out) {
  const t = clamp(tK, 1000, 40000) / 100;
  let r, g, b;
  r = t <= 66 ? 1 : clamp(1.292936 * Math.pow(t - 60, -0.1332047), 0, 1);
  g = t <= 66 ? clamp(0.3900816 * Math.log(t) - 0.6318414, 0, 1) : clamp(1.129891 * Math.pow(t - 60, -0.0755148), 0, 1);
  b = t >= 66 ? 1 : t <= 19 ? 0 : clamp(0.5432068 * Math.log(t - 10) - 1.1962541, 0, 1);
  out.setRGB(Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2));
  return out;
}

/* ---------- Quality presets ----------
   Every value is applied live (no reload). "custom" starts as a copy of
   the current preset and is edited from the Settings panel.            */
const PRESETS = {
  low:    { stars: 50e3,  galaxies: 50,   nebulae: 0,  steps: 0,   scale: 1.0, bloom: 0,   parts: 0.3,
            fx: { nebulae: false, bloom: false, post: false, flares: false, blackhole: false, lensing: false, asteroids: false,
                  meteors: false, comets: false, fleets: false, station: false, supernova: false, wormhole: false, aurora: true, adaptive: false } },
  medium: { stars: 300e3, galaxies: 200,  nebulae: 4,  steps: 24,  scale: 1.0, bloom: 0.9, parts: 0.6,
            fx: { nebulae: true, bloom: true, post: true, flares: false, blackhole: false, lensing: false, asteroids: false,
                  meteors: false, comets: false, fleets: false, station: false, supernova: false, wormhole: false, aurora: true, adaptive: false } },
  high:   { stars: 1.5e6, galaxies: 500,  nebulae: 8,  steps: 48,  scale: 1.0, bloom: 1.1, parts: 1.0,
            fx: { nebulae: true, bloom: true, post: true, flares: true, blackhole: true, lensing: false, asteroids: true,
                  meteors: true, comets: false, fleets: false, station: true, supernova: true, wormhole: true, aurora: true, adaptive: false } },
  ultra:  { stars: 5e6,   galaxies: 1000, nebulae: 12, steps: 96,  scale: 1.0, bloom: 1.2, parts: 1.6,
            fx: { nebulae: true, bloom: true, post: true, flares: true, blackhole: true, lensing: true, asteroids: true,
                  meteors: true, comets: true, fleets: true, station: true, supernova: true, wormhole: true, aurora: true, adaptive: false } },
  insane: { stars: 16e6,  galaxies: 2000, nebulae: 16, steps: 160, scale: 1.5, bloom: 1.3, parts: 3.0,
            fx: { nebulae: true, bloom: true, post: true, flares: true, blackhole: true, lensing: true, asteroids: true,
                  meteors: true, comets: true, fleets: true, station: true, supernova: true, wormhole: true, aurora: true, adaptive: false } },
};
const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra', 'insane'];
const FX_LABELS = { nebulae: 'Nebulae', bloom: 'Bloom', post: 'Post FX', flares: 'Lens flares', blackhole: 'Black hole', lensing: 'Lensing',
  asteroids: 'Asteroids', meteors: 'Meteors', comets: 'Comets', fleets: 'Fleets', station: 'Station', supernova: 'Supernovae',
  wormhole: 'Wormhole', aurora: 'Auroras', adaptive: 'Adaptive res' };
const MAX_STARS = 16e6, MAX_GALAXIES = 2000, MAX_NEBULAE = 16, MAX_SYSTEMS = 480;

/* Live configuration (a deep copy of a preset, possibly edited) */
const CFG = { name: 'high' };
function loadPreset(name) {
  const p = PRESETS[name];
  Object.assign(CFG, JSON.parse(JSON.stringify(p)));
  CFG.name = name;
}
loadPreset('high');

/* ---------- Global state ---------- */
const urlSeed = parseInt(new URLSearchParams(location.search).get('seed'), 10);
const S = {
  seed: Number.isFinite(urlSeed) ? (urlSeed >>> 0) : (Math.random() * 1e9) >>> 0,
  mode: 'intro',            // intro | explore | orbit | fly | cinematic | benchmark | photo | collision
  prevMode: 'explore',
  timeIdx: 3,               // index into TIME_STEPS
  paused: false,
  hud: true,
  muted: false,
  sysTime: 0,               // star-system clock (orbits), seconds × timescale
  realTime: 0,
  renderScale: 1,
  adaptiveScale: 1,
  warp: 0,                  // 0..1 visual warp factor
  speed: 0,                 // current speed in galaxy units / s
};
const TIME_STEPS = [0, 0.1, 0.25, 1, 10, 100, 1000, 10000];
const timeScale = () => (S.paused ? 0 : TIME_STEPS[S.timeIdx]);

/* Scale conventions
   1 galaxy unit (gu) = 50 light years; the main galaxy is 2,000 gu across.
   Star systems live in a separate scene: 1 gu = SYS_SCALE system units (su).
   The camera position is kept in JS doubles, so the system scene is always
   rendered close to the origin with full float precision.                 */
const GU_LY = 50;
const SYS_SCALE = 200;
const GAL_R = 1000;
const GAL_V = 1.6;              // flat rotation curve constant: ω(r) = GAL_V / (r + 30)
const omegaAt = (r) => GAL_V / (r + 30);

/* ---------- Renderer ---------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
renderer.autoClear = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the final pass encodes sRGB itself
renderer.toneMapping = THREE.NoToneMapping;
renderer.setClearColor(0x000000, 1);
const gl = renderer.getContext();
const GPU_NAME = (() => {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const s = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return String(s).replace(/^ANGLE \((.*)\)$/, '$1').replace(/Direct3D11.*$/i, '').replace(/,\s*$/, '');
})();

/* ---------- Shared GLSL ---------- */
const GLSL_COMMON = /* glsl */`
precision highp sampler3D;
uniform sampler3D uNoise;
#define PI 3.14159265
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3 * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
/* Texture-based noise: one trilinear fetch instead of 8 hashes.
   R = value noise (16 cells per tile), G = Worley F1 (8 cells), B = second value noise. */
float tn(vec3 p){ return texture(uNoise, p * 0.0625).r; }
float tn2(vec3 p){ return texture(uNoise, p * 0.0625).b; }
float tw(vec3 p){ return texture(uNoise, p * 0.125).g; }
float fbmT(vec3 p, int oct){ float a = 0.5, s = 0.0, n = 0.0;
  for(int i = 0; i < 8; i++){ if(i >= oct) break; s += a * tn(p); n += a; p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s / n; }
float ridgeT(vec3 p, int oct){ float a = 0.5, s = 0.0, n = 0.0;
  for(int i = 0; i < 8; i++){ if(i >= oct) break; float v = 1.0 - abs(tn(p) * 2.0 - 1.0); s += a * v * v; n += a; p = p * 2.07 + vec3(4.1, 1.3, 7.7); a *= 0.5; }
  return s / n; }
vec3 blackbody(float t){
  t = clamp(t, 1000.0, 40000.0) / 100.0; vec3 c;
  c.r = t <= 66.0 ? 1.0 : clamp(1.292936 * pow(t - 60.0, -0.1332047), 0.0, 1.0);
  c.g = t <= 66.0 ? clamp(0.3900816 * log(t) - 0.6318414, 0.0, 1.0) : clamp(1.129891 * pow(t - 60.0, -0.0755148), 0.0, 1.0);
  c.b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.5432068 * log(t - 10.0) - 1.1962541, 0.0, 1.0));
  return pow(c, vec3(2.2));
}
`;
/* Camera-facing billboard helper for vertex shaders (mesh quads). */
const GLSL_BILLBOARD = /* glsl */`
vec3 billboard(vec3 center, vec2 offs){
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  return center + right * offs.x + up * offs.y;
}`;

/* ---------- 64³ tileable noise texture (built once on the CPU) ---------- */
function buildNoiseTexture() {
  const N = 64, data = new Uint8Array(N * N * N * 4);
  const hv = (x, y, z, per, salt) => { // periodic lattice hash in [0,1)
    x = ((x % per) + per) % per; y = ((y % per) + per) % per; z = ((z % per) + per) % per;
    return hashInts(hashInts(x * 73856093 + salt, y * 19349663), z * 83492791) / 4294967296;
  };
  const vnoise = (px, py, pz, per, salt) => {
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    const fx = px - ix, fy = py - iy, fz = pz - iz;
    const ux = smooth(fx), uy = smooth(fy), uz = smooth(fz);
    let v = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
      v += hv(ix + dx, iy + dy, iz + dz, per, salt) * (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy) * (dz ? uz : 1 - uz);
    }
    return v;
  };
  // Worley feature points for 8×8×8 periodic cells
  const W = 8, feat = new Float32Array(W * W * W * 3);
  for (let i = 0; i < W * W * W; i++) { feat[i * 3] = hv(i, 1, 2, 1e9, 11); feat[i * 3 + 1] = hv(i, 3, 4, 1e9, 12); feat[i * 3 + 2] = hv(i, 5, 6, 1e9, 13); }
  let o = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const sx = (x / N) * 16, sy = (y / N) * 16, sz = (z / N) * 16;
    const a = vnoise(sx, sy, sz, 16, 1);
    const b = vnoise(sx + 5.3, sy + 1.7, sz + 9.1, 16, 7);
    const wx = (x / N) * W, wy = (y / N) * W, wz = (z / N) * W;
    const cx = Math.floor(wx), cy = Math.floor(wy), cz = Math.floor(wz);
    let d2 = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j, gz = cz + k;
      const ci = ((((gz % W) + W) % W) * W + (((gy % W) + W) % W)) * W + (((gx % W) + W) % W);
      const fx = gx + feat[ci * 3] - wx, fy = gy + feat[ci * 3 + 1] - wy, fz = gz + feat[ci * 3 + 2] - wz;
      const d = fx * fx + fy * fy + fz * fz; if (d < d2) d2 = d;
    }
    data[o++] = a * 255; data[o++] = clamp(Math.sqrt(d2), 0, 1) * 255; data[o++] = b * 255; data[o++] = 255;
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1; tex.needsUpdate = true;
  return tex;
}
const NOISE_TEX = buildNoiseTexture();

/* ---------- Shared uniforms (same objects referenced by many materials) ---------- */
const U = {
  uNoise: { value: NOISE_TEX },
  uTime: { value: 0 },        // real seconds (twinkle, shimmer)
  uGalTime: { value: 0 },     // galactic rotation clock
  uSysTime: { value: 0 },     // star-system clock
  uPixelScale: { value: 800 },// pixels per world unit at distance 1
  uSeedU: { value: 1 },       // uint seed for GPU star generation
  uSeedF: { value: 0.5 },     // float seed for noise offsets
  uArms: { value: 2 }, uTanPitch: { value: 0.25 }, uArmOff: { value: 0 },
  uBulgeR: { value: 140 }, uDiskR: { value: 900 },
  uHidePos: { value: new THREE.Vector3(1e9, 0, 0) }, uHideR: { value: 0 },
  uStarBright: { value: 1 },
};

/* ---------- Galaxy shape parameters derived from the seed ---------- */
const GAL = { arms: 2, tanPitch: 0.25, armOff: 0, bulgeR: 140, name: '', hueA: 0, coreTemp: 4500 };
function setGalaxyParams(seed) {
  const r = new RNG(hashInts(seed, 1));
  GAL.arms = r.int(2, 4);
  GAL.tanPitch = Math.tan(THREE.MathUtils.degToRad(r.range(20, 30)));
  GAL.armOff = r.range(0, TAU);
  GAL.bulgeR = r.range(110, 170);
  GAL.name = properName(r) + ' Galaxy';
  U.uArms.value = GAL.arms; U.uTanPitch.value = GAL.tanPitch; U.uArmOff.value = GAL.armOff; U.uBulgeR.value = GAL.bulgeR;
  U.uSeedU.value = hashInts(seed, 99) >>> 0; U.uSeedF.value = (hashInts(seed, 5) % 1000) / 1000;
}
/* Angle of arm k at radius r (logarithmic spiral), before differential rotation. */
const armTheta = (r, k) => Math.log(Math.max(r, 1) / 40) / GAL.tanPitch + (k * TAU) / GAL.arms + GAL.armOff;
/* Sample a point on a spiral arm. Returns polar coordinates in out = {r, th, y}. */
function sampleArm(rng, out, spread = 0.2, rMin = 120, rMax = 950) {
  const k = rng.int(0, GAL.arms - 1);
  out.r = clamp(rMin + -Math.log(1 - rng.next() * 0.97) * 330, rMin, rMax); // exponential disk, like the stars
  out.th = armTheta(out.r, k) + rng.gauss() * spread;
  out.y = rng.gauss() * (6 + out.r * 0.01);
  return out;
}
/* Current galaxy-space position of a polar point, including differential rotation. */
function galPos(r, th, y, out) {
  const a = th + omegaAt(r) * U.uGalTime.value;
  return out.set(Math.cos(a) * r, y, Math.sin(a) * r);
}

/* Reusable temporaries: no per-frame allocations in the hot loop. */
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m1 = new THREE.Matrix4(), _c1 = new THREE.Color();
const _e1 = new THREE.Euler();
