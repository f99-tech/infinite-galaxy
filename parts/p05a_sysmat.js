
/* =====================================================================
   PART 4 — STAR SYSTEMS: generation and materials
   ===================================================================== */
const PLANET_TYPES = ['Rocky world', 'Gas giant', 'Ice world', 'Lava world', 'Ocean world', 'Earth-like world'];
const LETTERS = 'bcdefghij';
const orbitN = (a) => TAU / (40 * Math.pow(a / 12, 1.5));  // Kepler's third law (rad per system-second)

const PCOL = { // albedo palettes per planet type: [A, B, C]
  0: [[0.42, 0.38, 0.34], [0.62, 0.55, 0.47], [0.3, 0.28, 0.26]],
  1: [[0.85, 0.7, 0.5], [0.6, 0.42, 0.3], [0.95, 0.9, 0.82]],
  2: [[0.82, 0.9, 1.0], [0.55, 0.7, 0.9], [0.95, 0.97, 1.0]],
  3: [[0.08, 0.06, 0.05], [0.22, 0.12, 0.08], [1.0, 0.4, 0.1]],
  4: [[0.2, 0.45, 0.25], [0.7, 0.62, 0.45], [1, 1, 1]],
  5: [[0.13, 0.33, 0.12], [0.72, 0.6, 0.4], [1, 1, 1]],
};
const GAS_PALETTES = [
  [[0.85, 0.7, 0.5], [0.6, 0.42, 0.3], [0.95, 0.88, 0.8]], [[0.55, 0.7, 0.9], [0.3, 0.45, 0.75], [0.9, 0.95, 1.0]],
  [[0.8, 0.55, 0.45], [0.5, 0.3, 0.3], [1.0, 0.85, 0.7]], [[0.7, 0.8, 0.6], [0.45, 0.55, 0.4], [0.95, 0.95, 0.85]],
];

