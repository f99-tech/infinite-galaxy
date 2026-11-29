
/* =====================================================================
   PART 5 — STAR SYSTEMS: building, animation, belts, comets, fleets
   ===================================================================== */
sysScene.add(new THREE.AmbientLight(0x30405a, 0.35));
const sysLight = new THREE.PointLight(0xffffff, 3.5, 0, 0);
sysScene.add(sysLight);

let ACTIVE = null;      // the currently loaded star system
const BODIES = [];      // pickable bodies in the active system {name, typeName, kind, radius, pos(su), info}

/* ---------- Asteroid belt: instanced rocks, orbits computed on the GPU ---------- */
const MAX_ROCKS = 60000;
const rockGeo = new THREE.InstancedBufferGeometry().copy(new THREE.IcosahedronGeometry(1, 1));
const rockOrb = new Float32Array(MAX_ROCKS * 4), rockShp = new Float32Array(MAX_ROCKS * 4);
rockGeo.setAttribute('aOrb', new THREE.InstancedBufferAttribute(rockOrb, 4));
rockGeo.setAttribute('aShp', new THREE.InstancedBufferAttribute(rockShp, 4));
const rockMat = new THREE.ShaderMaterial({
  uniforms: { uSysTime: U.uSysTime, uStarPos: { value: new THREE.Vector3() }, uStarCol: { value: new THREE.Color(1, 1, 1) } },
  vertexShader: `attribute vec4 aOrb, aShp; uniform float uSysTime; varying vec3 vWPos; varying float vSeed;
    void main(){
      vec3 d = normalize(position); float s = aShp.x;
      float disp = 0.7 + 0.5 * fract(sin(dot(d * 3.1 + s * 17.0, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      vec3 p = d * disp * aShp.y * vec3(1.0, 0.6 + 0.4 * fract(s * 7.0), 0.8);
      float sa = uSysTime * aShp.z + s * 10.0; p.xy = mat2(cos(sa), -sin(sa), sin(sa), cos(sa)) * p.xy;
      float M = aOrb.y + 6.2831853 / (40.0 * pow(aOrb.x / 12.0, 1.5)) * uSysTime;
      vec3 o = vec3(cos(M) * aOrb.x, 0.0, sin(M) * aOrb.x);
      o = vec3(o.x, o.z * sin(aOrb.z), o.z * cos(aOrb.z));
      float nd = aOrb.w; o.xz = mat2(cos(nd), -sin(nd), sin(nd), cos(nd)) * o.xz;
      vec3 w = o + p; vWPos = w; vSeed = s;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
    }`,
  fragmentShader: `uniform vec3 uStarPos, uStarCol; varying vec3 vWPos; varying float vSeed;
    void main(){ vec3 N = normalize(cross(dFdx(vWPos), dFdy(vWPos))); vec3 L = normalize(uStarPos - vWPos);
      vec3 alb = mix(vec3(0.32, 0.28, 0.25), vec3(0.55, 0.48, 0.4), fract(vSeed * 13.0));
      gl_FragColor = vec4(alb * uStarCol * max(dot(N, L), 0.0) + alb * 0.01, 1.0); }`,
});
const rocks = new THREE.Mesh(rockGeo, rockMat);
rocks.frustumCulled = false;
function fillBelt(belt, seed) {
  const rng = new RNG(seed);
  for (let i = 0; i < MAX_ROCKS; i++) {
    const a = lerp(belt.inner, belt.outer, Math.pow(rng.next(), 0.8));
    rockOrb.set([a, rng.range(0, TAU), rng.gauss() * 0.025, rng.range(0, TAU)], i * 4);
    rockShp.set([rng.next(), 0.03 + Math.pow(rng.next(), 6) * 0.35, rng.range(-1, 1), 0], i * 4);
  }
  rockGeo.attributes.aOrb.needsUpdate = rockGeo.attributes.aShp.needsUpdate = true;
}

