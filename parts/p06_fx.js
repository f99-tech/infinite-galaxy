
/* =====================================================================
   PART 6 — DYNAMIC EVENTS & POST-PROCESSING
   ===================================================================== */

/* ---------- Supernova: flash + expanding shockwave shell ---------- */
const snFlash = new THREE.Mesh(QUAD, makeGlowMaterial([1.0, 0.92, 0.85], 0, 0, { core: 0, depthTest: false }));
snFlash.frustumCulled = false; snFlash.renderOrder = 11; galScene.add(snFlash);
const snShellMat = addMat({
  uniforms: { uNoise: U.uNoise, uTime: U.uTime, uAge: { value: 0 }, uFade: { value: 0 } },
  vertexShader: `varying vec3 vN, vW, vObj; void main(){ vObj = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: GLSL_COMMON + `uniform float uAge, uFade; varying vec3 vN, vW, vObj;
    void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)));
      float n = fbmT(normalize(vObj) * 4.0 + uAge * 0.15, 5);
      vec3 c = mix(vec3(1.0, 0.45, 0.2), vec3(0.4, 0.6, 1.4), smoothstep(0.3, 0.8, n)) * pow(f, 2.5) * (0.4 + n * 1.6);
      gl_FragColor = vec4(c * uFade * 2.0, 1.0); }`,
  side: THREE.DoubleSide,
});
const snShell = new THREE.Mesh(SPH_MID, snShellMat); snShell.userData.sharedGeo = true;
snShell.frustumCulled = false; snShell.renderOrder = 11; galScene.add(snShell);
const SN = { active: false, t: 0, next: 35, name: '' };
function updateSupernova(dt) {
  SN.next -= dt;
  if (!SN.active && SN.next < 0 && CFG.fx.supernova && (S.mode === 'explore' || S.mode === 'orbit' || S.mode === 'cinematic')) {
    SN.active = true; SN.t = 0; SN.next = 50 + Math.random() * 60;
    // somewhere visible ahead of the camera
    _v1.set(0, 0, -1).applyQuaternion(camQuat);
    const dist = clamp(S.nearDist * 6, 25, 140);
    snFlash.position.copy(camPos).addScaledVector(_v1, dist).add(_v2.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).multiplyScalar(dist * 0.6));
    snShell.position.copy(snFlash.position);
    SN.name = 'SN ' + (2400 + Math.floor(Math.random() * 600)) + String.fromCharCode(97 + Math.floor(Math.random() * 26)) + String.fromCharCode(97 + Math.floor(Math.random() * 26));
    discover('supernova-' + SN.name, 'Supernova ' + SN.name, 'witnessed a stellar explosion');
    AUDIO.boom();
  }
  const on = SN.active;
  snFlash.visible = snShell.visible = on;
  if (!on) return;
  SN.t += dt;
  const t = SN.t, fu = snFlash.material.uniforms;
  fu.uI.value = 40 * Math.exp(-t * 1.2) + 1.2 * Math.exp(-t * 0.08); fu.uSize.value = 2 + t * 0.6;
  snShell.scale.setScalar(0.5 + t * 0.45);
  snShellMat.uniforms.uAge.value = t; snShellMat.uniforms.uFade.value = smooth(clamp(t / 0.8, 0, 1)) * Math.exp(-t * 0.06);
  if (t > 60) SN.active = false;
}

/* ---------- Camera-relative FX geometry (stretched quads) ---------- */
function streakGeometry(max, attrs) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, n] of attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(max * n), n));
  g.instanceCount = max;
  return g;
}

/* ---------- Meteor showers ---------- */
const MAX_MET = 90;
const metGeo = streakGeometry(MAX_MET, [['aStart', 3], ['aVel', 3], ['aT', 2]]);
metGeo.attributes.aT.array.fill(-100);
const metMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 aStart, aVel; attribute vec2 aT; uniform float uTime; varying float vX, vA;
    void main(){
      float age = uTime - aT.x;
      if(age < 0.0 || age > aT.y){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec3 head = aStart + aVel * age, tail = head - aVel * min(age, 0.35);
      vec3 P = mix(head, tail, position.x);
      vec3 ax = normalize(head - tail + 1e-5), side = normalize(cross(ax, normalize(-P)));
      P += side * position.y * 0.12 * (1.0 - position.x * 0.8);
      vX = position.x; vA = sin(3.14159 * age / aT.y);
      gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
    }`,
  fragmentShader: `varying float vX, vA; void main(){ float i = pow(1.0 - vX, 2.0) * vA;
    gl_FragColor = vec4(mix(vec3(0.6, 0.9, 1.0), vec3(1.0, 0.7, 0.4), vX) * i * 4.0, 1.0); }`,
});
const meteors = new THREE.Mesh(metGeo, metMat); meteors.frustumCulled = false; fxScene.add(meteors);
const MET = { next: 12, showerT: 0, rad: new THREE.Vector3(), slot: 0, acc: 0 };
function updateMeteors(dt) {
  meteors.visible = CFG.fx.meteors;
  if (!CFG.fx.meteors || S.mode === 'collision') return;
  MET.next -= dt;
  if (MET.next < 0 && MET.showerT <= 0) { MET.showerT = 9; MET.next = 25 + Math.random() * 30; MET.rad.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize(); }
  if (MET.showerT > 0) {
    MET.showerT -= dt; MET.acc += dt * 7 * CFG.parts;
    const a = metGeo.attributes;
    while (MET.acc > 1) {
      MET.acc -= 1; const i = MET.slot++ % MAX_MET;
      _v1.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(MET.rad).normalize().multiplyScalar(10 + Math.random() * 40);
      _v1.addScaledVector(MET.rad, 60 + Math.random() * 60);
      const sp = 50 + Math.random() * 60;
      a.aStart.array[i * 3] = _v1.x; a.aStart.array[i * 3 + 1] = _v1.y; a.aStart.array[i * 3 + 2] = _v1.z;
      a.aVel.array[i * 3] = -MET.rad.x * sp + (Math.random() - 0.5) * 8; a.aVel.array[i * 3 + 1] = -MET.rad.y * sp + (Math.random() - 0.5) * 8; a.aVel.array[i * 3 + 2] = -MET.rad.z * sp + (Math.random() - 0.5) * 8;
      a.aT.array[i * 2] = U.uTime.value; a.aT.array[i * 2 + 1] = 0.8 + Math.random() * 1.2;
      a.aStart.needsUpdate = a.aVel.needsUpdate = a.aT.needsUpdate = true;
    }
  }
}

