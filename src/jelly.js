import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE, LIGHTING } from './world.js';

// Bioluminescent jellyfish: instanced bells + ribbon tentacles, additive glow.
// Touching one with the cursor lights it up; clicking makes it flare and dart away.

const bellVert = /* glsl */ `
  attribute vec4 aJelly;   // x phase, y hue, z glow (dynamic), w size
  varying vec3 vN, vW, vL; varying float vHue, vGlow, vPulse;
  uniform float uTime;
  void main(){
    float c = 0.5 + 0.5 * sin(uTime * 1.7 + aJelly.x * 6.283);
    vec3 p = position;
    float rim = 1.0 - clamp(p.y, 0.0, 1.0);
    p.xz *= 1.0 - 0.22 * c * rim;
    p.y *= 1.0 + 0.14 * c;
    mat4 m = modelMatrix * instanceMatrix;
    vec4 w = m * vec4(p, 1.0);
    vW = w.xyz; vN = normalize(mat3(m) * normal); vL = p;
    vHue = aJelly.y; vGlow = aJelly.z; vPulse = c;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const tentVert = /* glsl */ `
  attribute vec4 aJelly;
  varying vec3 vN, vW, vL; varying float vHue, vGlow, vPulse;
  uniform float uTime;
  void main(){
    vec3 p = position;
    float t = clamp(-p.y / 2.4, 0.0, 1.0);
    p.x += sin(uTime * 2.2 + p.y * 2.6 + aJelly.x * 9.0 + p.z * 3.0) * 0.22 * t;
    p.z += cos(uTime * 1.8 + p.y * 2.1 + aJelly.x * 7.0 + p.x * 3.0) * 0.18 * t;
    mat4 m = modelMatrix * instanceMatrix;
    vec4 w = m * vec4(p, 1.0);
    vW = w.xyz; vN = vec3(0.0, 1.0, 0.0); vL = vec3(t);
    vHue = aJelly.y; vGlow = aJelly.z; vPulse = 0.0;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const jellyFrag = (tentacle) => /* glsl */ `
  precision highp float;
  varying vec3 vN, vW, vL; varying float vHue, vGlow, vPulse;
  ${NOISE}
  ${LIGHTING}
  vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
  void main(){
    vec3 base = mix(vec3(0.35, 0.85, 1.0), hue(vHue), 0.55);
    float glow = 0.35 + vGlow * 2.6;
    float fade = 1.0 - fogAmt(vW) * 0.85;
    ${tentacle ? `
      float a = (1.0 - vL.x) * 0.55;
      vec3 col = base * a * glow * 0.6;
    ` : `
      vec3 N = normalize(vN); vec3 V = normalize(uCamPos - vW);
      float fres = pow(1.0 - abs(dot(N, V)), 2.2);
      float veins = 0.5 + 0.5 * sin(atan(vL.z, vL.x) * 8.0);
      float rimGlow = smoothstep(0.35, 0.0, vL.y);
      vec3 col = base * (0.08 + fres * 0.9 + rimGlow * 0.5 * (0.6 + 0.4 * vPulse) + veins * 0.06) * glow;
      col += vec3(1.0) * pow(fres, 6.0) * 0.25 * glow;
    `}
    gl_FragColor = vec4(col * fade, 1.0);
  }
`;

function tentacleGeometry() {
  const parts = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const r = k % 2 ? 0.45 : 0.75;
    const len = k % 2 ? 2.6 : 1.8;
    const g = new THREE.PlaneGeometry(0.05, len, 1, 14);
    g.translate(0, -len / 2, 0);
    g.rotateY(a);
    g.translate(Math.cos(a) * r, 0.02, Math.sin(a) * r);
    parts.push(g);
  }
  const oral = new THREE.PlaneGeometry(0.16, 1.4, 1, 10); oral.translate(0, -0.7, 0);
  const oral2 = oral.clone().rotateY(Math.PI / 2);
  parts.push(oral, oral2);
  return mergeGeometries(parts);
}

