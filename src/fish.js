import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE, LIGHTING } from './world.js';

const fishVert = /* glsl */ `
  attribute float aSeed;
  varying vec3 vW, vN, vL; varying float vSeed;
  uniform float uTime;
  void main(){
    vec3 p = position;
    float sw = sin(uTime * 10.0 + aSeed * 40.0 + p.x * 7.0);
    p.z += sw * 0.1 * smoothstep(0.35, -0.8, p.x);
    mat4 m = modelMatrix * instanceMatrix;
    vec4 w = m * vec4(p, 1.0);
    vW = w.xyz; vN = normalize(mat3(m) * normal); vL = position; vSeed = aSeed;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const fishFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN, vL; varying float vSeed;
  uniform vec3 uTint;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 N = normalize(vN);
    float back = smoothstep(-0.02, 0.12, vL.y);
    vec3 alb = mix(vec3(0.72, 0.8, 0.84), uTint * 0.45, back);
    alb *= 0.9 + 0.2 * sin(vL.x * 30.0);
    vec3 sp; vec3 light = lightAt(vW, N, 30.0, 0.9, sp);
    vec3 V = normalize(uCamPos - vW);
    float fres = pow(1.0 - abs(dot(N, V)), 2.0);
    vec3 sky = vec3(0.25, 0.55, 0.6) * (0.5 + 0.5 * N.y) * uSurface * (0.6 + 0.4 * smoothstep(-40.0, -2.0, vW.y));
    vec3 col = alb * (light + sky) + sp + vec3(0.5, 0.85, 0.95) * fres * 0.35 * uSurface;
    gl_FragColor = vec4(fogged(col, vW), 1.0);
  }
`;

function fishGeometry() {
  const body = new THREE.SphereGeometry(0.5, 10, 6);
  body.scale(1, 0.34, 0.14);
  const tail = new THREE.BufferGeometry();
  const tp = new Float32Array([-0.42, 0, 0, -0.78, 0.24, 0, -0.78, -0.24, 0, -0.42, 0, 0, -0.78, -0.24, 0, -0.78, 0.24, 0]);
  tail.setAttribute('position', new THREE.BufferAttribute(tp, 3));
  tail.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1]), 3));
  tail.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(12), 2));
  return mergeGeometries([body.toNonIndexed(), tail]);
}

// A boids school orbiting an anchor; flees the cursor ray and scatters on sonar pings.
export class School {
  constructor(world, { count = 140, anchor, radius = 3, size = 0.42, tint = [0.2, 0.45, 0.6] }) {
    this.world = world; this.n = count; this.anchor = anchor.clone(); this.radius = radius;
    this.pos = new Float32Array(count * 3); this.vel = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = Math.random() * radius;
      const a = Math.random() * Math.PI * 2;
      this.pos[i * 3] = anchor.x + Math.cos(a) * r;
      this.pos[i * 3 + 1] = anchor.y + (Math.random() - 0.5) * radius * 0.6;
      this.pos[i * 3 + 2] = anchor.z + Math.sin(a) * r;
      this.vel[i * 3] = -Math.sin(a) * 1.5; this.vel[i * 3 + 2] = Math.cos(a) * 1.5;
      this.size[i] = size * (0.75 + Math.random() * 0.5);
      seeds[i] = Math.random();
    }
    const geo = fishGeometry();
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: fishVert, fragmentShader: fishFrag, side: THREE.DoubleSide,
      uniforms: { ...world.shared, uTint: { value: new THREE.Color(...tint) } },
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    world.scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3();
    this._x = new THREE.Vector3(1, 0, 0); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this.t = Math.random() * 10;
    this.scare = 0;
  }

  update(dt) {
    const cam = this.world.camera.position;
    const far = cam.distanceTo(this.anchor) > 32;
    this.mesh.visible = !far;
    if (far) return;
    this.t += dt;
    const P = this.pos, V = this.vel, n = this.n;
    const ax = this.anchor.x + Math.cos(this.t * 0.22) * this.radius * 0.8;
    const ay = this.anchor.y + Math.sin(this.t * 0.37) * this.radius * 0.18;
    const az = this.anchor.z + Math.sin(this.t * 0.22) * this.radius * 0.5;
    // school average velocity for alignment
    let mvx = 0, mvy = 0, mvz = 0;
    for (let i = 0; i < n; i++) { mvx += V[i * 3]; mvy += V[i * 3 + 1]; mvz += V[i * 3 + 2]; }
    mvx /= n; mvy /= n; mvz /= n;
    const ray = this.world.ray.ray, ro = ray.origin, rd = ray.direction;
    const ping = this.world.ping, pingOn = ping.age < 0.35;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      let x = P[i3], y = P[i3 + 1], z = P[i3 + 2];
      let fx = (ax - x) * 0.55, fy = (ay - y) * 0.9, fz = (az - z) * 0.55;
      fx += (mvx - V[i3]) * 0.6; fy += (mvy - V[i3 + 1]) * 0.6; fz += (mvz - V[i3 + 2]) * 0.6;
      // swirl around the anchor so the school keeps circling
      fx += -(z - az) * 0.12; fz += (x - ax) * 0.12;
      // separation from a few neighbours
      for (let k = 1; k <= 10; k++) {
        const j3 = ((i + k * 7 + ((this.t * 3) | 0)) % n) * 3;
        const dx = x - P[j3], dy = y - P[j3 + 1], dz = z - P[j3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 0.8 && d2 > 1e-5) { const s = (0.8 - d2) * 9; fx += dx * s; fy += dy * s; fz += dz * s; }
      }
      // flee the cursor ray
      const tx = x - ro.x, ty = y - ro.y, tz = z - ro.z;
      const tt = tx * rd.x + ty * rd.y + tz * rd.z;
      if (tt > 0) {
        const cx = tx - rd.x * tt, cy = ty - rd.y * tt, cz = tz - rd.z * tt;
        const cd = Math.sqrt(cx * cx + cy * cy + cz * cz);
        const R = 1.9;
        if (cd < R) { const s = ((R - cd) / R) * 28 / (cd + 0.05); fx += cx * s; fy += cy * s; fz += cz * s; }
      }
      // sonar ping blast
      if (pingOn) {
        const px = x - ping.world.x, py = y - ping.world.y, pz = z - ping.world.z;
        const pd = Math.sqrt(px * px + py * py + pz * pz) + 0.3;
        if (pd < 7) { const s = (7 - pd) * 9 / pd; fx += px * s; fy += py * s; fz += pz * s; }
      }
      let vx = V[i3] + fx * dt, vy = V[i3 + 1] + fy * dt, vz = V[i3 + 2] + fz * dt;
      // ease back toward cruising speed so the school never spins itself apart; allow bursts when startled
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
      let k = 1 + ((1.7 - sp) / sp) * Math.min(1, dt * 1.5);
      if (sp * k > 5.5) k = 5.5 / sp;
      vx *= k; vy *= k; vz *= k;
      V[i3] = vx; V[i3 + 1] = vy; V[i3 + 2] = vz;
      x += vx * dt; y += vy * dt; z += vz * dt;
      P[i3] = x; P[i3 + 1] = y; P[i3 + 2] = z;
      this._v.set(vx, vy * 0.6, vz).normalize();
      this._q.setFromUnitVectors(this._x, this._v);
      this._s.setScalar(this.size[i]);
      this._m.compose(this._p.set(x, y, z), this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
