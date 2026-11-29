
/* =====================================================================
   PART 8 — CAMERA: free flight, orbit, fly-to, intro, cinematic,
   benchmark path and photo mode
   ===================================================================== */
const keys = Object.create(null);
const CAM = { vel: new THREE.Vector3(), ang: new THREE.Vector3(), speedMul: 1, sel: null, orbit: { yaw: 0, pitch: 0.3, dist: 1 }, fly: null };
const WORLD_UP = new THREE.Vector3(0, 1, 0);
S.nearDist = 100;

/* ---------- Targets: anything the camera can fly to / orbit ---------- */
function bodyWorldSu(b, out) { out.copy(b.pos); if (b.parent) out.add(b.parent.position); return out; }
function targetPos(t, out) {
  switch (t.kind) {
    case 'system': return out.copy(t.ref.pos);
    case 'body': return bodyWorldSu(t.ref, out).multiplyScalar(1 / SYS_SCALE).add(ACTIVE ? ACTIVE.sys.pos : t.sysPos);
    case 'bh': return out.copy(BH.pos);
    case 'wormhole': return out.copy(WH.pos);
    case 'nebula': return out.copy(t.ref.pos);
    default: return out.copy(t.pos);
  }
}
function targetRadius(t) {
  switch (t.kind) {
    case 'system': return t.ref.starR / SYS_SCALE;
    case 'body': return t.ref.radius / SYS_SCALE;
    case 'bh': return BH.rs;
    case 'wormhole': return WH.radius;
    case 'nebula': return t.ref.size * 0.25;
    default: return t.radius || 1;
  }
}
function viewDistFor(t) {
  switch (t.kind) {
    case 'system': return Math.max(0.35, (t.ref.starR * 12) / SYS_SCALE);
    case 'body': return (t.ref.radius * (t.ref.kind === 'planet' ? 3.6 : 5)) / SYS_SCALE;
    case 'bh': return BH.diskOut * 2.6;
    case 'wormhole': return WH.radius * 5;
    case 'nebula': return t.ref.size * 1.1;
    default: return t.dist || 50;
  }
}

/* ---------- Smooth fly-to in log-distance space (seamless scale) ---------- */
function flyTo(t, dist) {
  if (S.mode === 'benchmark' || S.mode === 'collision') return;
  if (S.mode === 'cinematic') stopCinematic();
  const tp = targetPos(t, _v1);
  const d0 = Math.max(camPos.distanceTo(tp), 1e-6), d1 = dist ?? viewDistFor(t);
  const dir0 = camPos.clone().sub(tp).normalize();
  const dir1 = dir0.clone().addScaledVector(WORLD_UP, 0.35).normalize();
  const ratio = Math.max(d0 / d1, 1.0001);
  CAM.fly = { t, d0, d1, dir0, dir1, q0: camQuat.clone(), dur: clamp(2.2 + 0.8 * Math.log10(ratio), 2.2, 9), s: 0, logR: Math.log10(ratio) };
  CAM.sel = t; S.mode = 'fly'; CAM.vel.set(0, 0, 0);
  if (CAM.fly.logR > 1.5) AUDIO.whoosh(0.8);
}
function lookQuat(from, to, out) { _m1.lookAt(from, to, WORLD_UP); return out.setFromRotationMatrix(_m1); }
function updateFly(dt) {
  const F = CAM.fly; F.s = Math.min(1, F.s + dt / F.dur);
  const e = easeInOut(F.s);
  const tp = targetPos(F.t, _v1);
  const d = Math.exp(lerp(Math.log(F.d0), Math.log(F.d1), e));
  _v2.copy(F.dir0).lerp(F.dir1, e).normalize();
  camPos.copy(tp).addScaledVector(_v2, d);
  lookQuat(camPos, tp, _q1);
  camQuat.copy(F.q0).slerp(_q1, smooth(Math.min(1, F.s * 3)));
  S.warp = Math.sin(Math.PI * e) * clamp(F.logR / 4, 0, 1);
  if (F.s >= 1) startOrbit(F.t, F.d1);
}

