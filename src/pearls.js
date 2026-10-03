import * as THREE from 'three';
import { NOISE, LIGHTING, SEABED_Y } from './world.js';
import { seabedHeight } from './wreck.js';

// Five collectible pearls hidden along the dive. Each is an iridescent sphere with a soft twinkling
// halo so it can be spotted from a distance; clicking one sends it toward the diver and fills the
// counter in the header. Every visit starts a fresh hunt.

const pearlVert = /* glsl */ `
  varying vec3 vW, vN;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const pearlFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN;
  uniform float uHot;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 N = normalize(vN), V = normalize(uCamPos - vW);
    float ndv = max(dot(N, V), 0.0);
    // thin-film iridescence: hue shifts with viewing angle
    vec3 film = 0.5 + 0.5 * cos(6.283 * (vec3(0.0, 0.33, 0.67) + (1.0 - ndv) * 1.4 + uTime * 0.05));
    vec3 sp; vec3 l = lightAt(vW, N, 80.0, 2.0, sp);
    vec3 base = vec3(0.93, 0.91, 0.95);
    vec3 col = base * (l + 0.55) + film * pow(1.0 - ndv, 1.5) * 0.7 + sp + vec3(1.0) * pow(ndv, 24.0) * 0.6;
    col *= 1.0 + uHot * 0.6;
    gl_FragColor = vec4(mix(col, waterColor(gl_FragCoord.xy / uRes), fogAmt(vW) * 0.7), 1.0);
  }
`;
const haloVert = /* glsl */ `
  varying vec2 vUv;
  uniform float uScale;
  void main(){
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uScale;
    gl_Position = projectionMatrix * mv;
  }
`;
const haloFrag = /* glsl */ `
  precision mediump float;
  varying vec2 vUv;
  uniform float uTime, uSeed, uHot, uFade;
  void main(){
    vec2 p = vUv - 0.5;
    float r = length(p);
    float tw = 0.65 + 0.35 * sin(uTime * 2.2 + uSeed * 5.0) * sin(uTime * 0.9 + uSeed);
    float glow = exp(-r * 9.0) * (0.55 + uHot * 0.8) * tw;
    float star = (exp(-abs(p.x) * 70.0) + exp(-abs(p.y) * 70.0)) * exp(-r * 6.0) * 0.5 * tw;
    vec3 col = vec3(0.9, 0.92, 1.0) * (glow + star) * uFade;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function clamGeometry() {
  const lower = new THREE.SphereGeometry(0.32, 20, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
  lower.scale(1, 0.35, 1);
  const upper = new THREE.SphereGeometry(0.32, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  upper.scale(1, 0.35, 1);
  upper.translate(0, 0, 0.3); upper.rotateX(-1.05); upper.translate(0, 0.02, -0.3);
  return [lower, upper];
}
const clamFrag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    float rib = 0.5 + 0.5 * sin(atan(vW.x - floor(vW.x), vW.z - floor(vW.z)) * 40.0);
    vec3 alb = mix(vec3(0.42, 0.36, 0.3), vec3(0.62, 0.55, 0.48), rib) * (0.8 + 0.3 * fbm3(vW * 12.0));
    vec3 sp; vec3 l = lightAt(vW, N, 30.0, 0.5, sp);
    gl_FragColor = vec4(fogged(alb * l * 1.3 + sp, vW), 1.0);
  }
`;

