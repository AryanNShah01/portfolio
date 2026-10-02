import * as THREE from 'three';

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (t) => t * t * (3 - 2 * t);

// Scroll is split into alternating segments: a "hold" at each shot (camera lingers, card visible,
// cursor can look around) and a "travel" to the next shot along a spline with eased speed.
export class Director {
  constructor(shots) {
    this.shots = shots;
    this.segs = [];
    this.total = 0;
    this._look = new THREE.Vector3();
  }

  layout(vh) {
    this.segs = [];
    let y = 0;
    this.shots.forEach((s, i) => {
      const hold = { type: 'hold', i, y0: y, y1: (y += s.hold * vh) };
      this.segs.push(hold);
      s.y0 = hold.y0; s.y1 = hold.y1;
      const next = this.shots[i + 1];
      if (next) {
        const curve = new THREE.CatmullRomCurve3([s.pos, ...(s.via || []), next.pos], false, 'centripetal', 0.5);
        this.segs.push({ type: 'travel', i, y0: y, y1: (y += s.travel * vh), curve });
      }
    });
    this.total = y;
    this.vh = vh;
  }

  // Fills out {pos, look, fov} and returns the nearest shot index and its visibility 0..1.
  sample(px, out) {
    const seg = this.segs.find((s) => px < s.y1) || this.segs[this.segs.length - 1];
    const k = THREE.MathUtils.clamp((px - seg.y0) / Math.max(1, seg.y1 - seg.y0), 0, 1);
    const a = this.shots[seg.i];
    if (seg.type === 'hold') {
      out.pos.copy(a.pos); out.look.copy(a.look); out.fov = a.fov || 50;
      out.freedom = 1; out.k = k;
    } else {
      const b = this.shots[seg.i + 1];
      const t = easeInOut(k);
      seg.curve.getPoint(t, out.pos);
      out.look.lerpVectors(a.look, b.look, smooth(t));
      if (a.lookVia && t > 0.15 && t < 0.85) out.look.lerp(a.lookVia, Math.sin(((t - 0.15) / 0.7) * Math.PI) * 0.8);
      out.fov = THREE.MathUtils.lerp(a.fov || 50, b.fov || 50, t);
      out.freedom = Math.pow(Math.abs(k - 0.5) * 2, 3);
      out.k = k;
    }
    // per-shot card visibility: fully visible during hold, fades across the neighbouring quarter-screen
    const fade = this.vh * 0.35;
    for (const s of this.shots) {
      const v = Math.min(THREE.MathUtils.smoothstep(px, s.y0 - fade, s.y0 + fade * 0.2), 1 - THREE.MathUtils.smoothstep(px, s.y1 - fade * 0.2, s.y1 + fade));
      s.vis = s === this.shots[0] ? (px < s.y1 ? 1 : 1 - THREE.MathUtils.smoothstep(px, s.y1 - fade * 0.2, s.y1 + fade)) : v;
    }
    return seg;
  }

  anchor(id) {
    const s = this.shots.find((x) => x.id === id);
    return s ? s.y0 + (s.y1 - s.y0) * 0.35 : 0;
  }
}