function genSystemDetail(sys) {
  if (sys.detail) return sys.detail;
  const rng = new RNG(sys.seed);
  const showcase = sys.i === 0;
  const d = { stars: [], planets: [], belt: null, comets: [], fleet: false, station: false, shell: false, compact: false };
  d.stars.push({ temp: sys.temp, radius: sys.starR, name: sys.name + (sys.type === 'binary' ? ' A' : '') });
  if (sys.type === 'binary') d.stars.push({ temp: rng.range(3200, 7000), radius: sys.starR * rng.range(0.45, 0.85), name: sys.name + ' B', sep: rng.range(16, 26) });
  d.compact = sys.type === 'pulsar' || sys.type === 'neutron';
  const lum = Math.pow(sys.temp / 5800, 4) * Math.pow(sys.starR / 3, 2);
  const hz = clamp(30 * Math.sqrt(lum), 14, 400);
  let nP = { main: rng.int(3, 8), binary: rng.int(2, 5), redgiant: rng.int(1, 4), whitedwarf: rng.int(0, 3), pulsar: rng.int(0, 3), neutron: rng.int(0, 2), bluegiant: rng.int(1, 5) }[sys.type];
  let a = Math.max(sys.starR * 4.5, 10) * (sys.type === 'binary' ? 2.4 : 1) * (sys.type === 'redgiant' ? 1.6 : 1);
  const forced = showcase ? [3, 5, 0, 1, 2, 1] : null;
  if (showcase) nP = forced.length;
  for (let i = 0; i < nP; i++) {
    a *= rng.range(1.45, 1.85); if (i === 0) a = Math.max(a, sys.starR * 4);
    if (showcase) a = [14, 30, 46, 80, 120, 170][i];
    const x = a / hz;
    let type;
    if (forced) type = forced[i];
    else if (x < 0.6) type = rng.chance(0.5) ? 3 : 0;
    else if (x < 1.5) type = rng.chance(0.45) ? 5 : rng.chance(0.5) ? 4 : 0;
    else type = rng.chance(0.6) ? 1 : rng.chance(0.6) ? 2 : 0;
    if (d.compact && type >= 4) type = 0; // no living worlds around pulsars
    const radius = { 0: rng.range(0.45, 0.95), 1: rng.range(3, 5.5), 2: rng.range(0.7, 1.4), 3: rng.range(0.55, 1.1), 4: rng.range(1, 1.5), 5: rng.range(0.9, 1.25) }[type];
    const p = {
      name: sys.name + ' ' + LETTERS[i] + (rng.chance(0.3) ? ' "' + properName(rng) + '"' : ''),
      type, typeName: PLANET_TYPES[type], a, phase: rng.range(0, TAU), incl: rng.gauss() * 0.03, radius,
      spin: rng.range(0.05, 0.4) * (rng.chance(0.15) ? -1 : 1), tilt: rng.range(0, 0.45),
      rings: (type === 1 && (rng.chance(0.55) || (showcase && i === 3))) || (type === 2 && rng.chance(0.15)),
      moons: [], atmo: type === 1 || type === 4 || type === 5 || (type === 2 && rng.chance(0.4)),
      city: type === 5 && (rng.chance(0.7) || showcase), aurora: (type === 5 || type === 1) && (rng.chance(0.6) || showcase),
      seed: rng.next(), bands: rng.range(14, 34),
      colors: type === 1 ? GAS_PALETTES[rng.int(0, GAS_PALETTES.length - 1)] : PCOL[type],
      temp: Math.round(278 * Math.pow(lum, 0.25) / Math.sqrt(a / 30)),
    };
    const nm = type === 1 ? rng.int(2, 6) : type === 5 || type === 2 ? rng.int(0, 2) : rng.int(0, 1);
    for (let m = 0; m < nm; m++) {
      p.moons.push({ name: p.name.split(' "')[0] + ' ' + ['I', 'II', 'III', 'IV', 'V', 'VI'][m], a: radius * (2.6 + m * 1.6 + rng.range(0, 0.8)),
        radius: rng.range(0.12, 0.35) * Math.min(radius, 1.6), phase: rng.range(0, TAU), type: rng.chance(0.3) ? 2 : 0, seed: rng.next() });
    }
    d.planets.push(p);
  }
  if (rng.chance(0.6) || showcase) {
    const inner = showcase ? 56 : hz * rng.range(1.8, 2.6);
    d.belt = { inner, outer: inner * rng.range(1.15, 1.35) };
  }
  const nc = showcase ? 2 : rng.chance(0.6) ? rng.int(1, 2) : 0;
  for (let i = 0; i < nc; i++) d.comets.push({ a: rng.range(90, 180), e: rng.range(0.78, 0.92), M0: rng.range(0, TAU), incl: rng.range(-0.6, 0.6), node: rng.range(0, TAU), peri: rng.range(0, TAU) });
  d.fleet = showcase || ((sys.type === 'main' || sys.type === 'binary') && rng.chance(0.35));
  d.station = showcase || d.planets.some((p) => p.type === 5) && rng.chance(0.6);
  d.shell = sys.type === 'whitedwarf' && rng.chance(0.75);
  sys.detail = d;
  return d;
}

/* ---------- Shared geometries ---------- */
const SPH_HI = new THREE.SphereGeometry(1, 160, 100), SPH_MID = new THREE.SphereGeometry(1, 56, 36), SPH_LO = new THREE.SphereGeometry(1, 18, 12);
const QUAD = new THREE.PlaneGeometry(2, 2);

const GLSL_RING = `
float ringDens(float x, float s){
  if(x < 0.0 || x > 1.0) return 0.0;
  float b = tn(vec3(x * 40.0, 0.5, s * 30.0)) * 0.6 + tn(vec3(x * 170.0, 2.5, s * 30.0)) * 0.4;
  float gaps = smoothstep(0.015, 0.05, abs(x - 0.63)) * smoothstep(0.008, 0.025, abs(x - 0.31));
  return clamp(b * 1.4 - 0.2, 0.0, 1.0) * gaps * smoothstep(0.0, 0.06, x) * smoothstep(1.0, 0.9, x);
}`;

