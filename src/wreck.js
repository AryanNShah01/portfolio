import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { NOISE, LIGHTING, SEABED_Y } from './world.js';

const litVert = /* glsl */ `
  uniform mat4 uShipInv;
  varying vec3 vW, vN, vS, vSN; varying vec4 vC;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vS = (uShipInv * w).xyz;
    vSN = normalize(mat3(uShipInv) * vN);
    #ifdef USE_COLOR_ALPHA
      vC = color;
    #elif defined(USE_COLOR)
      vC = vec4(color, 1.0);
    #else
      vC = vec4(0.5, 0.5, 0.5, 1.0);
    #endif
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

// One shader for the whole wreck: procedural planks/rust/brass by vertex-colour "kind", silt on top faces,
// lantern + caustic lighting, per-object heat glow, hover rim and a hover hotspot.
const litFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN, vS, vSN; varying vec4 vC;
  uniform float uGlow, uHover, uHoverRadius, uSand;
  uniform vec3 uHoverPoint, uGlowColor;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 N = normalize(vN); vec3 SN = normalize(vSN);
    vec3 alb = vC.rgb; float kind = vC.a;
    float n1 = fbm3(vS * 1.7);
    float shin = 10.0, spec = 0.08;
    if (uSand > 0.5) {
      float rip = 0.5 + 0.5 * sin(vW.x * 2.4 + vW.z * 0.8 + n1 * 7.0);
      alb = mix(vec3(0.20, 0.21, 0.19), vec3(0.32, 0.31, 0.26), rip * 0.5 + fbm3(vW * 0.6) * 0.6);
    } else if (kind > 0.8) {
      float sv = abs(SN.y) > 0.6 ? vS.z : (abs(SN.x) > 0.6 ? vS.z : vS.y);
      float id = floor(sv / 0.26), f = fract(sv / 0.26);
      float tint = 0.65 + 0.7 * hash21(vec2(id, floor(vS.x / 2.7 + hash21(vec2(id, 3.0)) * 2.0)));
      float seam = smoothstep(0.0, 0.09, f) * smoothstep(1.0, 0.91, f);
      float grain = 0.82 + 0.18 * sin(vS.x * 13.0 + n1 * 9.0);
      alb *= tint * mix(0.3, 1.0, seam) * grain;
    } else if (kind > 0.45) {
      alb = mix(alb, vec3(0.45, 0.19, 0.06), smoothstep(0.42, 0.68, fbm3(vS * 3.0)));
      alb *= 0.65 + 0.55 * fbm3(vS * 9.0);
      shin = 24.0; spec = 0.25;
    } else if (kind > 0.15) {
      alb *= 0.75 + 0.45 * fbm3(vS * 6.0);
      shin = 46.0; spec = 1.3;
    }
    // Silt and algae settle on upward faces.
    float up = smoothstep(0.35, 0.95, N.y) * (1.0 - uSand);
    float algae = smoothstep(0.42, 0.62, fbm3(vW * 0.9));
    alb = mix(alb, vec3(0.17, 0.21, 0.17) * (0.6 + 0.7 * n1), up * (0.3 + 0.45 * algae));
    // Barnacle speckle on the hull.
    alb *= 1.0 - 0.35 * step(0.9, vnoise(vS * 14.0)) * step(0.8, kind);

    vec3 sp;
    vec3 light = lightAt(vW, N, shin, spec, sp);
    vec3 col = (alb * light + sp) * 1.3;

    if (uGlow > 0.001) {
      float band = fbm3(vS * 2.4 + vec3(0.0, -uTime * 0.7, 0.0));
      col += uGlowColor * uGlow * (0.18 + 1.1 * smoothstep(0.48, 0.74, band));
    }
    vec3 V = normalize(uCamPos - vW);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.0);
    col += vec3(0.35, 0.85, 1.0) * fres * uHover * 0.5;
    if (uHoverRadius > 0.0) {
      float h = smoothstep(uHoverRadius, 0.0, distance(vW, uHoverPoint));
      col += vec3(1.0, 0.72, 0.32) * h * uHover * 1.1;
    }
    gl_FragColor = vec4(fogged(col, vW), 1.0);
  }
`;