/* ---------- Comet tails: ion (straight, blue) and dust (curved, warm) ---------- */
const TAIL_N = 3000;
function makeTail(kind) {
  const g = new THREE.BufferGeometry(); const a = new Float32Array(TAIL_N * 4); const r = new RNG(77 + kind);
  for (let i = 0; i < TAIL_N; i++) a.set([r.next(), r.gauss(), r.gauss(), r.next()], i * 4);
  g.setAttribute('position', new THREE.BufferAttribute(a, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uNuc: { value: new THREE.Vector3() }, uAnti: { value: new THREE.Vector3(1, 0, 0) }, uVel: { value: new THREE.Vector3(0, 0, 1) },
      uLen: { value: 10 }, uKind: { value: kind }, uPixelScale: U.uPixelScale },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 position; uniform float uTime, uLen, uKind, uPixelScale; uniform vec3 uNuc, uAnti, uVel; varying float vA;
      void main(){
        float u = fract(position.x + uTime * (uKind < 0.5 ? 0.12 : 0.05));
        vec3 side = normalize(cross(uAnti, uVel + vec3(1e-4))); vec3 up = cross(side, uAnti);
        vec3 dir = uKind < 0.5 ? uAnti : normalize(uAnti - uVel * u * 0.8);
        float spread = uKind < 0.5 ? 0.025 + u * 0.05 : 0.05 + u * 0.22;
        vec3 p = uNuc + dir * u * uLen + (side * position.y + up * position.z) * spread * uLen;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        vA = (1.0 - u) * (0.6 + 0.4 * position.w) * smoothstep(0.0, 0.03, u);
        gl_PointSize = clamp(uPixelScale * uLen * 0.004 / max(-mv.z, 1e-3), 1.0, 6.0);
      }`,
    fragmentShader: `uniform float uKind; varying float vA; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if(d > 1.0) discard;
      vec3 col = uKind < 0.5 ? vec3(0.35, 0.65, 1.6) : vec3(1.3, 1.05, 0.7);
      gl_FragColor = vec4(col * vA * (1.0 - d) * 0.35, 1.0); }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; return p;
}

/* ---------- Spacecraft geometry (merged primitives) ---------- */
function shipGeometry(kind) {
  const P = [];
  if (kind === 0) {
    P.push(new THREE.BoxGeometry(0.3, 0.18, 1.2));
    P.push(new THREE.ConeGeometry(0.15, 0.5, 6).rotateX(Math.PI / 2).translate(0, 0, 0.85));
    P.push(new THREE.BoxGeometry(1.5, 0.04, 0.45).translate(0, 0, -0.2));
    P.push(new THREE.CylinderGeometry(0.08, 0.11, 0.35, 8).rotateX(Math.PI / 2).translate(0.28, 0, -0.65));
    P.push(new THREE.CylinderGeometry(0.08, 0.11, 0.35, 8).rotateX(Math.PI / 2).translate(-0.28, 0, -0.65));
  } else {
    P.push(new THREE.BoxGeometry(0.8, 0.5, 4));
    P.push(new THREE.BoxGeometry(1.8, 0.25, 1.3).translate(0, 0, -1));
    P.push(new THREE.BoxGeometry(0.45, 0.6, 0.8).translate(0, 0.5, -0.9));
    P.push(new THREE.ConeGeometry(0.42, 1.2, 8).rotateX(Math.PI / 2).translate(0, 0, 2.6));
    for (let i = -1; i <= 1; i++) P.push(new THREE.CylinderGeometry(0.2, 0.28, 0.6, 10).rotateX(Math.PI / 2).translate(i * 0.5, 0, -2.2));
  }
  return mergeGeometries(P);
}
const SHIP_GEO = [shipGeometry(0), shipGeometry(1)];
const shipMat = new THREE.MeshStandardMaterial({ color: 0x8c98aa, metalness: 0.75, roughness: 0.35, emissive: 0x0b1424 });
const stationMat = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, metalness: 0.6, roughness: 0.4 });
const stationWin = new THREE.MeshStandardMaterial({ color: 0x222831, emissive: 0xffc070, emissiveIntensity: 1.4, metalness: 0.2, roughness: 0.6 });
const panelMat = new THREE.MeshStandardMaterial({ color: 0x1a2f5a, metalness: 0.9, roughness: 0.25, emissive: 0x050a18 });

