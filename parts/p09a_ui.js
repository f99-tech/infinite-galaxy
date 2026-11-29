
/* =====================================================================
   PART 9 — AUDIO, DISCOVERY LOG, PICKING, HUD, MAP, RADAR
   ===================================================================== */

/* ---------- Procedural WebAudio: drone, wind, shimmer, sub-bass, engine, warp ---------- */
const AUDIO = {
  ctx: null, on: false, nextUpdate: 0,
  init() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = (this.ctx = new C());
    const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = S.muted ? 0 : 0.8; this.master.connect(comp);
    // cheap space "reverb": feedback delay
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.37; const fb = ctx.createGain(); fb.gain.value = 0.4;
    const wet = ctx.createGain(); wet.gain.value = 0.35; delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(this.master); this.fx = delay;
    // pink noise buffer (Paul Kellet filter)
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12; }
    this.noiseBuf = buf;
    const noise = (loop = true) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = loop; return s; };
    const gain = (v, ...outs) => { const g = ctx.createGain(); g.gain.value = v; outs.forEach((o) => g.connect(o)); return g; };
    const filt = (type, f, q, out) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); return b; };
    const osc = (type, f, out, g = 1) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const gg = gain(g, out); o.connect(gg); o.start(); return o; };
    // deep drone
    this.droneG = gain(0.0, this.master, this.fx); this.droneF = filt('lowpass', 280, 3, this.droneG);
    [[55, 'sawtooth', 0.07], [55.35, 'sawtooth', 0.07], [82.4, 'sine', 0.12], [110.2, 'sine', 0.1], [41.2, 'sine', 0.16]].forEach(([f, t, g]) => osc(t, f, this.droneF, g));
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.045; const lg = gain(110, this.droneF.frequency); lfo.connect(lg); lfo.start();
    this.droneG.gain.setTargetAtTime(0.32, ctx.currentTime, 3);
    // space wind
    const wn = noise(); this.windG = gain(0.05, this.master); this.windF = filt('bandpass', 380, 0.8, this.windG); wn.connect(this.windF); wn.start();
    const wl = ctx.createOscillator(); wl.frequency.value = 0.07; const wlg = gain(220, this.windF.frequency); wl.connect(wlg); wl.start();
    // nebula shimmer (bright partials with slow tremolo)
    this.nebG = gain(0, this.master, this.fx);
    [659.3, 987.8, 1318.5, 1975.5].forEach((f, i) => { const g = gain(0.02, this.nebG); const o = ctx.createOscillator(); o.frequency.value = f; o.connect(g); o.start();
      const t = ctx.createOscillator(); t.frequency.value = 0.2 + i * 0.13; const tg = gain(0.018, g.gain); t.connect(tg); t.start(); });
    // black hole sub-bass + rumble
    this.bhG = gain(0, this.master); const bo = osc('sine', 31, this.bhG, 0.9);
    const bw = ctx.createOscillator(); bw.frequency.value = 0.25; const bwg = gain(5, bo.frequency); bw.connect(bwg); bw.start();
    const rn = noise(); const rf = filt('lowpass', 90, 1, this.bhG); rn.connect(rf); rn.start();
    // engine hum
    this.engG = gain(0, this.master); this.engF = filt('lowpass', 200, 4, this.engG);
    this.eng1 = osc('sawtooth', 45, this.engF, 0.25); this.eng2 = osc('square', 67.5, this.engF, 0.12);
    // warp roar
    const wn2 = noise(); this.warpG = gain(0, this.master, this.fx); this.warpF = filt('bandpass', 600, 3, this.warpG); wn2.connect(this.warpF); wn2.start();
    this.on = true; show('audioHint', false);
  },
  update(speedN, warp, neb, bh) {
    if (!this.on || this.ctx.currentTime < this.nextUpdate) return;
    const t = this.ctx.currentTime; this.nextUpdate = t + 0.1;
    this.engG.gain.setTargetAtTime(0.015 + speedN * 0.14, t, 0.25);
    this.eng1.frequency.setTargetAtTime(45 + speedN * 110, t, 0.3); this.eng2.frequency.setTargetAtTime(67.5 + speedN * 165, t, 0.3);
    this.engF.frequency.setTargetAtTime(180 + speedN * 1500, t, 0.3);
    this.warpG.gain.setTargetAtTime(warp * 0.3, t, 0.2); this.warpF.frequency.setTargetAtTime(400 + warp * 2600, t, 0.4);
    this.nebG.gain.setTargetAtTime(neb * 0.5, t, 1.2); this.droneF.Q.setTargetAtTime(3 + neb * 8, t, 1);
    this.bhG.gain.setTargetAtTime(bh * 0.55, t, 1); this.droneG.gain.setTargetAtTime(0.32 * (1 - bh * 0.5), t, 1);
  },
  whoosh(amount) {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; const g = ctx.createGain();
    f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.7); f.frequency.exponentialRampToValueAtTime(250, t + 1.8);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6 * amount + 0.001, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    s.connect(f); f.connect(g); g.connect(this.master); g.connect(this.fx); s.start(t); s.stop(t + 2);
  },
  boom() {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(60, t + 4);
    const g = ctx.createGain(); g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
    s.connect(f); f.connect(g); g.connect(this.master); g.connect(this.fx); s.start(t); s.stop(t + 5);
  },
  setMuted(m) { S.muted = m; if (this.on) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.1); $('bMute').textContent = 'Sound: ' + (m ? 'off' : 'on'); },
};