// Porthole "eye": iris fibres, pupil dilates with lantern distance; scan ring on click.
const irisFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN, vS, vSN; varying vec4 vC;
  varying vec3 vObj;
  uniform float uDilate, uScan, uHover, uResult;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec2 p = vObj.zy / 0.74;
    float r = length(p), a = atan(p.y, p.x);
    float pupil = mix(0.18, 0.5, uDilate);
    float fib = 0.5 + 0.5 * sin(a * 60.0 + fbm3(vec3(p * 6.0, 1.0)) * 6.0);
    vec3 irisCol = mix(vec3(0.05, 0.3, 0.38), vec3(0.4, 0.85, 0.9), fib * smoothstep(1.0, pupil, r));
    irisCol *= smoothstep(pupil, pupil + 0.04, r);
    irisCol += vec3(0.9, 0.5, 0.2) * smoothstep(pupil + 0.25, pupil, r) * smoothstep(pupil - 0.02, pupil + 0.02, r) * 0.6;
    float ring = exp(-abs(r - uScan * 1.1) * 30.0) * step(0.001, uScan) * (1.0 - uScan);
    vec3 scanC = mix(vec3(0.3, 1.0, 0.8), vec3(1.0, 0.6, 0.3), uResult);
    vec3 col = irisCol * (0.5 + uLantern * 0.6) + scanC * ring * 1.5 + vec3(0.3, 0.8, 1.0) * uHover * 0.15;
    col += vec3(0.4, 0.9, 1.0) * smoothstep(0.75, 1.0, r) * 0.12;
    gl_FragColor = vec4(fogged(col, vW), 1.0);
  }
`;
const irisVert = litVert.replace('varying vec3 vW, vN, vS, vSN; varying vec4 vC;', 'varying vec3 vW, vN, vS, vSN; varying vec4 vC; varying vec3 vObj;')
  .replace('vec4 w = modelMatrix', 'vObj = position; vec4 w = modelMatrix');

// Sonar console screen: radial sweep, blips that get boxed as the sweep crosses them.
const screenFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN, vS, vSN; varying vec4 vC; varying vec3 vObj;
  uniform float uSweep, uHover, uActive;
  ${NOISE}
  ${LIGHTING}
  float box(vec2 p, vec2 c, vec2 h){ vec2 d = abs(p - c) - h; float o = max(d.x, d.y); return smoothstep(0.012, 0.0, abs(o)) * step(o, 0.012); }
  void main(){
    vec2 uv = vec2(vObj.x / 0.8 + 0.5, -vObj.z / 1.3 + 0.5);
    vec2 p = (uv - vec2(0.5, 0.08)) * vec2(1.0, 1.6);
    float r = length(p), a = atan(p.x, p.y);
    vec3 col = vec3(0.01, 0.05, 0.04);
    col += vec3(0.05, 0.4, 0.3) * smoothstep(0.008, 0.0, abs(fract(r * 6.0) - 0.5) - 0.48) * 0.4 * step(r, 1.5);
    float sweepA = mod(uSweep, 2.6) - 1.3;
    float trail = smoothstep(0.0, -0.5, a - sweepA) * step(a, sweepA) * step(r, 1.45);
    col += vec3(0.1, 0.9, 0.6) * trail * 0.35;
    col += vec3(0.4, 1.0, 0.8) * smoothstep(0.02, 0.0, abs(a - sweepA)) * step(r, 1.45) * 0.8;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      vec2 c = vec2(hash21(vec2(fi, 2.0)) * 1.4 - 0.7 + sin(uTime * 0.2 + fi) * 0.05, 0.25 + hash21(vec2(fi, 7.0)) * 0.95);
      vec2 cp = (vec2(c.x * 0.5 + 0.5, c.y * 0.6 + 0.12) - vec2(0.5, 0.08)) * vec2(1.0, 1.6);
      float ba = atan(cp.x, cp.y);
      float age = mod(sweepA - ba, 2.6);
      float lit = exp(-age * 1.6) * uActive;
      float blip = smoothstep(0.035, 0.0, length(p - cp));
      col += vec3(0.6, 1.0, 0.8) * blip * (0.25 + lit);
      col += vec3(1.0, 0.75, 0.3) * box(p, cp, vec2(0.07, 0.05)) * lit * 1.4;
    }
    col *= 0.85 + 0.15 * sin(uv.y * 400.0);
    col += vec3(0.2, 0.8, 0.7) * uHover * 0.08;
    gl_FragColor = vec4(fogged(col * 1.4, vW), 1.0);
  }
`;