/* Point sprites in world size (engine glows, blinking lights, trails) */
function makeSpritePoints(count, colorFn) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(count), 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(count), 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uPixelScale: U.uPixelScale, uTime: U.uTime, uBlink: { value: colorFn === 'blink' ? 1 : 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aCol; attribute float aSize, aPhase; uniform float uPixelScale, uTime, uBlink; varying vec3 vCol;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        float on = uBlink > 0.5 ? step(0.82, fract(uTime * 0.7 + aPhase)) * 3.0 + 0.15 : 1.0;
        vCol = aCol * on; gl_PointSize = aSize > 0.0 ? clamp(uPixelScale * aSize / max(-mv.z, 1e-4), 1.5, 48.0) : 0.0; }`,
    fragmentShader: `varying vec3 vCol; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if(d > 1.0) discard;
      gl_FragColor = vec4(vCol * (exp(-d * 6.0) + exp(-d * 30.0) * 2.0), 1.0); }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; return p;
}

/* ---------- Build / destroy a system ---------- */
function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.material && o.material !== shipMat && o.material !== stationMat && o.material !== stationWin && o.material !== panelMat && o.material !== rockMat) o.material.dispose();
    if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose();
  });
}
function deactivateSystem() {
  if (!ACTIVE) return;
  ACTIVE.root.remove(rocks);
  sysScene.remove(ACTIVE.root); disposeTree(ACTIVE.root);
  ACTIVE = null; BODIES.length = 0;
  U.uHidePos.value.set(1e9, 0, 0); U.uHideR.value = 0; nsMat.uniforms.uHideIdx.value = -1;
}
function shared(mesh) { mesh.userData.sharedGeo = true; return mesh; }

