
/* =====================================================================
   PART 10 — UNIVERSE BUILD, QUALITY, INPUT, MAIN LOOP
   ===================================================================== */
S.baseFov = 60;

function buildUniverse(seed, transient) {
  S.seed = seed >>> 0;
  deactivateSystem();
  setGalaxyParams(S.seed);
  U.uGalTime.value = 0; S.sysTime = 0;
  buildFarGalaxies(S.seed); buildSystems(S.seed); buildBlobs(S.seed); buildNebulae(S.seed); placeWormhole(S.seed);
  const r = new RNG(hashInts(S.seed, 8));
  BH.name = properName(r) + ' A*'; BH.mass = r.range(2, 40).toFixed(1);
  SN.active = false; MAP.dirtyAt = -1e9; CAM.sel = null;
  $('seedv').textContent = S.seed;
  if (!transient) { try { history.replaceState(null, '', location.pathname + '?seed=' + S.seed); } catch (e) { /* file:// may refuse */ } }
  loadDiscoveries();
}
function newUniverse() {
  if (S.mode === 'benchmark' || S.mode === 'collision') return;
  if (S.mode === 'photo') exitPhoto(); stopCinematic();
  buildUniverse((Math.random() * 1e9) >>> 0, false);
  startIntro();
}

/* ---------- Quality ---------- */
function applyQuality() {
  starGeo.setDrawRange(0, Math.min(Math.round(CFG.stars), MAX_STARS));
  farGalGeo.instanceCount = Math.min(CFG.galaxies, MAX_GALAXIES);
  hii.geometry.setDrawRange(0, clamp(Math.round(300 + CFG.stars / 1000), 300, MAX_HII));
  dust.geometry.setDrawRange(0, clamp(Math.round(4000 + CFG.stars / 100), 4000, MAX_DUST));
  U.uStarBright.value = clamp(Math.pow(1.5e6 / CFG.stars, 0.35), 0.45, 2.5);
  bloomPass.enabled = CFG.fx.bloom && CFG.bloom > 0; bloomPass.strength = CFG.bloom;
  const fu = finalPass.mat.uniforms; fu.uPost.value = CFG.fx.post ? 1 : 0; fu.uFlare.value = CFG.fx.flares ? 1 : 0;
  jets.visible = CFG.fx.blackhole;
  resize();
  $('qname').textContent = CFG.name.toUpperCase(); $('qSel').value = CFG.name;
  syncCustomPanel();
}
function setQuality(name) {
  if (name === 'custom') CFG.name = 'custom'; else loadPreset(name);
  adaptIdx = ADAPT_TIERS.length - 1;
  applyQuality(); toast('Quality: ' + name.toUpperCase());
  if (S.mode === 'collision') collInit();
}
const starsFromSlider = (v) => Math.round(Math.pow(10, lerp(4, Math.log10(MAX_STARS), v)));
const sliderFromStars = (n) => (Math.log10(n) - 4) / (Math.log10(MAX_STARS) - 4);
function buildToggles() {
  const box = $('toggles');
  for (const k in FX_LABELS) {
    const l = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; c.id = 't_' + k;
    c.addEventListener('change', () => { CFG.fx[k] = c.checked; CFG.name = 'custom'; if (k === 'adaptive') adaptIdx = ADAPT_TIERS.length - 1; applyQuality(); });
    l.append(c, document.createTextNode(' ' + FX_LABELS[k])); box.append(l);
  }
  const bind = (id, fn) => $(id).addEventListener('input', (e) => { fn(parseFloat(e.target.value)); CFG.name = 'custom'; applyQuality(); });
  bind('sStars', (v) => (CFG.stars = starsFromSlider(v)));
  bind('sGals', (v) => (CFG.galaxies = v));
  bind('sSteps', (v) => { CFG.steps = v; if (CFG.nebulae === 0) CFG.nebulae = 8; });
  bind('sScale', (v) => (CFG.scale = v));
  bind('sBloom', (v) => (CFG.bloom = v));
  bind('sPart', (v) => (CFG.parts = v));
}
function syncCustomPanel() {
  $('sStars').value = sliderFromStars(CFG.stars); $('vStars').textContent = ' ' + fmtNum(CFG.stars);
  $('sGals').value = CFG.galaxies; $('vGals').textContent = ' ' + CFG.galaxies;
  $('sSteps').value = CFG.steps; $('vSteps').textContent = ' ' + CFG.steps;
  $('sScale').value = CFG.scale; $('vScale').textContent = ' ' + CFG.scale.toFixed(2) + '×';
  $('sBloom').value = CFG.bloom; $('vBloom').textContent = ' ' + CFG.bloom.toFixed(2);
  $('sPart').value = CFG.parts; $('vPart').textContent = ' ' + CFG.parts.toFixed(2) + '×';
  for (const k in FX_LABELS) $('t_' + k).checked = !!CFG.fx[k];
}