/* ---------- Warp-speed star streaks ---------- */
const MAX_STREAK = 1600;
const strGeo = streakGeometry(MAX_STREAK, [['aSeed', 3]]);
{ const a = strGeo.attributes.aSeed.array; for (let i = 0; i < MAX_STREAK; i++) a.set([Math.random() * TAU, 1.5 + Math.pow(Math.random(), 0.7) * 40, Math.random() * 320], i * 3); }
const strMat = new THREE.ShaderMaterial({
  uniforms: { uFwd: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uTravel: { value: 0 }, uLen: { value: 1 }, uI: { value: 0 } },
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 aSeed; uniform vec3 uFwd, uRight, uUp; uniform float uTravel, uLen; varying float vX, vZ;
    void main(){ float z = mod(aSeed.z - uTravel, 320.0) - 20.0;
      vec3 base = uFwd * z + (uRight * cos(aSeed.x) + uUp * sin(aSeed.x)) * aSeed.y;
      vec3 P = base - uFwd * uLen * position.x;
      vec3 side = normalize(cross(uFwd, normalize(base)));
      P += side * position.y * 0.05 * (1.0 + aSeed.y * 0.02);
      vX = position.x; vZ = z; gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0); }`,
  fragmentShader: `uniform float uI; varying float vX, vZ; void main(){ float i = (1.0 - vX) * smoothstep(-20.0, 10.0, vZ) * uI;
    gl_FragColor = vec4(vec3(0.6, 0.8, 1.2) * i, 1.0); }`,
});
const streaks = new THREE.Mesh(strGeo, strMat); streaks.frustumCulled = false; fxScene.add(streaks);
function updateStreaks(dt) {
  const w = S.warp;
  streaks.visible = w > 0.01;
  if (!streaks.visible) return;
  _v1.set(0, 0, -1).applyQuaternion(camQuat); strMat.uniforms.uFwd.value.copy(_v1);
  strMat.uniforms.uRight.value.set(1, 0, 0).applyQuaternion(camQuat); strMat.uniforms.uUp.value.set(0, 1, 0).applyQuaternion(camQuat);
  strMat.uniforms.uTravel.value += dt * (40 + w * 400);
  strMat.uniforms.uLen.value = 2 + w * 40; strMat.uniforms.uI.value = w * 1.6;
}

/* ---------- Pass 1: render all scenes into an HDR target with depth ---------- */
const copyMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }` });
let collScene = null, collCam = null; // set by the collision module
class MultiScenePass extends Pass {
  constructor() {
    super();
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });
    this.fsQuad = new FullScreenQuad(copyMat);
  }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(renderer, writeBuffer) {
    renderer.setRenderTarget(this.rt);
    renderer.clear(true, true, false);
    if (S.mode === 'collision' && collScene) {
      renderer.render(collScene, collCam);
    } else {
      renderer.render(galScene, galCam);
      renderer.clearDepth();
      if (ACTIVE) renderer.render(sysScene, sysCam);
      renderer.render(fxScene, fxCam);
    }
    copyMat.uniforms.tDiffuse.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }
}

