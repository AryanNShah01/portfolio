import * as THREE from 'three';

// Shared GLSL helpers for every lit material in the scene.
export const NOISE = /* glsl */ `
  float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash31(i), hash31(i+vec3(1,0,0)), f.x), mix(hash31(i+vec3(0,1,0)), hash31(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash31(i+vec3(0,0,1)), hash31(i+vec3(1,0,1)), f.x), mix(hash31(i+vec3(0,1,1)), hash31(i+vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm3(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
  float caustic(vec2 p, float t){
    float c = 0.0;
    for (int i = 0; i < 3; i++) {
      p += vec2(sin(p.y * 1.7 + t * 0.6), cos(p.x * 1.3 - t * 0.5)) * 0.35;
      c += abs(sin(p.x * 2.0) * sin(p.y * 2.0));
    }
    return pow(c / 3.0, 3.0);
  }
`;


// Base water colour for a screen position at the current camera depth. The background draws it,
// and fog blends geometry toward the very same value, so distant ground never shows an edge.
export const WATER = /* glsl */ `
  uniform float uWaterDepth, uWaterAspect, uWaterLook, uTime;
  uniform vec2 uRes;
  vec3 waterColor(vec2 uv){
    vec2 p = (uv - 0.5) * vec2(uWaterAspect, 1.0);
    vec3 surf = vec3(0.09, 0.46, 0.55);
    vec3 mid  = vec3(0.02, 0.15, 0.25);
    vec3 deep = vec3(0.010, 0.035, 0.060);
    float dpt = clamp(uWaterDepth - (uv.y - 0.5) * 0.12 * (1.0 - uWaterDepth), 0.0, 1.0);
    vec3 col = mix(surf, mid, smoothstep(0.0, 0.4, dpt));
    col = mix(col, deep, smoothstep(0.35, 0.8, dpt));
    col *= mix(0.82, 1.18, uv.y + uWaterLook * 0.3);
    // god rays (needs NOISE included first)
    float ang = atan(p.x, 1.1 - p.y);
    float rays = pow(vnoise(vec3(ang * 9.0 + uTime * 0.05, uTime * 0.08, 0.0)), 2.2) * smoothstep(-0.3, 0.5, p.y + 0.3);
    col += vec3(0.35, 0.8, 0.85) * rays * 0.32 * (1.0 - smoothstep(0.0, 0.6, uWaterDepth));
    float shallow = 1.0 - smoothstep(0.0, 0.3, uWaterDepth);
    if (shallow > 0.0) col += vec3(0.3, 0.75, 0.8) * caustic(p * 3.0 + vec2(0.0, uWaterDepth * 6.0), uTime) * 0.45 * shallow * (0.4 + 0.6 * uv.y);
    col *= 1.0 - dot(p, p) * 0.5;
    return col;
  }
`;