/* ---------- Orbit mode ---------- */
function startOrbit(t, dist) {
  const tp = targetPos(t, _v1);
  _v2.copy(camPos).sub(tp);
  const d = dist ?? Math.max(_v2.length(), targetRadius(t) * 2);
  CAM.orbit.dist = d; CAM.orbit.yaw = Math.atan2(_v2.z, _v2.x); CAM.orbit.pitch = Math.asin(clamp(_v2.y / Math.max(_v2.length(), 1e-9), -1, 1));
  CAM.sel = t; S.mode = 'orbit'; CAM.ang.set(0, 0, 0); S.warp = 0;
}
function updateOrbit(dt) {
  const O = CAM.orbit;
  O.yaw += CAM.ang.y * dt * 0.6 + dt * 0.02; O.pitch = clamp(O.pitch + CAM.ang.x * dt * 0.6, -1.5, 1.5);
  CAM.ang.multiplyScalar(Math.exp(-dt * 6));
  const tp = targetPos(CAM.sel, _v1);
  O.dist = Math.max(O.dist, targetRadius(CAM.sel) * 1.15);
  camPos.set(Math.cos(O.yaw) * Math.cos(O.pitch), Math.sin(O.pitch), Math.sin(O.yaw) * Math.cos(O.pitch)).multiplyScalar(O.dist).add(tp);
  lookQuat(camPos, tp, camQuat);
}

/* ---------- Free flight with inertia ---------- */
function updateFreeFly(dt) {
  const boost = keys.ShiftLeft || keys.ShiftRight ? 5 : 1;
  const warpKey = keys.Space ? 1 : 0;
  if (warpKey && S.warp < 0.05) AUDIO.whoosh(1);
  S.warp = lerp(S.warp, warpKey, 1 - Math.exp(-dt * (warpKey ? 1.2 : 3)));
  const base = clamp(S.nearDist * 0.6, 0.0004, 60) * CAM.speedMul * boost * (1 + S.warp * 80);
  _v1.set((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), (keys.KeyR ? 1 : 0) - (keys.KeyF ? 1 : 0), (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0));
  if (S.warp > 0.05 && _v1.z === 0) _v1.z = -1;              // warp always pushes forward
  if (_v1.lengthSq() > 0) _v1.normalize();
  _v1.applyQuaternion(camQuat).multiplyScalar(base);
  CAM.vel.lerp(_v1, 1 - Math.exp(-dt * 2.5));                 // inertia
  camPos.addScaledVector(CAM.vel, dt);
  // rotation inertia (mouse impulses + Q/E roll)
  if (keys.KeyQ) CAM.ang.z += dt * 2.5; if (keys.KeyE) CAM.ang.z -= dt * 2.5;
  _e1.set(CAM.ang.x * dt, CAM.ang.y * dt, CAM.ang.z * dt, 'YXZ');
  camQuat.multiply(_q1.setFromEuler(_e1)).normalize();
  CAM.ang.multiplyScalar(Math.exp(-dt * 6));
}

/* ---------- Intro: 10 s sweep from deep space into the galaxy ---------- */
const INTRO = { t: 0, dur: 10, curve: null };
function startIntro() {
  INTRO.t = 0; S.mode = 'intro';
  const end = galPos(470, armTheta(470, 0) + 0.25, 22, new THREE.Vector3());
  INTRO.curve = new THREE.CatmullRomCurve3([new THREE.Vector3(2600, 5600, 9800), new THREE.Vector3(1500, 2200, 3600),
    new THREE.Vector3(900, 520, 1300), end.clone().multiplyScalar(1.25).setY(60), end]);
  INTRO.curve.getPointAt(0, camPos); lookQuat(camPos, _v1.set(0, 0, 0), camQuat);
  $('titleSub').textContent = GAL.name.toUpperCase() + ' · SEED ' + S.seed;
}
function updateIntro(dt) {
  INTRO.t += dt; const s = clamp(INTRO.t / INTRO.dur, 0, 1), e = easeInOut(s);
  INTRO.curve.getPointAt(e, camPos);
  INTRO.curve.getPointAt(Math.min(e + 0.04, 1), _v2);
  _v3.set(0, 0, 0).lerp(_v2, smooth(clamp((s - 0.75) / 0.25, 0, 1)) * 0.5);
  lookQuat(camPos, _v3, camQuat);
  finalPass.mat.uniforms.uFade.value = smooth(clamp(INTRO.t / 2, 0, 1));
  $('title').style.opacity = INTRO.t > 1.2 && INTRO.t < 7.5 ? 1 : 0;
  S.warp = Math.sin(Math.PI * e) * 0.35;
  if (s >= 1) endIntro();
}
function endIntro() {
  if (S.mode !== 'intro') return;
  INTRO.t = INTRO.dur; INTRO.curve.getPointAt(1, camPos); lookQuat(camPos, _v1.set(0, 0, 0), camQuat);
  finalPass.mat.uniforms.uFade.value = 1; $('title').style.opacity = 0; S.warp = 0;
  S.mode = 'explore'; toast('Drag to look · WASD to fly · Click a star to travel · ? for help');
}