export class Pearls {
  constructor(world, wreck, jellies) {
    this.world = world; this.jellies = jellies;
    this.found = new Set();
    this.onCollect = null;
    const W = (x, y, z) => new THREE.Vector3(x, y, z);
    const onSand = (bx, by, lift) => {
      const p = wreck.B(bx, by, 0);
      p.y = SEABED_Y + seabedHeight(p.x - wreck.root.position.x, p.z - wreck.root.position.z, wreck.ship.rotation.y) + lift;
      return p;
    };
    // id, where, and a short line for the toast
    this.items = [
      { id: 'jelly', pos: W(0, 0, 0), follow: 5, msg: 'Tangled in a jellyfish. Gentle hands.' },
      { id: 'clam', pos: onSand(5.5, 8.5, 0.16), clam: true, msg: 'Fresh from an open clam on the seabed.' },
      { id: 'boiler', pos: wreck.B(2.8, 1.25, -2.22), msg: 'Rolled under the boiler. Hot find.' },
      { id: 'shelf', pos: wreck.B(-9.05, -2.86, -0.6), msg: 'Shelved between the captain\'s books.' },
      { id: 'mast', pos: wreck.B(6.0, 0.3, 2.95), msg: 'Perched on top of the broken mast. Sharp eyes.' },
    ];
    const sphere = new THREE.SphereGeometry(0.07, 24, 16);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.items.forEach((it, i) => {
      it.mat = new THREE.ShaderMaterial({ vertexShader: pearlVert, fragmentShader: pearlFrag, uniforms: { ...world.shared, uHot: { value: 0 } } });
      it.mesh = new THREE.Mesh(sphere, it.mat);
      it.mesh.position.copy(it.pos);
      it.halo = new THREE.Mesh(quad, new THREE.ShaderMaterial({
        vertexShader: haloVert, fragmentShader: haloFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: world.shared.uTime, uSeed: { value: i * 1.7 }, uHot: { value: 0 }, uFade: { value: 1 }, uScale: { value: 0.7 } },
      }));
      it.halo.renderOrder = 8;
      it.group = new THREE.Group();
      it.group.add(it.mesh, it.halo);
      it.group.position.copy(it.pos); it.mesh.position.set(0, 0, 0);
      it.group.frustumCulled = false;
      world.scene.add(it.group);
      it.hot = 0; it.fly = -1;
      if (it.clam) {
        const [lo, up] = clamGeometry();
        const cm = new THREE.ShaderMaterial({ vertexShader: pearlVert, fragmentShader: clamFrag, uniforms: { ...world.shared }, side: THREE.DoubleSide });
        const clam = new THREE.Group();
        clam.add(new THREE.Mesh(lo, cm), new THREE.Mesh(up, cm));
        clam.position.copy(it.pos).add(new THREE.Vector3(0, -0.12, 0));
        // open side (+Z) faces the wreck-reveal viewpoint so the pearl is visible from above
        const look = wreck.B(16, 20, 0); look.y = clam.position.y;
        clam.lookAt(look);
        world.scene.add(clam);
      }
    });
    this._v = new THREE.Vector3();
  }

  get count() { return this.found.size; }

  pick() {
    const ray = this.world.ray.ray, touch = this.world.mobile ? 2.4 : 1;
    let best = null, bd = Infinity;
    for (const it of this.items) {
      if (it.taken || !it.group.visible) continue;
      const p = it.group.position;
      const along = this._v.copy(p).sub(ray.origin).dot(ray.direction);
      if (along < 0.2 || along > 32) continue;
      const tol = (0.14 + along * 0.014) * touch;   // forgiving at range, and much more so for fingers
      if (ray.distanceToPoint(p) < tol && along < bd) { bd = along; best = it; }
    }
    return best ? { name: 'pearl', point: best.group.position.clone(), item: best } : null;
  }

  collect(it) {
    if (it.taken) return;
    it.taken = true; it.fly = 0;
    it.from = it.group.position.clone();
    this.found.add(it.id);
    this.onCollect?.(it, this.found.size, this.items.length);
  }

  update(dt, hover) {
    const cam = this.world.camera;
    const t = this.world.time;
    for (const it of this.items) {
      if (it.fly >= 0) {
        // swoop toward the diver, shrink, and vanish
        it.fly += dt / 0.9;
        const k = Math.min(1, it.fly), e = k * k * (3 - 2 * k);
        const target = this._v.copy(cam.position).add(new THREE.Vector3(0, 0.25, 0).applyQuaternion(cam.quaternion))
          .add(new THREE.Vector3(0.6, 0.35, -1).applyQuaternion(cam.quaternion));
        it.group.position.lerpVectors(it.from, target, e);
        it.group.scale.setScalar(1 + Math.sin(k * Math.PI) * 1.5 - k * 0.9);
        it.halo.material.uniforms.uHot.value = 1.5;
        if (k >= 1) { it.fly = -1; it.group.visible = false; }
        continue;
      }
      if (it.taken) continue;
      if (it.follow !== undefined && this.jellies) {
        const j = this.jellies.pos[it.follow], s = this.jellies.size[it.follow];
        it.group.position.set(j.x, j.y + s * 0.35, j.z);
      } else {
        it.group.position.y = it.pos.y + Math.sin(t * 1.3 + it.pos.x) * 0.015;
      }
      const near = cam.position.distanceTo(it.group.position) < 36;
      it.group.visible = near;
      const want = hover && hover.item === it ? 1 : 0;
      it.hot += (want - it.hot) * (1 - Math.pow(0.001, dt));
      it.mat.uniforms.uHot.value = it.hot;
      it.halo.material.uniforms.uHot.value = it.hot;
      it.group.scale.setScalar(1 + it.hot * 0.35);
    }
  }
}