// Rising bubbles from the funnel; stateless, rate scaled by boiler heat.
const bubbleVert = /* glsl */ `
  attribute vec4 aSeed; uniform float uTime, uHeat, uPx; uniform vec3 uOrigin;
  varying float vA;
  void main(){
    float life = fract(uTime * (0.18 + aSeed.w * 0.12) + aSeed.x);
    vec3 pos = uOrigin + vec3((aSeed.y - 0.5) * 0.9 + sin(life * 9.0 + aSeed.z * 20.0) * 0.25, life * 9.0, (aSeed.z - 0.5) * 0.9 + cos(life * 7.0 + aSeed.y * 20.0) * 0.25);
    vec4 mv = viewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (2.0 + aSeed.w * 5.0) * (0.6 + life) * uPx * (6.0 / -mv.z);
    vA = smoothstep(0.0, 0.1, life) * (1.0 - life) * step(aSeed.w, uHeat * 1.1);
  }
`;
const bubbleFrag = /* glsl */ `
  precision mediump float; varying float vA;
  void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); float ring = smoothstep(0.5, 0.4, d) * (0.35 + 0.65 * smoothstep(0.25, 0.45, d));
    gl_FragColor = vec4(vec3(0.7, 0.95, 1.0) * ring * vA, ring * vA); }
`;

