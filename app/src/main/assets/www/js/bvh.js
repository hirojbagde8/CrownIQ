/* CrownIQ BVH: bounding volume hierarchy for ray casts and closest-point queries. */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const LEAF = 6;

  class BVH {
    constructor(mesh, triList) {
      this.mesh = mesh;
      const p = mesh.pos, f = mesh.idx;
      const tris = triList ? Uint32Array.from(triList) : (() => { const a = new Uint32Array(mesh.nT); for (let i = 0; i < a.length; i++) a[i] = i; return a; })();
      const n = tris.length;
      this.tris = tris;
      const cen = new Float32Array(mesh.nT * 3);
      const tmin = new Float32Array(mesh.nT * 3), tmax = new Float32Array(mesh.nT * 3);
      for (let k = 0; k < n; k++) {
        const t = tris[k];
        const a = f[t * 3] * 3, b = f[t * 3 + 1] * 3, c = f[t * 3 + 2] * 3;
        for (let d = 0; d < 3; d++) {
          const va = p[a + d], vb = p[b + d], vc = p[c + d];
          const lo = Math.min(va, vb, vc), hi = Math.max(va, vb, vc);
          tmin[t * 3 + d] = lo; tmax[t * 3 + d] = hi;
          cen[t * 3 + d] = (lo + hi) * 0.5;
        }
      }
      const maxNodes = 2 * n + 8;
      const bmin = new Float32Array(maxNodes * 3), bmax = new Float32Array(maxNodes * 3);
      const left = new Uint32Array(maxNodes), count = new Uint32Array(maxNodes);
      let nodes = 1;
      const stack = [[0, 0, n]];
      while (stack.length) {
        const [node, start, end] = stack.pop();
        let lx = Infinity, ly = Infinity, lz = Infinity, hx = -Infinity, hy = -Infinity, hz = -Infinity;
        let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
        for (let i = start; i < end; i++) {
          const t = tris[i] * 3;
          if (tmin[t] < lx) lx = tmin[t]; if (tmin[t + 1] < ly) ly = tmin[t + 1]; if (tmin[t + 2] < lz) lz = tmin[t + 2];
          if (tmax[t] > hx) hx = tmax[t]; if (tmax[t + 1] > hy) hy = tmax[t + 1]; if (tmax[t + 2] > hz) hz = tmax[t + 2];
          const x = cen[t], y = cen[t + 1], z = cen[t + 2];
          if (x < cx0) cx0 = x; if (y < cy0) cy0 = y; if (z < cz0) cz0 = z;
          if (x > cx1) cx1 = x; if (y > cy1) cy1 = y; if (z > cz1) cz1 = z;
        }
        bmin[node * 3] = lx; bmin[node * 3 + 1] = ly; bmin[node * 3 + 2] = lz;
        bmax[node * 3] = hx; bmax[node * 3 + 1] = hy; bmax[node * 3 + 2] = hz;
        const cnt = end - start;
        if (cnt <= LEAF) { left[node] = start; count[node] = cnt; continue; }
        const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0;
        const axis = ex > ey ? (ex > ez ? 0 : 2) : ey > ez ? 1 : 2;
        const mid = axis === 0 ? (cx0 + cx1) / 2 : axis === 1 ? (cy0 + cy1) / 2 : (cz0 + cz1) / 2;
        let i = start, j = end - 1;
        while (i <= j) {
          if (cen[tris[i] * 3 + axis] < mid) i++;
          else { const s = tris[i]; tris[i] = tris[j]; tris[j] = s; j--; }
        }
        let split = i;
        if (split === start || split === end) split = (start + end) >> 1;
        const l = nodes++, r = nodes++;
        left[node] = l; count[node] = 0;
        stack.push([l, start, split], [r, split, end]);
      }
      this.bmin = bmin.slice(0, nodes * 3); this.bmax = bmax.slice(0, nodes * 3);
      this.left = left.slice(0, nodes); this.count = count.slice(0, nodes); this.nodes = nodes;
    }

    // nearest ray hit. opts: {tMax, twoSided(default true), skipTri(tri)->bool}
    raycast(o, d, opts = {}) {
      const p = this.mesh.pos, f = this.mesh.idx, tris = this.tris;
      const bmin = this.bmin, bmax = this.bmax, left = this.left, count = this.count;
      const ix = 1 / (d[0] || 1e-30), iy = 1 / (d[1] || 1e-30), iz = 1 / (d[2] || 1e-30);
      const twoSided = opts.twoSided !== false;
      const skip = opts.skipTri;
      let best = opts.tMax || Infinity, bt = -1, bu = 0, bv = 0;
      const stack = new Uint32Array(128);
      let sp = 0;
      stack[sp++] = 0;
      while (sp) {
        const nd = stack[--sp];
        // slab
        let t0 = (bmin[nd * 3] - o[0]) * ix, t1 = (bmax[nd * 3] - o[0]) * ix;
        let tn = Math.min(t0, t1), tf = Math.max(t0, t1);
        t0 = (bmin[nd * 3 + 1] - o[1]) * iy; t1 = (bmax[nd * 3 + 1] - o[1]) * iy;
        tn = Math.max(tn, Math.min(t0, t1)); tf = Math.min(tf, Math.max(t0, t1));
        t0 = (bmin[nd * 3 + 2] - o[2]) * iz; t1 = (bmax[nd * 3 + 2] - o[2]) * iz;
        tn = Math.max(tn, Math.min(t0, t1)); tf = Math.min(tf, Math.max(t0, t1));
        if (tf < Math.max(tn, 0) || tn > best) continue;
        const c = count[nd];
        if (c) {
          const s = left[nd];
          for (let k = s; k < s + c; k++) {
            const t = tris[k];
            if (skip && skip(t)) continue;
            const a = f[t * 3] * 3, b = f[t * 3 + 1] * 3, cc = f[t * 3 + 2] * 3;
            const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
            const e2x = p[cc] - p[a], e2y = p[cc + 1] - p[a + 1], e2z = p[cc + 2] - p[a + 2];
            const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (twoSided ? Math.abs(det) < 1e-12 : det < 1e-12) continue;
            const inv = 1 / det;
            const tx = o[0] - p[a], ty = o[1] - p[a + 1], tz = o[2] - p[a + 2];
            const u = (tx * px + ty * py + tz * pz) * inv;
            if (u < 0 || u > 1) continue;
            const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
            const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
            if (v < 0 || u + v > 1) continue;
            const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
            if (tt > 1e-7 && tt < best) { best = tt; bt = t; bu = u; bv = v; }
          }
        } else {
          stack[sp++] = left[nd];
          stack[sp++] = left[nd] + 1;
        }
      }
      if (bt < 0) return null;
      return { t: best, tri: bt, u: bu, v: bv, point: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best] };
    }

    // closest point on mesh to q within maxDist. opts.skipTri(tri)->bool
    closest(q, maxDist = Infinity, opts = {}) {
      const p = this.mesh.pos, f = this.mesh.idx, tris = this.tris;
      const bmin = this.bmin, bmax = this.bmax, left = this.left, count = this.count;
      const skip = opts.skipTri;
      let best2 = maxDist * maxDist, bt = -1;
      const bp = [0, 0, 0];
      const out = [0, 0, 0];
      const stack = new Uint32Array(128);
      let sp = 0;
      stack[sp++] = 0;
      const boxD2 = (nd) => {
        let s = 0;
        for (let k = 0; k < 3; k++) {
          const v = q[k], lo = bmin[nd * 3 + k], hi = bmax[nd * 3 + k];
          if (v < lo) s += (lo - v) * (lo - v); else if (v > hi) s += (v - hi) * (v - hi);
        }
        return s;
      };
      while (sp) {
        const nd = stack[--sp];
        if (boxD2(nd) > best2) continue;
        const c = count[nd];
        if (c) {
          const s = left[nd];
          for (let k = s; k < s + c; k++) {
            const t = tris[k];
            if (skip && skip(t)) continue;
            closestOnTri(q, p, f[t * 3] * 3, f[t * 3 + 1] * 3, f[t * 3 + 2] * 3, out);
            const dx = out[0] - q[0], dy = out[1] - q[1], dz = out[2] - q[2];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < best2) { best2 = d2; bt = t; bp[0] = out[0]; bp[1] = out[1]; bp[2] = out[2]; }
          }
        } else {
          const l = left[nd], r = l + 1;
          const dl = boxD2(l), dr = boxD2(r);
          if (dl < dr) { if (dr <= best2) stack[sp++] = r; if (dl <= best2) stack[sp++] = l; }
          else { if (dl <= best2) stack[sp++] = l; if (dr <= best2) stack[sp++] = r; }
        }
      }
      if (bt < 0) return null;
      return { d: Math.sqrt(best2), point: bp, tri: bt };
    }
  }

  // Ericson, Real-Time Collision Detection 5.1.5
  function closestOnTri(q, p, a, b, c, out) {
    const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2];
    const acx = p[c] - p[a], acy = p[c + 1] - p[a + 1], acz = p[c + 2] - p[a + 2];
    const apx = q[0] - p[a], apy = q[1] - p[a + 1], apz = q[2] - p[a + 2];
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    if (d1 <= 0 && d2 <= 0) { out[0] = p[a]; out[1] = p[a + 1]; out[2] = p[a + 2]; return; }
    const bpx = q[0] - p[b], bpy = q[1] - p[b + 1], bpz = q[2] - p[b + 2];
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { out[0] = p[b]; out[1] = p[b + 1]; out[2] = p[b + 2]; return; }
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const v = d1 / (d1 - d3);
      out[0] = p[a] + abx * v; out[1] = p[a + 1] + aby * v; out[2] = p[a + 2] + abz * v; return;
    }
    const cpx = q[0] - p[c], cpy = q[1] - p[c + 1], cpz = q[2] - p[c + 2];
    const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) { out[0] = p[c]; out[1] = p[c + 1]; out[2] = p[c + 2]; return; }
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const w = d2 / (d2 - d6);
      out[0] = p[a] + acx * w; out[1] = p[a + 1] + acy * w; out[2] = p[a + 2] + acz * w; return;
    }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      out[0] = p[b] + (p[c] - p[b]) * w; out[1] = p[b + 1] + (p[c + 1] - p[b + 1]) * w; out[2] = p[b + 2] + (p[c + 2] - p[b + 2]) * w; return;
    }
    const den = 1 / (va + vb + vc);
    const v = vb * den, w = vc * den;
    out[0] = p[a] + abx * v + acx * w; out[1] = p[a + 1] + aby * v + acy * w; out[2] = p[a + 2] + abz * v + acz * w;
  }

  CIQ.BVH = BVH;
})();