/* ---------- Scripted shots (shared by cinematic autopilot and benchmark) ---------- */
function planetLocalPos(p, T, out) { const M = p.phase + orbitN(p.a) * T; return out.set(Math.cos(M) * p.a, Math.sin(M) * p.a * p.incl, Math.sin(M) * p.a); }
const SHOTS = [
  { name: 'Galaxy overview', dur: 12, f(t, pos, look) {
      const yaw = 0.6 + t * 0.035, pitch = 0.55 - t * 0.012, d = 2300 - t * 40;
      pos.set(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)).multiplyScalar(d); look.set(0, 0, 0); } },
  { name: 'Through the spiral arm', dur: 12, f(t, pos, look) {
      const r = 760 - t * 22; galPos(r, armTheta(r, 0) + 0.06, 14 - t * 0.6, pos); galPos(r - 90, armTheta(r - 90, 0) + 0.04, 0, look); } },
  { name: 'Nebula fly-through', dur: 12, f(t, pos, look) {
      const n = NEBULAE[0]; galPos(n.r, n.th, n.y, look);
      _v4.set(Math.cos(n.th + 1.2), 0.15, Math.sin(n.th + 1.2)).normalize();
      pos.copy(look).addScaledVector(_v4, n.size * (0.95 - t * 0.12)); look.addScaledVector(_v4, -n.size * 0.6); } },
  { name: 'Living world & fleet', dur: 14, system: 0, f(t, pos, look) {
      const sys = SYSTEMS[0], d = genSystemDetail(sys), p = d.planets[1];
      planetLocalPos(p, S.sysTime, look).multiplyScalar(1 / SYS_SCALE).add(sys.pos);
      const a = Math.atan2(-look.z + sys.pos.z, -look.x + sys.pos.x) + 0.75 + t * 0.05, dist = (p.radius * (6.5 - t * 0.2)) / SYS_SCALE;
      pos.set(Math.cos(a), 0.25, Math.sin(a)).normalize().multiplyScalar(dist).add(look); } },
  { name: 'Ringed giant', dur: 12, system: 0, f(t, pos, look) {
      const sys = SYSTEMS[0], d = genSystemDetail(sys), p = d.planets[3];
      planetLocalPos(p, S.sysTime, look).multiplyScalar(1 / SYS_SCALE).add(sys.pos);
      const a = Math.atan2(-look.z + sys.pos.z, -look.x + sys.pos.x) + 1.0 + t * 0.04, dist = (p.radius * (5.2 - t * 0.15)) / SYS_SCALE;
      pos.set(Math.cos(a), 0.12 + t * 0.006, Math.sin(a)).normalize().multiplyScalar(dist).add(look); } },
  { name: 'Black hole', dur: 14, f(t, pos, look) {
      const a = t * 0.08, d = BH.diskOut * (3.2 - t * 0.12);
      pos.set(Math.cos(a), 0.09, Math.sin(a)).multiplyScalar(d).add(BH.pos); look.copy(BH.pos); } },
];
const CINE = { idx: 0, t: 0, fade: 0, total: 0 };
function shotAt(time, pos, look) { // benchmark: absolute time → shot
  let t = time;
  for (let i = 0; i < SHOTS.length; i++) { const s = SHOTS[i]; if (t < s.dur || i === SHOTS.length - 1) { s.f(Math.min(t, s.dur), pos, look); return { i, t }; } t -= s.dur; }
}
function applyShot(pos, look, dt, smoothRate) {
  if (smoothRate > 0) { camPos.lerp(pos, 1 - Math.exp(-dt * smoothRate)); } else camPos.copy(pos);
  lookQuat(camPos, look, _q1);
  if (smoothRate > 0) camQuat.slerp(_q1, 1 - Math.exp(-dt * smoothRate)); else camQuat.copy(_q1);
}
function shotFade(t, dur) { return Math.min(smooth(clamp(t / 0.6, 0, 1)), smooth(clamp((dur - t) / 0.6, 0, 1))); }
function startCinematic() {
  if (S.mode === 'collision' || S.mode === 'benchmark') return;
  if (S.mode === 'photo') exitPhoto();
  S.mode = 'cinematic'; CINE.idx = 0; CINE.t = 0; $('bCine').classList.add('on');
  toast('Cinematic autopilot — C or Esc to take control');
}
function stopCinematic() { if (S.mode !== 'cinematic') return; S.mode = 'explore'; $('bCine').classList.remove('on'); dofPass.enabled = false; finalPass.mat.uniforms.uFade.value = 1; }
const _sp = new THREE.Vector3(), _sl = new THREE.Vector3();
function updateCinematic(dt) {
  const shot = SHOTS[CINE.idx];
  CINE.t += dt;
  shot.f(CINE.t, _sp, _sl);
  applyShot(_sp, _sl, dt, CINE.t < 0.05 ? 0 : 6);
  finalPass.mat.uniforms.uFade.value = shotFade(CINE.t, shot.dur);
  // depth of field: focus on the subject in system shots
  const sysShot = shot.system !== undefined && ACTIVE && ACTIVE.sys.i === shot.system;
  dofPass.enabled = sysShot && CFG.fx.post;
  if (sysShot) { const u = dofPass.mat.uniforms; u.uFocus.value = camPos.distanceTo(_sl) * SYS_SCALE; u.uAperture.value = 0.18; }
  if (CINE.t >= shot.dur) { CINE.idx = (CINE.idx + 1) % SHOTS.length; CINE.t = 0; }
  S.warp = 0;
}