/* ---------- Lensing target selection ---------- */
function updateLens() {
  const u = lensPass.mat.uniforms; let on = false;
  if (ACTIVE && ACTIVE.lens && CFG.fx.lensing) {        // neutron star / pulsar: light bending, no disk
    u.uC.value.copy(ACTIVE.stars[0].g.position).sub(sysCam.position);
    u.uRs.value = ACTIVE.lens.rs; u.uInfl.value = ACTIVE.lens.rs * 30; u.uDiskOn.value = 0; u.uBend.value = 1;
    on = true;
  } else if (CFG.fx.blackhole) {
    u.uC.value.copy(BH.pos).sub(camPos);
    u.uRs.value = BH.rs; u.uDiskIn.value = BH.diskIn; u.uDiskOut.value = BH.diskOut; u.uN.value.copy(BH.n);
    u.uInfl.value = BH.diskOut * 1.3; u.uDiskOn.value = 1; u.uBend.value = CFG.fx.lensing ? 1 : 0;
    on = true;
  }
  if (on) { // skip the pass when the lens is off-screen or sub-pixel
    const d = u.uC.value.length(), R = u.uInfl.value;
    _v1.set(0, 0, -1).applyQuaternion(camQuat);
    const ang = Math.acos(clamp(_v1.dot(u.uC.value) / Math.max(d, 1e-9), -1, 1));
    const half = THREE.MathUtils.degToRad(galCam.fov) * 0.5 * Math.max(galCam.aspect, 1) * 1.2;
    on = d < R * 1.5 || (ang < half + Math.asin(Math.min(R / d, 1)) && (R / d) * U.uPixelScale.value > 2);
  }
  lensPass.enabled = on && S.mode !== 'collision';
  if (lensPass.enabled) {
    u.uSteps.value = u.uBend.value > 0 ? clamp(Math.round(CFG.steps * 1.5), 48, 300) : 40;
    u.uProjInv.value.copy(galCam.projectionMatrixInverse); u.uProj.value.copy(galCam.projectionMatrix);
    u.uCamRot.value.copy(galCam.matrixWorld); u.uViewRot.value.copy(galCam.matrixWorldInverse);
  }
}

/* ---------- Results modal ---------- */
function showResults(res, board) {
  $('rScore').textContent = res.score.toLocaleString() + ' pts';
  const rows = [['Average FPS', res.avg.toFixed(1)], ['1% low FPS', res.low1.toFixed(1)], ['Min frame time', res.min.toFixed(2) + ' ms'],
    ['Max frame time', res.max.toFixed(2) + ' ms'], ['Quality', res.q.toUpperCase()], ['Resolution', res.res], ['GPU', res.gpu]];
  const fill = (tbl, data) => { tbl.textContent = ''; for (const r of data) { const tr = document.createElement('tr'); for (const c of r) { const td = document.createElement('td'); td.textContent = c; tr.append(td); } tbl.append(tr); } };
  fill($('rTable'), rows);
  fill($('rBoard'), board.map((b, i) => [String(i + 1), b.score.toLocaleString(), b.avg.toFixed(0) + ' fps', b.q, b.res, b.date]));
  show('results', true);
}