// Seabed: a radial mesh (dense near the wreck, sparse to 400 m) so it reaches far into the fog
// and never shows an edge. Heights are dunes + a gentle bowl the hull has settled into.
function hash2(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm2(x, y) { let s = 0, a = 0.5; for (let i = 0; i < 4; i++) { s += a * vnoise2(x, y); x = x * 2.03 + 7.1; y = y * 2.03 + 3.3; a *= 0.5; } return s; }
export function seabedHeight(x, z, yaw) {
  // ship-aligned coordinates for the bowl under the hull
  const c = Math.cos(-yaw), sn = Math.sin(-yaw);
  const lx = x * c - z * sn, lz = x * sn + z * c;
  const r = Math.hypot(lx / 18, lz / 8);
  const dunes = (fbm2(x * 0.035, z * 0.035) - 0.5) * 3.2 + Math.sin(x * 0.11 + fbm2(x * 0.02, z * 0.02) * 6) * 0.25;
  const near = Math.min(1, Math.max(0, (r - 0.8) * 0.7));
  const far = Math.hypot(x, z);
  const hills = (fbm2(x * 0.008 + 5, z * 0.008) - 0.45) * 14 * Math.min(1, Math.max(0, (far - 50) / 120));
  return -3.6 + dunes * near + 0.35 * Math.max(0, 1 - r) + hills;
}
function seabedGeometry(yaw) {
  const RINGS = 72, SEGS = 144, R = 400;
  const pos = [], idx = [];
  pos.push(0, seabedHeight(0, 0, yaw), 0);
  for (let i = 1; i <= RINGS; i++) {
    const r = R * Math.pow(i / RINGS, 2.3);
    for (let j = 0; j < SEGS; j++) {
      const a = (j / SEGS) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, seabedHeight(x, z, yaw), z);
    }
  }
  for (let j = 0; j < SEGS; j++) idx.push(0, 1 + ((j + 1) % SEGS), 1 + j);
  for (let i = 1; i < RINGS; i++) {
    const a0 = 1 + (i - 1) * SEGS, a1 = 1 + i * SEGS;
    for (let j = 0; j < SEGS; j++) {
      const j1 = (j + 1) % SEGS;
      idx.push(a0 + j, a0 + j1, a1 + j, a0 + j1, a1 + j1, a1 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class Wreck {
  constructor(world) {
    this.world = world;
    this.root = new THREE.Group();
    this.root.position.set(0, SEABED_Y, 0);
    this.ship = new THREE.Group();
    this.ship.rotation.set(-0.14, 0.4, 0.045);
    this.root.add(this.ship);
    world.scene.add(this.root);
    this.root.updateMatrixWorld(true);
    this.shipInv = new THREE.Matrix4().copy(this.ship.matrixWorld).invert();
    this.loaded = false;
    this.hoverName = null;

    // interaction state
    this.heat = 0; this.heatTarget = 0;
    this.wheelVel = 0; this.sweep = 0;
    this.contacts = 0; this.sweepTick = 0;   // sonar contacts logged while the wheel is turning
    this.chestOpen = 0; this.chestTarget = 0;
    this.scan = 0; this.scanning = false;
    this.hoverAmt = {};
  }

  // Blender ship-local (x fwd, y starboard, z up) -> world
  B(x, y, z) { return new THREE.Vector3(x, z, -y).applyMatrix4(this.ship.matrixWorld); }

  mat(extra = {}, frag = litFrag, vert = litVert) {
    return new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, vertexColors: true,
      uniforms: {
        ...this.world.shared,
        uShipInv: { value: this.shipInv }, uGlow: { value: 0 }, uHover: { value: 0 }, uHoverRadius: { value: 0 },
        uHoverPoint: { value: new THREE.Vector3() }, uGlowColor: { value: new THREE.Color(1.0, 0.42, 0.08) }, uSand: { value: 0 },
        ...extra,
      },
    });
  }

  async load(onProgress) {
    const draco = new DRACOLoader().setDecoderPath('/draco/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    let n = 0;
    const get = (u) => loader.loadAsync(u).then((g) => { onProgress?.(++n); return g; });
    const wreck = await get('/models/wreck.glb');
    draco.dispose();

    const base = this.mat();
    this.mats = {
      boiler: this.mat(), books: this.mat({ uHoverRadius: { value: 0.75 } }), chest: this.mat(), gold: this.mat({ uGlowColor: { value: new THREE.Color(1.0, 0.7, 0.2) } }),
      wheel: this.mat(), lamp: this.mat({ uGlowColor: { value: new THREE.Color(1.0, 0.75, 0.35) } }),
      iris: this.mat({ uDilate: { value: 0.3 }, uScan: { value: 0 }, uResult: { value: 0 } }, irisFrag, irisVert),
      screen: this.mat({ uSweep: { value: 0 }, uActive: { value: 0.3 } }, screenFrag, irisVert),
      seabed: this.mat({ uSand: { value: 1 } }),
    };
    const assign = { boiler: 'boiler', gauges: 'boiler', books: 'books', chest_body: 'chest', chest_lid: 'chest', chest_lock: 'chest',
      gold: 'gold', wheel: 'wheel', lamp: 'lamp', iris: 'iris', screen: 'screen' };
    this.nodes = {};
    wreck.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material = this.mats[assign[o.name]] || base;
      this.nodes[o.name] = o;
    });
    this.ship.add(wreck.scene);
    const seabed = new THREE.Mesh(seabedGeometry(this.ship.rotation.y), this.mats.seabed);
    seabed.frustumCulled = false;
    this.root.add(seabed);
    this.mats.lamp.uniforms.uGlow.value = 0.35;

    // Interactive targets -> logical names
    this.targets = [];
    const tag = (node, name) => { if (this.nodes[node]) { this.nodes[node].userData.hit = name; this.targets.push(this.nodes[node]); } };
    tag('boiler', 'boiler'); tag('gauges', 'boiler'); tag('books', 'books'); tag('wheel', 'wheel'); tag('helm_base', 'wheel');
    tag('screen', 'wheel'); tag('iris', 'iris'); tag('porthole', 'iris'); tag('chest_body', 'chest'); tag('chest_lid', 'chest');
    tag('chest_lock', 'chest');

    // Bubbles out of the funnel top
    const NB = 220, seeds = new Float32Array(NB * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NB * 3), 3));
    bg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.bubbleMat = new THREE.ShaderMaterial({
      vertexShader: bubbleVert, fragmentShader: bubbleFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.world.shared.uTime, uHeat: { value: 0 }, uPx: { value: this.world.dpr }, uOrigin: { value: this.B(-0.2, 0.3, 2.9) } },
    });
    const bubbles = new THREE.Points(bg, this.bubbleMat);
    bubbles.frustumCulled = false;
    this.world.scene.add(bubbles);

    this.lidBase = this.nodes.chest_lid ? this.nodes.chest_lid.rotation.x : 0;
    this.loaded = true;
  }

  // Raycast the interactive props under the cursor; returns {name, point} or null.
  pick() {
    if (!this.loaded || this.world.shared.uLantern.value < 0.3) return null;
    const hits = this.world.ray.intersectObjects(this.targets, false);
    if (!hits.length) return null;
    const h = hits[0];
    if (h.distance > 9) return null;
    return { name: h.object.userData.hit, point: h.point };
  }

  click(name) {
    if (name === 'boiler') { this.heatTarget = this.heatTarget > 0.5 ? 0 : 1; return this.heatTarget > 0.5 ? 'fire' : 'cool'; }
    if (name === 'chest') { this.chestTarget = this.chestTarget > 0.5 ? 0 : 1; return this.chestTarget > 0.5 ? 'open' : 'close'; }
    if (name === 'iris') { this.scan = 0.001; this.scanning = true; return 'scan'; }
    if (name === 'wheel') { this.wheelVel += 4.5; return 'spin'; }
    return null;
  }

  spinWheel(dx) { this.wheelVel += dx * 0.02; }

  update(dt, hover) {
    if (!this.loaded) return;
    const m = this.mats;
    const hv = hover ? hover.name : null;
    for (const key of ['boiler', 'books', 'chest', 'wheel', 'iris']) {
      const t = hv === key ? 1 : 0;
      this.hoverAmt[key] = (this.hoverAmt[key] || 0) + (t - (this.hoverAmt[key] || 0)) * (1 - Math.pow(0.0005, dt));
    }
    m.boiler.uniforms.uHover.value = this.hoverAmt.boiler;
    m.books.uniforms.uHover.value = this.hoverAmt.books;
    if (hv === 'books') m.books.uniforms.uHoverPoint.value.copy(hover.point);
    m.chest.uniforms.uHover.value = this.hoverAmt.chest;
    m.wheel.uniforms.uHover.value = this.hoverAmt.wheel;
    m.iris.uniforms.uHover.value = this.hoverAmt.iris;
    m.screen.uniforms.uHover.value = this.hoverAmt.wheel;

    // Boiler heat + bubbles
    this.heat += (this.heatTarget - this.heat) * (1 - Math.pow(0.25, dt));
    m.boiler.uniforms.uGlow.value = this.heat;
    this.bubbleMat.uniforms.uHeat.value = 0.08 + this.heat * 0.92;
    this.bubbleMat.uniforms.uPx.value = this.world.dpr;

    // Wheel inertia drives the sonar sweep
    this.wheelVel *= Math.exp(-dt * 0.9);
    if (this.nodes.wheel) this.nodes.wheel.rotation.z += this.wheelVel * dt;
    this.sweep += dt * (0.7 + Math.abs(this.wheelVel) * 0.8);
    // The screen shows 6 contacts per sweep revolution (2.6 units); count each one the beam crosses
    // while the helm is actively being turned.
    const tick = Math.floor(this.sweep / 2.6 * 6);
    if (tick !== this.sweepTick) {
      if (Math.abs(this.wheelVel) > 0.3) this.contacts += tick - this.sweepTick;
      this.sweepTick = tick;
    }
    m.screen.uniforms.uSweep.value = this.sweep;
    m.screen.uniforms.uActive.value = Math.min(1, 0.35 + Math.abs(this.wheelVel) * 0.25);

    // Chest lid swings on its hinge, gold glows
    this.chestOpen += (this.chestTarget - this.chestOpen) * (1 - Math.pow(0.02, dt));
    if (this.nodes.chest_lid) this.nodes.chest_lid.rotation.x = this.lidBase + this.chestOpen * 1.9;
    m.gold.uniforms.uGlow.value = this.chestOpen * 0.7;

    // Iris tracks the lantern; scan ring sweeps outward on click
    const irisNode = this.nodes.iris;
    if (irisNode) {
      const d = irisNode.getWorldPosition(new THREE.Vector3()).distanceTo(this.world.shared.uLanternPos.value);
      const aim = this.world.ray.ray.distanceToPoint(irisNode.getWorldPosition(new THREE.Vector3()));
      const target = THREE.MathUtils.clamp((aim - 0.3) / 1.6, 0, 1) * 0.8 + THREE.MathUtils.clamp((d - 2) / 6, 0, 1) * 0.2;
      m.iris.uniforms.uDilate.value += (target - m.iris.uniforms.uDilate.value) * (1 - Math.pow(0.02, dt));
    }
    if (this.scanning) {
      this.scan = Math.min(1, this.scan + dt * 0.55);
      m.iris.uniforms.uScan.value = this.scan;
      if (this.scan >= 1) { this.scanning = false; this.scan = 0; m.iris.uniforms.uScan.value = 0; }
    }
  }
}