/* ---------- Planet surface shader (all types in one, branch on uType) ---------- */
function makePlanetMaterial(p) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNoise: U.uNoise, uTime: U.uTime, uType: { value: p.type }, uSeedP: { value: p.seed },
      uColA: { value: new THREE.Color(...p.colors[0]) }, uColB: { value: new THREE.Color(...p.colors[1]) }, uColC: { value: new THREE.Color(...p.colors[2]) },
      uStarPos: { value: new THREE.Vector3() }, uStarCol: { value: new THREE.Color() },
      uStar2Pos: { value: new THREE.Vector3() }, uStar2Col: { value: new THREE.Color() }, uStar2On: { value: 0 },
      uOcc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uOccN: { value: 0 },
      uRingN: { value: new THREE.Vector3(0, 1, 0) }, uRingIn: { value: 0 }, uRingOut: { value: 0 }, uRingOn: { value: 0 },
      uCenter: { value: new THREE.Vector3() }, uAtmo: { value: new THREE.Color(0.35, 0.6, 1.0) }, uAtmoOn: { value: p.atmo ? 1 : 0 },
      uCity: { value: p.city ? 1 : 0 }, uBands: { value: p.bands || 20 }, uCloudT: { value: 0 },
    },
    vertexShader: `varying vec3 vObj, vWPos, vWNorm;
      void main(){ vObj = position; vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz;
        vWNorm = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_COMMON + GLSL_RING + `
      uniform float uType, uSeedP, uCity, uRingOn, uRingIn, uRingOut, uAtmoOn, uBands, uTime, uStar2On, uCloudT;
      uniform vec3 uColA, uColB, uColC, uStarPos, uStarCol, uStar2Pos, uStar2Col, uRingN, uCenter, uAtmo;
      uniform vec4 uOcc[4]; uniform int uOccN;
      varying vec3 vObj, vWPos, vWNorm;
      void main(){
        vec3 n = normalize(vObj); vec3 sp = n * 2.0 + uSeedP * 13.0;
        vec3 N = normalize(vWNorm), V = normalize(cameraPosition - vWPos), L = normalize(uStarPos - vWPos);
        int type = int(uType + 0.5);
        vec3 alb = vec3(0.5), emis = vec3(0.0); float spec = 0.0, clouds = 0.0; float lat = n.y;
        if(type == 0){                                     // rocky, cratered
          float h = fbmT(sp * 3.0, 6);
          float c1 = tw(sp * 2.2), c2 = tw(sp * 7.0);
          float rim = smoothstep(0.16, 0.22, c1) * (1.0 - smoothstep(0.22, 0.32, c1));
          float bowl = 1.0 - smoothstep(0.0, 0.2, c1);
          alb = mix(uColA, uColB, h) * (0.8 - bowl * 0.25 + rim * 0.3) * (0.85 + 0.15 * smoothstep(0.05, 0.2, c2));
        } else if(type == 1){                              // gas giant: bands, turbulence, great storm
          float warp = fbmT(vec3(n.x * 2.0, n.y * 7.0, n.z * 2.0) + uSeedP * 7.0 + vec3(uTime * 0.008, 0.0, 0.0), 5);
          float b = sin(lat * uBands + warp * 4.5);
          float fine = fbmT(vec3(n.x * 5.0, n.y * 28.0, n.z * 5.0) + uSeedP, 4);
          alb = mix(mix(uColA, uColB, 0.5 + 0.5 * b), uColC, smoothstep(0.55, 0.85, fine));
          vec3 sc = normalize(vec3(cos(uSeedP * 6.28), -0.33, sin(uSeedP * 6.28)));
          vec3 dv = n - sc; float sd = length(dv * vec3(1.0, 2.4, 1.0));
          float ang = atan(dv.z, dv.x) + sd * 25.0 - uTime * 0.3;
          float swirl = tn(vec3(cos(ang) * sd * 30.0, sin(ang) * sd * 30.0, uSeedP * 9.0));
          float storm = smoothstep(0.17, 0.04, sd);
          alb = mix(alb, mix(uColB * 1.2 + vec3(0.25, 0.05, 0.0), uColC, swirl), storm * 0.85);
        } else if(type == 2){                              // ice: bright plains and cracks
          float h = fbmT(sp * 2.5, 5); float cr = pow(ridgeT(sp * 3.0, 5), 7.0);
          alb = mix(uColA, uColB, h) - vec3(0.3, 0.2, 0.05) * cr; spec = 0.25;
        } else if(type == 3){                              // lava: dark crust, glowing rivers
          float h = fbmT(sp * 2.5, 5); float cr = pow(ridgeT(sp * 2.2, 5), 9.0);
          alb = mix(uColA, uColB, h) * (1.0 - cr);
          emis = vec3(1.0, 0.33, 0.05) * cr * 5.0 * (0.7 + 0.3 * sin(uTime * 1.3 + h * 25.0));
        } else {                                           // ocean (4) / Earth-like (5)
          float h = fbmT(sp * 2.0, 7);
          float sea = type == 4 ? 0.64 : 0.5;
          float land = smoothstep(sea, sea + 0.008, h);
          vec3 ocean = mix(vec3(0.005, 0.03, 0.12), vec3(0.02, 0.16, 0.3), smoothstep(sea - 0.15, sea, h));
          float dry = fbmT(sp * 5.0 + 3.0, 3) + (0.3 - abs(lat)) * 0.6;
          vec3 ground = mix(uColA, uColB, smoothstep(0.55, 0.75, dry));
          ground = mix(ground, vec3(0.33, 0.29, 0.26), smoothstep(sea + 0.1, sea + 0.2, h));
          float ice = smoothstep(0.74, 0.8, abs(lat) + (h - 0.5) * 0.25);
          alb = mix(mix(ocean, ground, land), vec3(0.9, 0.95, 1.0), ice);
          spec = (1.0 - land) * (1.0 - ice);
          if(uCity > 0.5){
            float cities = smoothstep(0.55, 0.8, fbmT(sp * 14.0, 3)) * pow(tn(sp * 70.0), 2.0) * land * (1.0 - ice) * smoothstep(sea + 0.15, sea, h - 0.02);
            emis = vec3(1.0, 0.68, 0.32) * cities * 3.5;
          }
          vec3 cp = n; float ca = uCloudT; cp.xz = mat2(cos(ca), -sin(ca), sin(ca), cos(ca)) * cp.xz;
          clouds = smoothstep(0.52, 0.75, fbmT(cp * 3.2 + uSeedP * 5.0, 6));
        }
        float ndl = dot(N, L);
        float wrap = type == 1 ? 0.12 : 0.03;
        float diff = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
        // eclipse shadows from moons / parent planet (soft penumbra)
        float sh = 1.0;
        for(int i = 0; i < 4; i++){ if(i >= uOccN) break;
          vec3 c = uOcc[i].xyz - vWPos; float t = dot(c, L);
          if(t > 0.0){ float dd = length(c - L * t); sh *= mix(0.03, 1.0, smoothstep(uOcc[i].w * 0.75, uOcc[i].w * 1.2, dd)); } }
        // ring shadow on the planet
        if(uRingOn > 0.5){ float den = dot(L, uRingN);
          if(abs(den) > 1e-4){ float t = dot(uCenter - vWPos, uRingN) / den;
            if(t > 0.0){ float rr = length(vWPos + L * t - uCenter);
              sh *= 1.0 - 0.8 * ringDens((rr - uRingIn) / (uRingOut - uRingIn), uSeedP); } } }
        vec3 light = uStarCol * diff * sh;
        if(uStar2On > 0.5) light += uStar2Col * clamp(dot(N, normalize(uStar2Pos - vWPos)), 0.0, 1.0);
        vec3 col = mix(alb * light, light * 0.82, clouds);
        vec3 H = normalize(L + V);
        col += uStarCol * pow(max(dot(N, H), 0.0), 90.0) * spec * (1.0 - clouds) * sh * 1.2;
        float night = smoothstep(0.08, -0.15, ndl);
        col += emis * (type == 3 ? 1.0 : night * (1.0 - clouds * 0.75));
        if(uAtmoOn > 0.5){ float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0); float day = smoothstep(-0.3, 0.45, ndl);
          col += uAtmo * (rim * 1.3 + 0.04) * day * sh * length(uStarCol) * 0.6; }
        col += alb * 0.004;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/* Atmosphere glow shell (back faces, analytic thickness) */
function makeAtmoMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uCenter: { value: new THREE.Vector3() }, uStarPos: { value: new THREE.Vector3() }, uAtmo: { value: new THREE.Color(...color) },
      uR: { value: 1 }, uRa: { value: 1.12 }, uStarCol: { value: new THREE.Color() } },
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vWPos; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uCenter, uStarPos, uAtmo, uStarCol; uniform float uR, uRa; varying vec3 vWPos;
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vWPos - ro);
        vec3 oc = uCenter - ro; float tc = dot(oc, rd);
        vec3 cp = ro + rd * max(tc, 0.0);
        float d = length(cp - uCenter);
        if(d < uR) discard;
        float hgt = clamp((d - uR) / (uRa - uR), 0.0, 1.0);
        float dens = exp(-hgt * 4.0) * (1.0 - hgt);
        vec3 up = normalize(cp - uCenter), L = normalize(uStarPos - cp);
        float mu = dot(up, L);
        float lit = smoothstep(-0.35, 0.5, mu);
        float sunset = smoothstep(0.4, 0.0, abs(mu)) * lit;
        vec3 c = (uAtmo * lit + vec3(1.0, 0.42, 0.12) * sunset * 0.6) * dens * 1.5 * length(uStarCol) * 0.6;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

/* Polar aurora curtains (night side) */
function makeAuroraMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: U.uNoise, uTime: U.uTime, uStarPos: { value: new THREE.Vector3() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vObj, vWPos, vWN; void main(){ vObj = position; vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz;
      vWN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_COMMON + `uniform float uTime; uniform vec3 uStarPos; varying vec3 vObj, vWPos, vWN;
      void main(){
        vec3 n = normalize(vObj); float lat = asin(clamp(n.y, -1.0, 1.0)); float lon = atan(n.z, n.x);
        float band = exp(-pow((abs(lat) - 1.12) / 0.075, 2.0));
        float cu = tn(vec3(lon * 8.0, uTime * 0.12, lat * 3.0));
        cu = pow(cu, 2.0) * (0.5 + 0.5 * sin(lon * 34.0 + uTime * 0.6 + cu * 7.0));
        vec3 N = normalize(vWN), V = normalize(cameraPosition - vWPos);
        float night = smoothstep(0.25, -0.2, dot(N, normalize(uStarPos - vWPos)));
        float rim = 0.35 + pow(1.0 - abs(dot(N, V)), 2.0) * 1.8;
        vec3 c = mix(vec3(0.1, 1.0, 0.35), vec3(0.85, 0.2, 0.9), smoothstep(0.3, 1.0, cu + abs(lat) * 0.3 - 0.3));
        gl_FragColor = vec4(c * band * cu * night * rim * 2.2, 1.0);
      }`,
  });
}

