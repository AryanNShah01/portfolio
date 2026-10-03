import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE, LIGHTING } from './world.js';

// ---------------------------------------------------------------------------------------------
// Whale: a humpback silhouette that glides past once during the descent (and again after a while).
// Body is a lathe; flukes + long pectoral fins are flattened ellipsoids. The vertex shader adds a
// vertical undulation that grows toward the tail, and flaps the pectorals.
// ---------------------------------------------------------------------------------------------
const whaleVert = /* glsl */ `
  attribute float aAlong;   // 0 head .. 1 fluke tip
  attribute float aFin;     // 1 on pectoral fins (signed by side)
  uniform float uTime;
  varying vec3 vW, vN, vL;
  void main(){
    vec3 p = position;
    float u = aAlong;
    p.y += sin(uTime * 1.1 - u * 3.2) * 0.75 * u * u;
    p.y += aFin * sin(uTime * 0.9) * 0.35 * abs(p.z) * 0.4;
    vec4 w = modelMatrix * vec4(p, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vL = position;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const whaleFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN, vL;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 N = normalize(vN);
    float belly = smoothstep(0.1, -0.5, vL.y);
    float grooves = belly * (0.5 + 0.5 * sin(vL.z * 26.0));
    vec3 alb = mix(vec3(0.06, 0.09, 0.12), vec3(0.32, 0.36, 0.38), belly * 0.8) * (0.85 + 0.15 * grooves);
    alb *= 0.8 + 0.4 * fbm3(vL * 1.3);
    vec3 sp; vec3 light = lightAt(vW, N, 18.0, 0.2, sp);
    vec3 V = normalize(uCamPos - vW);
    float rim = pow(1.0 - abs(dot(N, V)), 3.0);
    vec3 col = alb * (light + 0.12) + sp + vec3(0.3, 0.6, 0.65) * rim * 0.25;
    gl_FragColor = vec4(fogged(col, vW), 1.0);
  }
`;

function whaleGeometry() {
  const L = 16;
  // profile: [t along body 0..1, radius]
  const prof = [[0, 0.02], [0.02, 0.55], [0.07, 1.05], [0.16, 1.45], [0.3, 1.6], [0.45, 1.45], [0.62, 1.0], [0.78, 0.55], [0.9, 0.3], [0.97, 0.18], [1.0, 0.12]];
  const pts = prof.map(([t, r]) => new THREE.Vector2(r, -t * L));
  const body = new THREE.LatheGeometry(pts, 28);
  body.rotateZ(-Math.PI / 2);                  // lathe axis -> X: head at x=0, tail at x=-L
  body.scale(1, 0.82, 1);
  body.translate(L * 0.5, 0, 0);               // centre the body; head toward +X
  const parts = [body];
  const fin = (x, z, sx, sz, rotY, rotX) => {
    const g = new THREE.SphereGeometry(1, 16, 8);
    g.scale(sx, 0.09, sz);
    g.rotateY(rotY); g.rotateX(rotX);
    g.translate(x, -0.55, z);
    return g;
  };
  parts.push(fin(L * 0.18, 2.2, 0.55, 2.4, -0.5, 0.25), fin(L * 0.18, -2.2, 0.55, 2.4, 0.5, -0.25));
  // flukes
  const fl = (side) => { const g = new THREE.SphereGeometry(1, 16, 8); g.scale(1.0, 0.08, 1.9); g.rotateY(side * 0.55); g.translate(-L * 0.5 - 0.6, 0, side * 1.5); return g; };
  parts.push(fl(1), fl(-1));
  const geos = parts.map((g) => g.toNonIndexed());
  geos.forEach((g, i) => {
    const pos = g.attributes.position;
    const along = new Float32Array(pos.count), finA = new Float32Array(pos.count);
    for (let k = 0; k < pos.count; k++) {
      along[k] = THREE.MathUtils.clamp((L * 0.5 - pos.getX(k)) / (L + 1.2), 0, 1);
      finA[k] = i === 1 || i === 2 ? Math.sign(pos.getZ(k)) : 0;
    }
    g.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    g.setAttribute('aFin', new THREE.BufferAttribute(finA, 1));
    if (g.attributes.uv) g.deleteAttribute('uv');
  });
  const merged = mergeGeometries(geos);
  merged.computeVertexNormals();
  return merged;
}