// Lantern + fog lighting shared by wreck, seabed and fish.
export const LIGHTING = /* glsl */ `
  ${WATER}
  uniform vec3 uLanternPos, uLanternDir, uCamPos, uFogColor;
  uniform float uLantern, uFogDensity, uSurface, uShaftR, uShaftOn;
  uniform vec3 uShaftA, uShaftD, uLurePos, uLanternColor;
  uniform float uLure;
  // Sunlight column falling onto the wreck: light inside a slanted cylinder, rippled by caustics.
  float shaftAt(vec3 W){
    vec3 rel = W - uShaftA;
    float along = dot(rel, uShaftD);
    float dist = length(rel - uShaftD * along);
    float r = uShaftR * (1.0 + 0.08 * sin(uTime * 0.4 + along * 0.2));
    return smoothstep(r, r * 0.35, dist) * uShaftOn;
  }
  vec3 lightAt(vec3 W, vec3 N, float shininess, float specAmt, out vec3 specOut){
    vec3 amb = vec3(0.06, 0.13, 0.15) * (0.5 + 0.5 * N.y);
    float c = caustic(W.xz * 0.45, uTime) * smoothstep(0.2, 1.0, N.y);
    float sky = max(dot(N, normalize(vec3(0.35, 1.0, 0.45))), 0.0);
    vec3 light = amb + (vec3(0.12, 0.34, 0.36) * c * 0.6 + vec3(0.12, 0.28, 0.3) * sky) * uSurface;
    float sh = shaftAt(W);
    if (sh > 0.0) {
      float sc = caustic(W.xz * 0.6 + uShaftD.xz * W.y * 0.6, uTime * 0.8);
      float facing = max(dot(N, uShaftD), 0.0) * 0.8 + 0.2;
      light += vec3(0.30, 0.62, 0.66) * sh * facing * (0.55 + sc * 1.6);
    }
    // anglerfish lure: a small cold-green point light
    vec3 lr = uLurePos - W; float ld = length(lr);
    light += vec3(0.25, 0.95, 0.75) * uLure * max(dot(N, lr / max(ld, 1e-3)), 0.0) * 0.35 / (1.0 + ld * ld * 2.5);
    vec3 Lv = uLanternPos - W; float d = length(Lv); vec3 L = Lv / max(d, 1e-3);
    float cone = smoothstep(0.82, 0.95, dot(-L, uLanternDir));
    float att = 1.0 / (1.0 + 0.05 * d * d);
    float diff = max(dot(N, L), 0.0);
    float fill = 0.35 / (1.0 + 0.3 * d * d);
    vec3 lc = uLanternColor * uLantern;
    light += lc * diff * (cone * 2.6 * att + fill);
    vec3 V = normalize(uCamPos - W); vec3 H = normalize(L + V);
    specOut = lc * pow(max(dot(N, H), 0.0), shininess) * specAmt * (cone * att * 1.6 + fill);
    return light;
  }
  float fogAmt(vec3 W){ float d = distance(W, uCamPos) * uFogDensity; return 1.0 - exp(-d * d * 0.6 - d * 0.5); }
  vec3 fogged(vec3 col, vec3 W){
    return mix(col, waterColor(gl_FragCoord.xy / uRes), fogAmt(W));
  }
`;

const bgVert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }`;

// Full-screen water column behind everything: depth gradient, god rays, caustics, sonar ping ring, grain.
const bgFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uPointer;
  ${NOISE}
  ${WATER}
  void main(){
    vec2 uv = vUv;
    float uDepth = uWaterDepth, uAspect = uWaterAspect;
    vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
    vec3 col = waterColor(uv);


    float dc = length(p - uPointer * vec2(uAspect, 1.0) * 0.5);
    col += vec3(0.2, 0.55, 0.65) * smoothstep(0.35, 0.0, dc) * 0.05;

    col += (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.025;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Sonar ping ring: a full-screen additive overlay drawn last, so the seabed and wreck never cut it off.
const pingFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec4 uPing;   // xy screen ndc, z age 0..1, w strength
  uniform float uAspect;
  void main(){
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
    float dp = length(p - uPing.xy * vec2(uAspect, 1.0) * 0.5);
    float r = uPing.z * 1.4;
    float fade = (1.0 - uPing.z) * uPing.w;
    float ring = exp(-abs(dp - r) * 60.0) * fade;
    float wake = smoothstep(r, r - 0.18, dp) * step(dp, r) * 0.08 * fade;
    gl_FragColor = vec4(vec3(0.4, 0.95, 1.0) * (ring * 0.6 + wake), 1.0);
  }
`;