/* ---------- Depth of field (golden-angle gather, cinematic & photo) ---------- */
class DOFPass extends Pass {
  constructor(depthTex) {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: depthTex }, uRes: { value: new THREE.Vector2() }, uFocus: { value: 10 },
        uAperture: { value: 0 }, uNear: { value: 0.002 }, uFar: { value: 30000 }, uMaxBlur: { value: 14 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse, tDepth; uniform vec2 uRes; uniform float uFocus, uAperture, uNear, uFar, uMaxBlur; varying vec2 vUv;
        float linZ(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
        float coc(vec2 uv){ float d = texture2D(tDepth, uv).x; if(d >= 0.99999) return uAperture * uMaxBlur * 0.3; float z = linZ(d);
          return clamp(abs(1.0 - uFocus / z) * uAperture * uMaxBlur, 0.0, uMaxBlur); }
        void main(){
          float c0 = coc(vUv); vec3 acc = texture2D(tDiffuse, vUv).rgb; float wsum = 1.0;
          if(c0 > 0.5){
            for(int i = 1; i < 48; i++){
              float fi = float(i); float r = sqrt(fi / 48.0) * c0; float a = fi * 2.39996;
              vec2 o = vec2(cos(a), sin(a)) * r / uRes; float cs = coc(vUv + o);
              float w = smoothstep(r - 1.0, r + 1.0, max(cs, c0 * 0.5));
              acc += texture2D(tDiffuse, vUv + o).rgb * w; wsum += w;
            }
          }
          gl_FragColor = vec4(acc / wsum, 1.0);
        }`,
    });
    this.fsQuad = new FullScreenQuad(this.mat);
  }
  setSize(w, h) { this.mat.uniforms.uRes.value.set(w, h); }
  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.fsQuad.render(renderer);
  }
}

/* ---------- Final pass: warp blur, chromatic aberration, lens flare ghosts,
   exposure, ACES filmic tone mapping, vignette, film grain, sRGB encode ---------- */
class FinalPass extends Pass {
  constructor() {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uExposure: { value: 1 }, uTime: U.uTime,
        uCA: { value: 1 }, uGrain: { value: 0.035 }, uVignette: { value: 0.35 }, uWarp: { value: 0 }, uFlare: { value: 1 }, uFade: { value: 0 }, uPost: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uExposure, uTime, uCA, uGrain, uVignette, uWarp, uFlare, uFade, uPost;
        varying vec2 vUv;
        vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        vec3 S(vec2 uv, vec2 off){ return vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b); }
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
        void main(){
          vec2 uv = vUv, dc = uv - 0.5;
          vec3 col;
          if(uPost > 0.5){
            vec2 off = dc * length(dc) * (0.006 * uCA + uWarp * 0.03);
            if(uWarp > 0.01){                                   // radial motion blur
              col = vec3(0.0);
              for(int i = 0; i < 12; i++){ float k = float(i) / 12.0; col += S(0.5 + dc * (1.0 - uWarp * 0.15 * k), off); }
              col /= 12.0;
            } else col = S(uv, off);
            if(uFlare > 0.0){                                   // ghosts + halo from bright sources
              vec2 gv = (vec2(0.5) - uv) * 0.42; vec3 fl = vec3(0.0);
              for(int i = 1; i < 5; i++){ vec2 su = uv + gv * float(i);
                float w = pow(1.0 - clamp(length(vec2(0.5) - su) / 0.75, 0.0, 1.0), 6.0);
                fl += max(texture2D(tDiffuse, su).rgb - 4.0, 0.0) * w * vec3(0.6 + 0.4 * float(i == 2), 0.7, 1.0 - 0.3 * float(i == 3)); }
              col += fl * 0.035 * uFlare;
            }
          } else col = texture2D(tDiffuse, uv).rgb;
          col = aces(col * uExposure);
          if(uPost > 0.5){
            col *= 1.0 - uVignette * smoothstep(0.25, 0.85, length(dc * vec2(uRes.x / uRes.y, 1.0)) * 0.9);
            col += (h(uv * uRes + fract(uTime * 13.7) * 100.0) - 0.5) * uGrain;
          }
          gl_FragColor = vec4(srgb(clamp(col, 0.0, 1.0)) * uFade, 1.0);
        }`,
    });
    this.fsQuad = new FullScreenQuad(this.mat);
  }
  setSize(w, h) { this.mat.uniforms.uRes.value.set(w, h); }
  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.fsQuad.render(renderer);
  }
}

