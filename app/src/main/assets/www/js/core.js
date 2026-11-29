/* CrownIQ core: namespace, vector / matrix / quaternion helpers. */
'use strict';
(function () {
  const CIQ = (window.CIQ = window.CIQ || {});

  // ---------------------------------------------------------------- vec3
  const V = {
    of: (x, y, z) => [x, y, z],
    copy: (a) => [a[0], a[1], a[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    madd: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    norm: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    neg: (a) => [-a[0], -a[1], -a[2]],
    // component of a perpendicular to unit n
    perp: (a, n) => {
      const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2];
      return [a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d];
    },
    // any unit vector perpendicular to n
    ortho: (n) => {
      const a = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      return V.norm(V.cross(n, a));
    },
    get: (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]],
    // rotate v around unit axis k by angle a (Rodrigues)
    rotate: (v, k, a) => {
      const c = Math.cos(a), s = Math.sin(a);
      const kxv = V.cross(k, v);
      const kdv = V.dot(k, v);
      return [
        v[0] * c + kxv[0] * s + k[0] * kdv * (1 - c),
        v[1] * c + kxv[1] * s + k[1] * kdv * (1 - c),
        v[2] * c + kxv[2] * s + k[2] * kdv * (1 - c),
      ];
    },
    slerp: (a, b, t) => {
      let d = Math.max(-1, Math.min(1, V.dot(a, b)));
      const th = Math.acos(d);
      if (th < 1e-5) return V.copy(a);
      const s = Math.sin(th);
      const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
      return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
    },
  };

  // ---------------------------------------------------------------- mat4 (column-major)
  const M4 = {
    identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      const m = new Float32Array(16);
      m[0] = f / aspect; m[5] = f; m[10] = (far + near) * nf; m[11] = -1; m[14] = 2 * far * near * nf;
      return m;
    },
    lookAt(eye, target, up) {
      const z = V.norm(V.sub(eye, target));
      const x = V.norm(V.cross(up, z));
      const y = V.cross(z, x);
      const m = new Float32Array(16);
      m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
      m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
      m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
      m[12] = -V.dot(x, eye); m[13] = -V.dot(y, eye); m[14] = -V.dot(z, eye); m[15] = 1;
      return m;
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++) {
          let s = 0;
          for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
          o[c * 4 + r] = s;
        }
      return o;
    },
    invert(m) {
      const inv = new Float32Array(16);
      inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
      inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
      inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
      inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
      inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
      inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
      inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
      inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
      inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
      inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
      inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
      inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
      inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
      inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
      inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
      inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
      let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
      if (!det) return M4.identity();
      det = 1 / det;
      for (let i = 0; i < 16; i++) inv[i] *= det;
      return inv;
    },
    xform(m, p) {
      const x = p[0], y = p[1], z = p[2];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
    },
  };

  // ---------------------------------------------------------------- quaternion [x,y,z,w]
  const Q = {
    identity: () => [0, 0, 0, 1],
    axisAngle(axis, a) {
      const s = Math.sin(a / 2);
      return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)];
    },
    mul(a, b) {
      return [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
      ];
    },
    norm(q) {
      const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
      return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    },
    rotate(q, v) {
      const u = [q[0], q[1], q[2]], s = q[3];
      const t = V.scale(V.cross(u, v), 2);
      return V.add(V.add(v, V.scale(t, s)), V.cross(u, t));
    },
    // quaternion whose rotation maps basis (right, up, back) = rows of a frame
    fromBasis(x, y, z) {
      const m00 = x[0], m01 = y[0], m02 = z[0];
      const m10 = x[1], m11 = y[1], m12 = z[1];
      const m20 = x[2], m21 = y[2], m22 = z[2];
      const tr = m00 + m11 + m22;
      let q;
      if (tr > 0) {
        const S = Math.sqrt(tr + 1) * 2;
        q = [(m21 - m12) / S, (m02 - m20) / S, (m10 - m01) / S, 0.25 * S];
      } else if (m00 > m11 && m00 > m22) {
        const S = Math.sqrt(1 + m00 - m11 - m22) * 2;
        q = [0.25 * S, (m01 + m10) / S, (m02 + m20) / S, (m21 - m12) / S];
      } else if (m11 > m22) {
        const S = Math.sqrt(1 + m11 - m00 - m22) * 2;
        q = [(m01 + m10) / S, 0.25 * S, (m12 + m21) / S, (m02 - m20) / S];
      } else {
        const S = Math.sqrt(1 + m22 - m00 - m11) * 2;
        q = [(m02 + m20) / S, (m12 + m21) / S, 0.25 * S, (m10 - m01) / S];
      }
      return Q.norm(q);
    },
    slerp(a, b, t) {
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      let bb = b;
      if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
      if (d > 0.9995) return Q.norm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
      const th = Math.acos(d), s = Math.sin(th);
      const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
      return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
    },
  };

  // ---------------------------------------------------------------- misc
  const U = {
    clamp: (x, a, b) => (x < a ? a : x > b ? b : x),
    smoothstep(a, b, x) {
      const t = U.clamp((x - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    },
    lerp: (a, b, t) => a + (b - a) * t,
    // symmetric 3x3 eigen decomposition (Jacobi). returns {values, vectors(cols)} sorted desc
    eigSym3(A) {
      const a = [[A[0][0], A[0][1], A[0][2]], [A[1][0], A[1][1], A[1][2]], [A[2][0], A[2][1], A[2][2]]];
      const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      for (let sweep = 0; sweep < 32; sweep++) {
        const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
        if (off < 1e-12) break;
        for (let p = 0; p < 2; p++)
          for (let q = p + 1; q < 3; q++) {
            if (Math.abs(a[p][q]) < 1e-15) continue;
            const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
            const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
            const c = 1 / Math.sqrt(t * t + 1), s = t * c;
            for (let k = 0; k < 3; k++) {
              const akp = a[k][p], akq = a[k][q];
              a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
            }
            for (let k = 0; k < 3; k++) {
              const apk = a[p][k], aqk = a[q][k];
              a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
            }
            for (let k = 0; k < 3; k++) {
              const vkp = v[k][p], vkq = v[k][q];
              v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq;
            }
          }
      }
      const idx = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
      return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => [v[0][i], v[1][i], v[2][i]]) };
    },
    // PCA over points given as flat array subset (indices) or list
    pca(points) {
      const n = points.length;
      const c = [0, 0, 0];
      for (const p of points) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
      c[0] /= n; c[1] /= n; c[2] /= n;
      const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (const p of points) {
        const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j];
      }
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] /= n;
      const e = U.eigSym3(C);
      return { center: c, axes: e.vectors, values: e.values };
    },
    median(arr) {
      const s = Array.from(arr).sort((a, b) => a - b);
      const m = s.length >> 1;
      return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
    },
    percentile(arr, p) {
      const s = Array.from(arr).sort((a, b) => a - b);
      if (!s.length) return 0;
      const i = U.clamp(Math.round((s.length - 1) * p), 0, s.length - 1);
      return s[i];
    },
    uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    // yield to the browser so overlays can paint before heavy work
    frame: () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))),
    fmt: (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–'),
  };

  // binary min-heap keyed by Float64 priority (for Dijkstra)
  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const k = this.k, v = this.v;
      let i = k.length;
      k.push(key); v.push(val);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (k[p] <= key) break;
        k[i] = k[p]; v[i] = v[p]; i = p;
      }
      k[i] = key; v[i] = val;
    }
    pop() {
      const k = this.k, v = this.v;
      const topV = v[0], topK = k[0];
      const lk = k.pop(), lv = v.pop();
      const n = k.length;
      if (n) {
        let i = 0;
        while (true) {
          let l = 2 * i + 1, r = l + 1, m = i;
          let mk = lk;
          if (l < n && k[l] < mk) { m = l; mk = k[l]; }
          if (r < n && k[r] < mk) { m = r; }
          if (m === i) break;
          k[i] = k[m]; v[i] = v[m]; i = m;
        }
        k[i] = lk; v[i] = lv;
      }
      this.lastKey = topK;
      return topV;
    }
  }

  CIQ.V = V;
  CIQ.M4 = M4;
  CIQ.Q = Q;
  CIQ.U = U;
  CIQ.Heap = Heap;
})();