export class Whale {
  constructor(world) {
    this.world = world;
    this.mat = new THREE.ShaderMaterial({ vertexShader: whaleVert, fragmentShader: whaleFrag, uniforms: { ...world.shared } });
    this.mesh = new THREE.Mesh(whaleGeometry(), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    world.scene.add(this.mesh);
    this.t = -1; this.lastStart = -999; this.dur = 22;
    this.from = new THREE.Vector3(-46, -10.5, -9);
    this.to = new THREE.Vector3(46, -14.5, -14);
    this.mesh.scale.setScalar(1.15);
    this.onSing = null;
  }

  update(dt) {
    const w = this.world, depth = -w.camera.position.y;
    // Pass once when the diver first leaves the surface, then occasionally while in open water.
    if (this.t < 0 && depth > 5 && depth < 24 && w.time - this.lastStart > 75) {
      this.t = 0; this.lastStart = w.time;
      setTimeout(() => this.onSing?.(), 2500);
    }
    if (this.t < 0) { this.mesh.visible = false; return; }
    this.t += dt;
    const k = this.t / this.dur;
    if (k >= 1) { this.t = -1; this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const p = this.mesh.position.lerpVectors(this.from, this.to, k);
    p.y += Math.sin(k * Math.PI) * 2.5;
    const dir = new THREE.Vector3().subVectors(this.to, this.from).normalize();
    this.mesh.rotation.set(0, Math.atan2(-dir.z, dir.x), Math.sin(this.t * 0.35) * 0.06 - 0.08);
  }
}

// ---------------------------------------------------------------------------------------------
// Anglerfish: lurks in a dark corner of the hold. Only its lure is visible until the lantern finds
// it; then it lunges, jaws open, and slinks back. Clicking it reveals a secret.
// ---------------------------------------------------------------------------------------------
const anglerFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN, vL; varying float vKind;
  uniform float uReveal;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 N = normalize(vN);
    vec3 col;
    if (vKind > 2.5) {            // lure bulb
      float pulse = 0.7 + 0.3 * sin(uTime * 2.3);
      col = vec3(0.35, 0.95, 0.8) * (0.95 + uReveal * 0.5) * pulse;
    } else if (vKind > 1.5) {     // teeth & eyes
      vec3 sp; vec3 l = lightAt(vW, N, 60.0, 1.5, sp);
      col = vec3(0.85, 0.85, 0.78) * (l + 0.05) + sp;
    } else if (vKind > 0.5) {     // mouth interior
      col = vec3(0.25, 0.03, 0.04) * (0.3 + uReveal);
    } else {                      // mottled body
      vec3 alb = mix(vec3(0.10, 0.08, 0.07), vec3(0.24, 0.18, 0.14), fbm3(vL * 6.0));
      alb *= 0.7 + 0.3 * step(0.55, vnoise(vL * 22.0));
      vec3 sp; vec3 l = lightAt(vW, N, 30.0, 0.6, sp);
      vec3 V = normalize(uCamPos - vW);
      col = alb * l * 1.3 + sp + vec3(0.3, 0.9, 0.8) * pow(1.0 - abs(dot(N, V)), 3.0) * 0.15 * uReveal;
    }
    gl_FragColor = vec4(fogged(col, vW), 1.0);
  }
`;
const anglerVert = /* glsl */ `
  attribute float aKind;
  varying vec3 vW, vN, vL; varying float vKind;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vL = position; vKind = aKind;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

function tag(g, kind) {
  const n = g.toNonIndexed();
  if (n.attributes.uv) n.deleteAttribute('uv');
  n.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count).fill(kind), 1));
  return n;
}

function anglerParts() {
  // Faces +X. Upper head/body, a separate lower jaw (pivot at origin), and the lure on a stalk.
  const body = new THREE.SphereGeometry(0.5, 24, 16); body.scale(1.15, 0.85, 0.8);
  const tail = new THREE.ConeGeometry(0.28, 0.6, 12); tail.rotateZ(Math.PI / 2); tail.translate(-0.75, 0.05, 0);
  const fin = new THREE.SphereGeometry(0.3, 10, 6); fin.scale(0.5, 1.0, 0.08); fin.translate(-1.05, 0.05, 0);
  const eyeL = new THREE.SphereGeometry(0.035, 10, 8); eyeL.translate(0.36, 0.24, 0.27);
  const eyeR = eyeL.clone(); eyeR.translate(0, 0, -0.52);
  const upperTeeth = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - 0.5) * 2.2;
    const t = new THREE.ConeGeometry(0.025, 0.14, 5); t.rotateX(Math.PI); t.translate(0.5 * Math.cos(a) * 0.95, -0.06, 0.42 * Math.sin(a));
    upperTeeth.push(tag(t, 2));
  }
  const head = mergeGeometries([tag(body, 0), tag(tail, 0), tag(fin, 0), tag(eyeL, 2), tag(eyeR, 2), ...upperTeeth]);

  const jawShell = new THREE.SphereGeometry(0.5, 20, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
  jawShell.scale(1.2, 0.55, 0.82);
  const mouth = new THREE.CircleGeometry(0.48, 20); mouth.rotateX(-Math.PI / 2); mouth.scale(1.15, 1, 0.8); mouth.translate(0, 0.005, 0);
  const lowerTeeth = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 10 - 0.5) * 2.4;
    const t = new THREE.ConeGeometry(0.03, 0.18, 5); t.translate(0.55 * Math.cos(a), 0.08, 0.4 * Math.sin(a));
    lowerTeeth.push(tag(t, 2));
  }
  const jaw = mergeGeometries([tag(jawShell, 0), tag(mouth, 1), ...lowerTeeth]);
  jaw.translate(0.42, 0, 0); // pivot at the hinge (back of the mouth)

  const stalkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.15, 0.38, 0), new THREE.Vector3(0.35, 0.85, 0), new THREE.Vector3(0.75, 1.0, 0), new THREE.Vector3(0.98, 0.78, 0)]);
  const stalk = tag(new THREE.TubeGeometry(stalkCurve, 20, 0.018, 6), 0);
  const bulb = new THREE.SphereGeometry(0.07, 14, 10); bulb.translate(0.98, 0.72, 0);
  const lure = mergeGeometries([stalk, tag(bulb, 3)]);
  return { head, jaw, lure };
}

