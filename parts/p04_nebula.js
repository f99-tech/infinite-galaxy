
/* =====================================================================
   PART 3 — VOLUMETRIC NEBULAE, BLACK-HOLE LENSING, WORMHOLE
   ===================================================================== */

/* ---------- Raymarched nebula material ----------
   A box (unit cube in object space) is drawn with back faces; the fragment
   shader intersects the view ray with the box and marches through a density
   field: domain-warped fBm + Worley cells (from the 3D noise texture).
   Types: 0 emission, 1 reflection, 2 dark (absorbing), 3 planetary shell.
   Output is premultiplied alpha so dark nebulae can block light behind them. */
function makeNebulaMaterial(depthTest = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNoise: U.uNoise, uTime: U.uTime, uSteps: { value: 48 }, uType: { value: 0 }, uSeedN: { value: 0 },
      uCol1: { value: new THREE.Color() }, uCol2: { value: new THREE.Color() }, uStarL: { value: new THREE.Vector3() },
      uStarCol: { value: new THREE.Color(1, 1, 1) }, uCamL: { value: new THREE.Vector3() }, uDensity: { value: 1 },
      uFade: { value: 1 }, uBright: { value: 1 },
    },
    side: THREE.BackSide, transparent: true, depthWrite: false, depthTest,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertexShader: `varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GLSL_COMMON + `
      uniform float uSteps, uTime, uType, uSeedN, uDensity, uFade, uBright;
      uniform vec3 uCol1, uCol2, uStarL, uStarCol, uCamL; varying vec3 vLocal;
      vec2 boxHit(vec3 ro, vec3 rd){ vec3 inv = 1.0 / rd; vec3 t0 = (-0.5 - ro) * inv, t1 = (0.5 - ro) * inv;
        vec3 mn = min(t0, t1), mx = max(t0, t1); return vec2(max(max(mn.x, mn.y), mn.z), min(min(mx.x, mx.y), mx.z)); }
      float density(vec3 p){
        float shape;
        if(uType > 2.5){            // bipolar planetary-nebula shell
          float r = length(p * vec3(1.0, 0.75, 1.0));
          float lobes = length(p * vec3(1.7, 0.55, 1.7));
          shape = exp(-pow((r - 0.26) / 0.045, 2.0)) + 0.7 * exp(-pow((lobes - 0.4) / 0.06, 2.0)) * smoothstep(0.05, 0.2, abs(p.y));
        } else {
          shape = smoothstep(0.5, 0.08, length(p * vec3(1.0, 1.25, 1.0)));
        }
        if(shape < 0.01) return 0.0;
        vec3 q = p * 3.0 + uSeedN * 17.0;
        vec3 w = vec3(tn(q * 1.3), tn2(q * 1.3 + 5.0), tn(q * 1.3 + 11.0)) - 0.5;   // domain warp
        q += w * 1.7 + vec3(0.0, uTime * 0.004, 0.0);
        float n = fbmT(q * 2.0, 4);
        float cells = 1.0 - tw(q * 1.4);                                            // Worley bubbles
        return max(0.0, n * 0.95 + cells * 0.35 - 0.55) * shape * uDensity;
      }
      void main(){
        vec3 ro = uCamL, rd = normalize(vLocal - ro);
        vec2 t = boxHit(ro, rd); t.x = max(t.x, 0.0);
        if(t.y <= t.x) discard;
        float dt = (t.y - t.x) / uSteps;
        float jit = hash12(gl_FragCoord.xy + fract(uTime * 7.0) * 113.0);
        vec3 col = vec3(0.0); float T = 1.0;
        float absorb = (uType > 1.5 && uType < 2.5) ? 4.0 : 0.55;
        for(int i = 0; i < 256; i++){
          if(float(i) >= uSteps) break;
          vec3 p = ro + rd * (t.x + (float(i) + jit) * dt);
          float d = density(p);
          if(d > 0.002){
            float ds = d * dt * 12.0;
            vec3 toS = uStarL - p; float ls = 1.0 / (1.0 + dot(toS, toS) * 50.0);
            vec3 em;
            if(uType < 0.5)      em = mix(uCol1, uCol2, smoothstep(0.3, 0.7, tn(p * 7.0 + 3.0))) * (0.5 + d * 3.0) + uStarCol * ls * 2.5;
            else if(uType < 1.5) em = uStarCol * ls * 4.0 + uCol1 * 0.25;
            else if(uType < 2.5) em = uCol1 * 0.03 + uStarCol * ls * 0.4;
            else                 em = mix(uCol2, uCol1, smoothstep(0.2, 0.36, length(p))) * 1.6 + uStarCol * ls * 1.5;
            col += T * em * ds * uBright;
            T *= exp(-ds * absorb);
            if(T < 0.02) break;
          }
        }
        gl_FragColor = vec4(col * uFade, (1.0 - T) * uFade);
      }`,
  });
}

const NEB_COLORS = [ // [main, secondary] — Hα reds, OIII teals, sulfur golds
  [[1.0, 0.18, 0.32], [0.2, 0.85, 0.9]], [[0.95, 0.3, 0.55], [1.0, 0.65, 0.3]], [[0.3, 0.55, 1.0], [0.9, 0.3, 0.8]],
  [[1.0, 0.35, 0.2], [0.35, 0.6, 1.0]], [[0.5, 0.9, 0.7], [1.0, 0.25, 0.45]],
];
const NEBULAE = [];
const NEB_TYPES = ['Emission nebula', 'Reflection nebula', 'Dark nebula'];
const nebBoxGeo = new THREE.BoxGeometry(1, 1, 1);
function buildNebulae(seed) {
  for (const n of NEBULAE) { galScene.remove(n.mesh); n.mesh.material.dispose(); }
  NEBULAE.length = 0;
  const rng = new RNG(hashInts(seed, 6)), pol = { r: 0, th: 0, y: 0 };
  for (let i = 0; i < MAX_NEBULAE; i++) {
    if (i === 0) { pol.r = 610; pol.th = armTheta(610, 0) - 0.02; pol.y = 6; } else sampleArm(rng, pol, 0.08, 160, 920);
    const rt = rng.next(), type = i === 0 ? 0 : rt < 0.6 ? 0 : rt < 0.8 ? 1 : 2;
    const size = i === 0 ? 120 : rng.range(50, 150);
    const mat = makeNebulaMaterial(false);
    const pal = NEB_COLORS[rng.int(0, NEB_COLORS.length - 1)];
    mat.uniforms.uType.value = type; mat.uniforms.uSeedN.value = rng.next() * 10;
    mat.uniforms.uCol1.value.setRGB(...(type === 1 ? [0.35, 0.55, 1.0] : type === 2 ? [0.4, 0.3, 0.25] : pal[0]));
    mat.uniforms.uCol2.value.setRGB(...pal[1]);
    mat.uniforms.uStarL.value.set(rng.range(-0.15, 0.15), rng.range(-0.1, 0.1), rng.range(-0.15, 0.15));
    blackbody(type === 1 ? 14000 : rng.range(9000, 30000), mat.uniforms.uStarCol.value);
    mat.uniforms.uDensity.value = type === 2 ? 1.6 : rng.range(0.85, 1.25);
    mat.uniforms.uBright.value = type === 2 ? 1 : 0.55;
    const mesh = new THREE.Mesh(nebBoxGeo, mat);
    mesh.scale.set(size, size * rng.range(0.45, 0.7), size * rng.range(0.7, 1));
    mesh.renderOrder = 7;
    const rot0 = rng.range(0, TAU);
    galScene.add(mesh);
    NEBULAE.push({ i, name: nebulaName(rng), type, typeName: NEB_TYPES[type], r: pol.r, th: pol.th, y: pol.y, size, rot0, mesh, pos: mesh.position });
  }
}
function updateNebulae() {
  const on = CFG.fx.nebulae && CFG.steps > 0;
  for (let i = 0; i < NEBULAE.length; i++) {
    const n = NEBULAE[i], m = n.mesh;
    m.visible = on && i < CFG.nebulae;
    if (!m.visible) continue;
    galPos(n.r, n.th, n.y, m.position);
    m.rotation.set(0, n.rot0 - omegaAt(n.r) * U.uGalTime.value, 0);
    m.updateMatrixWorld();
    const u = m.material.uniforms;
    u.uCamL.value.copy(camPos); m.worldToLocal(u.uCamL.value);
    // LOD: fewer raymarch steps when the nebula is small on screen
    const d = Math.max(camPos.distanceTo(m.position), 1);
    u.uSteps.value = Math.max(8, Math.round(CFG.steps * clamp((n.size / d) * 2.5, 0.3, 1)));
    u.uFade.value = 1;
  }
}

/* ---------- Gravitational lensing pass (black holes / neutron stars) ----------
   Runs after the scenes are rendered. For pixels whose view ray passes near
   the compact object, a photon path is integrated through the Schwarzschild
   approximation a = -1.5·Rs·h²·r̂/r⁴. The accretion disk is traced on the way
   (Doppler beaming, gravitational redshift, Keplerian swirl). The bent ray is
   re-projected into the already rendered frame, so the real scene is lensed. */
class LensPass extends Pass {
  constructor() {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, uNoise: U.uNoise, uTime: U.uTime,
        uProjInv: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix4() }, uViewRot: { value: new THREE.Matrix4() },
        uProj: { value: new THREE.Matrix4() }, uC: { value: new THREE.Vector3() }, uN: { value: new THREE.Vector3(0, 1, 0) },
        uRs: { value: 1 }, uDiskIn: { value: 3 }, uDiskOut: { value: 20 }, uBend: { value: 1 }, uDiskOn: { value: 1 },
        uSteps: { value: 128 }, uInfl: { value: 30 }, uDiskBright: { value: 1 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: GLSL_COMMON + `
        uniform sampler2D tDiffuse; uniform mat4 uProjInv, uCamRot, uViewRot, uProj;
        uniform vec3 uC, uN; uniform float uRs, uDiskIn, uDiskOut, uBend, uDiskOn, uSteps, uInfl, uTime, uDiskBright;
        varying vec2 vUv;
        vec4 diskSample(vec3 q, vec3 v, float r){
          vec3 tang = normalize(cross(uN, q));
          vec3 ax1 = normalize(cross(uN, vec3(0.3, 0.1, 1.0))), ax2 = cross(uN, ax1);
          float ang = atan(dot(q, ax2), dot(q, ax1));
          float w = 0.7 * pow(uDiskIn / r, 1.5);                      // Keplerian angular speed
          float ph1 = fract(uTime * 0.05), ph2 = fract(uTime * 0.05 + 0.5);
          float a1 = ang - w * ph1 * 20.0, a2 = ang - w * ph2 * 20.0;
          float k = 1.0 - abs(2.0 * ph1 - 1.0);
          float lr = log(r) * 4.0;
          float n = mix(fbmT(vec3(cos(a2) * 3.0, sin(a2) * 3.0, lr), 4), fbmT(vec3(cos(a1) * 3.0, sin(a1) * 3.0, lr), 4), k);
          float beta = clamp(sqrt(uRs / (2.0 * r)), 0.0, 0.7);
          float gam = inversesqrt(1.0 - beta * beta);
          float D = 1.0 / (gam * (1.0 - beta * dot(tang, -v)));         // relativistic Doppler factor
          float grav = sqrt(max(1.0 - uRs / r, 0.05));                   // gravitational redshift
          float temp = 7500.0 * pow(uDiskIn / r, 0.75) * D * grav;
          float dens = smoothstep(uDiskIn, uDiskIn * 1.25, r) * smoothstep(uDiskOut, uDiskOut * 0.55, r) * (0.35 + n * 1.3);
          return vec4(blackbody(temp) * pow(D, 3.0) * grav * dens * 0.45 * uDiskBright, clamp(dens * 0.9, 0.0, 0.95));
        }
        void main(){
          vec4 base = texture2D(tDiffuse, vUv);
          vec4 cv = uProjInv * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);   // near-plane point: numerically stable
          vec3 rd = normalize((uCamRot * vec4(normalize(cv.xyz / cv.w), 0.0)).xyz);
          float R = uInfl;
          float b = dot(uC, rd), cc = dot(uC, uC) - R * R, h = b * b - cc;
          if(h < 0.0 || b + sqrt(h) < 0.0){ gl_FragColor = base; return; }
          float t0 = max(0.0, b - sqrt(h));
          vec3 p = rd * t0 - uC, v = rd;
          vec3 L = cross(p, v); float h2 = dot(L, L);
          vec3 col = vec3(0.0); float trans = 1.0; bool captured = false;
          float kStep = 5.0 / uSteps;
          for(int i = 0; i < 400; i++){
            if(float(i) >= uSteps) break;
            float r = length(p);
            float dt = max(r * kStep, uRs * 0.02);
            vec3 pp = p;
            v = normalize(v - 1.5 * uRs * h2 * p / pow(r, 5.0) * uBend * dt);
            p += v * dt;
            if(uDiskOn > 0.5){
              float s0 = dot(pp, uN), s1 = dot(p, uN);
              if(s0 * s1 < 0.0){
                vec3 q = mix(pp, p, s0 / (s0 - s1)); float rq = length(q);
                if(rq > uDiskIn && rq < uDiskOut){ vec4 dc = diskSample(q, v, rq);
                  col += trans * dc.rgb; trans *= 1.0 - dc.a; }
              }
            }
            if(length(p) < uRs){ captured = true; break; }
            if(length(p) > R * 1.02 && dot(p, v) > 0.0) break;
            if(trans < 0.02) break;
          }
          vec3 bg = vec3(0.0);
          if(!captured){
            vec3 vv = (uViewRot * vec4(v, 0.0)).xyz; vec4 cl = uProj * vec4(vv, 0.0);
            if(cl.w > 1e-4){
              vec2 suv = cl.xy / cl.w * 0.5 + 0.5;
              vec2 cuv = clamp(suv, 0.001, 0.999);
              float inside = step(abs(suv.x - 0.5), 0.5) * step(abs(suv.y - 0.5), 0.5);
              bg = texture2D(tDiffuse, cuv).rgb * mix(0.35, 1.0, inside);
            } else {
              bg = vec3(0.004) + vec3(1.0) * step(0.997, hash13(floor(v * 300.0))) * 0.6;
            }
          }
          vec3 lensed = col + trans * bg;
          float closest = sqrt(max(dot(uC, uC) - b * b, 0.0));
          float wgt = smoothstep(R, R * 0.6, closest);
          gl_FragColor = vec4(mix(base.rgb, lensed, wgt), 1.0);
        }`,
    });
    this.fsQuad = new FullScreenQuad(this.mat);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }
}

/* ---------- Wormhole: a window onto another region of the galaxy ----------
   A cube camera at the far mouth renders the galaxy into a cubemap; the
   near mouth samples it with a fisheye bend and a glowing photon ring.  */
const WH = { r: 780, th: 0, y: 26, radius: 4, pos: new THREE.Vector3(), dest: new THREE.Vector3(0, 1150, 420), name: 'Einstein–Rosen Gate', frame: 0 };
const whCubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false });
const whCubeCam = new THREE.CubeCamera(0.1, 2e6, whCubeRT);
const whMat = new THREE.ShaderMaterial({
  uniforms: { uCube: { value: whCubeRT.texture }, uTime: U.uTime, uNoise: U.uNoise },
  transparent: true, depthWrite: false, depthTest: false,
  vertexShader: `varying vec3 vW, vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
      vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: GLSL_COMMON + `uniform samplerCube uCube; uniform float uTime; varying vec3 vW, vN;
    void main(){
      vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
      float f = clamp(dot(N, V), 0.0, 1.0);
      vec3 d = normalize(mix(-N, -V, f * f));
      float a = uTime * 0.05; d.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * d.xz;
      vec3 inside = textureCube(uCube, d).rgb * 1.3;
      float ring = exp(-pow((f - 0.1) / 0.07, 2.0));
      float swirl = tn(vec3(atan(N.z, N.x) * 3.0 + uTime * 0.6, N.y * 4.0, uTime * 0.2));
      vec3 c = inside * smoothstep(0.02, 0.3, f) + vec3(0.4, 0.7, 1.6) * ring * (1.5 + swirl * 2.0);
      gl_FragColor = vec4(c, smoothstep(0.0, 0.22, f) + ring * 0.5);
    }`,
});
const whMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), whMat);
whMesh.renderOrder = 10; galScene.add(whMesh);
function placeWormhole(seed) {
  const rng = new RNG(hashInts(seed, 7));
  WH.r = rng.range(700, 860); WH.th = armTheta(WH.r, rng.int(0, GAL.arms - 1)) + rng.range(-0.1, 0.1); WH.y = rng.range(15, 35);
  const a = rng.range(0, TAU); WH.dest.set(Math.cos(a) * 380, rng.range(950, 1300), Math.sin(a) * 380);
  WH.frame = 0;
}
function updateWormhole() {
  whMesh.visible = CFG.fx.wormhole;
  if (!whMesh.visible) return;
  galPos(WH.r, WH.th, WH.y, WH.pos);
  whMesh.position.copy(WH.pos); whMesh.scale.setScalar(WH.radius);
  const d = camPos.distanceTo(WH.pos);
  // refresh the far-side cubemap only when close enough to see detail
  if (d < 500 && (WH.frame++ % 20 === 0)) {
    whMesh.visible = false;
    const ps = U.uPixelScale.value; U.uPixelScale.value = 128;
    sky.position.copy(WH.dest);
    whCubeCam.position.copy(WH.dest);
    renderer.autoClear = true;
    whCubeCam.update(renderer, galScene);
    renderer.autoClear = false;
    U.uPixelScale.value = ps; sky.position.copy(camPos);
    whMesh.visible = true;
  }
}
