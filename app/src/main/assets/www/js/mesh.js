/* CrownIQ mesh: indexed triangle mesh, welding, normals, adjacency, curvature. */
'use strict';
(function () {
  const CIQ = window.CIQ;

  class Mesh {
    constructor(pos, idx, colors) {
      this.pos = pos; // Float32Array nV*3
      this.idx = idx; // Uint32Array nT*3
      this.colors = colors || null; // Float32Array nV*3 (0..1) optional scan colours
      this.nV = pos.length / 3;
      this.nT = idx.length / 3;
      this.nrm = null;
      this.adjOff = null;
      this.adj = null;
    }

    computeNormals() {
      const p = this.pos, f = this.idx, n = new Float32Array(p.length);
      for (let t = 0; t < this.nT; t++) {
        const a = f[t * 3] * 3, b = f[t * 3 + 1] * 3, c = f[t * 3 + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
        const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
        n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
        n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
      }
      for (let i = 0; i < n.length; i += 3) {
        const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
        n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
      }
      this.nrm = n;
      return n;
    }

    faceNormal(t) {
      const p = this.pos, f = this.idx;
      const a = f[t * 3] * 3, b = f[t * 3 + 1] * 3, c = f[t * 3 + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(n[0], n[1], n[2]);
      return { n: l ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 1], area: l / 2 };
    }

    bounds() {
      const p = this.pos;
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = p[i + k];
          if (v < mn[k]) mn[k] = v;
          if (v > mx[k]) mx[k] = v;
        }
      }
      return { min: mn, max: mx, center: CIQ.V.scale(CIQ.V.add(mn, mx), 0.5), size: CIQ.V.sub(mx, mn) };
    }

    centroid() {
      const p = this.pos;
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < p.length; i += 3) { x += p[i]; y += p[i + 1]; z += p[i + 2]; }
      const n = this.nV || 1;
      return [x / n, y / n, z / n];
    }

    // CSR vertex adjacency + boundary detection from sorted edge keys
    buildAdjacency() {
      const nV = this.nV, f = this.idx, nT = this.nT;
      const keys = new Float64Array(nT * 3);
      for (let t = 0; t < nT; t++) {
        for (let e = 0; e < 3; e++) {
          let a = f[t * 3 + e], b = f[t * 3 + ((e + 1) % 3)];
          if (a > b) { const s = a; a = b; b = s; }
          keys[t * 3 + e] = a * nV + b;
        }
      }
      keys.sort();
      const deg = new Uint32Array(nV);
      const boundary = new Uint8Array(nV);
      let uniq = 0;
      for (let i = 0; i < keys.length; ) {
        const k = keys[i];
        let j = i + 1;
        while (j < keys.length && keys[j] === k) j++;
        const a = Math.floor(k / nV), b = k - a * nV;
        deg[a]++; deg[b]++;
        if (j - i === 1) { boundary[a] = 1; boundary[b] = 1; }
        uniq++;
        i = j;
      }
      const off = new Uint32Array(nV + 1);
      for (let i = 0; i < nV; i++) off[i + 1] = off[i] + deg[i];
      const adj = new Uint32Array(off[nV]);
      const fill = off.slice(0, nV);
      for (let i = 0; i < keys.length; ) {
        const k = keys[i];
        let j = i + 1;
        while (j < keys.length && keys[j] === k) j++;
        const a = Math.floor(k / nV), b = k - a * nV;
        adj[fill[a]++] = b;
        adj[fill[b]++] = a;
        i = j;
      }
      this.adjOff = off;
      this.adj = adj;
      this.boundary = boundary;
      this.edgeCount = uniq;
      return this;
    }

    // vertex -> incident triangles (CSR)
    buildVertexFaces() {
      const nV = this.nV, f = this.idx;
      const cnt = new Uint32Array(nV + 1);
      for (let i = 0; i < f.length; i++) cnt[f[i] + 1]++;
      for (let i = 0; i < nV; i++) cnt[i + 1] += cnt[i];
      const vf = new Uint32Array(f.length);
      const fill = cnt.slice(0, nV);
      for (let i = 0; i < f.length; i++) vf[fill[f[i]]++] = (i / 3) | 0;
      this.vfOff = cnt;
      this.vf = vf;
    }

    // signed convexity per vertex (+ convex, - concave), 1/mm, smoothed
    computeCurvature(smoothIters = 2) {
      if (!this.nrm) this.computeNormals();
      if (!this.adj) this.buildAdjacency();
      const p = this.pos, n = this.nrm, off = this.adjOff, adj = this.adj, nV = this.nV;
      let c = new Float32Array(nV);
      for (let i = 0; i < nV; i++) {
        const s = off[i], e = off[i + 1];
        if (e === s) continue;
        let acc = 0;
        const px = p[i * 3], py = p[i * 3 + 1], pz = p[i * 3 + 2];
        const nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2];
        for (let k = s; k < e; k++) {
          const j = adj[k] * 3;
          const dx = p[j] - px, dy = p[j + 1] - py, dz = p[j + 2] - pz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 1e-12) acc += (2 * (nx * dx + ny * dy + nz * dz)) / d2;
        }
        c[i] = -acc / (e - s);
      }
      for (let it = 0; it < smoothIters; it++) {
        const o = new Float32Array(nV);
        for (let i = 0; i < nV; i++) {
          const s = off[i], e = off[i + 1];
          let acc = c[i];
          for (let k = s; k < e; k++) acc += c[adj[k]];
          o[i] = acc / (e - s + 1);
        }
        c = o;
      }
      this.curv = c;
      return c;
    }

    // weld a triangle soup (Float32Array nT*9) into an indexed mesh
    static weld(soup, eps = 1e-4) {
      const nT = soup.length / 9, nIn = nT * 3;
      let cap = 1;
      while (cap < nIn * 2) cap <<= 1;
      const mask = cap - 1;
      const table = new Int32Array(cap).fill(-1);
      const qx = new Int32Array(nIn), qy = new Int32Array(nIn), qz = new Int32Array(nIn);
      const outPos = new Float32Array(nIn * 3);
      const remap = new Uint32Array(nIn);
      const inv = 1 / eps;
      let nOut = 0;
      for (let i = 0; i < nIn; i++) {
        const x = soup[i * 3], y = soup[i * 3 + 1], z = soup[i * 3 + 2];
        const ix = Math.round(x * inv), iy = Math.round(y * inv), iz = Math.round(z * inv);
        let h = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & mask;
        let found = -1;
        while (table[h] !== -1) {
          const k = table[h];
          if (qx[k] === ix && qy[k] === iy && qz[k] === iz) { found = k; break; }
          h = (h + 1) & mask;
        }
        if (found === -1) {
          found = nOut++;
          table[h] = found;
          qx[found] = ix; qy[found] = iy; qz[found] = iz;
          outPos[found * 3] = x; outPos[found * 3 + 1] = y; outPos[found * 3 + 2] = z;
        }
        remap[i] = found;
      }
      // drop degenerate triangles
      const idx = new Uint32Array(nIn);
      let m = 0;
      for (let t = 0; t < nT; t++) {
        const a = remap[t * 3], b = remap[t * 3 + 1], c = remap[t * 3 + 2];
        if (a === b || b === c || a === c) continue;
        idx[m++] = a; idx[m++] = b; idx[m++] = c;
      }
      return new Mesh(outPos.slice(0, nOut * 3), idx.slice(0, m));
    }

    // keep only components with at least `minFrac` of the largest component's triangles
    removeSmallComponents(minFrac = 0.02) {
      if (!this.adj) this.buildAdjacency();
      const nV = this.nV, off = this.adjOff, adj = this.adj;
      const comp = new Int32Array(nV).fill(-1);
      const sizes = [];
      const stack = new Uint32Array(nV);
      for (let s = 0; s < nV; s++) {
        if (comp[s] !== -1) continue;
        const id = sizes.length;
        let sp = 0, size = 0;
        stack[sp++] = s; comp[s] = id;
        while (sp) {
          const v = stack[--sp]; size++;
          for (let k = off[v]; k < off[v + 1]; k++) {
            const w = adj[k];
            if (comp[w] === -1) { comp[w] = id; stack[sp++] = w; }
          }
        }
        sizes.push(size);
      }
      if (sizes.length <= 1) return this;
      const maxS = Math.max(...sizes);
      const keepC = sizes.map((s) => s >= maxS * minFrac);
      const keepV = new Int32Array(nV).fill(-1);
      let nk = 0;
      for (let i = 0; i < nV; i++) if (keepC[comp[i]]) keepV[i] = nk++;
      if (nk === nV) return this;
      const pos = new Float32Array(nk * 3);
      const col = this.colors ? new Float32Array(nk * 3) : null;
      for (let i = 0; i < nV; i++)
        if (keepV[i] >= 0) {
          pos.set(this.pos.subarray(i * 3, i * 3 + 3), keepV[i] * 3);
          if (col) col.set(this.colors.subarray(i * 3, i * 3 + 3), keepV[i] * 3);
        }
      const idx = [];
      for (let t = 0; t < this.nT; t++) {
        const a = keepV[this.idx[t * 3]], b = keepV[this.idx[t * 3 + 1]], c = keepV[this.idx[t * 3 + 2]];
        if (a >= 0 && b >= 0 && c >= 0) idx.push(a, b, c);
      }
      return new Mesh(pos, new Uint32Array(idx), col);
    }

    transformed(fn) {
      const p = new Float32Array(this.pos.length);
      for (let i = 0; i < this.nV; i++) {
        const q = fn([this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]]);
        p[i * 3] = q[0]; p[i * 3 + 1] = q[1]; p[i * 3 + 2] = q[2];
      }
      return new Mesh(p, this.idx, this.colors);
    }

    volume() {
      const p = this.pos, f = this.idx;
      let v = 0;
      for (let t = 0; t < this.nT; t++) {
        const a = f[t * 3] * 3, b = f[t * 3 + 1] * 3, c = f[t * 3 + 2] * 3;
        v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
      }
      return v / 6;
    }

    area() {
      let a = 0;
      for (let t = 0; t < this.nT; t++) a += this.faceNormal(t).area;
      return a;
    }

    // closed-manifold check: every undirected edge used exactly twice with opposite directions
    watertight() {
      const nV = this.nV, f = this.idx;
      const keys = new Float64Array(this.nT * 3);
      const dir = new Float64Array(this.nT * 3);
      for (let t = 0; t < this.nT; t++)
        for (let e = 0; e < 3; e++) {
          const a = f[t * 3 + e], b = f[t * 3 + ((e + 1) % 3)];
          keys[t * 3 + e] = a * nV + b;
        }
      // directed edge must be unique, and its reverse must exist
      const sorted = Float64Array.from(keys).sort();
      let dupDirected = 0;
      for (let i = 1; i < sorted.length; i++) if (sorted[i] === sorted[i - 1]) dupDirected++;
      let open = 0;
      const has = (k) => {
        let lo = 0, hi = sorted.length - 1;
        while (lo <= hi) {
          const m = (lo + hi) >> 1;
          if (sorted[m] === k) return true;
          if (sorted[m] < k) lo = m + 1; else hi = m - 1;
        }
        return false;
      };
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const a = Math.floor(k / nV), b = k - a * nV;
        if (!has(b * nV + a)) open++;
      }
      void dir;
      return { closed: open === 0 && dupDirected === 0, openEdges: open, nonManifold: dupDirected };
    }
  }

  CIQ.Mesh = Mesh;
})();