function activateSystem(sys) {
  deactivateSystem();
  const d = genSystemDetail(sys);
  const root = new THREE.Group();
  const A = { sys, d, root, stars: [], planets: [], comets: [], fleets: [], station: null, pulsar: null, shell: null, lastPos: sys.pos.clone(), lens: null };
  const rng = new RNG(sys.seed ^ 0x5bd1e995);
  // --- stars ---
  d.stars.forEach((s, k) => {
    const g = new THREE.Group();
    const compact = sys.type === 'pulsar' || sys.type === 'neutron' || sys.type === 'whitedwarf';
    const gran = sys.type === 'redgiant' ? 3 : compact ? 30 : 9;
    const bright = compact ? 14 : sys.type === 'redgiant' ? 5 : 8;
    const mesh = shared(new THREE.Mesh(SPH_HI, makeStarMaterial(s.temp, gran, bright, rng.next())));
    mesh.scale.setScalar(s.radius); g.add(mesh);
    const col = blackbody(s.temp, new THREE.Color());
    const cor = shared(new THREE.Mesh(QUAD, makeGlowMaterial([col.r, col.g, col.b], compact ? 6 : 3, compact ? 0 : 0.6, { core: compact ? 0.02 : 0.17 })));
    cor.material.uniforms.uSize.value = s.radius * (compact ? 60 : 6); cor.frustumCulled = false; g.add(cor);
    root.add(g);
    A.stars.push({ s, g, col, light: col.clone().multiplyScalar(compact ? 1.0 : 1.15) });
    BODIES.push({ kind: 'star', name: s.name, typeName: sys.typeName, radius: s.radius, pos: g.position, info: { temp: s.temp, radius: s.radius } });
  });
  // pulsar beams
  if (sys.type === 'pulsar') {
    const pg = new THREE.Group(); pg.rotation.z = 0.5;
    const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: U.uTime },
      vertexShader: `varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying float vF; void main(){ float l = 1.0 - vUv.y;
        gl_FragColor = vec4(vec3(0.5, 0.7, 1.6) * pow(vF, 4.0) * pow(1.0 - l, 1.4) * smoothstep(0.0, 0.02, l) * 3.0, 1.0); }` });
    const bg = new THREE.ConeGeometry(4, 240, 32, 1, true).translate(0, -120, 0).rotateX(Math.PI); // apex at origin, opening outward
    for (let k = 0; k < 2; k++) { const b = new THREE.Mesh(bg, beamMat); if (k) b.rotation.x = Math.PI; b.frustumCulled = false; pg.add(b); }
    const spinG = new THREE.Group(); spinG.add(pg); root.add(spinG); A.pulsar = spinG;
  }
  if (d.compact) A.lens = { rs: sys.starR / 2.5 };
  // planetary nebula shell around white dwarfs
  if (d.shell) {
    const m = makeNebulaMaterial(false); m.uniforms.uType.value = 3; m.uniforms.uSeedN.value = rng.next() * 10;
    m.uniforms.uCol1.value.setRGB(0.2, 0.9, 0.85); m.uniforms.uCol2.value.setRGB(1.0, 0.2, 0.35); m.uniforms.uBright.value = 0.9;
    blackbody(25000, m.uniforms.uStarCol.value); m.uniforms.uStarL.value.set(0, 0, 0);
    const sh = shared(new THREE.Mesh(nebBoxGeo, m)); sh.scale.setScalar(220); sh.renderOrder = -1; sh.rotation.set(rng.range(0, 3), rng.range(0, 3), 0);
    root.add(sh); A.shell = sh;
  }
  // --- planets ---
  d.planets.forEach((p) => {
    const orbit = new THREE.Group(), tilt = new THREE.Group(), spin = new THREE.Group();
    tilt.rotation.set(p.tilt, 0, p.tilt * 0.5); orbit.add(tilt); tilt.add(spin);
    const mat = makePlanetMaterial(p);
    const lod = new THREE.LOD();
    lod.addLevel(shared(new THREE.Mesh(SPH_HI, mat)), 0);
    lod.addLevel(shared(new THREE.Mesh(SPH_MID, mat)), p.radius * 25);
    lod.addLevel(shared(new THREE.Mesh(SPH_LO, mat)), p.radius * 160);
    lod.scale.setScalar(p.radius); spin.add(lod);
    const P = { p, orbit, tilt, spin, mat, lod, atmo: null, aurora: null, ring: null, moons: [], normal: new THREE.Vector3() };
    if (p.atmo) {
      const ac = p.type === 1 ? [0.6, 0.55, 0.45] : p.type === 2 ? [0.5, 0.7, 1.0] : [0.3, 0.55, 1.0];
      mat.uniforms.uAtmo.value.setRGB(...ac);
      const am = makeAtmoMaterial(ac); am.uniforms.uR.value = p.radius; am.uniforms.uRa.value = p.radius * (p.type === 1 ? 1.06 : 1.11);
      const at = shared(new THREE.Mesh(SPH_MID, am)); at.scale.setScalar(am.uniforms.uRa.value); tilt.add(at); P.atmo = am;
    }
    if (p.aurora) { const au = makeAuroraMaterial(); const m = shared(new THREE.Mesh(SPH_MID, au)); m.scale.setScalar(p.radius * 1.025); spin.add(m); P.aurora = { mat: au, mesh: m }; }
    if (p.rings) {
      const ri = p.radius * 1.35, ro = p.radius * rng.range(2.1, 2.8);
      const rm = makeRingMaterial(p, ri, ro);
      const ring = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 180, 1), rm); ring.rotation.x = -Math.PI / 2; tilt.add(ring);
      mat.uniforms.uRingOn.value = 1; mat.uniforms.uRingIn.value = ri; mat.uniforms.uRingOut.value = ro; P.ring = rm;
    }
    p.moons.forEach((mo) => {
      const mm = makePlanetMaterial({ type: mo.type, seed: mo.seed, colors: PCOL[mo.type], atmo: false, city: false, bands: 0 });
      const mesh = shared(new THREE.Mesh(SPH_MID, mm)); mesh.scale.setScalar(mo.radius); orbit.add(mesh);
      P.moons.push({ mo, mesh, mat: mm });
      BODIES.push({ kind: 'moon', name: mo.name, typeName: mo.type === 2 ? 'Icy moon' : 'Rocky moon', radius: mo.radius, pos: mesh.position, parent: orbit, info: { radius: mo.radius, parent: p.name } });
    });
    root.add(orbit); A.planets.push(P);
    BODIES.push({ kind: 'planet', name: p.name, typeName: p.typeName, radius: p.radius, pos: orbit.position, info: p });
  });
  // --- asteroid belt ---
  if (d.belt) { fillBelt(d.belt, sys.seed ^ 0xabc); root.add(rocks); }
  // --- comets ---
  d.comets.forEach((c) => {
    const nuc = shared(new THREE.Mesh(SPH_LO, makePlanetMaterial({ type: 0, seed: rng.next(), colors: PCOL[0], atmo: false, city: false })));
    nuc.scale.setScalar(0.08);
    const coma = shared(new THREE.Mesh(QUAD, makeGlowMaterial([0.6, 0.85, 1.0], 1.5, 0, { core: 0.0 }))); coma.frustumCulled = false;
    const ion = makeTail(0), dustT = makeTail(1);
    const g = new THREE.Group(); g.add(nuc, coma); root.add(g, ion, dustT);
    // orbital basis
    const bx = new THREE.Vector3(Math.cos(c.node), 0, Math.sin(c.node));
    const bz = new THREE.Vector3(-Math.sin(c.node), 0, Math.cos(c.node)).applyAxisAngle(bx, c.incl);
    const ex = bx.clone().multiplyScalar(Math.cos(c.peri)).addScaledVector(bz, Math.sin(c.peri));
    const ey = bz.clone().multiplyScalar(Math.cos(c.peri)).addScaledVector(bx, -Math.sin(c.peri));
    A.comets.push({ c, g, coma, ion, dust: dustT, ex, ey });
    BODIES.push({ kind: 'comet', name: 'Comet ' + properName(rng), typeName: 'Comet', radius: 0.4, pos: g.position, info: c });
  });
  // --- space station orbiting the first Earth-like world (or first planet) ---
  const host = A.planets.find((P) => P.p.type === 5) || A.planets[0];
  if (d.station && host) {
    const st = new THREE.Group(); const S_ = 1;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 16), stationMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.008, 12, 72).rotateX(Math.PI / 2), stationMat);
    const win = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.0085, 6, 72, Math.PI * 2).rotateX(Math.PI / 2).scale(1, 0.4, 1), stationWin);
    st.add(hub, ring, win);
    for (let k = 0; k < 4; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.004, 0.004).translate(0.045, 0, 0), stationMat); sp.rotation.y = (k * Math.PI) / 2; st.add(sp); }
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.34, 0.006), stationMat); st.add(truss);
    for (const s of [-1, 1]) { const pnl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.002, 0.05), panelMat); pnl.position.set(0, s * 0.15, 0); st.add(pnl); }
    const lights = makeSpritePoints(14, 'blink'); const la = lights.geometry.attributes;
    for (let k = 0; k < 14; k++) {
      const ang = (k / 10) * TAU; const onRing = k < 10;
      la.position.array.set(onRing ? [Math.cos(ang) * 0.098, 0, Math.sin(ang) * 0.098] : [0, (k - 11.5) * 0.06, 0], k * 3);
      la.aCol.array.set(k % 3 === 0 ? [2, 0.2, 0.2] : k % 3 === 1 ? [0.2, 2, 0.4] : [2, 2, 2], k * 3);
      la.aSize.array[k] = 0.006; la.aPhase.array[k] = k * 0.37;
    }
    st.add(lights); st.scale.setScalar(S_ * Math.max(1, host.p.radius * 0.8));
    root.add(st);
    A.station = { g: st, host, a: host.p.radius * 2.4, n: TAU / 24 };
    BODIES.push({ kind: 'station', name: properName(rng) + ' Station', typeName: 'Orbital station', radius: 0.12, pos: st.position, info: {} });
  }
  // --- fleets ---
  if (d.fleet && host) {
    const fighters = new THREE.InstancedMesh(SHIP_GEO[0], shipMat, 48); fighters.userData.sharedGeo = true;
    const cruisers = new THREE.InstancedMesh(SHIP_GEO[1], shipMat, 6); cruisers.userData.sharedGeo = true;
    fighters.frustumCulled = cruisers.frustumCulled = false;
    const glows = makeSpritePoints(48 + 6 * 3, null);
    const TR = 24; const trails = makeSpritePoints((48 + 6) * TR, null);
    const flashes = [];
    for (let k = 0; k < 6; k++) { const f = shared(new THREE.Mesh(QUAD, makeGlowMaterial([0.6, 0.8, 1.0], 0, 0, { core: 0 }))); f.frustumCulled = false; root.add(f); flashes.push(f); }
    root.add(fighters, cruisers, glows, trails);
    const fleets = [];
    for (let f = 0; f < 3; f++) {
      const local = f < 2; // two fleets patrol the host world, one flies an interplanetary loop
      const pts = [];
      const R = local ? host.p.radius * (4 + f * 2.5) : host.p.a * 0.9;
      for (let k = 0; k < 8; k++) { const ang = (k / 8) * TAU; pts.push(new THREE.Vector3(Math.cos(ang) * R * rng.range(0.85, 1.15), rng.range(-1, 1) * (local ? host.p.radius : 6), Math.sin(ang) * R * rng.range(0.85, 1.15))); }
      fleets.push({ curve: new THREE.CatmullRomCurve3(pts, true), local, u: rng.next(), speed: (local ? 0.012 : 0.0016) * rng.range(0.8, 1.2),
        nf: 14 + f * 1, fOff: f * 16, cIdx: f * 2, nc: 2, state: 'fly', timer: rng.range(20, 40), stretch: 0, scale: local ? 0.025 : 0.06 });
    }
    fighters.count = fleets.reduce((s, f) => Math.max(s, f.fOff + f.nf), 0);
    A.fleets = { fighters, cruisers, glows, trails, TR, trailHead: 0, trailTimer: 0, flashes, flashT: new Float32Array(6).fill(9), flashIdx: 0, list: fleets, host };
  }
  sysScene.add(root);
  ACTIVE = A;
  U.uHidePos.value.copy(sys.pos); U.uHideR.value = 1.6; nsMat.uniforms.uHideIdx.value = sys.i;
  updateSystem(0);
}