export class Jellies {
  constructor(world, { count = 14, center, spread = new THREE.Vector3(3, 2.2, 2.5) }) {
    this.world = world; this.n = count; this.center = center.clone(); this.spread = spread;
    this.pos = []; this.vel = []; this.home = []; this.glow = new Float32Array(count); this.flare = new Float32Array(count);
    this.size = new Float32Array(count); this.tilt = [];
    const attr = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      this.pos.push(new THREE.Vector3(
        center.x + (Math.random() - 0.5) * spread.x * 2,
        center.y + (Math.random() - 0.5) * spread.y * 2,
        center.z + (Math.random() - 0.5) * spread.z * 2));
      this.vel.push(new THREE.Vector3());
      this.home.push(this.pos[i].clone());
      this.tilt.push(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4));
      this.size[i] = 0.32 + Math.random() * 0.4;
      attr.set([Math.random(), 0.45 + Math.random() * 0.4, 0, this.size[i]], i * 4);
    }
    this.attr = new THREE.InstancedBufferAttribute(attr, 4);
    this.attr.setUsage(THREE.DynamicDrawUsage);

    const bellGeo = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    bellGeo.setAttribute('aJelly', this.attr);
    const tentGeo = tentacleGeometry();
    tentGeo.setAttribute('aJelly', this.attr);
    const common = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
    this.bellMat = new THREE.ShaderMaterial({ ...common, vertexShader: bellVert, fragmentShader: jellyFrag(false), uniforms: { ...world.shared } });
    this.tentMat = new THREE.ShaderMaterial({ ...common, vertexShader: tentVert, fragmentShader: jellyFrag(true), uniforms: { ...world.shared } });
    this.bells = new THREE.InstancedMesh(bellGeo, this.bellMat, count);
    this.tents = new THREE.InstancedMesh(tentGeo, this.tentMat, count);
    for (const m of [this.bells, this.tents]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); world.scene.add(m); }
    this.hover = -1;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3();
    this._t = new THREE.Vector3();
    this.t = 0;
  }

  // Index of the jelly under the cursor ray, or -1.
  pick() {
    const ray = this.world.ray.ray;
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      const p = this._t.copy(this.pos[i]); p.y -= this.size[i] * 0.2;
      const along = this._t.clone().sub(ray.origin).dot(ray.direction);
      if (along < 0 || along > 30) continue;
      const d = ray.distanceToPoint(p);
      if (d < this.size[i] * (this.world.mobile ? 2.4 : 1.6) && along < bd) { bd = along; best = i; }
    }
    return best;
  }

  burst(i) {
    this.flare[i] = 1;
    const away = this.pos[i].clone().sub(this.world.camera.position).normalize();
    this.vel[i].addScaledVector(away, 2.5).add(new THREE.Vector3(0, 2.2, 0));
  }

  update(dt) {
    const far = this.world.camera.position.distanceTo(this.center) > 34;
    this.bells.visible = this.tents.visible = !far;
    if (far) return;
    this.t += dt;
    this.hover = this.pick();
    const ping = this.world.ping, pingOn = ping.age < 0.3;
    for (let i = 0; i < this.n; i++) {
      const p = this.pos[i], v = this.vel[i];
      const phase = this.attr.getX(i);
      // pulse-swim: a little lift on every contraction, then sink slowly
      const c = 0.5 + 0.5 * Math.sin(this.t * 1.7 + phase * 6.283);
      v.y += (c > 0.85 ? 0.9 : -0.2) * dt;
      // each jelly drifts around its own home spot, and keeps a little room from its neighbours
      const h = this.home[i];
      v.x += (h.x - p.x) * 0.08 * dt; v.y += (h.y - p.y) * 0.1 * dt; v.z += (h.z - p.z) * 0.08 * dt;
      for (let j = 0; j < this.n; j++) {
        if (j === i) continue;
        const q = this.pos[j];
        const dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d2 = dx * dx + dy * dy + dz * dz;
        const r = (this.size[i] + this.size[j]) * 1.4;
        if (d2 < r * r && d2 > 1e-4) { const k = (r - Math.sqrt(d2)) * 1.5 * dt; v.x += dx * k; v.y += dy * k; v.z += dz * k; }
      }
      v.x += Math.sin(this.t * 0.3 + i) * 0.05 * dt;
      if (pingOn) { const d = p.clone().sub(ping.world); const L = d.length(); if (L < 8) v.addScaledVector(d.normalize(), (8 - L) * 0.6 * dt); }
      v.multiplyScalar(Math.exp(-dt * 0.8));
      p.addScaledVector(v, dt);
      const target = (i === this.hover ? 1 : 0) + this.flare[i] * 1.6;
      this.glow[i] += (target - this.glow[i]) * (1 - Math.pow(0.02, dt));
      this.flare[i] = Math.max(0, this.flare[i] - dt * 0.7);
      this.attr.setZ(i, this.glow[i]);
      const tl = this.tilt[i];
      this._e.set(tl.x + v.z * 0.3, this.t * 0.1 + i, tl.z - v.x * 0.3);
      this._q.setFromEuler(this._e);
      this._s.setScalar(this.size[i]);
      this._m.compose(p, this._q, this._s);
      this.bells.setMatrixAt(i, this._m);
      this.tents.setMatrixAt(i, this._m);
    }
    this.attr.needsUpdate = true;
    this.bells.instanceMatrix.needsUpdate = true;
    this.tents.instanceMatrix.needsUpdate = true;
  }
}