/* ---------- Benchmark: fixed 60 s path, fixed seed ---------- */
const BENCH = { t: 0, dur: 60, times: new Float32Array(20000), n: 0, prevSeed: 0, prevTime: 0 };
function startBenchmark() {
  if (S.mode === 'benchmark') return;
  if (S.mode === 'collision') exitCollision();
  if (S.mode === 'photo') exitPhoto();
  stopCinematic();
  BENCH.prevSeed = S.seed; BENCH.prevTime = S.timeIdx; BENCH.t = 0; BENCH.n = 0;
  buildUniverse(1337, true);
  S.mode = 'benchmark'; S.sysTime = 0; U.uGalTime.value = 0;
  show('bench', true); show('results', false);
}
function updateBenchmark(dt) {
  BENCH.t += dt;
  U.uGalTime.value = BENCH.t; S.sysTime = BENCH.t;               // deterministic world time
  const scale = BENCH.dur / SHOTS.reduce((a, s) => a + s.dur, 0); // map 60 s onto the shot list
  const r = shotAt(BENCH.t / scale, _sp, _sl);
  applyShot(_sp, _sl, dt, 0);
  // local shot time for fades
  let acc = 0; for (let i = 0; i < r.i; i++) acc += SHOTS[i].dur;
  finalPass.mat.uniforms.uFade.value = shotFade(BENCH.t / scale - acc, SHOTS[r.i].dur);
  $('benchTxt').textContent = BENCH.t.toFixed(1) + ' / 60 s · ' + SHOTS[r.i].name;
  $('benchBar').firstElementChild.style.width = (100 * BENCH.t) / BENCH.dur + '%';
  if (BENCH.t >= BENCH.dur) finishBenchmark(false);
}
function recordBenchFrame(ms) { if (S.mode === 'benchmark' && BENCH.t > 0.5 && BENCH.n < BENCH.times.length) BENCH.times[BENCH.n++] = ms; }
function finishBenchmark(aborted) {
  S.mode = 'explore'; show('bench', false); finalPass.mat.uniforms.uFade.value = 1;
  const n = BENCH.n, arr = Array.from(BENCH.times.subarray(0, n)).sort((a, b) => b - a);
  buildUniverse(BENCH.prevSeed, true); S.timeIdx = BENCH.prevTime;
  if (aborted || n < 10) { toast('Benchmark aborted'); return; }
  const total = arr.reduce((a, b) => a + b, 0), avgMs = total / n, avgFps = 1000 / avgMs;
  const worst = arr.slice(0, Math.max(1, Math.floor(n * 0.01))), low1 = 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length);
  const w = renderer.getDrawingBufferSize(_vs2), mp = (w.x * w.y) / 1e6;
  const qWeight = { low: 0.25, medium: 0.6, high: 1, ultra: 2.2, insane: 4.5, custom: 1 }[CFG.name];
  const score = Math.round(avgFps * Math.sqrt(mp / 2.07) * qWeight * 100);
  const res = { score, avg: avgFps, low1, min: arr[n - 1], max: arr[0], q: CFG.name, res: Math.round(w.x) + '×' + Math.round(w.y), gpu: GPU_NAME, date: new Date().toISOString().slice(0, 10) };
  let board = [];
  try { board = JSON.parse(localStorage.getItem('ig_bench_v1') || '[]'); } catch (e) { board = []; }
  board.push(res); board.sort((a, b) => b.score - a.score); board = board.slice(0, 10);
  try { localStorage.setItem('ig_bench_v1', JSON.stringify(board)); } catch (e) { /* storage unavailable: results still shown */ }
  showResults(res, board);
}

