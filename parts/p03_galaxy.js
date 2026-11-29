
/* =====================================================================
   PART 2 — SCENES & THE MAIN GALAXY
   Three scenes are rendered in sequence every frame:
     galScene  (galaxy units, additive, no depth)  — sky, galaxies, stars…
     sysScene  (system units, depth-tested)        — the local star system
     fxScene   (camera-relative)                   — meteors, warp streaks
   ===================================================================== */
const galScene = new THREE.Scene();
const galCam = new THREE.PerspectiveCamera(60, 1, 0.05, 2e6);
const sysScene = new THREE.Scene();
const sysCam = new THREE.PerspectiveCamera(60, 1, 0.002, 30000);
const fxScene = new THREE.Scene();
const fxCam = new THREE.PerspectiveCamera(60, 1, 0.01, 2000);
const camPos = new THREE.Vector3(0, 3500, 9000);  // double-precision camera position in galaxy units
const camQuat = new THREE.Quaternion();

/* Additive material helper for the galaxy scene (depth is irrelevant there). */
function addMat(opts) {
  return new THREE.ShaderMaterial(Object.assign({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  }, opts));
}

/* ---------- Background sky: deep starfield + cosmic-web filaments ---------- */
const skyMat = addMat({
  uniforms: { uNoise: U.uNoise, uPixelScale: U.uPixelScale, uSeedF: U.uSeedF },
  side: THREE.BackSide,
  vertexShader: `varying vec3 vDir;
    void main(){ vDir = position; vec4 v = viewMatrix * vec4(position, 0.0); gl_Position = projectionMatrix * vec4(v.xyz, 1.0); }`,
  fragmentShader: GLSL_COMMON + `uniform float uPixelScale, uSeedF; varying vec3 vDir;
    vec3 layer(vec3 d, float scale, float dens, float bright){
      vec3 p = d * scale; vec3 id = floor(p); vec3 f = fract(p);
      vec3 h = hash33(id + uSeedF * 113.0);
      if(h.x > dens) return vec3(0.0);
      vec3 sp = 0.15 + 0.7 * hash33(id * 1.73 + 7.1);
      float rad = 1.4 * scale / uPixelScale;          // ≈ one pixel, in cell units
      float dd = length(f - sp);
      float s = smoothstep(rad, 0.0, dd);
      return blackbody(2800.0 + h.z * 9000.0) * s * (0.012 + pow(h.y, 12.0) * bright);
    }
    void main(){
      vec3 d = normalize(vDir);
      vec3 c = layer(d, 28.0, 0.6, 4.0) + layer(d, 70.0, 0.45, 1.5) + layer(d, 160.0, 0.3, 0.6);
      vec3 q = d * 3.0 + uSeedF * 40.0;
      float web = pow(ridgeT(q * 1.3, 5), 7.0);
      float haze = fbmT(q * 2.0 + 11.0, 4);
      c += vec3(0.25, 0.3, 0.65) * web * 0.05 + vec3(0.35, 0.2, 0.5) * pow(haze, 3.0) * 0.012;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), skyMat);
sky.frustumCulled = false; sky.renderOrder = 0; galScene.add(sky);

/* ---------- Distant galaxies (instanced, procedural shapes, LOD by footprint) ---------- */
const GALAXIES = []; // CPU list for picking: {pos, name, type, size}
const GAL_TYPES = ['Spiral galaxy', 'Elliptical galaxy', 'Irregular galaxy', 'Quasar'];
const farGalGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
const fgPos = new Float32Array(MAX_GALAXIES * 3), fgAx = new Float32Array(MAX_GALAXIES * 3),
  fgAy = new Float32Array(MAX_GALAXIES * 3), fgP = new Float32Array(MAX_GALAXIES * 4);
farGalGeo.setAttribute('aPos', new THREE.InstancedBufferAttribute(fgPos, 3));
farGalGeo.setAttribute('aAx', new THREE.InstancedBufferAttribute(fgAx, 3));
farGalGeo.setAttribute('aAy', new THREE.InstancedBufferAttribute(fgAy, 3));
farGalGeo.setAttribute('aP', new THREE.InstancedBufferAttribute(fgP, 4));
const farGalMat = addMat({
  uniforms: { uNoise: U.uNoise, uTime: U.uTime },
  vertexShader: `attribute vec3 aPos, aAx, aAy; attribute vec4 aP; varying vec2 vUv; varying vec4 vP;
    void main(){ vUv = position.xy; vP = aP; vec3 w = aPos + aAx * position.x + aAy * position.y;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
  fragmentShader: GLSL_COMMON + `uniform float uTime; varying vec2 vUv; varying vec4 vP;
    void main(){
      float r = length(vUv); if(r > 1.0) discard;
      int type = int(vP.x + 0.5); float seed = vP.y; float br = vP.z;
      int oct = fwidth(vUv.x) < 0.02 ? 4 : 1;                 // LOD: detail only when large on screen
      vec3 hueA = mix(vec3(0.55, 0.7, 1.0), vec3(1.0, 0.8, 0.6), vP.w);
      vec3 c = vec3(0.0);
      if(type == 0){
        float a = atan(vUv.y, vUv.x);
        float arm = pow(0.5 + 0.5 * cos(2.0 * (a - log(r + 0.03) * (2.5 + seed * 2.0)) + seed * 6.28), 2.5);
        float cl = oct > 1 ? fbmT(vec3(vUv * 5.0, seed * 50.0), oct) * 1.6 : 0.8;
        c = vec3(1.0, 0.85, 0.6) * exp(-r * r * 90.0) * 3.0 + hueA * exp(-r * 3.6) * (0.2 + arm * cl * 1.3)
          + vec3(1.0, 0.35, 0.6) * exp(-r * 3.0) * arm * pow(cl, 5.0) * 0.6;
      } else if(type == 1){
        c = vec3(1.0, 0.82, 0.62) * exp(-7.5 * pow(r, 0.55)) * 3.5;
      } else if(type == 2){
        float n = oct > 1 ? fbmT(vec3(vUv * 2.5, seed * 30.0), oct) : 0.5;
        c = mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.45, 0.7), smoothstep(0.55, 0.75, n)) * smoothstep(0.35, 0.7, n) * exp(-r * 2.2) * 1.6;
      } else {
        float jet = exp(-abs(vUv.x) * 70.0) * exp(-abs(vUv.y) * 2.2) * (0.6 + 0.4 * sin(vUv.y * 30.0 - uTime * 2.0 * sign(vUv.y)));
        c = vec3(0.7, 0.8, 1.0) * exp(-r * r * 2500.0) * 40.0 + vec3(0.5, 0.6, 1.4) * jet * 1.5 + vec3(1.0, 0.8, 0.7) * exp(-r * 12.0) * 0.4;
      }
      c *= br * (1.0 - smoothstep(0.75, 1.0, r));
      gl_FragColor = vec4(c, 1.0);
    }`,
});
const farGals = new THREE.Mesh(farGalGeo, farGalMat);
farGals.frustumCulled = false; farGals.renderOrder = 1; galScene.add(farGals);

function buildFarGalaxies(seed) {
  const rng = new RNG(hashInts(seed, 2));
  GALAXIES.length = 0;
  const n = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < MAX_GALAXIES; i++) {
    // random direction, avoid nothing: the shell surrounds everything
    const u = rng.range(-1, 1), phi = rng.range(0, TAU), s = Math.sqrt(1 - u * u);
    const near = i < 4; // a few large satellite galaxies close enough to show parallax
    const dist = near ? rng.range(3500, 7000) : rng.range(25000, 90000);
    const p = new THREE.Vector3(Math.cos(phi) * s, u, Math.sin(phi) * s).multiplyScalar(dist);
    const r = rng.next();
    const type = r < 0.5 ? 0 : r < 0.75 ? 1 : r < 0.94 ? 2 : 3;
    const ang = near ? rng.range(0.05, 0.12) : Math.pow(rng.next(), 3) * 0.02 + 0.0015;
    const size = dist * ang * (type === 3 ? 0.6 : 1);
    // orientation: random disc normal, then build two in-plane axes
    n.set(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
    t1.copy(p).normalize().cross(n); if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0); t1.normalize();
    t2.copy(n).cross(t1).normalize();
    // keep discs at least partly facing the viewer so they don't vanish edge-on
    const facing = p.clone().normalize().negate();
    t2.lerp(facing, 0.35).normalize();
    const squash = type === 1 ? rng.range(0.5, 1) : 1;
    t1.multiplyScalar(size); t2.multiplyScalar(size * squash);
    fgPos.set([p.x, p.y, p.z], i * 3); fgAx.set([t1.x, t1.y, t1.z], i * 3); fgAy.set([t2.x, t2.y, t2.z], i * 3);
    fgP.set([type, rng.next(), (near ? 0.5 : 0.25 + rng.next() * 0.55) * (type === 3 ? 0.7 : 1), rng.next()], i * 4);
    GALAXIES.push({ pos: p, name: type === 3 ? 'QSO J' + rng.int(1000, 9999) + '+' + rng.int(10, 89) : galaxyName(rng), type: GAL_TYPES[type], size, quasar: type === 3 });
  }
  for (const k of ['aPos', 'aAx', 'aAy', 'aP']) farGalGeo.attributes[k].needsUpdate = true;
}