// Marine snow: stateless points wrapped in a box around the camera; the cursor ray parts them.
const snowVert = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime, uPx;
  uniform vec3 uCam, uSpan, uRayO, uRayD;
  varying float vAlpha;
  void main(){
    vec3 drift = vec3(sin(uTime * 0.2 + aSeed.w * 30.0) * 0.4, -uTime * 0.15 * (0.4 + aSeed.w), cos(uTime * 0.17 + aSeed.w * 20.0) * 0.4);
    vec3 rel = mod(aSeed.xyz * uSpan - uCam + drift, uSpan) - uSpan * 0.5;
    vec3 pos = uCam + rel;
    vec3 toP = pos - uRayO; vec3 cl = uRayO + uRayD * dot(toP, uRayD); vec3 away = pos - cl;
    float push = smoothstep(1.6, 0.0, length(away));
    pos += normalize(away + 1e-4) * push * 0.9;
    vec4 mv = viewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (0.5 + aSeed.w * 1.6) * uPx * (12.0 / -mv.z);
    vec3 e = abs(rel / (uSpan * 0.5));
    float edge = 1.0 - smoothstep(0.7, 1.0, max(e.x, max(e.y, e.z)));
    vAlpha = (0.2 + 0.5 * aSeed.w) * edge;
  }
`;
const snowFrag = /* glsl */ `
  precision mediump float;
  varying float vAlpha;
  void main(){ float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vAlpha; gl_FragColor = vec4(vec3(0.75, 0.92, 1.0) * a, a); }