/* Planetary rings with radial structure, lit both sides, planet shadow */
function makeRingMaterial(p, inner, outer) {
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: U.uNoise, uIn: { value: inner }, uOut: { value: outer }, uSeedP: { value: p.seed }, uCenter: { value: new THREE.Vector3() },
      uStarPos: { value: new THREE.Vector3() }, uStarCol: { value: new THREE.Color() }, uPR: { value: p.radius },
      uColA: { value: new THREE.Color(0.85, 0.75, 0.6) }, uColB: { value: new THREE.Color(0.55, 0.5, 0.45) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vLocal, vWPos; void main(){ vLocal = position; vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_COMMON + GLSL_RING + `uniform float uIn, uOut, uSeedP, uPR; uniform vec3 uCenter, uStarPos, uStarCol, uColA, uColB; varying vec3 vLocal, vWPos;
      void main(){
        float x = (length(vLocal.xy) - uIn) / (uOut - uIn);
        float d = ringDens(x, uSeedP); if(d < 0.01) discard;
        vec3 L = normalize(uStarPos - vWPos); vec3 oc = uCenter - vWPos; float t = dot(oc, L);
        float sh = 1.0; if(t > 0.0) sh = smoothstep(uPR * 0.96, uPR * 1.04, length(oc - L * t));
        vec3 c = mix(uColA, uColB, tn(vec3(x * 22.0, 1.0, uSeedP * 30.0))) * uStarCol * (0.08 + 0.92 * sh) * 0.75;
        gl_FragColor = vec4(c, d * 0.92);
      }`,
  });
}