/* ---------- Photo mode ---------- */
const PHOTO = { prevTime: 3, prevPaused: false, prevMode: 'explore', fov: 60 };
function enterPhoto() {
  if (S.mode === 'collision' || S.mode === 'benchmark' || S.mode === 'photo') return;
  stopCinematic();
  PHOTO.prevPaused = S.paused; PHOTO.prevMode = S.mode === 'intro' ? 'explore' : S.mode; PHOTO.fov = S.baseFov;
  if (S.mode === 'intro') endIntro();
  S.paused = true; S.mode = 'photo'; CAM.vel.set(0, 0, 0);
  $('pExp').value = finalPass.mat.uniforms.uExposure.value; $('pFov').value = S.baseFov; $('pBloom').value = bloomPass.strength;
  $('pFocus').value = 0.5; $('pAper').value = 0; show('photo', true); show('custom', false);
}
function exitPhoto() {
  if (S.mode !== 'photo') return;
  S.paused = PHOTO.prevPaused; S.mode = 'explore'; dofPass.enabled = false; S.baseFov = PHOTO.fov;
  show('photo', false); document.body.classList.toggle('hudoff', !S.hud);
}
function setFov(f) { for (const c of [galCam, sysCam, fxCam]) { c.fov = f; c.updateProjectionMatrix(); } updatePixelScale(); }
function photoFocus() {
  const v = parseFloat($('pFocus').value), a = parseFloat($('pAper').value);
  const u = dofPass.mat.uniforms; u.uFocus.value = Math.exp(lerp(Math.log(0.05), Math.log(30000), v)); u.uAperture.value = a;
  dofPass.enabled = a > 0.001;
}
function savePhoto() {
  const hud = document.body.classList.contains('hudoff');
  resize(2);
  composer.render(0);
  const url = renderer.domElement.toDataURL('image/png');
  resize(1);
  const a = document.createElement('a'); a.href = url; a.download = 'infinite-galaxy-' + S.seed + '-' + Date.now() + '.png'; a.click();
  document.body.classList.toggle('hudoff', hud);
  toast('Saved PNG at 2× resolution');
}