/* ---------- Per-frame system animation (no allocations) ---------- */
const _starP = new THREE.Vector3(), _star2P = new THREE.Vector3();
function updateSystem(simDt) {
  const A = ACTIVE; if (!A) return;
  const T = S.sysTime, d = A.d;
  // binary stars orbit their barycentre
  if (A.stars.length === 2) {
    const sep = d.stars[1].sep, q = d.stars[1].radius / (d.stars[0].radius + d.stars[1].radius), ang = (T * TAU) / 30;
    A.stars[0].g.position.set(Math.cos(ang) * sep * q, 0, Math.sin(ang) * sep * q);
    A.stars[1].g.position.set(-Math.cos(ang) * sep * (1 - q), 0, -Math.sin(ang) * sep * (1 - q));
  }
  _starP.copy(A.stars[0].g.position); if (A.stars[1]) _star2P.copy(A.stars[1].g.position);
  sysLight.position.copy(_starP); sysLight.color.copy(A.stars[0].col);
  if (A.pulsar) { A.pulsar.rotation.y = T * 7.0; }
  rockMat.uniforms.uStarPos.value.copy(_starP); rockMat.uniforms.uStarCol.value.copy(A.stars[0].light);
  rocks.geometry.instanceCount = CFG.fx.asteroids ? Math.min(MAX_ROCKS, Math.round(9000 * CFG.parts)) : 0;
  // planets & moons
  for (let i = 0; i < A.planets.length; i++) {
    const P = A.planets[i], p = P.p;
    const M = p.phase + orbitN(p.a) * T;
    P.orbit.position.set(Math.cos(M) * p.a, Math.sin(M) * p.a * p.incl, Math.sin(M) * p.a);
    P.spin.rotation.y = T * p.spin;
    P.orbit.updateMatrixWorld(true);
    P.normal.set(0, 1, 0).applyQuaternion(P.tilt.getWorldQuaternion(_q1));
    const u = P.mat.uniforms;
    u.uStarPos.value.copy(_starP); u.uStarCol.value.copy(A.stars[0].light); u.uCenter.value.copy(P.orbit.position);
    u.uRingN.value.copy(P.normal); u.uCloudT.value = U.uTime.value * 0.01;
    if (A.stars[1]) { u.uStar2On.value = 1; u.uStar2Pos.value.copy(_star2P); u.uStar2Col.value.copy(A.stars[1].light); }
    let k = 0;
    for (let m = 0; m < P.moons.length; m++) {
      const Mo = P.moons[m], mo = Mo.mo;
      const mm = mo.phase + (TAU / (6 * Math.pow(mo.a / (p.radius * 3), 1.5))) * T;
      _v1.set(Math.cos(mm) * mo.a, 0, Math.sin(mm) * mo.a).applyQuaternion(P.tilt.quaternion);
      Mo.mesh.position.copy(_v1);
      const mu = Mo.mat.uniforms; mu.uStarPos.value.copy(_starP); mu.uStarCol.value.copy(A.stars[0].light);
      _v2.copy(_v1).add(P.orbit.position);
      mu.uOcc.value[0].set(P.orbit.position.x, P.orbit.position.y, P.orbit.position.z, p.radius); mu.uOccN.value = 1; // planet shadows its moons
      if (k < 4) { u.uOcc.value[k].set(_v2.x, _v2.y, _v2.z, mo.radius); k++; } // moons cast eclipse shadows on the planet
    }
    u.uOccN.value = k;
    if (P.atmo) { P.atmo.uniforms.uCenter.value.copy(P.orbit.position); P.atmo.uniforms.uStarPos.value.copy(_starP); P.atmo.uniforms.uStarCol.value.copy(A.stars[0].light); }
    if (P.aurora) { P.aurora.mesh.visible = CFG.fx.aurora; P.aurora.mat.uniforms.uStarPos.value.copy(_starP); }
    if (P.ring) { const r = P.ring.uniforms; r.uCenter.value.copy(P.orbit.position); r.uStarPos.value.copy(_starP); r.uStarCol.value.copy(A.stars[0].light); }
  }
  // comets: Kepler's equation solved with Newton iterations
  for (let i = 0; i < A.comets.length; i++) {
    const C = A.comets[i], c = C.c, on = CFG.fx.comets;
    C.g.visible = C.ion.visible = C.dust.visible = on; if (!on) continue;
    const Mm = c.M0 + orbitN(c.a) * T; let E = Mm;
    for (let it = 0; it < 6; it++) E -= (E - c.e * Math.sin(E) - Mm) / (1 - c.e * Math.cos(E));
    const x = c.a * (Math.cos(E) - c.e), y = c.a * Math.sqrt(1 - c.e * c.e) * Math.sin(E);
    C.g.position.copy(C.ex).multiplyScalar(x).addScaledVector(C.ey, y);
    _v1.copy(C.ex).multiplyScalar(-Math.sin(E)).addScaledVector(C.ey, Math.sqrt(1 - c.e * c.e) * Math.cos(E)).normalize(); // velocity dir
    const r = C.g.position.distanceTo(_starP);
    const len = clamp(9000 / (r * r), 0.5, 60);                   // tails grow near the star
    for (let t = 0; t < 2; t++) {
      const tail = t ? C.dust : C.ion, tu = tail.material.uniforms; tu.uNuc.value.copy(C.g.position);
      tu.uAnti.value.copy(C.g.position).sub(_starP).normalize(); tu.uVel.value.copy(_v1); tu.uLen.value = len * (t ? 0.7 : 1);
    }
    C.coma.material.uniforms.uSize.value = clamp(len * 0.08, 0.15, 3); C.coma.material.uniforms.uI.value = clamp(len / 20, 0.3, 2.5);
  }
  // station
  if (A.station) {
    const s = A.station; s.g.visible = CFG.fx.station;
    const ang = T * s.n; s.g.position.set(Math.cos(ang) * s.a, Math.sin(ang * 0.7) * s.a * 0.2, Math.sin(ang) * s.a).add(s.host.orbit.position);
    s.g.rotation.set(0.3, T * 0.25, 0.1);
  }
  if (A.fleets.list) updateFleets(simDt);
}