/* ---------- Input ---------- */
S.dragging = false;
function rotateInput(dx, dy) {
  if (S.mode === 'collision') { COLL.yaw += dx * 0.005; COLL.pitch += dy * 0.005; return; }
  if (S.mode === 'intro' || S.mode === 'benchmark' || S.mode === 'fly') return;
  if (S.mode === 'cinematic') stopCinematic();
  const k = 0.02 * (galCam.fov / 60);
  if (S.mode === 'orbit') { CAM.ang.y += dx * k * 2; CAM.ang.x += dy * k * 2; }
  else { CAM.ang.y -= dx * k; CAM.ang.x -= dy * k; }
}
canvas.addEventListener('pointerdown', (e) => { AUDIO.init(); S.dragging = true; S.dragMoved = 0; S.lastX = e.clientX; S.lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  HOVER.x = e.clientX; HOVER.y = e.clientY; HOVER.dirty = true;
  if (document.pointerLockElement === canvas) { rotateInput(e.movementX, e.movementY); return; }
  if (!S.dragging) return;
  const dx = e.clientX - S.lastX, dy = e.clientY - S.lastY; S.lastX = e.clientX; S.lastY = e.clientY; S.dragMoved += Math.abs(dx) + Math.abs(dy);
  rotateInput(dx, dy);
});
canvas.addEventListener('pointerup', () => {
  S.dragging = false;
  if (S.dragMoved < 5 && document.pointerLockElement !== canvas) {
    if (S.mode === 'intro') endIntro();
    else { HOVER.dirty = true; updateHover(); if (HOVER.t && HOVER.t.kind !== 'galaxy') flyTo(HOVER.t); }
  }
});
canvas.addEventListener('pointerleave', () => { HOVER.x = -1; HOVER.dirty = true; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); const s = Math.sign(e.deltaY);
  if (S.mode === 'collision') COLL.dist = clamp(COLL.dist * Math.pow(1.1, s), 4, 300);
  else if (S.mode === 'orbit') CAM.orbit.dist *= Math.pow(1.15, s);
  else if (S.mode === 'explore' || S.mode === 'photo') { CAM.speedMul = clamp(CAM.speedMul * (s < 0 ? 1.25 : 0.8), 0.02, 30); toast('Speed ×' + CAM.speedMul.toFixed(2)); }
}, { passive: false });

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'Space', 'KeyQ', 'KeyE']);
function setTimeIdx(i) { S.timeIdx = clamp(i, 0, TIME_STEPS.length - 1); S.paused = false; updateTimeLabel(); }
function updateTimeLabel() { const t = S.paused ? 'paused' : TIME_STEPS[S.timeIdx].toLocaleString() + '×'; $('bTime').textContent = 'Time ' + t; $('tscale').textContent = t; }
function toggleHUD() { S.hud = !S.hud; document.body.classList.toggle('hudoff', !S.hud); }
function toggleMap() { const open = $('map').classList.contains('hide'); show('map', open); if (open) drawMap(); }
function escape() {
  if (!$('help').classList.contains('hide')) return show('help', false);
  if (!$('map').classList.contains('hide')) return show('map', false);
  if (!$('results').classList.contains('hide')) return show('results', false);
  if (!$('custom').classList.contains('hide')) return show('custom', false);
  if (S.mode === 'photo') return exitPhoto();
  if (S.mode === 'benchmark') return finishBenchmark(true);
  if (S.mode === 'collision') return exitCollision();
  if (S.mode === 'cinematic') return stopCinematic();
  if (S.mode === 'orbit' || S.mode === 'fly') { S.mode = 'explore'; CAM.vel.set(0, 0, 0); }
  if (document.pointerLockElement) document.exitPointerLock();
}
addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  if ((tag === 'INPUT' || tag === 'SELECT') && e.code !== 'Escape') return;
  AUDIO.init();
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'Home') e.preventDefault();
  if (e.repeat) return;
  if (S.mode === 'intro' && e.code !== 'KeyH') { endIntro(); if (MOVE_KEYS.has(e.code)) return; }
  if (MOVE_KEYS.has(e.code)) { if (S.mode === 'orbit' || S.mode === 'fly') { S.mode = 'explore'; S.warp = 0; } if (S.mode === 'cinematic') stopCinematic(); }
  const dn = /^Digit([1-5])$/.exec(e.code);
  if (dn) return setQuality(QUALITY_ORDER[+dn[1] - 1]);
  switch (e.code) {
    case 'KeyH': toggleHUD(); break;
    case 'KeyM': toggleMap(); break;
    case 'KeyC': S.mode === 'cinematic' ? stopCinematic() : startCinematic(); break;
    case 'KeyP': S.mode === 'photo' ? exitPhoto() : enterPhoto(); break;
    case 'KeyB': S.mode === 'benchmark' ? finishBenchmark(true) : startBenchmark(); break;
    case 'KeyG': S.mode === 'collision' ? exitCollision() : enterCollision(); break;
    case 'KeyT': S.paused = !S.paused; updateTimeLabel(); break;
    case 'BracketLeft': setTimeIdx(S.timeIdx - 1); break;
    case 'BracketRight': setTimeIdx(S.timeIdx + 1); break;
    case 'KeyU': newUniverse(); break;
    case 'KeyN': AUDIO.setMuted(!S.muted); break;
    case 'KeyO': if (CAM.sel) startOrbit(CAM.sel); break;
    case 'KeyL': document.pointerLockElement ? document.exitPointerLock() : canvas.requestPointerLock(); break;
    case 'Home': flyTo({ kind: 'point', pos: new THREE.Vector3(0, 0, 0), radius: 1, name: 'Galactic core' }, 2300); break;
    case 'Escape': escape(); break;
    case 'Slash': case 'F1': e.preventDefault(); show('help', $('help').classList.contains('hide')); break;
  }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

