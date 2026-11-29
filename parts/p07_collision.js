
/* =====================================================================
   PART 7 — GALAXY COLLISION MODE (GPGPU N-body)
   Two levels, both integrated on the GPU with ping-pong float textures:
     • K massive bodies (two galactic cores + clumps) with full O(K²)
       mutual gravity — real N-body.
     • N star particles (up to 4.2M) that feel every massive body
       (N·K interactions per step). Symplectic Euler: v += a·dt, then x += v·dt.
   Initial conditions are generated on the GPU from a hash (no CPU arrays).
   ===================================================================== */
collScene = new THREE.Scene();
collCam = new THREE.PerspectiveCamera(55, 1, 0.01, 5000);
const COLL = { S: 0, K: 0, t: 0, yaw: 0.6, pitch: 0.45, dist: 34, ready: false, rt: null, mrt: null, pts: null, seed: 1 };
const MAXK = 512;
const fsTri = new FullScreenQuad(null);
function floatRT(w, h) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
}
const QUADVS = `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const HASHGLSL = `uint st; float rnd(){ st = st * 747796405u + 2891336453u; uint w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u; w = (w >> 22u) ^ w; return float(w) * 2.3283064e-10; }
  float gauss(){ float u = max(rnd(), 1e-7); return sqrt(-2.0 * log(u)) * cos(6.2831853 * rnd()); }`;
/* Galaxy setup shared by CPU (massive bodies) and GPU (stars) */
const GALS = [
  { c: new THREE.Vector3(-11, -1.2, -3), v: new THREE.Vector3(0.21, 0.02, 0.06), axis: new THREE.Vector3(0.2, 1, 0.15).normalize(), M: 1.0, R: 3.2 },
  { c: new THREE.Vector3(11, 1.2, 3), v: new THREE.Vector3(-0.21, -0.02, -0.06), axis: new THREE.Vector3(-0.5, 0.75, 0.6).normalize(), M: 0.8, R: 2.7 },
];
const G = 1.0, HALO_EPS2 = 0.7 * 0.7, CLUMP_EPS2 = 0.15 * 0.15;
const circV = (M, r, eps2) => Math.sqrt((G * M * r * r) / Math.pow(r * r + eps2, 1.5));

const initStarMat = new THREE.ShaderMaterial({
  uniforms: { uS: { value: 1 }, uOut: { value: 0 }, uSeed: { value: 1 },
    uC0: { value: GALS[0].c }, uV0: { value: GALS[0].v }, uA0: { value: GALS[0].axis }, uM0: { value: GALS[0].M }, uR0: { value: GALS[0].R },
    uC1: { value: GALS[1].c }, uV1: { value: GALS[1].v }, uA1: { value: GALS[1].axis }, uM1: { value: GALS[1].M }, uR1: { value: GALS[1].R } },
  vertexShader: QUADVS,
  fragmentShader: `uniform float uS, uOut, uM0, uM1, uR0, uR1; uniform uint uSeed; uniform vec3 uC0, uV0, uA0, uC1, uV1, uA1;
    ${HASHGLSL}
    void main(){
      ivec2 ij = ivec2(gl_FragCoord.xy); uint id = uint(ij.y) * uint(uS) + uint(ij.x);
      st = id * 2654435761u ^ uSeed; rnd(); rnd();
      float g = rnd() < 0.55 ? 0.0 : 1.0;
      vec3 C = g < 0.5 ? uC0 : uC1, V = g < 0.5 ? uV0 : uV1, A = g < 0.5 ? uA0 : uA1; float M = g < 0.5 ? uM0 : uM1, R = g < 0.5 ? uR0 : uR1;
      vec3 t1 = normalize(cross(A, vec3(0.3, 0.1, 1.0))), t2 = cross(A, t1);
      float r; vec3 p;
      if(rnd() < 0.15){ r = abs(gauss()) * R * 0.15; p = normalize(vec3(gauss(), gauss(), gauss())) * r; }
      else { r = min(-log(1.0 - rnd() * 0.97) * R * 0.33, R * 1.6);
        float th = rnd() * 6.2831853;
        // gentle spiral perturbation in the initial disk
        th += 0.35 * sin(2.0 * (th - log(r + 0.1) * 2.2));
        p = (t1 * cos(th) + t2 * sin(th)) * r + A * gauss() * 0.04 * (1.0 + r); }
      float rr = length(p);
      float vc = sqrt(M * rr * rr / pow(rr * rr + ${HALO_EPS2.toFixed(3)}, 1.5)) * 1.03;
      vec3 vel = normalize(cross(A, p + 1e-5)) * vc + V + vec3(gauss(), gauss(), gauss()) * 0.01;
      gl_FragColor = uOut < 0.5 ? vec4(C + p, g + rnd() * 0.9) : vec4(vel, 0.0);
    }`,
});
/* Massive bodies: velocity update (O(K²)) */
const massVelMat = new THREE.ShaderMaterial({
  uniforms: { tPos: { value: null }, tVel: { value: null }, uK: { value: 2 }, uDt: { value: 0.01 } },
  vertexShader: QUADVS,
  fragmentShader: `uniform sampler2D tPos, tVel; uniform int uK; uniform float uDt;
    void main(){ int i = int(gl_FragCoord.x); vec4 p = texelFetch(tPos, ivec2(i, 0), 0); vec4 v = texelFetch(tVel, ivec2(i, 0), 0);
      vec3 a = vec3(0.0);
      for(int j = 0; j < ${MAXK}; j++){ if(j >= uK) break; if(j == i) continue;
        vec4 m = texelFetch(tPos, ivec2(j, 0), 0); vec3 d = m.xyz - p.xyz;
        float e2 = (j < 2 || i < 2) ? ${HALO_EPS2.toFixed(3)} : ${CLUMP_EPS2.toFixed(4)};
        float r2 = dot(d, d) + e2; a += m.w * d * inversesqrt(r2 * r2 * r2); }
      gl_FragColor = vec4(v.xyz + a * uDt, v.w); }`,
});
/* Stars: velocity update (N·K) */
const starVelMat = new THREE.ShaderMaterial({
  uniforms: { tPos: { value: null }, tVel: { value: null }, tMass: { value: null }, uK: { value: 2 }, uDt: { value: 0.01 } },
  vertexShader: QUADVS,
  fragmentShader: `uniform sampler2D tPos, tVel, tMass; uniform int uK; uniform float uDt;
    void main(){ ivec2 ij = ivec2(gl_FragCoord.xy); vec4 p = texelFetch(tPos, ij, 0); vec4 v = texelFetch(tVel, ij, 0);
      vec3 a = vec3(0.0);
      for(int j = 0; j < ${MAXK}; j++){ if(j >= uK) break;
        vec4 m = texelFetch(tMass, ivec2(j, 0), 0); vec3 d = m.xyz - p.xyz;
        float r2 = dot(d, d) + (j < 2 ? ${HALO_EPS2.toFixed(3)} : ${CLUMP_EPS2.toFixed(4)});
        a += m.w * d * inversesqrt(r2 * r2 * r2); }
      gl_FragColor = vec4(v.xyz + a * uDt, v.w); }`,
});
/* Position update (shared): x += v·dt (with the freshly updated v) */
const posMat = new THREE.ShaderMaterial({
  uniforms: { tPos: { value: null }, tVel: { value: null }, uDt: { value: 0.01 } },
  vertexShader: QUADVS,
  fragmentShader: `uniform sampler2D tPos, tVel; uniform float uDt;
    void main(){ ivec2 ij = ivec2(gl_FragCoord.xy); vec4 p = texelFetch(tPos, ij, 0); vec4 v = texelFetch(tVel, ij, 0);
      gl_FragColor = vec4(p.xyz + v.xyz * uDt, p.w); }`,
});
/* Star rendering: positions fetched from the simulation texture by gl_VertexID */
const collPtsMat = new THREE.ShaderMaterial({
  uniforms: { tPos: { value: null }, tVel: { value: null }, uS: { value: 1 }, uPixelScale: U.uPixelScale, uBright: { value: 1 } },
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `uniform sampler2D tPos, tVel; uniform float uS, uPixelScale, uBright; varying vec3 vCol;
    void main(){ int s = int(uS); ivec2 ij = ivec2(gl_VertexID % s, gl_VertexID / s);
      vec4 p = texelFetch(tPos, ij, 0); vec3 v = texelFetch(tVel, ij, 0).xyz;
      vec4 mv = modelViewMatrix * vec4(p.xyz, 1.0); gl_Position = projectionMatrix * mv;
      float g = floor(p.w); float h = fract(p.w);
      vec3 base = g < 0.5 ? mix(vec3(0.55, 0.7, 1.0), vec3(1.0, 0.95, 0.9), h) : mix(vec3(1.0, 0.75, 0.45), vec3(1.0, 0.5, 0.6), h);
      float sp = length(v); vCol = base * (0.6 + sp * 0.8) * uBright;
      gl_PointSize = clamp(uPixelScale * 0.012 / max(-mv.z, 0.01), 1.0, 3.0); }`,
  fragmentShader: `varying vec3 vCol; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if(d > 1.0) discard; gl_FragColor = vec4(vCol * exp(-d * 3.0), 1.0); }`,
});
const massPtsMat = new THREE.ShaderMaterial({
  uniforms: { tPos: { value: null }, uPixelScale: U.uPixelScale },
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `uniform sampler2D tPos; uniform float uPixelScale; varying float vCore;
    void main(){ vec4 p = texelFetch(tPos, ivec2(gl_VertexID, 0), 0); vCore = gl_VertexID < 2 ? 1.0 : 0.0;
      vec4 mv = modelViewMatrix * vec4(p.xyz, 1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(uPixelScale * (vCore > 0.5 ? 1.2 : 0.05) / max(-mv.z, 0.01), 2.0, 256.0); }`,
  fragmentShader: `varying float vCore; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if(d > 1.0) discard;
    vec3 col = vCore > 0.5 ? vec3(1.0, 0.85, 0.6) * (exp(-d * 30.0) * 8.0 + exp(-d * 4.0) * 0.6) : vec3(0.8, 0.9, 1.0) * exp(-d * 8.0) * 1.5;
    gl_FragColor = vec4(col, 1.0); }`,
});
{ const collSky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMat); collSky.frustumCulled = false; collScene.add(collSky); }

function collSizes() {
  const qi = Math.max(0, QUALITY_ORDER.indexOf(CFG.name === 'custom' ? 'high' : CFG.name));
  const base = [256, 512, 1024, 1536, 2048][qi];
  const S_ = clamp(Math.round(base * Math.sqrt(CFG.parts / [0.3, 0.6, 1, 1.6, 3][qi]) / 16) * 16, 128, 2048);
  const K = [64, 128, 256, 384, 512][qi];
  return { S: S_, K };
}
function collInit() {
  const { S: N, K } = collSizes();
  // dispose previous targets
  if (COLL.rt) for (const r of [...COLL.rt.p, ...COLL.rt.v, ...COLL.mrt.p, ...COLL.mrt.v]) r.dispose();
  if (COLL.pts) { collScene.remove(COLL.pts, COLL.mpts); COLL.pts.geometry.dispose(); COLL.mpts.geometry.dispose(); }
  COLL.S = N; COLL.K = K; COLL.t = 0; COLL.seed = (COLL.seed * 1664525 + 1013904223) >>> 0;
  COLL.rt = { p: [floatRT(N, N), floatRT(N, N)], v: [floatRT(N, N), floatRT(N, N)], i: 0 };
  COLL.mrt = { p: [floatRT(K, 1), floatRT(K, 1)], v: [floatRT(K, 1), floatRT(K, 1)], i: 0 };
  // massive bodies on the CPU (K is small): cores + clumps on circular orbits
  const mp = new Float32Array(K * 4), mv = new Float32Array(K * 4), rng = new RNG(COLL.seed);
  for (let i = 0; i < K; i++) {
    const gi = i < 2 ? i : (i % 2), gx = GALS[gi];
    if (i < 2) { mp.set([gx.c.x, gx.c.y, gx.c.z, gx.M], i * 4); mv.set([gx.v.x, gx.v.y, gx.v.z, 0], i * 4); continue; }
    const t1 = _v1.set(0.3, 0.1, 1).cross(gx.axis).normalize(), t2 = _v2.copy(gx.axis).cross(t1);
    const r = rng.range(0.4, gx.R * 1.2), th = rng.range(0, TAU);
    const p = _v3.copy(t1).multiplyScalar(Math.cos(th) * r).addScaledVector(t2, Math.sin(th) * r);
    const vc = circV(gx.M, r, HALO_EPS2);
    const vel = _v4.copy(gx.axis).cross(p).normalize().multiplyScalar(vc).add(gx.v);
    p.add(gx.c);
    mp.set([p.x, p.y, p.z, (0.12 * gx.M) / (K - 2)], i * 4); mv.set([vel.x, vel.y, vel.z, 0], i * 4);
  }
  const upload = (arr, target) => { const t = new THREE.DataTexture(arr, K, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
    copyMat.uniforms.tDiffuse.value = t; renderer.setRenderTarget(target); fsTri.material = copyMat; fsTri.render(renderer); t.dispose(); };
  upload(mp, COLL.mrt.p[0]); upload(mv, COLL.mrt.v[0]);
  // stars on the GPU
  const u = initStarMat.uniforms; u.uS.value = N; u.uSeed.value = COLL.seed;
  fsTri.material = initStarMat;
  u.uOut.value = 0; renderer.setRenderTarget(COLL.rt.p[0]); fsTri.render(renderer);
  u.uOut.value = 1; renderer.setRenderTarget(COLL.rt.v[0]); fsTri.render(renderer);
  renderer.setRenderTarget(null);
  // render objects
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(N * N), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100);
  COLL.pts = new THREE.Points(g, collPtsMat); COLL.pts.frustumCulled = false;
  const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(K), 1));
  mg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100);
  COLL.mpts = new THREE.Points(mg, massPtsMat); COLL.mpts.frustumCulled = false;
  collScene.add(COLL.pts, COLL.mpts);
  collPtsMat.uniforms.uS.value = N;
  collPtsMat.uniforms.uBright.value = clamp(0.06 * (1048576 / (N * N)), 0.02, 0.6); // constant total light at any particle count
  COLL.ready = true;
  $('colK').textContent = K.toLocaleString(); $('colN').textContent = (N * N).toLocaleString();
  $('colI').textContent = (N * N * K + K * K).toLocaleString();
}
function collStep(dt) {
  if (!COLL.ready) return;
  const steps = 2, h = dt / steps;
  for (let s = 0; s < steps; s++) {
    const M = COLL.mrt, R = COLL.rt, mi = M.i, mo = 1 - mi, ri = R.i, ro = 1 - ri;
    // massive bodies: v then x
    massVelMat.uniforms.tPos.value = M.p[mi].texture; massVelMat.uniforms.tVel.value = M.v[mi].texture; massVelMat.uniforms.uK.value = COLL.K; massVelMat.uniforms.uDt.value = h;
    fsTri.material = massVelMat; renderer.setRenderTarget(M.v[mo]); fsTri.render(renderer);
    posMat.uniforms.tPos.value = M.p[mi].texture; posMat.uniforms.tVel.value = M.v[mo].texture; posMat.uniforms.uDt.value = h;
    fsTri.material = posMat; renderer.setRenderTarget(M.p[mo]); fsTri.render(renderer);
    // stars feel the bodies (old positions, consistent with the bodies' own update)
    starVelMat.uniforms.tPos.value = R.p[ri].texture; starVelMat.uniforms.tVel.value = R.v[ri].texture; starVelMat.uniforms.tMass.value = M.p[mi].texture;
    starVelMat.uniforms.uK.value = COLL.K; starVelMat.uniforms.uDt.value = h;
    fsTri.material = starVelMat; renderer.setRenderTarget(R.v[ro]); fsTri.render(renderer);
    posMat.uniforms.tPos.value = R.p[ri].texture; posMat.uniforms.tVel.value = R.v[ro].texture;
    fsTri.material = posMat; renderer.setRenderTarget(R.p[ro]); fsTri.render(renderer);
    M.i = mo; R.i = ro;
  }
  renderer.setRenderTarget(null);
  COLL.t += dt;
  collPtsMat.uniforms.tPos.value = COLL.rt.p[COLL.rt.i].texture; collPtsMat.uniforms.tVel.value = COLL.rt.v[COLL.rt.i].texture;
  massPtsMat.uniforms.tPos.value = COLL.mrt.p[COLL.mrt.i].texture;
}
function updateCollision(dt) {
  const sp = parseFloat($('colSpeed').value);
  collStep(Math.min(dt, 0.05) * sp * 2.2);
  if (!S.dragging) COLL.yaw += dt * 0.03;
  COLL.pitch = clamp(COLL.pitch, -1.45, 1.45);
  collCam.position.set(Math.cos(COLL.yaw) * Math.cos(COLL.pitch), Math.sin(COLL.pitch), Math.sin(COLL.yaw) * Math.cos(COLL.pitch)).multiplyScalar(COLL.dist);
  collCam.lookAt(0, 0, 0);
  $('colT').textContent = (COLL.t * 15).toFixed(0) + ' Myr';
}
function enterCollision() {
  if (S.mode === 'collision') return;
  if (S.mode === 'photo') exitPhoto();
  S.prevMode = S.mode === 'intro' || S.mode === 'benchmark' ? 'explore' : S.mode; S.mode = 'collision';
  collCam.aspect = innerWidth / innerHeight; collCam.updateProjectionMatrix();
  collInit(); show('collPanel', true); lensPass.enabled = false;
  toast('Galaxy collision — drag to orbit, wheel to zoom');
}
function exitCollision() { if (S.mode !== 'collision') return; S.mode = 'explore'; show('collPanel', false); }