/* ---------- Fleets: formation flight, engine glow, trails, warp jumps ---------- */
const _fq = new THREE.Quaternion(), _fs = new THREE.Vector3(), _fup = new THREE.Vector3(0, 1, 0);
function updateFleets(simDt) {
  const F = ACTIVE.fleets, on = CFG.fx.fleets;
  F.fighters.visible = F.cruisers.visible = F.glows.visible = F.trails.visible = on;
  if (!on) return;
  const ga = F.glows.geometry.attributes, ta = F.trails.geometry.attributes;
  F.trailTimer += Math.abs(simDt); const writeTrail = F.trailTimer > 0.06; if (writeTrail) { F.trailTimer = 0; F.trailHead = (F.trailHead + 1) % F.TR; }
  let gi = 0;
  for (let f = 0; f < F.list.length; f++) {
    const fl = F.list[f];
    // warp-jump state machine
    fl.timer -= Math.abs(simDt);
    if (fl.state === 'fly' && fl.timer < 0) { fl.state = 'out'; fl.timer = 1.2; flash(F, fl); }
    else if (fl.state === 'out') { fl.stretch = 1 - fl.timer / 1.2; if (fl.timer < 0) { fl.state = 'gone'; fl.timer = 3; } }
    else if (fl.state === 'gone' && fl.timer < 0) { fl.state = 'in'; fl.timer = 0.8; fl.u = Math.random(); flash(F, fl); }
    else if (fl.state === 'in') { fl.stretch = fl.timer / 0.8; if (fl.timer < 0) { fl.state = 'fly'; fl.stretch = 0; fl.timer = 25 + Math.random() * 30; } }
    const speedMul = fl.state === 'out' ? 1 + fl.stretch * 40 : 1;
    fl.u = (fl.u + fl.speed * simDt * speedMul + 10) % 1;
    const hidden = fl.state === 'gone';
    const total = fl.nf + fl.nc;
    for (let j = 0; j < total; j++) {
      const cruiser = j < fl.nc;
      const row = cruiser ? 0 : 1 + Math.floor((j - fl.nc) / 2), side = cruiser ? (j === 0 ? 0 : 1) : ((j - fl.nc) % 2 ? 1 : -1);
      const uu = (fl.u - row * 0.004 * (fl.local ? 1 : 0.4) + 1) % 1;
      fl.curve.getPointAt(uu, _v1); fl.curve.getTangentAt(uu, _v2);
      if (fl.local) _v1.add(F.host.orbit.position);
      _v3.crossVectors(_v2, _fup).normalize();
      _v1.addScaledVector(_v3, side * row * fl.scale * (cruiser ? 6 : 2.2));
      if (cruiser && j === 1) _v1.addScaledVector(_v3, fl.scale * 8);
      _m1.lookAt(_v2, _v4.set(0, 0, 0), _fup); _fq.setFromRotationMatrix(_m1);
      const sc = (cruiser ? fl.scale * 1.6 : fl.scale) * (hidden ? 0 : 1);
      _fs.set(sc, sc, sc * (1 + fl.stretch * 25));
      _m1.compose(_v1, _fq, _fs);
      const idx = cruiser ? fl.cIdx + j : fl.fOff + (j - fl.nc);
      (cruiser ? F.cruisers : F.fighters).setMatrixAt(idx, _m1);
      // engine glow behind the ship
      const back = (cruiser ? 2.4 : 0.85) * sc;
      ga.position.array[gi * 3] = _v1.x - _v2.x * back; ga.position.array[gi * 3 + 1] = _v1.y - _v2.y * back; ga.position.array[gi * 3 + 2] = _v1.z - _v2.z * back;
      ga.aCol.array[gi * 3] = cruiser ? 2.5 : 0.6; ga.aCol.array[gi * 3 + 1] = cruiser ? 1.2 : 1.2; ga.aCol.array[gi * 3 + 2] = cruiser ? 0.5 : 3.0;
      ga.aSize.array[gi] = hidden ? 0 : sc * (cruiser ? 1.4 : 0.6) * (1 + fl.stretch * 3); gi++;
      const ti = (idx + (cruiser ? 48 : 0)) * F.TR;
      if (writeTrail) { const o = (ti + F.trailHead) * 3, s3 = (gi - 1) * 3; ta.position.array[o] = ga.position.array[s3]; ta.position.array[o + 1] = ga.position.array[s3 + 1]; ta.position.array[o + 2] = ga.position.array[s3 + 2]; }
      for (let t = 0; t < F.TR; t++) {
        const age = ((F.trailHead - t + F.TR) % F.TR) / F.TR, k = (ti + t);
        ta.aSize.array[k] = hidden ? 0 : sc * 0.35 * (1 - age);
        ta.aCol.array[k * 3] = 0.15 * (1 - age); ta.aCol.array[k * 3 + 1] = 0.35 * (1 - age); ta.aCol.array[k * 3 + 2] = 0.9 * (1 - age);
      }
    }
  }
  for (let k = gi; k < 66; k++) ga.aSize.array[k] = 0;
  F.fighters.instanceMatrix.needsUpdate = F.cruisers.instanceMatrix.needsUpdate = true;
  for (const k in ga) ga[k].needsUpdate = true; for (const k in ta) ta[k].needsUpdate = true;
  // warp flashes fade out
  for (let k = 0; k < F.flashes.length; k++) {
    F.flashT[k] += Math.abs(simDt) + 0.004; const t = F.flashT[k], fm = F.flashes[k].material.uniforms;
    fm.uI.value = t < 1.5 ? 6 * Math.exp(-t * 3) : 0; fm.uSize.value = 0.3 + t * 1.2;
  }
}
function flash(F, fl) {
  const k = F.flashIdx++ % F.flashes.length;
  fl.curve.getPointAt(fl.u, F.flashes[k].position); if (fl.local) F.flashes[k].position.add(F.host.orbit.position);
  F.flashT[k] = 0; AUDIO.whoosh(0.35);
}