/* ---------- Toolbar & panels ---------- */
$('bNew').onclick = newUniverse;
$('qSel').onchange = (e) => { setQuality(e.target.value); if (e.target.value === 'custom') show('custom', true); e.target.blur(); };
$('bCustom').onclick = () => { show('custom', $('custom').classList.contains('hide')); show('photo', false); };
$('bCine').onclick = () => (S.mode === 'cinematic' ? stopCinematic() : startCinematic());
$('bColl').onclick = () => (S.mode === 'collision' ? exitCollision() : enterCollision());
$('bBench').onclick = startBenchmark;
$('bPhoto').onclick = () => (S.mode === 'photo' ? exitPhoto() : enterPhoto());
$('bMap').onclick = toggleMap;
$('bTime').onclick = () => setTimeIdx(S.timeIdx >= TIME_STEPS.length - 1 ? 0 : S.timeIdx + 1);
$('bMute').onclick = () => { AUDIO.init(); AUDIO.setMuted(!S.muted); };
$('bHelp').onclick = () => show('help', true);
$('helpClose').onclick = () => show('help', false);
$('copySeed').onclick = () => {
  const url = location.href.split('?')[0] + '?seed=' + S.seed;
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Share link copied'), () => toast('Seed ' + S.seed));
};
$('rAgain').onclick = () => { show('results', false); startBenchmark(); };
$('rClose').onclick = () => show('results', false);
$('colReset').onclick = () => collInit();
$('colExit').onclick = exitCollision;
$('pExp').oninput = (e) => (finalPass.mat.uniforms.uExposure.value = parseFloat(e.target.value));
$('pFov').oninput = (e) => (S.baseFov = parseFloat(e.target.value));
$('pBloom').oninput = (e) => { bloomPass.strength = parseFloat(e.target.value); bloomPass.enabled = bloomPass.strength > 0; };
$('pFocus').oninput = photoFocus; $('pAper').oninput = photoFocus;
$('pHud').onchange = (e) => document.body.classList.toggle('hudoff', e.target.checked || !S.hud);
$('pSave').onclick = savePhoto;
$('pExit').onclick = exitPhoto;