/* ---------- Galaxy disk haze: unresolved starlight, arms, dust lanes ---------- */
const GLSL_ARMS = `
uniform float uArms, uTanPitch, uArmOff, uBulgeR, uGalTime;
float armTh(float r, float k){ return log(max(r, 1.0) / 40.0) / uTanPitch + k * 6.2831853 / uArms + uArmOff; }
float armDensity(float r, float th, float w){ float best = 0.0;
  for(int k = 0; k < 4; k++){ if(float(k) >= uArms) break; float d = th - armTh(r, float(k)); d = mod(d + PI, 2.0 * PI) - PI; best = max(best, exp(-d * d / w)); }
  return best; }
`;
const hazeMat = addMat({
  uniforms: { uNoise: U.uNoise, uArms: U.uArms, uTanPitch: U.uTanPitch, uArmOff: U.uArmOff, uBulgeR: U.uBulgeR, uGalTime: U.uGalTime, uSeedF: U.uSeedF },
  side: THREE.DoubleSide,
  vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: GLSL_COMMON + GLSL_ARMS + `uniform float uSeedF; varying vec3 vW;
    void main(){
      float r = length(vW.xz);
      float th0 = atan(vW.z, vW.x) - ${GAL_V.toFixed(3)} / (r + 30.0) * uGalTime;   // co-rotating frame
      vec2 q = vec2(cos(th0), sin(th0)) * r;
      float arm = armDensity(r, th0, 0.08);
      float dust = armDensity(r, th0 + 0.13, 0.012);
      float disk = exp(-r / 330.0);
      float bulge = exp(-r * r / (uBulgeR * uBulgeR * 0.7));
      float cl = fbmT(vec3(q * 0.012, uSeedF * 10.0), 4);
      vec3 c = vec3(1.0, 0.8, 0.55) * bulge * 0.8
             + vec3(0.5, 0.65, 1.0) * disk * (0.1 + arm * 1.5) * (0.5 + cl)
             + vec3(1.0, 0.3, 0.55) * disk * arm * pow(cl, 4.0) * 1.6;
      c *= 1.0 - dust * 0.8 * smoothstep(60.0, 240.0, r) * (0.6 + cl * 0.6);
      vec3 vd = normalize(vW - cameraPosition);
      float f = smoothstep(0.02, 0.4, abs(vd.y)) * (1.0 - smoothstep(1050.0, 1350.0, r));
      gl_FragColor = vec4(c * f * 0.35, 1.0);
    }`,
});
const haze = new THREE.Mesh(new THREE.PlaneGeometry(2700, 2700).rotateX(-Math.PI / 2), hazeMat);
haze.frustumCulled = false; haze.renderOrder = 2; galScene.add(haze);

