/* CrownIQ tooth library: procedural anatomical crown templates for FDI 11–48.
 * Local frame: +x mesial, +y buccal/labial, +z occlusal, origin at the cervical plane centre.
 */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const { U } = CIQ;

  // average crown dimensions (mm): MD width, BL width, crown height (cervical → cusp tip)
  const DIMS = {
    11: [8.6, 7.0, 10.5], 12: [6.6, 6.0, 9.0], 13: [7.6, 8.0, 10.0], 14: [7.0, 9.0, 8.5], 15: [6.6, 9.0, 7.8], 16: [10.2, 11.2, 7.5], 17: [9.2, 11.0, 7.0], 18: [8.6, 10.5, 6.5],
    31: [5.0, 5.8, 9.0], 32: [5.5, 6.2, 9.5], 33: [7.0, 7.5, 11.0], 34: [7.0, 7.6, 8.5], 35: [7.2, 8.2, 8.0], 36: [11.2, 10.4, 7.5], 37: [10.6, 10.0, 7.0], 38: [10.0, 9.6, 6.5],
  };
  const NAMES = { 1: 'central incisor', 2: 'lateral incisor', 3: 'canine', 4: 'first premolar', 5: 'second premolar', 6: 'first molar', 7: 'second molar', 8: 'third molar' };

  function info(fdi) {
    const q = Math.floor(fdi / 10), p = fdi % 10;
    const upper = q === 1 || q === 2;
    const right = q === 1 || q === 4;
    const key = (upper ? 10 : 30) + p;
    const type = p <= 2 ? 'incisor' : p === 3 ? 'canine' : p <= 5 ? 'premolar' : 'molar';
    return {
      fdi, quadrant: q, pos: p, upper, right, type,
      dims: DIMS[key].slice(),
      name: (upper ? 'Upper ' : 'Lower ') + (right ? 'right ' : 'left ') + NAMES[p],
      shortName: NAMES[p].replace(/^\w/, (c) => c.toUpperCase()),
    };
  }

  // cusp layouts: [m (+mesial), v (+buccal), height, sigma] in footprint-normalised coords
  const CUSPS = {
    lm6: [[0.52, 0.42, 1.55, 0.42], [-0.02, 0.48, 1.45, 0.40], [-0.60, 0.32, 1.20, 0.34], [0.46, -0.45, 1.85, 0.42], [-0.38, -0.46, 1.75, 0.40]],
    lm7: [[0.45, 0.42, 1.50, 0.45], [-0.42, 0.42, 1.35, 0.42], [0.42, -0.45, 1.75, 0.45], [-0.40, -0.45, 1.60, 0.43]],
    um6: [[0.48, 0.48, 1.60, 0.42], [-0.42, 0.48, 1.45, 0.40], [0.32, -0.42, 1.95, 0.50], [-0.52, -0.48, 1.20, 0.36]],
    um7: [[0.45, 0.48, 1.50, 0.44], [-0.42, 0.45, 1.30, 0.42], [0.15, -0.45, 1.80, 0.52]],
    lpm: [[0.0, 0.38, 1.90, 0.55], [0.0, -0.48, 1.20, 0.45]],
    upm: [[0.0, 0.40, 1.90, 0.55], [0.0, -0.40, 1.70, 0.50]],
  };

  const bump = (d, s) => { const q = 1 - (d / s) * (d / s); return q > 0 ? q * q : 0; };

  class Template {
    // opts: {fdi, a (MD half), b (BL half), H, cusp (multiplier)}
    constructor(opts) {
      const inf = info(opts.fdi);
      this.inf = inf;
      this.a = opts.a; this.b = opts.b; this.H = opts.H;
      this.cusp = opts.cusp == null ? 1 : opts.cusp;
      const p = inf.pos;
      this.n = inf.type === 'molar' ? 2.35 : inf.type === 'premolar' ? 2.15 : 2.05;
      if (inf.type === 'molar') this.cusps = CUSPS[(inf.upper ? 'um' : 'lm') + (p === 6 ? 6 : 7)];
      else if (inf.type === 'premolar') this.cusps = CUSPS[inf.upper ? 'upm' : 'lpm'];
      else this.cusps = null;
      // depth of central fossa below cusp tips scales with crown height
      this.relief = U.clamp(inf.dims[2] / 7.5, 0.7, 1.3) * U.clamp(this.H / inf.dims[2], 0.75, 1.15) * this.cusp;
    }

    // height-of-contour footprint radius at angle th (from +x mesial toward +y buccal)
    footprint(th) {
      const c = Math.abs(Math.cos(th)) / this.a, s = Math.abs(Math.sin(th)) / this.b;
      let R = Math.pow(Math.pow(c, this.n) + Math.pow(s, this.n), -1 / this.n);
      const sn = Math.sin(th), cs = Math.cos(th);
      if (this.inf.type === 'molar' || this.inf.type === 'premolar') {
        R *= 1 + 0.025 * cs - (sn < 0 ? 0.035 * sn * sn : 0) * (this.inf.upper ? -0.4 : 1);
      } else if (this.inf.type === 'incisor' || this.inf.type === 'canine') {
        R *= 1 - (sn < 0 ? 0.08 * sn * sn : 0);
      }
      return R;
    }

    // occlusal / incisal height (above cervical plane) at crown-local x,y
    occlusal(x, y) {
      const u = x / this.a, v = y / this.b, H = this.H, k = this.relief;
      const t = this.inf.type;
      if (this.cusps) {
        let z = H - 2.0 * k;
        for (const [cm, cv, ch, cs] of this.cusps) z += ch * k * bump(Math.hypot(u - cm, (v - cv) * 1.1), cs);
        z += 0.85 * k * bump(Math.abs(Math.abs(u) - 0.84), 0.16) * bump(v, 0.78);
        if (Math.abs(u) < 0.72) z -= 0.26 * k * bump(v + 0.02, 0.17) * (1 - Math.pow(Math.abs(u) / 0.72, 4));
        if (t === 'molar') z -= 0.18 * k * bump(u - (this.inf.upper ? 0.0 : 0.22), 0.13) * U.smoothstep(0.0, 0.2, v) * bump(v - 0.5, 0.6);
        return z;
      }
      if (t === 'canine') return H - 2.1 * k * Math.pow(Math.abs(u), 1.3) - 1.6 * (v - 0.08) * (v - 0.08) * k - (v < -0.2 ? 0.4 * k * bump(u, 0.5) * bump(v + 0.55, 0.35) : 0);
      // incisor: incisal edge slightly labial, shovel-shaped lingual fossa
      const fossa = v < -0.15 ? 0.7 * bump(u, 0.6) * bump(v + 0.55, 0.4) : 0;
      return H - 0.38 * u * u - 4.2 * (v - 0.08) * (v - 0.08) - fossa;
    }

    // profile from cervical (index 0) to occlusal centre (last), resampled by arc length
    profile(th, nv) {
      const R = this.footprint(th);
      const cs = Math.cos(th), sn = Math.sin(th);
      const t = this.inf.type;
      const rimF = t === 'incisor' ? 0.80 : t === 'canine' ? 0.80 : 0.84;
      const rim = rimF * R;
      const zr = this.occlusal(rim * cs, rim * sn);
      // height of contour: buccal cervical third, lingual middle third, proximal contact area
      const zb = t === 'incisor' || t === 'canine' ? 0.22 : 0.30;
      const zl = this.inf.upper ? 0.45 : 0.55;
      const zp = t === 'incisor' ? 0.72 : 0.64;
      const fy = sn > 0 ? zb : zl;
      const zhc = (zp * cs * cs + fy * sn * sn) * zr;
      const cerv = t === 'molar' ? 0.80 : 0.84;
      const pts = [];
      const P = [[cerv * R - 0.25, -0.8], [cerv * R, 0], [R, zhc], [rim, zr]];
      const r3 = (rimF - 0.08) * R;
      P.push([r3, this.occlusal(r3 * cs, r3 * sn)]);
      // Catmull-Rom through P[1..3]
      for (let s = 1; s < P.length - 2; s++) {
        const p0 = P[s - 1], p1 = P[s], p2 = P[s + 1], p3 = P[s + 2];
        const steps = 14;
        for (let i = 0; i < steps; i++) {
          const tt = i / steps, t2 = tt * tt, t3 = t2 * tt;
          const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * tt + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
          pts.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
        }
      }
      const occSteps = 60;
      for (let i = 0; i <= occSteps; i++) {
        const rr = rim * (1 - i / occSteps);
        pts.push([rr, this.occlusal(rr * cs, rr * sn)]);
      }
      // arc-length resample
      const L = [0];
      for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = L[L.length - 1];
      const r = new Float32Array(nv), z = new Float32Array(nv), s = new Float32Array(nv);
      let j = 0;
      for (let i = 0; i < nv; i++) {
        const target = (i / (nv - 1)) * total;
        while (j < L.length - 2 && L[j + 1] < target) j++;
        const seg = L[j + 1] - L[j] || 1;
        const w = U.clamp((target - L[j]) / seg, 0, 1);
        r[i] = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * w;
        z[i] = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * w;
        s[i] = target;
      }
      r[nv - 1] = 0;
      z[nv - 1] = this.occlusal(0, 0);
      return { r, z, s, R, total };
    }
  }

  CIQ.Library = { info, DIMS, Template };
})();