/* ---------- Per-frame helpers ---------- */
let nearestSys = null, nearestSysD = Infinity;
function computeNear() {
  nearestSys = null; let best = Infinity;
  for (let i = 0; i < SYSTEMS.length; i++) { const d = camPos.distanceToSquared(SYSTEMS[i].pos); if (d < best) { best = d; nearestSys = SYSTEMS[i]; } }
  nearestSysD = Math.sqrt(best);
  let nd = nearestSysD;
  nd = Math.min(nd, Math.max(camPos.distanceTo(BH.pos) - BH.rs * 2, BH.rs) * 0.7);
  if (CFG.fx.wormhole) nd = Math.min(nd, Math.max(camPos.distanceTo(WH.pos) - WH.radius, WH.radius * 0.2));
  if (ACTIVE) {
    _v2.copy(camPos).sub(ACTIVE.sys.pos).multiplyScalar(SYS_SCALE);
    for (const b of BODIES) { const dd = (_v2.distanceTo(bodyWorldSu(b, _v4)) - b.radius) / SYS_SCALE; if (dd < nd) nd = Math.max(dd, 1e-5); }
  }
  S.nearDist = Math.max(nd, 1e-5);
}
function syncCameras() {
  const fov = S.baseFov + S.warp * 16;
  if (Math.abs(fov - galCam.fov) > 0.01) setFov(fov);
  galCam.position.copy(camPos); galCam.quaternion.copy(camQuat); galCam.updateMatrixWorld();
  sky.position.copy(camPos);
  if (ACTIVE) sysCam.position.copy(camPos).sub(ACTIVE.sys.pos).multiplyScalar(SYS_SCALE);
  sysCam.quaternion.copy(camQuat); sysCam.updateMatrixWorld();
  fxCam.quaternion.copy(camQuat); fxCam.updateMatrixWorld();
}
function checkWormhole() {
  if (!CFG.fx.wormhole || S.mode === 'benchmark' || S.mode === 'cinematic' || S.mode === 'intro') return;
  if (camPos.distanceTo(WH.pos) < WH.radius * 0.6) {
    camPos.copy(WH.dest); lookQuat(camPos, _v1.set(0, 0, 0), camQuat); CAM.vel.set(0, 0, 0); S.mode = 'explore'; S.warp = 1;
    const f = $('flash'); f.style.transition = 'none'; f.style.opacity = 1; requestAnimationFrame(() => { f.style.transition = 'opacity 1.6s'; f.style.opacity = 0; });
    AUDIO.whoosh(1.2); discover('wh-trav', 'Traversed ' + WH.name, 'emerged high above the galactic disk');
  }
}
const STATS = { frames: 0, acc: 0, hudT: 0, radarT: 0, last: performance.now() };
const _prevCam = new THREE.Vector3(), _prevPlanet = new THREE.Vector3();
function hudTick(dt) {
  STATS.hudT += dt; STATS.radarT += dt;
  if (STATS.radarT > 0.1) {
    STATS.radarT = 0;
    if (S.hud && S.mode !== 'collision') drawRadar();
    if (!$('map').classList.contains('hide')) drawMap();
  }
  if (STATS.hudT < 0.25) return;
  const fps = STATS.frames / Math.max(STATS.acc, 1e-6); STATS.frames = 0; STATS.acc = 0; STATS.hudT = 0;
  $('fps').textContent = Math.round(fps); $('ms').textContent = (1000 / fps).toFixed(1) + ' ms';
  $('rscale').textContent = S.renderScale.toFixed(2) + '×';
  $('cStars').textContent = fmtNum(Math.min(CFG.stars, MAX_STARS));
  $('cGal').textContent = CFG.galaxies + ' · ' + (CFG.fx.nebulae && CFG.steps > 0 ? CFG.nebulae : 0);
  const parts = S.mode === 'collision' ? COLL.S * COLL.S : (ACTIVE ? rocks.geometry.instanceCount : 0);
  $('cSys').textContent = SYSTEMS.length + ' · ' + fmtNum(parts);
  const inSys = ACTIVE && camPos.distanceTo(ACTIVE.sys.pos) < 3;
  const sp = S.speed;
  $('speed').textContent = S.mode === 'collision' ? '—' : inSys ? ((sp * SYS_SCALE * 6371) > 3e5 ? ((sp * SYS_SCALE * 6371) / 299792).toFixed(1) + ' c' : Math.round(sp * SYS_SCALE * 6371).toLocaleString() + ' km/s') : fmtLy(sp) + '/s';
  $('loc').textContent = S.mode === 'collision' ? 'Collision sandbox' : inSys ? ACTIVE.sys.name + ' system' : fmtLy(camPos.length()) + ' from core';
  $('modev').textContent = S.mode.toUpperCase() + (S.mode === 'cinematic' ? ' · ' + SHOTS[CINE.idx].name : '');
  updateTimeLabel();
  checkDiscoveries();
}