/* Star surface: granulation, convection cells, sunspots, limb darkening */
function makeStarMaterial(temp, gran, bright, seed) {
  const c = blackbody(temp, new THREE.Color());
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: U.uNoise, uTime: U.uTime, uCol: { value: c }, uGran: { value: gran }, uBright: { value: bright }, uSeedS: { value: seed } },
    vertexShader: `varying vec3 vObj, vWN, vWPos; void main(){ vObj = position; vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz;
      vWN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_COMMON + `uniform vec3 uCol; uniform float uGran, uTime, uBright, uSeedS; varying vec3 vObj, vWN, vWPos;
      void main(){
        vec3 n = normalize(vObj); float mu = max(dot(normalize(vWN), normalize(cameraPosition - vWPos)), 0.0);
        float g = fbmT(n * uGran + vec3(0.0, uTime * 0.03, 0.0) + uSeedS * 10.0, 5);
        float cells = 1.0 - tw(n * uGran * 0.6 + uTime * 0.015);
        float spots = smoothstep(0.7, 0.78, fbmT(n * 2.2 + uSeedS * 3.0, 3));
        float I = (0.7 + 0.55 * g + 0.3 * cells) * (1.0 - spots * 0.75);
        vec3 c = uCol * I * pow(mu, 0.45) * uBright + uCol * pow(1.0 - mu, 3.0) * 0.6 * uBright;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

/* Billboard glow (corona, comet coma, warp flashes, supernova flash) */
function makeGlowMaterial(color, intensity, streamers, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: U.uNoise, uTime: U.uTime, uCol: { value: new THREE.Color(...color) }, uI: { value: intensity }, uSize: { value: 1 },
      uStream: { value: streamers }, uCore: { value: opts.core ?? 0.17 }, uSeedS: { value: Math.random() } },
    transparent: true, depthWrite: false, depthTest: opts.depthTest ?? true, blending: THREE.AdditiveBlending,
    vertexShader: GLSL_BILLBOARD + `uniform float uSize; varying vec2 vUv;
      void main(){ vUv = position.xy; vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(billboard(c, position.xy * uSize), 1.0); }`,
    fragmentShader: GLSL_COMMON + `uniform vec3 uCol; uniform float uI, uStream, uCore, uTime, uSeedS; varying vec2 vUv;
      void main(){
        float r = length(vUv); if(r > 1.0) discard;
        float a = atan(vUv.y, vUv.x);
        float s = uStream > 0.0 ? tn(vec3(a * 3.0, r * 2.5 - uTime * 0.08, uSeedS * 20.0)) : 0.5;
        float g = exp(-max(r - uCore, 0.0) * 12.0) * (0.55 + uStream * s) + exp(-r * 3.5) * 0.22 + exp(-r * r * 400.0) * 2.0;
        gl_FragColor = vec4(uCol * g * uI * smoothstep(1.0, 0.75, r), 1.0);
      }`,
  });
}
