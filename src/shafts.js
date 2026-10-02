import * as THREE from 'three';
import { NOISE, LIGHTING } from './world.js';

// Volumetric-looking sunlight beams: open cones drawn additively, brightest where you look through
// their thickest part, streaked by slow noise, faded at both ends and near the camera.
const vert = /* glsl */ `
  varying vec3 vW, vN; varying vec2 vUv;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const frag = /* glsl */ `
  precision highp float;
  varying vec3 vW, vN; varying vec2 vUv;
  uniform float uStrength, uSeed;
  ${NOISE}
  ${LIGHTING}
  void main(){
    vec3 V = normalize(uCamPos - vW);
    float core = pow(abs(dot(normalize(vN), V)), 1.6);
    float ends = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
    float streak = 0.55 + 0.45 * vnoise(vec3(vUv.x * 18.0 + uSeed, vUv.y * 3.0 + uTime * 0.12, uTime * 0.05));
    float flicker = 0.85 + 0.15 * sin(uTime * 0.7 + uSeed * 3.0);
    float near = smoothstep(1.5, 7.0, distance(vW, uCamPos));
    float far = 1.0 - fogAmt(vW) * 0.6;
    float a = core * ends * streak * flicker * near * far * uStrength;
    gl_FragColor = vec4(vec3(0.42, 0.82, 0.86) * a, 1.0);
  }
`;

export class Shafts {
  // base: world point on the seabed the main beam lands on; dir: direction toward the surface
  constructor(world, base, dir) {
    this.world = world;
    this.group = new THREE.Group();
    this.mats = [];
    const beams = [
      { off: [0, 0, 0], rBot: 6.0, rTop: 3.2, len: 40, k: 0.20 },
      { off: [-9, 0, 3], rBot: 2.4, rTop: 1.2, len: 38, k: 0.14 },
      { off: [8, 0, -4], rBot: 3.0, rTop: 1.6, len: 36, k: 0.12 },
      { off: [2, 0, 7], rBot: 1.6, rTop: 0.9, len: 34, k: 0.10 },
    ];
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    beams.forEach((b, i) => {
      const g = new THREE.CylinderGeometry(b.rTop, b.rBot, b.len, 40, 1, true);
      g.translate(0, b.len / 2, 0);
      const m = new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { ...world.shared, uStrength: { value: b.k }, uSeed: { value: i * 7.3 } },
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.quaternion.copy(q);
      mesh.position.copy(base).add(new THREE.Vector3(...b.off)).addScaledVector(dir, -2);
      mesh.renderOrder = 6;
      this.group.add(mesh);
      this.mats.push({ m, k: b.k });
    });
    world.scene.add(this.group);

    // The main beam also lights whatever stands inside it (see shaftAt in LIGHTING).
    const s = world.shared;
    s.uShaftA.value.copy(base);
    s.uShaftD.value.copy(dir);
    s.uShaftR.value = 5.2;
    s.uShaftOn.value = 1;
  }

  update() {
    // Beams fade in as you descend into the wreck site.
    const depth = -this.world.camera.position.y;
    const on = THREE.MathUtils.smoothstep(depth, 8, 24);
    this.group.visible = on > 0.01;
    for (const { m, k } of this.mats) m.uniforms.uStrength.value = k * on;
  }
}