`;

const fullTri = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  return g;
};

export const SEABED_Y = -38;

export class World {
  constructor(canvas, opts = {}) {
    // Phones: no MSAA and a lower pixel-ratio ceiling; adaptive quality takes it from there.
    this.mobile = !!opts.mobile;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.mobile, powerPreference: 'high-performance', stencil: false });
    this.renderer.setClearColor(0x02060d, 1);
    this.maxDpr = Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    this.dpr = Math.min(this.maxDpr, this.mobile ? 1.25 : 1.5);
    this.quality = 1;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 160);
    this.pointer = new THREE.Vector2();
    this.pointerS = new THREE.Vector2();
    this.ray = new THREE.Raycaster();
    this.time = 0;
    this.ping = { pos: new THREE.Vector2(), age: 1, strength: 0, world: new THREE.Vector3() };

    // Uniforms shared by all lit materials (same objects, so updates propagate).
    this.shared = {
      uTime: { value: 0 }, uLanternPos: { value: new THREE.Vector3() }, uLanternDir: { value: new THREE.Vector3(0, 0, -1) },
      uLantern: { value: 0 }, uCamPos: { value: new THREE.Vector3() }, uFogColor: { value: new THREE.Color(0.012, 0.04, 0.065) },
      uFogDensity: { value: 0.03 }, uSurface: { value: 1 },
      uShaftA: { value: new THREE.Vector3() }, uShaftD: { value: new THREE.Vector3(0, 1, 0) }, uShaftR: { value: 1 }, uShaftOn: { value: 0 },
      uLurePos: { value: new THREE.Vector3(0, -999, 0) }, uLure: { value: 0 },
      uLanternColor: { value: new THREE.Color(1.0, 0.86, 0.62) },
      uWaterDepth: { value: 0 }, uWaterAspect: { value: 1 }, uWaterLook: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
    };

    this.bgMat = new THREE.ShaderMaterial({
      vertexShader: bgVert, fragmentShader: bgFrag, depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uPointer: { value: new THREE.Vector2() },
        uWaterDepth: this.shared.uWaterDepth, uWaterAspect: this.shared.uWaterAspect, uWaterLook: this.shared.uWaterLook, uRes: this.shared.uRes,
      },
    });
    const bg = new THREE.Mesh(fullTri(), this.bgMat);
    bg.frustumCulled = false; bg.renderOrder = -10;
    this.scene.add(bg);

    this.pingMat = new THREE.ShaderMaterial({
      vertexShader: bgVert, fragmentShader: pingFrag, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPing: { value: new THREE.Vector4(0, 0, 1, 0) }, uAspect: this.shared.uWaterAspect },
    });
    this.pingMesh = new THREE.Mesh(fullTri(), this.pingMat);
    this.pingMesh.frustumCulled = false; this.pingMesh.renderOrder = 100; this.pingMesh.visible = false;
    this.scene.add(this.pingMesh);

    this.MAX_SNOW = 7000;
    const seeds = new Float32Array(this.MAX_SNOW * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.MAX_SNOW * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.snowGeo = g;
    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: snowVert, fragmentShader: snowFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 }, uPx: { value: 1 }, uCam: { value: new THREE.Vector3() }, uSpan: { value: new THREE.Vector3(26, 20, 26) },
        uRayO: { value: new THREE.Vector3() }, uRayD: { value: new THREE.Vector3(0, 0, -1) },
      },
    });
    const snow = new THREE.Points(g, this.snowMat);
    snow.frustumCulled = false; snow.renderOrder = 5;
    this.scene.add(snow);

    this.setQuality(this.mobile ? 0.5 : 1);
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    }, { passive: true });
  }

  setQuality(q) {
    this.quality = q;
    this.snowGeo.setDrawRange(0, Math.floor(this.MAX_SNOW * (0.35 + 0.65 * q)));
  }

  setDpr(v) {
    this.dpr = Math.max(0.6, Math.min(v, this.maxDpr));
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.snowMat.uniforms.uPx.value = this.dpr;
    this.renderer.getDrawingBufferSize(this.shared.uRes.value);
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.shared.uWaterAspect.value = this.camera.aspect;
    this.setDpr(this.dpr);
  }

  firePing(ndc, worldPoint) {
    this.ping.pos.copy(ndc); this.ping.age = 0; this.ping.strength = 1; this.ping.world.copy(worldPoint);
  }

  // Camera pose has already been set by the director; this advances shared state and renders.
  update(dt) {
    this.time += dt;
    const k = 1 - Math.pow(0.0006, dt);
    this.pointerS.lerp(this.pointer, k);
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.ray.setFromCamera(this.pointerS, cam);

    const s = this.shared;
    s.uTime.value = this.time;
    s.uCamPos.value.copy(cam.position);
    // Lantern held slightly right of and below the eye, aimed down the cursor ray.
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    s.uLanternPos.value.copy(cam.position).addScaledVector(right, 0.35).addScaledVector(up, -0.25);
    s.uLanternDir.value.copy(this.ray.ray.direction);
    const depth = Math.max(0, -cam.position.y);
    s.uLantern.value = THREE.MathUtils.smoothstep(depth, 20, 30) * 1.0;
    s.uSurface.value = 1.0 - THREE.MathUtils.smoothstep(depth, 30, 37) * 0.45;
    // Fog tracks the water colour at the current depth so distant geometry melts into the background.
    const fd = THREE.MathUtils.smoothstep(depth, 0, 30);
    s.uFogColor.value.setRGB(THREE.MathUtils.lerp(0.06, 0.012, fd), THREE.MathUtils.lerp(0.3, 0.04, fd), THREE.MathUtils.lerp(0.36, 0.065, fd));

    const su = this.snowMat.uniforms;
    su.uTime.value = this.time; su.uCam.value.copy(cam.position);
    su.uRayO.value.copy(this.ray.ray.origin); su.uRayD.value.copy(this.ray.ray.direction);

    this.ping.age = Math.min(1, this.ping.age + dt * 0.7);
    const b = this.bgMat.uniforms;
    b.uTime.value = this.time;
    s.uWaterDepth.value = Math.min(1, depth / 38);
    s.uWaterLook.value = THREE.MathUtils.clamp(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2).y * -1, -1, 1);
    b.uPointer.value.copy(this.pointerS);
    this.pingMesh.visible = this.ping.age < 1;
    this.pingMat.uniforms.uPing.value.set(this.ping.pos.x, this.ping.pos.y, this.ping.age, this.ping.strength);

    this.renderer.render(this.scene, cam);
  }
}