export class Angler {
  constructor(world, wreck) {
    this.world = world; this.wreck = wreck;
    const { head, jaw, lure } = anglerParts();
    this.mat = new THREE.ShaderMaterial({ vertexShader: anglerVert, fragmentShader: anglerFrag, uniforms: { ...world.shared, uReveal: { value: 0 } } });
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.head = new THREE.Mesh(head, this.mat);
    this.jawPivot = new THREE.Group(); this.jawPivot.position.set(-0.42, -0.08, 0);
    this.jaw = new THREE.Mesh(jaw, this.mat);
    this.jawPivot.add(this.jaw);
    this.lurePivot = new THREE.Group(); this.lurePivot.position.set(0.15, 0.38, 0);
    this.lure = new THREE.Mesh(lure, this.mat); this.lure.position.set(-0.15, -0.38, 0);
    this.lurePivot.add(this.lure);
    this.body.add(this.head, this.jawPivot, this.lurePivot);
    this.group.add(this.body);
    this.group.scale.setScalar(0.95);
    // Hide in the starboard corner of the hold beside the porthole, facing the diver.
    // On portrait phones the room is seen through a narrow slice, so it lurks closer to the porthole there.
    this.home = world.mobile && innerWidth < innerHeight ? wreck.B(7.95, 1.45, -0.15) : wreck.B(7.85, 2.3, -0.7);
    this.group.position.copy(this.home);
    this.group.lookAt(wreck.B(5.5, 1.4, -0.9));
    this.group.rotateY(-Math.PI / 2 + 0.75); // lookAt points +Z at the target; the model faces +X; turn to a 3/4 profile
    world.scene.add(this.group);
    for (const m of [this.head, this.jaw, this.lure]) { m.frustumCulled = false; m.userData.hit = 'angler'; }
    this.targets = [this.head, this.jaw, this.lure];
    this.reveal = 0; this.lunge = 0; this.lungeT = -1; this.found = false;
    this.lureWorld = new THREE.Vector3();
    this.t = 0;
  }

  pick() {
    if (this.world.shared.uLantern.value < 0.3) return null;
    const hits = this.world.ray.intersectObjects(this.targets, false);
    if (!hits.length || hits[0].distance > 10) return null;
    return { name: 'angler', point: hits[0].point };
  }

  // Is the lantern beam currently on the fish?
  lit() {
    const c = this.group.position;
    return this.world.ray.ray.distanceToPoint(c) < 0.9 && this.world.camera.position.distanceTo(c) < 9;
  }

  trigger() { if (this.lungeT < 0) this.lungeT = 0; }

  update(dt) {
    this.t += dt;
    const near = this.world.camera.position.distanceTo(this.home) < 14;
    this.group.visible = near;
    if (!near) return;
    if (this.lit()) this.trigger();
    // lunge: snap forward with jaws wide for ~1.4 s, then slink back
    let jawOpen = 0.12 + 0.06 * Math.sin(this.t * 1.3), fwd = 0;
    if (this.lungeT >= 0) {
      this.lungeT += dt;
      const k = this.lungeT;
      const out = k < 0.25 ? k / 0.25 : k < 1.4 ? 1 : Math.max(0, 1 - (k - 1.4) / 1.2);
      fwd = out * 0.55; jawOpen = 0.12 + out * 0.75;
      this.reveal = Math.max(this.reveal, out);
      if (k > 4.5) this.lungeT = -1; // cooldown before it can be startled again
    }
    this.reveal = Math.max(0, this.reveal - dt * 0.35);
    this.mat.uniforms.uReveal.value = this.reveal;
    this.jawPivot.rotation.z = -jawOpen;
    this.body.position.set(fwd + Math.sin(this.t * 0.8) * 0.03, Math.sin(this.t * 0.6) * 0.04, 0);
    this.lurePivot.rotation.z = Math.sin(this.t * 1.1) * 0.12;
    this.lurePivot.rotation.x = Math.sin(this.t * 0.7) * 0.15;
    this.lure.updateMatrixWorld();
    this.lureWorld.set(0.98, 0.72, 0).applyMatrix4(this.lure.matrixWorld);
    const s = this.world.shared;
    s.uLurePos.value.copy(this.lureWorld);
    s.uLure.value = (0.7 + 0.3 * Math.sin(this.t * 2.3)) * (1 + this.reveal * 0.6);
  }
}