/* ---------- Small UI helpers ---------- */
function show(id, on) { $(id).classList.toggle('hide', !on); }
let toastTimer = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.style.opacity = 1; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.style.opacity = 0), 3200); }
function fmtNum(n) { return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n)); }
function fmtLy(gu) { const ly = gu * GU_LY; return ly >= 1e6 ? (ly / 1e6).toFixed(2) + ' Mly' : ly >= 1e3 ? (ly / 1e3).toFixed(1) + ' kly' : ly >= 1 ? ly.toFixed(1) + ' ly' : (ly * 63241).toFixed(ly * 63241 > 10 ? 0 : 2) + ' AU'; }

/* ---------- Discovery log (persisted per seed) ---------- */
const DISC = { set: new Set(), list: [] };
function addDiscItem(d) {
  DISC.set.add(d.key); DISC.list.push(d);
  const li = document.createElement('li'); const b = document.createElement('span'); b.className = 'v'; b.textContent = d.title;
  const s = document.createElement('div'); s.className = 'k'; s.textContent = d.t + ' — ' + d.desc; li.append(b, s);
  $('logList').prepend(li); $('logCount').textContent = DISC.list.length; show('logEmpty', false);
}
function loadDiscoveries() {
  DISC.set.clear(); DISC.list.length = 0; $('logList').textContent = ''; $('logCount').textContent = '0'; show('logEmpty', true);
  try { JSON.parse(localStorage.getItem('ig_disc_' + S.seed) || '[]').forEach(addDiscItem); } catch (e) { /* no stored log */ }
}
function discover(key, title, desc) {
  if (DISC.set.has(key) || S.mode === 'benchmark') return;
  addDiscItem({ key, title, desc, t: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  try { localStorage.setItem('ig_disc_' + S.seed, JSON.stringify(DISC.list)); } catch (e) { /* storage unavailable */ }
  toast('DISCOVERED · ' + title);
}
function checkDiscoveries() {
  if (S.mode === 'benchmark' || S.mode === 'intro') return;
  const dBH = camPos.distanceTo(BH.pos);
  if (dBH < 160) discover('bh', 'Black hole ' + BH.name, 'supermassive, ' + BH.mass + ' million solar masses');
  if (CFG.fx.wormhole && camPos.distanceTo(WH.pos) < 70) discover('wh', WH.name, 'a wormhole to another region of space');
  for (let i = 0; i < NEBULAE.length && i < CFG.nebulae; i++) {
    const n = NEBULAE[i]; if (camPos.distanceTo(n.pos) < n.size * 0.6) discover('neb-' + i, n.name, n.typeName.toLowerCase());
  }
  if (ACTIVE && camPos.distanceTo(ACTIVE.sys.pos) < 2.5) {
    const s = ACTIVE.sys;
    if (RARE.has(s.type)) discover('sys-' + s.i, s.typeName + ' · ' + s.name, s.type === 'pulsar' ? 'spinning radiation beams' : s.type === 'binary' ? 'two stars orbiting each other' : 'rare stellar remnant or giant');
    if (ACTIVE.shell) discover('pn-' + s.i, 'Planetary nebula · ' + s.name, 'shell of a dying star');
    for (const P of ACTIVE.planets) if (P.p.city) discover('city-' + s.i, 'Inhabited world · ' + P.p.name.split(' "')[0], 'night-side city lights');
  }
}

/* ---------- Picking (screen-space, no allocations except the result) ---------- */
const HOVER = { x: -1, y: -1, dirty: false, t: null };
function pickAt(mx, my) {
  const W = innerWidth, H = innerHeight, ps = H / (2 * Math.tan(THREE.MathUtils.degToRad(galCam.fov) / 2));
  let best = null, bestScore = Infinity;
  const test = (pos, cam, camP, radius, minPx, bias, make) => {
    _v1.copy(pos).project(cam); if (_v1.z < -1 || _v1.z > 1) return;
    const sx = (_v1.x * 0.5 + 0.5) * W, sy = (-_v1.y * 0.5 + 0.5) * H;
    const dist = Math.max(camP.distanceTo(pos), 1e-9), tol = Math.max(minPx, (radius / dist) * ps);
    const dp = Math.hypot(sx - mx, sy - my); if (dp > tol) return;
    const sc = dp / tol + bias; if (sc < bestScore) { bestScore = sc; best = make; }
  };
  if (ACTIVE) for (const b of BODIES) { if (b.kind === 'comet' && !CFG.fx.comets) continue; if (b.kind === 'station' && !CFG.fx.station) continue;
    test(bodyWorldSu(b, _v4), sysCam, sysCam.position, b.radius, 8, -1, b); }
  if (best) return { kind: 'body', ref: best, sysPos: ACTIVE.sys.pos };
  let pick = null;
  const T = (pos, r, min, bias, obj) => { const before = best; test(pos, galCam, camPos, r, min, bias, obj); if (best !== before) pick = obj; };
  for (const s of SYSTEMS) { if (ACTIVE && ACTIVE.sys === s) continue; const d = camPos.distanceTo(s.pos); if (d > 900) continue; T(s.pos, s.starR / SYS_SCALE, 9, d / 2000, { kind: 'system', ref: s }); }
  if (CFG.fx.blackhole) T(BH.pos, BH.diskOut, 8, 0, { kind: 'bh' });
  if (CFG.fx.wormhole) T(WH.pos, WH.radius, 8, 0, { kind: 'wormhole' });
  for (let i = 0; i < NEBULAE.length && i < CFG.nebulae; i++) if (CFG.fx.nebulae) T(NEBULAE[i].pos, NEBULAE[i].size * 0.35, 6, 0.6, { kind: 'nebula', ref: NEBULAE[i] });
  for (let i = 0; i < CFG.galaxies; i++) T(GALAXIES[i].pos, GALAXIES[i].size, 6, 0.8, { kind: 'galaxy', ref: GALAXIES[i] });
  return pick;
}
function targetName(t) {
  switch (t.kind) {
    case 'system': return t.ref.name; case 'body': return t.ref.name; case 'bh': return BH.name; case 'wormhole': return WH.name;
    case 'nebula': case 'galaxy': return t.ref.name; default: return t.name || 'Galactic core';
  }
}
function targetType(t) {
  switch (t.kind) {
    case 'system': return t.ref.typeName; case 'body': return t.ref.typeName; case 'bh': return 'Supermassive black hole';
    case 'wormhole': return 'Wormhole'; case 'nebula': return t.ref.typeName; case 'galaxy': return t.ref.type; default: return '';
  }
}
function infoRows(t) {
  const rows = [];
  const dist = t.kind === 'galaxy' ? t.ref.pos.distanceTo(camPos) : camPos.distanceTo(targetPos(t, _v3));
  if (t.kind === 'system') {
    const s = t.ref, d = genSystemDetail(s);
    rows.push(['Temperature', Math.round(s.temp).toLocaleString() + ' K'], ['Radius', (s.starR / 3).toFixed(s.starR < 1 ? 3 : 2) + ' R☉'],
      ['Planets', d.planets.length], ['Moons', d.planets.reduce((a, p) => a + p.moons.length, 0)]);
    if (d.stars[1]) rows.push(['Companion', Math.round(d.stars[1].temp) + ' K']);
  } else if (t.kind === 'body') {
    const b = t.ref, p = b.info;
    if (b.kind === 'planet') {
      rows.push(['Temperature', p.temp + ' K'], ['Radius', p.radius.toFixed(2) + ' R⊕'], ['Moons', p.moons.length],
        ['Orbit', (TAU / orbitN(p.a)).toFixed(0) + ' days'], ['Rings', p.rings ? 'yes' : 'no']);
      if (p.city) rows.push(['Signals', 'night-side city lights']);
    } else if (b.kind === 'star') rows.push(['Temperature', Math.round(p.temp).toLocaleString() + ' K'], ['Radius', (p.radius / 3).toFixed(3) + ' R☉']);
    else if (b.kind === 'moon') rows.push(['Orbits', p.parent], ['Radius', p.radius.toFixed(2) + ' R⊕']);
    else if (b.kind === 'comet') rows.push(['Eccentricity', p.e.toFixed(2)], ['Tails', 'grow near the star']);
    else rows.push(['Crew', 'rotating habitat ring'], ['Lights', 'navigation beacons']);
  } else if (t.kind === 'bh') rows.push(['Mass', BH.mass + 'M M☉'], ['Disk', 'Doppler-beamed, ' + fmtLy(BH.diskOut) + ' across']);
  else if (t.kind === 'wormhole') rows.push(['Leads to', 'high above the galactic disk'], ['Tip', 'fly into it to traverse']);
  else if (t.kind === 'nebula') rows.push(['Size', fmtLy(t.ref.size)]);
  rows.push(['Distance', fmtLy(dist)]);
  return rows;
}
function showInfo(t) {
  if (!t) { show('info', false); return; }
  $('iName').textContent = targetName(t); $('iType').textContent = targetType(t);
  const body = $('iBody'); body.textContent = '';
  for (const [k, v] of infoRows(t)) { const r = document.createElement('div'); r.className = 'row'; r.style.cssText = 'display:flex;justify-content:space-between;gap:12px';
    const a = document.createElement('span'); a.className = 'k'; a.textContent = k; const b = document.createElement('span'); b.className = 'v'; b.textContent = v; r.append(a, b); body.append(r); }
  if (t.kind !== 'galaxy') { const h = document.createElement('div'); h.className = 'k'; h.style.marginTop = '4px'; h.textContent = 'Click to fly there'; body.append(h); }
  show('info', true);
}
function updateHover() {
  if (!HOVER.dirty) return; HOVER.dirty = false;
  if (S.mode === 'collision' || S.mode === 'benchmark' || S.mode === 'intro' || S.dragging || HOVER.x < 0) { HOVER.t = null; }
  else HOVER.t = pickAt(HOVER.x, HOVER.y);
  const t = HOVER.t, tag = $('tag');
  nsMat.uniforms.uHover.value = t && t.kind === 'system' ? t.ref.i : -1;
  if (t) {
    tag.textContent = targetName(t); tag.style.left = HOVER.x + 'px'; tag.style.top = HOVER.y + 'px'; tag.classList.remove('hide');
    if (t.kind === 'galaxy' && t.ref.quasar) discover('qso-' + t.ref.name, 'Quasar ' + t.ref.name, 'radio jets from an active galactic nucleus');
  } else tag.classList.add('hide');
  showInfo(t || (CAM.sel && S.mode === 'orbit' ? CAM.sel : null));
}

/* ---------- Galaxy map (M) ---------- */
const MAP = { base: document.createElement('canvas'), dirtyAt: -1e9, ext: 1200 };
MAP.base.width = MAP.base.height = 1400;
function mapXY(x, z, out) { const s = 1400 / (2 * MAP.ext); out.x = 700 + x * s; out.y = 700 + z * s; return out; }
function drawMapBase() {
  const c = MAP.base.getContext('2d'); c.fillStyle = '#02040a'; c.fillRect(0, 0, 1400, 1400);
  const rng = new RNG(hashInts(S.seed, 77)), pol = { r: 0, th: 0, y: 0 }, p = new THREE.Vector3(), xy = { x: 0, y: 0 };
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26000; i++) {
    const bulge = i < 4000;
    if (bulge) { const r = GAL.bulgeR * Math.pow(rng.next(), 2) * 1.3, th = rng.range(0, TAU); pol.r = r; pol.th = th; }
    else sampleArm(rng, pol, 0.2, 40, 1000);
    galPos(pol.r, pol.th, 0, p); mapXY(p.x, p.z, xy);
    c.fillStyle = bulge ? 'rgba(255,210,150,0.35)' : rng.chance(0.15) ? 'rgba(255,120,190,0.35)' : 'rgba(140,180,255,0.28)';
    c.fillRect(xy.x, xy.y, 2, 2);
  }
  c.globalCompositeOperation = 'source-over';
  MAP.dirtyAt = U.uGalTime.value;
}
function drawMap() {
  const cv = $('mapCanvas'), c = cv.getContext('2d');
  if (Math.abs(U.uGalTime.value - MAP.dirtyAt) > 40) drawMapBase();
  c.drawImage(MAP.base, 0, 0);
  const xy = { x: 0, y: 0 };
  for (const s of SYSTEMS) { mapXY(s.pos.x, s.pos.z, xy); const rare = RARE.has(s.type); c.fillStyle = rare ? '#ff9fd8' : 'rgba(220,240,255,0.75)'; c.fillRect(xy.x - (rare ? 2 : 1), xy.y - (rare ? 2 : 1), rare ? 4 : 2, rare ? 4 : 2); }
  c.lineWidth = 2;
  for (let i = 0; i < NEBULAE.length && i < CFG.nebulae; i++) { const n = NEBULAE[i]; mapXY(n.pos.x, n.pos.z, xy); c.strokeStyle = 'rgba(255,110,150,0.8)'; c.beginPath(); c.arc(xy.x, xy.y, (n.size / MAP.ext) * 350, 0, TAU); c.stroke(); }
  mapXY(0, 0, xy); c.strokeStyle = '#ffcf6b'; c.beginPath(); c.arc(xy.x, xy.y, 9, 0, TAU); c.stroke();
  if (CFG.fx.wormhole) { mapXY(WH.pos.x, WH.pos.z, xy); c.strokeStyle = '#7fd8ff'; c.beginPath(); c.arc(xy.x, xy.y, 8, 0, TAU); c.stroke(); }
  // you are here
  mapXY(camPos.x, camPos.z, xy); _v1.set(0, 0, -1).applyQuaternion(camQuat); const a = Math.atan2(_v1.z, _v1.x);
  c.save(); c.translate(xy.x, xy.y); c.rotate(a); c.fillStyle = '#9fe8ff'; c.beginPath(); c.moveTo(16, 0); c.lineTo(-9, 8); c.lineTo(-9, -8); c.closePath(); c.fill(); c.restore();
  c.fillStyle = '#9fe8ff'; c.font = '22px Consolas, monospace'; c.fillText('YOU ARE HERE', xy.x + 16, xy.y - 14);
  c.fillStyle = '#7b9db0'; c.fillText(GAL.name + ' · ' + fmtLy(2 * GAL_R) + ' across', 20, 1380);
}
$('mapCanvas').addEventListener('click', (e) => {
  const r = e.target.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 1400, y = ((e.clientY - r.top) / r.height) * 1400;
  const s = (2 * MAP.ext) / 1400, gx = (x - 700) * s, gz = (y - 700) * s;
  let best = null, bd = Infinity; for (const sy of SYSTEMS) { const d = Math.hypot(sy.pos.x - gx, sy.pos.z - gz); if (d < bd) { bd = d; best = sy; } }
  if (Math.hypot(gx, gz) < 40) flyTo({ kind: 'bh' }); else if (best) flyTo({ kind: 'system', ref: best });
  show('map', false);
});

/* ---------- Radar & compass ---------- */
const radarCtx = $('radar').getContext('2d');
function drawRadar() {
  const c = radarCtx, W = 340, R = 160; c.clearRect(0, 0, W, W);
  c.strokeStyle = 'rgba(159,232,255,0.25)'; c.lineWidth = 1.5;
  for (const r of [R, R * 0.66, R * 0.33]) { c.beginPath(); c.arc(170, 170, r, 0, TAU); c.stroke(); }
  c.beginPath(); c.moveTo(170, 10); c.lineTo(170, 330); c.moveTo(10, 170); c.lineTo(330, 170); c.stroke();
  _q2.copy(camQuat).invert();
  const inSys = ACTIVE && camPos.distanceTo(ACTIVE.sys.pos) < 3;
  const range = inSys ? 260 : 120; // su in a system, gu outside
  const plot = (wx, wy, wz, col, size) => {
    _v1.set(wx, wy, wz).applyQuaternion(_q2);
    const d = Math.hypot(_v1.x, _v1.z); if (d > range) return;
    const x = 170 + (_v1.x / range) * R, y = 170 + (_v1.z / range) * R, h = clamp((_v1.y / range) * R, -30, 30);
    c.strokeStyle = col; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - h); c.stroke();
    c.fillStyle = col; c.fillRect(x - size / 2, y - h - size / 2, size, size);
  };
  if (inSys) {
    for (const b of BODIES) { bodyWorldSu(b, _v4).sub(sysCam.position); plot(_v4.x, _v4.y, _v4.z, b.kind === 'star' ? '#ffd27f' : b.kind === 'planet' ? '#9fe8ff' : '#7b9db0', b.kind === 'planet' ? 6 : 4); }
  } else {
    for (const s of SYSTEMS) plot(s.pos.x - camPos.x, s.pos.y - camPos.y, s.pos.z - camPos.z, RARE.has(s.type) ? '#ff9fd8' : '#d6f2ff', 4);
    for (let i = 0; i < NEBULAE.length && i < CFG.nebulae; i++) { const n = NEBULAE[i]; plot(n.pos.x - camPos.x, n.pos.y - camPos.y, n.pos.z - camPos.z, '#ff6e96', 7); }
    plot(BH.pos.x - camPos.x, BH.pos.y - camPos.y, BH.pos.z - camPos.z, '#ffcf6b', 8);
    if (CFG.fx.wormhole) plot(WH.pos.x - camPos.x, WH.pos.y - camPos.y, WH.pos.z - camPos.z, '#7fd8ff', 8);
  }
  c.fillStyle = '#9fe8ff'; c.beginPath(); c.moveTo(170, 158); c.lineTo(178, 176); c.lineTo(162, 176); c.closePath(); c.fill();
  _v1.set(0, 0, -1).applyQuaternion(camQuat);
  const hdg = (THREE.MathUtils.radToDeg(Math.atan2(_v1.x, -_v1.z)) + 360) % 360;
  $('compass').textContent = 'HDG ' + String(Math.round(hdg)).padStart(3, '0') + '° · ' + (inSys ? 'range 260 su' : 'range ' + fmtLy(range));
}