/* ---------- Main loop ---------- */
function frame(now) {
  requestAnimationFrame(frame);
  const rawMs = now - STATS.last;                 // unclamped, for honest benchmark numbers
  const dtR = clamp(rawMs / 1000, 0, 0.1); STATS.last = Math.max(now, STATS.last);
  STATS.frames++; STATS.acc += dtR;
  if (rawMs > 0) recordBenchFrame(rawMs);
  U.uTime.value += dtR;

  if (S.mode === 'collision') {
    updateCollision(dtR); lensPass.enabled = false; dofPass.enabled = false;
    composer.render(dtR); hudTick(dtR); AUDIO.update(0.1, 0, 0.4, 0.2);
    return;
  }
  // --- clocks ---
  let simDt;
  if (S.mode === 'benchmark') { const s0 = S.sysTime; updateBenchmark(dtR); simDt = S.sysTime - s0; if (S.mode !== 'benchmark') return; }
  else { const ts = timeScale(); simDt = dtR * ts; S.sysTime += simDt; U.uGalTime.value += dtR * Math.min(ts, 300); }
  U.uSysTime.value = S.sysTime;
  // --- galaxy rotation, co-moving frame inside a system ---
  updateSystemPositions();
  if (ACTIVE) {
    _v1.copy(ACTIVE.sys.pos).sub(ACTIVE.lastPos);
    if (camPos.distanceTo(ACTIVE.sys.pos) < 12) camPos.add(_v1);
    ACTIVE.lastPos.copy(ACTIVE.sys.pos);
  }
  computeNear();
  // --- load / unload star systems by proximity ---
  if (nearestSys && nearestSysD < 6 && (!ACTIVE || (ACTIVE.sys !== nearestSys && nearestSysD < camPos.distanceTo(ACTIVE.sys.pos) - 1))) activateSystem(nearestSys);
  if (ACTIVE && camPos.distanceTo(ACTIVE.sys.pos) > 9) deactivateSystem();
  // --- system animation (camera follows a nearby planet so it doesn't fly away) ---
  let lockP = null;
  if (ACTIVE && (S.mode === 'explore' || S.mode === 'photo')) {
    _v2.copy(camPos).sub(ACTIVE.sys.pos).multiplyScalar(SYS_SCALE);
    for (const P of ACTIVE.planets) if (_v2.distanceTo(P.orbit.position) < P.p.radius * 12) { lockP = P; _prevPlanet.copy(P.orbit.position); break; }
  }
  updateSystem(simDt);
  if (lockP) camPos.addScaledVector(_v1.copy(lockP.orbit.position).sub(_prevPlanet), 1 / SYS_SCALE);
  // --- camera ---
  switch (S.mode) {
    case 'intro': updateIntro(dtR); break;
    case 'fly': updateFly(dtR); break;
    case 'orbit': updateOrbit(dtR); break;
    case 'cinematic': updateCinematic(dtR); break;
    case 'benchmark': break;
    default: updateFreeFly(dtR);
  }
  checkWormhole();
  // --- world updates ---
  updateNebulae(); updateWormhole(); updateSupernova(dtR); updateMeteors(dtR); updateStreaks(dtR);
  syncCameras();
  updateLens();
  const fu = finalPass.mat.uniforms; fu.uWarp.value = S.warp; fu.uCA.value = 1 + S.warp * 2;
  // --- render ---
  composer.render(dtR);
  S.speed = camPos.distanceTo(_prevCam) / Math.max(dtR, 1e-4); _prevCam.copy(camPos);
  adaptResolution(dtR);
  updateHover();
  hudTick(dtR);
  // --- audio ---
  let neb = 0; for (let i = 0; i < NEBULAE.length && i < CFG.nebulae; i++) { const n = NEBULAE[i]; neb = Math.max(neb, smooth(clamp(1 - (camPos.distanceTo(n.pos) - n.size * 0.3) / n.size, 0, 1))); }
  const bh = smooth(clamp(1 - (camPos.distanceTo(BH.pos) - 20) / 260, 0, 1));
  const speedN = clamp(Math.log10(1 + S.speed / Math.max(S.nearDist, 1e-6)) / 1.5, 0, 1);
  AUDIO.update(speedN, S.warp, CFG.fx.nebulae ? neb : 0, CFG.fx.blackhole ? bh : 0);
}

/* ---------- Start ---------- */
function init() {
  $('gpu').textContent = GPU_NAME; $('gpu').title = GPU_NAME;
  buildToggles();
  buildUniverse(S.seed, false);
  applyQuality();
  updateTimeLabel();
  // warm up shader programs to avoid hitches the first time things appear
  startIntro(); syncCameras();
  try { renderer.compile(galScene, galCam); } catch (e) { console.warn('Shader warm-up skipped:', e); }
  $('loading').classList.add('hide');
  $('fade').style.opacity = 0;
  STATS.last = performance.now();
  requestAnimationFrame(frame);
}
try { init(); } catch (e) {
  console.error(e);
  $('loading').textContent = 'Could not start: ' + (e && e.message ? e.message : e) + ' — a WebGL2 browser with float render targets is required.';
}
</script>
</body>
</html>