/* ---------- Composer ---------- */
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
const msPass = new MultiScenePass();
const lensPass = new LensPass();
const bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.1, 0.55, 1.1);
const dofPass = new DOFPass(msPass.rt.depthTexture);
const finalPass = new FinalPass();
composer.addPass(msPass); composer.addPass(lensPass); composer.addPass(bloomPass); composer.addPass(dofPass); composer.addPass(finalPass);
dofPass.enabled = false;

/* ---------- Sizing, render scale, adaptive resolution ---------- */
const ADAPT_TIERS = [0.5, 0.625, 0.75, 0.875, 1.0];
let adaptIdx = ADAPT_TIERS.length - 1, adaptTimer = 0, adaptFrames = 0, adaptAcc = 0;
function resize(extraScale = 1) {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const scale = (CFG.scale || 1) * (CFG.fx.adaptive ? ADAPT_TIERS[adaptIdx] : 1) * extraScale;
  S.renderScale = scale;
  const pr = dpr * scale;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
  composer.setPixelRatio(pr); composer.setSize(w, h);
  for (const c of [galCam, sysCam, fxCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  if (collCam) { collCam.aspect = w / h; collCam.updateProjectionMatrix(); }
  updatePixelScale();
}
const _vs2 = new THREE.Vector2();
function updatePixelScale() {
  const hpx = renderer.getDrawingBufferSize(_vs2).y;
  U.uPixelScale.value = hpx / (2 * Math.tan(THREE.MathUtils.degToRad(galCam.fov) / 2));
}
function adaptResolution(dt) {
  if (!CFG.fx.adaptive || S.mode === 'benchmark' || S.mode === 'photo') return;
  adaptTimer += dt; adaptFrames++; adaptAcc += dt;
  if (adaptTimer < 1.0) return;
  const fps = adaptFrames / adaptAcc; adaptTimer = adaptFrames = adaptAcc = 0;
  if (fps < 55 && adaptIdx > 0) { adaptIdx--; resize(); }
  else if (fps > 80 && adaptIdx < ADAPT_TIERS.length - 1) { adaptIdx++; resize(); }
}
addEventListener('resize', () => resize());