/* ---------- Bulge glow billboard ---------- */
const bulgeMat = addMat({
  uniforms: { uSize: { value: 700 } },
  vertexShader: GLSL_BILLBOARD + `uniform float uSize; varying vec2 vUv; varying float vFade;
    void main(){ vUv = position.xy; vec3 w = billboard(vec3(0.0), position.xy * uSize);
      vFade = smoothstep(60.0, 260.0, length(cameraPosition));
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
  fragmentShader: `varying vec2 vUv; varying float vFade;
    void main(){ float r = length(vUv) * 2.0; float g = exp(-r * r * 30.0) * 1.1 + exp(-r * 7.0) * 0.18;
      gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * g * vFade * (1.0 - smoothstep(0.8, 1.0, r)), 1.0); }`,
});
const bulge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bulgeMat);
bulge.frustumCulled = false; bulge.renderOrder = 3; galScene.add(bulge);

/* ---------- GPU-procedural star field ----------
   No vertex data at all: every star is generated in the vertex shader from
   gl_VertexID + seed (bulge, arms, disk, open clusters, globular clusters).
   Changing the star count is just a draw-range change: instant and free.  */
const STAR_FS = `varying vec3 vCol; varying float vI, vSpike, vCore;
  void main(){
    vec2 uv = gl_PointCoord * 2.0 - 1.0; float d2 = dot(uv, uv); if(d2 > 1.0) discard;
    float k = 1.0 / (vCore * vCore);
    float core = exp(-d2 * k * 2.0);
    float glow = exp(-d2 * k * 0.22) * 0.07 * (1.0 - d2);
    float sp = 0.0;
    if(vSpike > 0.0){ float ax = abs(uv.x), ay = abs(uv.y);       // diffraction spikes
      sp = (exp(-ay * k * 0.8) * (1.0 - ax) + exp(-ax * k * 0.8) * (1.0 - ay)) * 0.22 * vSpike; }
    gl_FragColor = vec4(vCol * vI * (core + glow + sp), 1.0);
  }`;
const starMat = addMat({
  uniforms: { uNoise: U.uNoise, uGalTime: U.uGalTime, uTime: U.uTime, uPixelScale: U.uPixelScale, uArms: U.uArms, uTanPitch: U.uTanPitch,
    uArmOff: U.uArmOff, uBulgeR: U.uBulgeR, uDiskR: U.uDiskR, uSeedU: U.uSeedU, uHidePos: U.uHidePos, uHideR: U.uHideR, uStarBright: U.uStarBright },
  vertexShader: GLSL_COMMON + `
    uniform float uGalTime, uTime, uPixelScale, uArms, uTanPitch, uArmOff, uBulgeR, uDiskR, uHideR, uStarBright;
    uniform uint uSeedU; uniform vec3 uHidePos;
    varying vec3 vCol; varying float vI, vSpike, vCore;
    uint st;
    float rnd(){ st = st * 747796405u + 2891336453u; uint w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u; w = (w >> 22u) ^ w; return float(w) * 2.3283064e-10; }
    float gauss(){ float u = max(rnd(), 1e-7); float v = rnd(); return sqrt(-2.0 * log(u)) * cos(6.2831853 * v); }
    float armTh(float r, float k){ return log(max(r, 1.0) / 40.0) / uTanPitch + k * 6.2831853 / uArms + uArmOff; }
    vec3 armPoint(float spreadMul){
      float k = floor(rnd() * uArms);
      float r = min(40.0 + uDiskR * 0.42 * (-log(1.0 - rnd() * 0.95)), 1150.0);
      float th = armTh(r, k) + gauss() * 0.2 * spreadMul * (0.7 + 0.5 * rnd());
      return vec3(r, th, gauss() * (4.0 + r * 0.01));
    }
    void main(){
      st = uint(gl_VertexID) * 2654435761u ^ uSeedU; rnd(); rnd();
      float c = rnd(); float r, th, y, temp, lum;
      if(c < 0.15){                                   // bulge: old, warm, concentrated
        vec3 d = normalize(vec3(gauss(), gauss(), gauss()) + 1e-5);
        vec3 p = d * uBulgeR * pow(rnd(), 1.5) * 1.3; p.y *= 0.6;
        r = length(p.xz); th = atan(p.z, p.x); y = p.y;
        temp = 3000.0 + 2800.0 * rnd(); lum = 0.25 + pow(rnd(), 10.0) * 3.0;
      } else if(c < 0.68){                            // spiral arms: young and old mixed
        vec3 a = armPoint(1.0); r = a.x; th = a.y; y = a.z;
        float t = rnd();
        temp = t < 0.5 ? 2900.0 + 3000.0 * rnd() : (t < 0.85 ? 5800.0 + 4500.0 * rnd() : 10000.0 + 26000.0 * rnd());
        lum = (0.25 + pow(rnd(), 9.0) * 5.0) * (temp > 10000.0 ? 2.2 : 1.0);
      } else if(c < 0.93){                            // smooth exponential disk
        r = 30.0 + uDiskR * 0.45 * (-log(1.0 - rnd() * 0.96)); th = rnd() * 6.2831853; y = gauss() * (5.0 + r * 0.012);
        temp = 2800.0 + 3500.0 * rnd() * rnd() + (rnd() < 0.1 ? 4000.0 : 0.0); lum = 0.2 + pow(rnd(), 10.0) * 3.0;
      } else if(c < 0.985){                           // young blue open clusters on the arms
        float ci = floor(rnd() * 400.0); uint save = st; st = uint(ci) * 2246822519u ^ (uSeedU * 3u + 17u); rnd();
        vec3 a = armPoint(0.6); float cs = 0.8 + 3.0 * rnd(); st = save;
        vec3 off = vec3(gauss(), gauss(), gauss()) * cs;
        vec2 xz = vec2(cos(a.y), sin(a.y)) * a.x + off.xz; r = length(xz); th = atan(xz.y, xz.x); y = a.z + off.y * 0.6;
        temp = 9000.0 + 25000.0 * rnd(); lum = 0.5 + pow(rnd(), 6.0) * 6.0;
      } else {                                        // globular clusters in the halo
        float ci = floor(rnd() * 150.0); uint save = st; st = uint(ci) * 3266489917u ^ (uSeedU * 7u + 5u); rnd();
        vec3 cp = normalize(vec3(gauss(), gauss() * 0.7, gauss()) + 1e-5) * (160.0 + 650.0 * rnd()); st = save;
        vec3 p = cp + vec3(gauss(), gauss(), gauss()) * 2.5 * (0.4 + rnd());
        r = length(p.xz); th = atan(p.z, p.x); y = p.y;
        temp = 3600.0 + 2000.0 * rnd(); lum = 0.35 + pow(rnd(), 8.0) * 2.0;
      }
      float tw = rnd();
      float ang = th + ${GAL_V.toFixed(3)} / (r + 30.0) * uGalTime;   // differential rotation
      vec3 p = vec3(cos(ang) * r, y, sin(ang) * r);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float dist = max(-mv.z, 1e-3);
      gl_Position = projectionMatrix * mv;
      // apparent flux → sprite: small core size, extra energy goes into HDR intensity
      float sz = uPixelScale * 0.3 * sqrt(lum) / dist;
      float D = clamp(sz, 1.3, 2.5);
      float I = min(sz * sz / (D * D), 6.0) * uStarBright;
      I *= 0.82 + 0.18 * sin(uTime * (1.5 + 3.0 * tw) + tw * 40.0);       // twinkle
      I *= smoothstep(0.03, 0.5, dist);                                     // fade very close stars
      I *= mix(1.0, smoothstep(16.0, 70.0, length(p)), smoothstep(400.0, 120.0, length(cameraPosition))); // keep the black-hole region clear up close
      if(distance(p, uHidePos) < uHideR) I = 0.0;                            // replaced by the real system
      vSpike = I > 3.0 ? min((I - 3.0) * 0.25, 1.0) : 0.0;
      float ps = D * (vSpike > 0.0 ? 7.0 : 2.6);
      gl_PointSize = I > 0.0005 ? ps : 0.0;
      vCore = D / ps;
      vCol = mix(blackbody(temp), vec3(1.0), 0.12);
      vI = I;
    }`,
  fragmentShader: STAR_FS,
});
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(MAX_STARS), 1)); // count only, never read
starGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1500);  // explicit bounds (positions live in the shader)
const stars = new THREE.Points(starGeo, starMat);
stars.frustumCulled = false; stars.renderOrder = 4; galScene.add(stars);

/* ---------- Notable (visitable) star systems: CPU list + GPU markers ---------- */
const SYSTEMS = [];
const SYS_TYPES = {
  main: 'Main-sequence star', binary: 'Binary star', redgiant: 'Red giant', whitedwarf: 'White dwarf',
  pulsar: 'Pulsar', neutron: 'Neutron star', bluegiant: 'Blue giant',
};
const RARE = new Set(['binary', 'pulsar', 'neutron', 'whitedwarf', 'redgiant']);
const nsPolar = new Float32Array(MAX_SYSTEMS * 3), nsCol = new Float32Array(MAX_SYSTEMS * 3), nsSize = new Float32Array(MAX_SYSTEMS);
const nsIdx = new Float32Array(MAX_SYSTEMS);
const nsGeo = new THREE.BufferGeometry();
nsGeo.setAttribute('position', new THREE.BufferAttribute(nsPolar, 3));
nsGeo.setAttribute('aCol', new THREE.BufferAttribute(nsCol, 3));
nsGeo.setAttribute('aSize', new THREE.BufferAttribute(nsSize, 1));
nsGeo.setAttribute('aIdx', new THREE.BufferAttribute(nsIdx, 1));
const nsMat = addMat({
  uniforms: { uGalTime: U.uGalTime, uPixelScale: U.uPixelScale, uHideIdx: { value: -1 }, uHover: { value: -1 }, uTime: U.uTime },
  vertexShader: `uniform float uGalTime, uPixelScale, uHideIdx, uHover, uTime; attribute vec3 aCol; attribute float aSize, aIdx;
    varying vec3 vCol; varying float vI, vSpike, vCore;
    void main(){
      float r = position.x; float a = position.y + ${GAL_V.toFixed(3)} / (r + 30.0) * uGalTime;
      vec3 p = vec3(cos(a) * r, position.z, sin(a) * r);
      vec4 mv = modelViewMatrix * vec4(p, 1.0); float dist = max(-mv.z, 1e-3);
      gl_Position = projectionMatrix * mv;
      float sz = uPixelScale * 0.5 * aSize / dist;
      float D = clamp(sz, 2.0, 5.0);
      float I = clamp(sz * sz / (D * D), 0.35, 40.0);
      if(abs(aIdx - uHover) < 0.5) I *= 2.5 + sin(uTime * 8.0);
      if(abs(aIdx - uHideIdx) < 0.5) I = 0.0;
      vSpike = I > 2.0 ? 0.7 : 0.25; float ps = D * 7.0;
      gl_PointSize = I > 0.0 ? ps : 0.0; vCore = D / ps; vCol = aCol; vI = I;
    }`,
  fragmentShader: STAR_FS,
});
const nsPoints = new THREE.Points(nsGeo, nsMat);
nsPoints.frustumCulled = false; nsPoints.renderOrder = 9; galScene.add(nsPoints);

function buildSystems(seed) {
  const rng = new RNG(hashInts(seed, 3));
  SYSTEMS.length = 0;
  const pol = { r: 0, th: 0, y: 0 };
  for (let i = 0; i < MAX_SYSTEMS; i++) {
    const r = rng.next();
    let type = r < 0.5 ? 'main' : r < 0.66 ? 'binary' : r < 0.76 ? 'redgiant' : r < 0.84 ? 'whitedwarf' : r < 0.9 ? 'pulsar' : r < 0.94 ? 'neutron' : 'bluegiant';
    if (i === 0) type = 'main'; // the showcase system (cinematic & benchmark visit it)
    if (i === 0) { pol.r = 560; pol.th = armTheta(560, 0) + 0.05; pol.y = 4; } else sampleArm(rng, pol, 0.22, 90, 980);
    const temp = { main: rng.range(3400, 7400), binary: rng.range(4000, 9000), redgiant: rng.range(3000, 3900), whitedwarf: rng.range(12000, 30000),
      pulsar: 40000, neutron: 38000, bluegiant: rng.range(15000, 32000) }[type];
    const starR = { main: rng.range(2.2, 4.2), binary: rng.range(2, 3.5), redgiant: rng.range(14, 22), whitedwarf: 0.4, pulsar: 0.15, neutron: 0.15, bluegiant: rng.range(6, 9) }[type];
    const name = i === 0 ? 'Aurelia' : starName(rng);
    const sys = { i, name, type, typeName: SYS_TYPES[type], r: pol.r, th: pol.th, y: pol.y, temp, starR, pos: new THREE.Vector3(), seed: hashInts(seed, 1000 + i), detail: null };
    galPos(sys.r, sys.th, sys.y, sys.pos);
    SYSTEMS.push(sys);
    nsPolar.set([sys.r, sys.th, sys.y], i * 3);
    blackbody(temp, _c1); nsCol.set([_c1.r * 1.2, _c1.g * 1.2, _c1.b * 1.2], i * 3);
    nsSize[i] = type === 'redgiant' || type === 'bluegiant' ? 1.6 : type === 'pulsar' || type === 'neutron' ? 0.9 : 1.0;
    nsIdx[i] = i;
  }
  for (const k in nsGeo.attributes) nsGeo.attributes[k].needsUpdate = true;
}
function updateSystemPositions() { for (let i = 0; i < SYSTEMS.length; i++) { const s = SYSTEMS[i]; galPos(s.r, s.th, s.y, s.pos); } }

/* ---------- HII star-forming regions (pink) and dust lanes (dark) ---------- */
const MAX_HII = 2400, MAX_DUST = 24000;
function makeBlobPoints(max, fs, blending) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3)); // polar r, th, y
  geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(max), 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(max), 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNoise: U.uNoise, uGalTime: U.uGalTime, uPixelScale: U.uPixelScale, uTime: U.uTime },
    transparent: true, depthWrite: false, depthTest: false, blending,
    vertexShader: `uniform float uGalTime, uPixelScale; attribute float aSize, aSeed; varying float vSeed, vFade;
      void main(){
        float r = position.x; float a = position.y + ${GAL_V.toFixed(3)} / (r + 30.0) * uGalTime;
        vec3 p = vec3(cos(a) * r, position.z, sin(a) * r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); float dist = max(-mv.z, 1e-3);
        gl_Position = projectionMatrix * mv;
        float px = uPixelScale * aSize / dist;
        vFade = smoothstep(aSize * 0.6, aSize * 2.0, dist) * smoothstep(0.5, 3.0, px);
        gl_PointSize = vFade > 0.0 ? min(px, 1024.0) : 0.0; vSeed = aSeed;
      }`,
    fragmentShader: GLSL_COMMON + fs,
  });
  if (blending === THREE.CustomBlending) { mat.blendSrc = THREE.ZeroFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; mat.blendEquation = THREE.AddEquation; }
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  return pts;
}
const hii = makeBlobPoints(MAX_HII, `uniform float uTime; varying float vSeed, vFade;
  void main(){ vec2 uv = gl_PointCoord * 2.0 - 1.0; float d2 = dot(uv, uv); if(d2 > 1.0) discard;
    float n = fbmT(vec3(uv * 2.2, vSeed * 40.0 + uTime * 0.01), 4);
    float m = smoothstep(0.35, 0.75, n) * (1.0 - d2) * (1.0 - d2);
    vec3 c = mix(vec3(1.0, 0.22, 0.5), vec3(1.0, 0.55, 0.75), n) * m * 0.5 + vec3(0.6, 0.8, 1.0) * exp(-d2 * 20.0) * 0.4;
    gl_FragColor = vec4(c * vFade, 1.0); }`, THREE.AdditiveBlending);
hii.renderOrder = 5; galScene.add(hii);
const dust = makeBlobPoints(MAX_DUST, `varying float vSeed, vFade;
  void main(){ vec2 uv = gl_PointCoord * 2.0 - 1.0; float d2 = dot(uv, uv); if(d2 > 1.0) discard;
    float n = fbmT(vec3(uv * 1.6, vSeed * 70.0), 4);
    float a = (1.0 - d2) * (1.0 - d2) * smoothstep(0.3, 0.7, n) * 0.38 * vFade;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`, THREE.CustomBlending);
dust.renderOrder = 6; galScene.add(dust);

function buildBlobs(seed) {
  const rng = new RNG(hashInts(seed, 4)), pol = { r: 0, th: 0, y: 0 };
  let a = hii.geometry.attributes;
  for (let i = 0; i < MAX_HII; i++) {
    sampleArm(rng, pol, 0.09, 120, 960);
    a.position.array.set([pol.r, pol.th, pol.y * 0.5], i * 3); a.aSize.array[i] = rng.range(3, 11) * (rng.chance(0.08) ? 2 : 1); a.aSeed.array[i] = rng.next();
  }
  for (const k in a) a[k].needsUpdate = true;
  a = dust.geometry.attributes;
  for (let i = 0; i < MAX_DUST; i++) {
    sampleArm(rng, pol, 0.06, 70, 980); pol.th += 0.13; // inner (leading) edge of the arms
    a.position.array.set([pol.r, pol.th, pol.y * 0.4], i * 3); a.aSize.array[i] = rng.range(10, 40); a.aSeed.array[i] = rng.next();
  }
  for (const k in a) a[k].needsUpdate = true;
}

/* ---------- Relativistic jets from the central supermassive black hole ---------- */
const BH = { pos: new THREE.Vector3(0, 0, 0), rs: 1.2, diskIn: 3.6, diskOut: 20, n: new THREE.Vector3(0.12, 1, 0.08).normalize(), name: '', mass: 0 };
const jetMat = addMat({
  uniforms: { uNoise: U.uNoise, uTime: U.uTime, uOn: { value: 1 } }, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal); vF = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: GLSL_COMMON + `uniform float uTime, uOn; varying vec2 vUv; varying float vF;
    void main(){ float l = vUv.y;
      float knots = 0.55 + 0.45 * tn(vec3(vUv.x * 6.0, l * 40.0 - uTime * 2.5, 3.0));
      float i = pow(vF, 3.0) * pow(1.0 - l, 1.6) * smoothstep(0.0, 0.03, l) * knots;
      gl_FragColor = vec4(vec3(0.45, 0.65, 1.6) * i * 0.55 * uOn, 1.0); }`,
});
const jetGeo = new THREE.CylinderGeometry(1, 0.08, 1, 32, 1, true).translate(0, 0.5, 0);
const jets = new THREE.Group();
for (let s = 0; s < 2; s++) { const m = new THREE.Mesh(jetGeo, jetMat); m.scale.set(14, 280, 14); if (s) m.rotation.x = Math.PI; m.frustumCulled = false; m.renderOrder = 8; jets.add(m); }
jets.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), BH.n);
galScene.add(jets);
