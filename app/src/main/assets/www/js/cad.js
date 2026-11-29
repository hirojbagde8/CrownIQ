/* CrownIQ CAD engine: arch frame, margin detection, die + insertion axis, crown generation and analysis. */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const { V, U, BVH, Mesh, Heap } = CIQ;

  // ================================================================ scans
  function prepareScan(mesh) {
    mesh.computeNormals();
    mesh.buildAdjacency();
    mesh.curvRaw = mesh.computeCurvature(0);
    mesh.computeCurvature(2);
    return { mesh, bvh: new BVH(mesh) };
  }

  function sampleVerts(mesh, maxN) {
    const step = Math.max(1, Math.floor(mesh.nV / maxN));
    const out = [];
    for (let i = 0; i < mesh.nV; i += step) out.push([mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]]);
    return out;
  }

  // occlusal direction, anterior direction and centre of an arch scan
  function archFrame(prep, antag) {
    const m = prep.mesh;
    const pts = sampleVerts(m, 25000);
    const pca = U.pca(pts);
    let up = pca.axes[2];
    const center = pca.center;
    let upSource = 'shape';
    if (antag) {
      const ca = antag.mesh.centroid();
      if (V.dot(V.sub(ca, center), up) < 0) up = V.neg(up);
      upSource = 'antagonist';
    } else {
      let bx = 0, by = 0, bz = 0, nb = 0;
      for (let i = 0; i < m.nV; i++) if (m.boundary[i]) { bx += m.pos[i * 3]; by += m.pos[i * 3 + 1]; bz += m.pos[i * 3 + 2]; nb++; }
      if (nb > 10) {
        const bc = [bx / nb, by / nb, bz / nb];
        if (V.dot(V.sub(bc, center), up) > 0) up = V.neg(up);
        upSource = 'scan border';
      }
    }
    // anterior: the closed end of the U has points near the midline
    const cand = [pca.axes[0], pca.axes[1]];
    let best = null;
    for (let c = 0; c < 2; c++) {
      const A = cand[c], B = cand[1 - c];
      const pa = pts.map((p) => V.dot(V.sub(p, center), A));
      const pb = pts.map((p) => V.dot(V.sub(p, center), B));
      const mid = U.median(pb);
      const lo = U.percentile(pa, 0.12), hi = U.percentile(pa, 0.88);
      let sLo = 0, nLo = 0, sHi = 0, nHi = 0;
      for (let i = 0; i < pa.length; i++) {
        if (pa[i] <= lo) { sLo += Math.abs(pb[i] - mid); nLo++; }
        if (pa[i] >= hi) { sHi += Math.abs(pb[i] - mid); nHi++; }
      }
      const mLo = sLo / Math.max(1, nLo), mHi = sHi / Math.max(1, nHi);
      const asym = Math.abs(mLo - mHi) / Math.max(1e-6, (mLo + mHi) / 2);
      if (!best || asym > best.asym) best = { asym, anterior: mHi < mLo ? A : V.neg(A) };
    }
    return { up, anterior: V.norm(V.perp(best.anterior, up)), center, confidence: best.asym, upSource };
  }

  // ================================================================ loops
  function loopLength(pts) {
    let L = 0;
    for (let i = 0; i < pts.length; i++) L += V.dist(pts[i], pts[(i + 1) % pts.length]);
    return L;
  }
  function resampleLoop(pts, n) {
    const m = pts.length;
    const L = [0];
    for (let i = 1; i <= m; i++) L.push(L[i - 1] + V.dist(pts[i - 1], pts[i % m]));
    const total = L[m];
    const out = [];
    let j = 0;
    for (let k = 0; k < n; k++) {
      const t = (k / n) * total;
      while (j < m - 1 && L[j + 1] < t) j++;
      const seg = L[j + 1] - L[j] || 1;
      out.push(V.lerp(pts[j], pts[(j + 1) % m], (t - L[j]) / seg));
    }
    return out;
  }
  function loopCentroid(pts) {
    // length-weighted centroid
    let c = [0, 0, 0], W = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], w = V.dist(a, b);
      c = V.madd(c, V.lerp(a, b, 0.5), w); W += w;
    }
    return V.scale(c, 1 / (W || 1));
  }
  function projectToSurface(scan, p, maxD = 2) {
    const q = scan.bvh.closest(p, maxD);
    return q ? q.point : p;
  }
  function smoothLoop(scan, pts, iters = 2, w = 0.5) {
    let cur = pts.map((p) => p.slice());
    const n = cur.length;
    for (let it = 0; it < iters; it++) {
      const nxt = cur.map((p, i) => V.lerp(p, V.scale(V.add(cur[(i - 1 + n) % n], cur[(i + 1) % n]), 0.5), w));
      cur = scan ? nxt.map((p) => projectToSurface(scan, p, 1.5)) : nxt;
    }
    return cur;
  }

  // frame (u,v) perpendicular to d
  function basis(d) {
    const u = V.ortho(d);
    return { u, v: V.cross(d, u) };
  }

  // ================================================================ margin detection
  function detectMargin(scan, seed, up0, opts = {}) {
    const bvh = scan.bvh;
    let d = V.norm(up0);
    const nTheta = opts.nTheta || 80;
    // ---- 1. find the stump centre and axis from horizontal ray rings
    let center = seed ? seed.slice() : loopCentroid(opts.hint);
    const topH = V.dot(center, d);
    const ringCentre = (depth, dd) => {
      const { u, v } = basis(dd);
      const C = V.madd(center, dd, -depth);
      const hits = [];
      for (let k = 0; k < 36; k++) {
        const a = (k / 36) * Math.PI * 2;
        const dir = V.add(V.scale(u, Math.cos(a)), V.scale(v, Math.sin(a)));
        const h = bvh.raycast(C, dir, { tMax: 8 });
        if (h) hits.push(h.point);
      }
      if (hits.length < 24) return null;
      let c = [0, 0, 0];
      for (const p of hits) c = V.add(c, p);
      c = V.scale(c, 1 / hits.length);
      const rr = hits.map((p) => V.len(V.perp(V.sub(p, c), dd)));
      return { c, r: U.median(rr) };
    };
    let hintPolar = null;
    if (opts.hint) {
      // refine a traced loop: centre the profiles on it and snap to nearby finish-line corners
      const O = loopCentroid(opts.hint);
      center = V.madd(O, d, 4.0);
      const b0 = basis(d);
      hintPolar = polarLoop(opts.hint, O, { x: b0.u, y: b0.v, d }, nTheta);
    }
    for (let it = 0; it < (opts.hint ? 0 : 3); it++) {
      const r1 = ringCentre(1.2, d);
      if (!r1) break;
      center = V.madd(r1.c, d, topH - V.dot(r1.c, d));
      const r2 = ringCentre(2.6, d);
      if (r2 && it > 0) {
        let ax = V.norm(V.sub(r1.c, r2.c));
        if (V.dot(ax, d) < 0) ax = V.neg(ax);
        if (V.dot(ax, up0) > Math.cos((18 * Math.PI) / 180)) d = V.norm(V.lerp(d, ax, 0.5));
      }
    }
    const C = V.madd(center, d, -2.0);
    const { u, v } = basis(d);
    // ---- 2. radial profiles
    const phis = [];
    for (let a = 4; a <= 168; a += 1.2) phis.push((a * Math.PI) / 180);
    const raw = [];
    for (let k = 0; k < nTheta; k++) {
      const th = (k / nTheta) * Math.PI * 2;
      const hd = V.add(V.scale(u, Math.cos(th)), V.scale(v, Math.sin(th)));
      const prof = [];
      let last = null;
      for (const ph of phis) {
        const dir = V.add(V.scale(d, Math.cos(ph)), V.scale(hd, Math.sin(ph)));
        const h = bvh.raycast(C, dir, { tMax: 12 });
        if (!h) { if (prof.length > 6) break; continue; }
        if (last && V.dist(last, h.point) > 1.6) { if (prof.length > 6) break; }
        last = h.point;
        const rel = V.sub(h.point, C);
        prof.push([V.dot(rel, hd), V.dot(rel, d)]);
      }
      const hint = hintPolar ? [hintPolar[k].r, hintPolar[k].h - 2.0] : null;
      const m = findMarginInProfile(prof, hint);
      raw.push(m ? { th, hd, r: m[0], h: m[1], score: m[2] } : { th, hd, r: NaN, h: NaN, score: 0 });
    }
    // ---- 3. outlier rejection on (r,h) around the loop
    const good = raw.map((p) => Number.isFinite(p.r));
    const nGood = good.filter(Boolean).length;
    if (nGood < nTheta * 0.55) return { ok: false, message: 'No finish line was found around that point. Tap the top of the prepared tooth, or trace the margin by hand.' };
    const medWin = (arr, i, w) => {
      const vals = [];
      for (let k = -w; k <= w; k++) { const j = (i + k + nTheta) % nTheta; if (good[j]) vals.push(arr[j]); }
      return vals.length ? U.median(vals) : NaN;
    };
    const R = raw.map((p) => p.r), Hh = raw.map((p) => p.h);
    const mr = R.map((_, i) => medWin(R, i, 5)), mh = Hh.map((_, i) => medWin(Hh, i, 5));
    for (let i = 0; i < nTheta; i++) {
      if (!good[i]) continue;
      if (Math.abs(R[i] - mr[i]) > 0.55 || Math.abs(Hh[i] - mh[i]) > 0.5) good[i] = false;
    }
    // fill gaps by circular interpolation
    const fill = (arr) => {
      const out = arr.slice();
      for (let i = 0; i < nTheta; i++) {
        if (good[i]) continue;
        let a = 1, b = 1;
        while (a < nTheta && !good[(i - a + nTheta) % nTheta]) a++;
        while (b < nTheta && !good[(i + b) % nTheta]) b++;
        const va = arr[(i - a + nTheta) % nTheta], vb = arr[(i + b) % nTheta];
        out[i] = va + (vb - va) * (a / (a + b));
      }
      return out;
    };
    let rr = fill(R), hh = fill(Hh);
    // smooth
    for (let it = 0; it < 2; it++) {
      rr = rr.map((x, i) => 0.25 * rr[(i - 1 + nTheta) % nTheta] + 0.5 * x + 0.25 * rr[(i + 1) % nTheta]);
      hh = hh.map((x, i) => 0.25 * hh[(i - 1 + nTheta) % nTheta] + 0.5 * x + 0.25 * hh[(i + 1) % nTheta]);
    }
    const meanR = rr.reduce((a, b) => a + b, 0) / nTheta;
    if (meanR < 1.4 || meanR > 8.5) return { ok: false, message: 'The detected outline is not the size of a prepared tooth. Tap the centre of the prep top, or trace the margin by hand.' };
    let pts = raw.map((p, i) => projectToSurface(scan, V.add(V.madd(C, d, hh[i]), V.scale(p.hd, rr[i])), 1.2));
    pts = resampleLoop(pts, 160);
    pts = smoothLoop(scan, pts, 2, 0.5);
    pts = resampleLoop(pts, 120);
    return { ok: true, points: pts, axis: d, center, confidence: nGood / nTheta };
  }

  // margin = first strong convex corner after the chamfer/shoulder concavity below the axial wall
  function findMarginInProfile(prof, hint) {
    if (prof.length < 10) return hint ? [hint[0], hint[1], 0] : null;
    // arc-length resample at 0.08 mm
    const ds = 0.08;
    const L = [0];
    for (let i = 1; i < prof.length; i++) L.push(L[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
    const total = L[L.length - 1];
    const n = Math.floor(total / ds);
    if (n < 20) return null;
    const q = [];
    let j = 0;
    for (let k = 0; k <= n; k++) {
      const t = k * ds;
      while (j < L.length - 2 && L[j + 1] < t) j++;
      const w = (t - L[j]) / (L[j + 1] - L[j] || 1);
      q.push([prof[j][0] + (prof[j + 1][0] - prof[j][0]) * w, prof[j][1] + (prof[j + 1][1] - prof[j][1]) * w]);
    }
    const m = q.length;
    const al = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const a = q[Math.max(0, k - 2)], b = q[Math.min(m - 1, k + 2)];
      al[k] = Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
    const kap = new Float64Array(m);
    for (let k = 2; k < m - 2; k++) {
      let da = al[k + 2] - al[k - 2];
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      kap[k] = da / (4 * ds);
    }
    const ks = new Float64Array(m);
    for (let k = 2; k < m - 2; k++) ks[k] = (kap[k - 2] + 2 * kap[k - 1] + 3 * kap[k] + 2 * kap[k + 1] + kap[k + 2]) / 9;
    // axial wall start
    const win = Math.round(1.6 / ds);
    const hTop = q[0][1];
    let kw = -1;
    for (let k = 0; k < m; k++) if (al[k] < -0.95 && q[k][1] < hTop - 0.3) { kw = k; break; }
    if (kw < 0 && !hint) return null;
    const peaks = [];
    for (let k = kw + 2; k < m - 3; k++) {
      if (ks[k] < ks[k - 1] && ks[k] <= ks[k + 1] && -ks[k] > 0.9) {
        let sup = 0;
        for (let i = Math.max(kw, k - win); i < k; i++) sup = Math.max(sup, ks[i]);
        // the surface after a margin heads down (root) — not further outward
        const after = al[Math.min(m - 1, k + 4)];
        peaks.push({ k, conv: -ks[k], sup, after });
      }
    }
    if (hint) {
      // nearest convex corner to the traced point, preferring finish-line-like corners
      // (chamfer/shoulder concavity above, surface falling away below)
      let best = null, bs = Infinity;
      for (let k = 3; k < m - 3; k++) {
        if (!(ks[k] < ks[k - 1] && ks[k] <= ks[k + 1] && -ks[k] > 0.6)) continue;
        const dd = Math.hypot(q[k][0] - hint[0], q[k][1] - hint[1]);
        if (dd > 2.2) continue;
        let sup = 0;
        for (let i = Math.max(0, k - win); i < k; i++) sup = Math.max(sup, ks[i]);
        const after = al[Math.min(m - 1, k + 4)];
        const like = sup > 0.45 && after < -0.5 ? 1.2 : 0;
        const sc = dd - like;
        if (sc < bs) { bs = sc; best = k; }
      }
      return best != null ? [q[best][0], q[best][1], -ks[best]] : [hint[0], hint[1], 0];
    }
    if (!peaks.length) return null;
    let pick = peaks.find((p) => p.sup > 0.45 && p.conv > 1.4 && p.after < -0.5);
    if (!pick) pick = peaks.reduce((a, b) => (b.conv + 2 * b.sup > a.conv + 2 * a.sup ? b : a));
    // stop if the pick lies far below the wall (likely gingiva)
    return [q[pick.k][0], q[pick.k][1], pick.conv];
  }

  // ================================================================ livewire (manual margin)
  function nearestVertex(mesh, tri, p) {
    let best = -1, bd = Infinity;
    for (let k = 0; k < 3; k++) {
      const vi = mesh.idx[tri * 3 + k];
      const d = V.dist(p, V.get(mesh.pos, vi));
      if (d < bd) { bd = d; best = vi; }
    }
    return best;
  }
  function livewire(scan, va, vb) {
    const m = scan.mesh, p = m.pos, off = m.adjOff, adj = m.adj, curv = m.curv;
    const pa = V.get(p, va), pb = V.get(p, vb);
    const mid = V.lerp(pa, pb, 0.5), rad = V.dist(pa, pb) * 0.75 + 2.5;
    const dist = new Map(), prev = new Map();
    const heap = new Heap();
    dist.set(va, 0);
    heap.push(0, va);
    while (heap.size) {
      const i = heap.pop();
      const di = heap.lastKey;
      const known = dist.get(i);
      if (known !== undefined && di > known) continue;
      if (i === vb) break;
      const ix = p[i * 3], iy = p[i * 3 + 1], iz = p[i * 3 + 2];
      for (let k = off[i]; k < off[i + 1]; k++) {
        const j = adj[k];
        const jx = p[j * 3], jy = p[j * 3 + 1], jz = p[j * 3 + 2];
        if (Math.hypot(jx - mid[0], jy - mid[1], jz - mid[2]) > rad) continue;
        const len = Math.hypot(jx - ix, jy - iy, jz - iz);
        // sharp convex edges (finish lines) are cheap; rounded line angles much less so
        const c = Math.max(0, (curv[i] + curv[j]) * 0.5);
        const q = c / 0.8;
        const w = 0.04 + 1 / (1 + q * q * q);
        const nd = di + len * w;
        const dj = dist.get(j);
        if (dj === undefined || nd < dj) { dist.set(j, nd); prev.set(j, i); heap.push(nd, j); }
      }
    }
    if (!prev.has(vb) && va !== vb) return [va, vb];
    const path = [vb];
    let c = vb;
    while (c !== va && prev.has(c)) { c = prev.get(c); path.push(c); }
    return path.reverse();
  }

  // ================================================================ polar helpers
  // sample a closed loop as r(θ), h(θ) around centre c in frame {x,y,d}
  function polarLoop(pts, c, F, n) {
    const P = pts.map((p) => {
      const rel = V.sub(p, c);
      return [V.dot(rel, F.x), V.dot(rel, F.y), V.dot(rel, F.d), p];
    });
    const out = [];
    for (let k = 0; k < n; k++) {
      const th = (k / n) * Math.PI * 2;
      const dx = Math.cos(th), dy = Math.sin(th);
      let best = null;
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        // solve c + t*dir = a + s*(b-a) in 2D
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const den = dx * -ey - dy * -ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = (a[0] * -ey - a[1] * -ex) / den;
        const s = (dx * a[1] - dy * a[0]) / den;
        if (s < -1e-6 || s > 1 + 1e-6 || t <= 0) continue;
        if (!best || t > best.t) best = { t, s: U.clamp(s, 0, 1), a, b };
      }
      if (!best) { out.push(null); continue; }
      const p3 = V.lerp(best.a[3], best.b[3], best.s);
      out.push({ th, r: best.t, h: best.a[2] + (best.b[2] - best.a[2]) * best.s, p: p3 });
    }
    // fill holes
    for (let k = 0; k < n; k++) if (!out[k]) out[k] = out[(k + 1) % n] || out[(k - 1 + n) % n];
    return out;
  }

  // ================================================================ die & insertion axis
  function computeDie(scan, margin, axis) {
    const m = scan.mesh, p = m.pos;
    const O = loopCentroid(margin);
    const { u, v } = basis(axis);
    const F = { x: u, y: v, d: axis };
    const bins = 720;
    const pol = polarLoop(margin, O, F, bins);
    let rmax = 0, hmin = Infinity;
    for (const q of pol) { rmax = Math.max(rmax, q.r); hmin = Math.min(hmin, q.h); }
    const vMask = new Uint8Array(m.nV);
    const zone = new Uint8Array(m.nV); // stump + root + sulcus: never a contact partner
    for (let i = 0; i < m.nV; i++) {
      const rx = p[i * 3] - O[0], ry = p[i * 3 + 1] - O[1], rz = p[i * 3 + 2] - O[2];
      const h = rx * axis[0] + ry * axis[1] + rz * axis[2];
      if (h < hmin - 4.5 || h > 18) continue;
      const x = rx * u[0] + ry * u[1] + rz * u[2], y = rx * v[0] + ry * v[1] + rz * v[2];
      const r = Math.hypot(x, y);
      if (r > rmax + 0.8) continue;
      let th = Math.atan2(y, x);
      if (th < 0) th += Math.PI * 2;
      const fb = (th / (Math.PI * 2)) * bins;
      const b0 = Math.floor(fb) % bins, b1 = (b0 + 1) % bins, w = fb - Math.floor(fb);
      const rm = pol[b0].r * (1 - w) + pol[b1].r * w;
      const hm = pol[b0].h * (1 - w) + pol[b1].h * w;
      if (r < rm + 0.08 && h > hm - 0.03) vMask[i] = 1;
      if (r < rm + 0.7 && h > hm - 4.0) zone[i] = 1;
    }
    // keep the connected die component touching the stump centre
    const tMask = new Uint8Array(m.nT);
    const zoneT = new Uint8Array(m.nT);
    let area = 0;
    for (let t = 0; t < m.nT; t++) {
      const a = m.idx[t * 3], b = m.idx[t * 3 + 1], c = m.idx[t * 3 + 2];
      if (vMask[a] && vMask[b] && vMask[c]) { tMask[t] = 1; area += m.faceNormal(t).area; }
      if (zone[a] || zone[b] || zone[c] || vMask[a] || vMask[b] || vMask[c]) zoneT[t] = 1;
    }
    let top = -Infinity;
    for (let i = 0; i < m.nV; i++) if (vMask[i]) top = Math.max(top, V.dot(V.sub(V.get(p, i), O), axis));
    return { vMask, tMask, zoneT, O, rmax, area, height: top };
  }

  function optimizeAxis(scan, die, d0) {
    const m = scan.mesh;
    const faces = [];
    let total = 0;
    for (let t = 0; t < m.nT; t++) if (die.tMask[t]) { const f = m.faceNormal(t); faces.push(f); total += f.area; }
    const score = (d) => {
      let s = 0;
      for (const f of faces) { const k = V.dot(f.n, d); if (k < 0) s += f.area * -k; }
      return s + total * 0.004 * (1 - V.dot(d, d0)) * 100;
    };
    let best = d0, bs = score(d0);
    const search = (center, maxAng, rings, per) => {
      const { u, v } = basis(center);
      for (let r = 1; r <= rings; r++) {
        const ang = (maxAng * r) / rings;
        const cnt = per * r;
        for (let k = 0; k < cnt; k++) {
          const ph = (k / cnt) * Math.PI * 2;
          const dir = V.norm(V.add(V.scale(center, Math.cos(ang)), V.scale(V.add(V.scale(u, Math.cos(ph)), V.scale(v, Math.sin(ph))), Math.sin(ang))));
          const s = score(dir);
          if (s < bs) { bs = s; best = dir; }
        }
      }
    };
    search(d0, (24 * Math.PI) / 180, 8, 8);
    search(best, (3 * Math.PI) / 180, 4, 8);
    return { axis: best, undercut: undercutArea(scan, die, best) };
  }

  function undercutArea(scan, die, axis) {
    const m = scan.mesh;
    let a = 0;
    for (let t = 0; t < m.nT; t++) if (die.tMask[t]) { const f = m.faceNormal(t); if (V.dot(f.n, axis) < -0.03) a += f.area; }
    return a;
  }

  // vertex colours for a scan: stone, die tint, undercuts, segmentation
  const STONE = [0.86, 0.80, 0.66];
  const DIE = [0.93, 0.84, 0.58];
  const GUM = [0.86, 0.60, 0.62];
  const TOOTH = [0.95, 0.93, 0.87];
  const CARMINE = [0.78, 0.15, 0.23];
  function scanColors(scan, opt = {}) {
    const m = scan.mesh, n = m.nV;
    const col = new Float32Array(n * 3);
    const nrm = m.nrm;
    for (let i = 0; i < n; i++) {
      let c = m.colors && opt.useScanColor ? [m.colors[i * 3], m.colors[i * 3 + 1], m.colors[i * 3 + 2]] : STONE;
      if (opt.seg) {
        const l = opt.seg.labels[i];
        c = l === 0 ? GUM : (opt.seg.palette[l] || TOOTH);
      }
      if (opt.die && opt.die.vMask[i]) {
        c = DIE;
        if (opt.undercut && opt.axis) {
          const k = nrm[i * 3] * opt.axis[0] + nrm[i * 3 + 1] * opt.axis[1] + nrm[i * 3 + 2] * opt.axis[2];
          if (k < -0.03) c = V.lerp(DIE, CARMINE, U.clamp(-k * 3 + 0.35, 0, 1));
        }
      }
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    return col;
  }

  // ================================================================ crown
  const NT = 144; // around the axis
  const NV = 62; // margin → occlusal pole (outer)
  const NU = 40; // margin → pole (inner)

  class Crown {
    constructor(job) {
      // job: {prep, antag, fdi, margin, axis, die, frame(arch), params}
      this.job = job;
      this.inf = CIQ.Library.info(job.fdi);
      this.disp = null; // sculpt displacement (outer grid, 3 per vertex)
    }

    // ---------------------------------------------- frame + measurements (on margin/axis change)
    setup() {
      const j = this.job, d = j.axis, arch = j.frame;
      const O = loopCentroid(j.margin);
      // local arch tangent from nearby teeth/gingiva
      const m = j.prep.mesh, p = m.pos;
      const pol0 = polarLoop(j.margin, O, Object.assign(basis(d), { d, x: basis(d).u, y: basis(d).v }), 72);
      const rOut = Math.max(...pol0.map((q) => q.r));
      const hs = pol0.map((q) => q.h);
      const hMin = Math.min(...hs), hMax = Math.max(...hs);
      this.hMean = hs.reduce((a, b) => a + b, 0) / hs.length;
      const near = [];
      const step = Math.max(1, Math.floor(m.nV / 60000));
      let farPts = [];
      for (let i = 0; i < m.nV; i += step) {
        if (j.die.vMask[i]) continue;
        const rel = [p[i * 3] - O[0], p[i * 3 + 1] - O[1], p[i * 3 + 2] - O[2]];
        const h = V.dot(rel, d);
        const pr = V.perp(rel, d);
        const r = V.len(pr);
        if (r > rOut + 0.5 && r < rOut + 9 && h > hMin - 1 && h < hMax + 6) near.push(pr);
        if (r > 12) farPts.push(pr);
      }
      let x;
      if (near.length > 30) {
        const pc = U.pca(near.map((q) => [q[0], q[1], q[2]]));
        x = V.norm(V.perp(pc.axes[0], d));
      } else x = basis(d).u;
      // mesial: toward the midline / toward more of the arch
      const superior = this.inf.upper ? V.neg(arch.up) : arch.up;
      const right = V.norm(V.cross(arch.anterior, superior));
      const t = this.inf.type;
      const wl = t === 'incisor' ? 1 : t === 'canine' ? 0.7 : 0.25;
      const wa = t === 'incisor' ? 0 : t === 'canine' ? 0.6 : 1;
      const hint = V.add(V.scale(this.inf.right ? V.neg(right) : right, wl), V.scale(arch.anterior, wa));
      let sgnHint = V.dot(x, hint);
      let mass = 0;
      for (const q of farPts) mass += Math.sign(V.dot(q, x));
      const massN = mass / Math.max(1, farPts.length);
      let sgn = arch.confidence > 0.25 && Math.abs(sgnHint) > 0.2 ? Math.sign(sgnHint) : Math.sign(massN || sgnHint || 1);
      x = V.scale(x, sgn);
      let y = V.norm(V.cross(d, x));
      // buccal points away from the arch interior
      const toCenter = V.perp(V.sub(arch.center, O), d);
      if (V.dot(y, toCenter) > 0) y = V.neg(y);
      this.base = { O, x, y, d };
      this.measure();
      this.innerCache = null;
    }

    frame() {
      const P = this.job.params, b = this.base;
      let x = b.x, y = b.y;
      if (P.flipMD) x = V.neg(x);
      const rot = (P.rotate || 0) * Math.PI / 180;
      if (rot) { x = V.rotate(x, b.d, rot); y = V.rotate(y, b.d, rot); }
      const c = V.add(V.add(b.O, V.scale(b.x, this.shiftX + (P.shiftM || 0))), V.scale(b.y, P.shiftB || 0));
      return { x, y, d: b.d, c };
    }

    // measure the space: neighbour contacts along MD, antagonist / neighbour heights
    measure() {
      const j = this.job, b = this.base, zoneT = j.die.zoneT;
      const skip = (t) => zoneT[t] === 1;
      const ray = (o, dir, max) => j.prep.bvh.raycast(o, dir, { tMax: max, skipTri: skip });
      let dm = Infinity, dd = Infinity;
      for (const hz of [1.4, 2.2, 3.0, 3.8, 4.6])
        for (const yo of [-1.6, -0.8, 0, 0.8, 1.6]) {
          const o = V.add(V.madd(b.O, b.d, this.hMean + hz), V.scale(b.y, yo));
          const h1 = ray(o, b.x, 9), h2 = ray(o, V.neg(b.x), 9);
          if (h1) dm = Math.min(dm, h1.t);
          if (h2) dd = Math.min(dd, h2.t);
        }
      const D = this.inf.dims;
      const aT = D[0] / 2, bT = D[1] / 2;
      this.neighbours = { mesial: Number.isFinite(dm) ? dm : null, distal: Number.isFinite(dd) ? dd : null };
      let a = aT, shift = 0;
      if (this.neighbours.mesial && this.neighbours.distal) {
        a = (dm + dd) / 2;
        shift = (dm - dd) / 2;
      } else if (this.neighbours.mesial) { a = Math.min(aT, dm); shift = dm - a; }
      else if (this.neighbours.distal) { a = Math.min(aT, dd); shift = -(dd - a); }
      a = U.clamp(a, 2.2, 7.5);
      this.shiftX = U.clamp(shift, -1.4, 1.4);
      let bb = bT * (0.55 + 0.45 * (a / aT));
      // crown must bulge past the margin
      const pol = polarLoop(j.margin, b.O, b, 72);
      let maxY = 0, maxX = 0;
      for (const q of pol) { maxY = Math.max(maxY, Math.abs(q.r * Math.sin(q.th))); maxX = Math.max(maxX, Math.abs(q.r * Math.cos(q.th))); }
      bb = Math.max(bb, maxY + 0.55);
      a = Math.max(a, Math.min(maxX + 0.45, a + 1.0));
      this.dims = { a, b: bb };
      // height: from neighbour marginal ridges; refined against the antagonist in fitHeight()
      this.antagHeights = null;
      let H = D[2] * 0.85;
      {
        const tops = [];
        for (const s of [1, -1]) {
          const dist = s > 0 ? this.neighbours.mesial : this.neighbours.distal;
          if (!dist) continue;
          for (const yo of [-1, 0, 1]) {
            const o = V.add(V.add(V.madd(b.O, b.d, this.hMean + 16), V.scale(b.x, s * (dist + 1.2) + this.shiftX * 0)), V.scale(b.y, yo));
            const h = j.prep.bvh.raycast(o, V.neg(b.d), { tMax: 25, skipTri: skip });
            if (h) tops.push(16 - h.t);
          }
        }
        if (tops.length) H = U.median(tops) + 0.4;
      }
      this.H0 = U.clamp(H, 3.8, 11.5);
    }

    template() {
      const P = this.job.params;
      return new CIQ.Library.Template({ fdi: this.job.fdi, a: this.dims.a * (P.scaleMD || 1), b: this.dims.b * (P.scaleBL || 1), H: this.H * (P.scaleH || 1), cusp: P.cusp || 1 });
    }

    // fit crown height to the antagonist: the most interfering points just overlap,
    // occlusal adaptation then grinds them into contact facets
    fitHeight() {
      this.H = this.H0;
      const j = this.job, P = j.params;
      if (!j.antag) return;
      const F = this.frame();
      const a = this.dims.a * (P.scaleMD || 1), b = this.dims.b * (P.scaleBL || 1);
      const samples = [];
      for (let ix = -5; ix <= 5; ix++)
        for (let iy = -5; iy <= 5; iy++) {
          const u = ix / 5 * 0.78, v = iy / 5 * 0.78;
          if (u * u + v * v > 0.7) continue;
          const xo = u * a, yo = v * b;
          const o = V.add(V.add(V.madd(F.c, F.d, this.hMean), V.scale(F.x, xo)), V.scale(F.y, yo));
          const h = j.antag.bvh.raycast(o, F.d, { tMax: 22 });
          if (h && h.t < this.H0 + 6) samples.push({ xo, yo, z: h.t });
        }
      this.antagHeights = samples.length >= 8 ? samples : null;
      if (!this.antagHeights) return;
      for (let it = 0; it < 4; it++) {
        const T = this.template();
        const gaps = samples.map((s) => s.z - T.occlusal(s.xo, s.yo)).sort((x, y) => x - y);
        const g = gaps[Math.min(2, gaps.length - 1)];
        this.H = U.clamp(this.H + (g + 0.2) / (P.scaleH || 1), 3.8, 11.5);
      }
    }

    // ---------------------------------------------- inner (intaglio) surface
    buildInner(ring) {
      const j = this.job, P = j.params, d = this.base.d;
      const O = this.base.O;
      const H = Math.max(1.2, Math.min(3.0, 0.45 * (j.die.height - this.hMean)));
      const C = V.madd(O, d, this.hMean + H);
      const pts = new Float32Array(NT * NU * 3);
      let maxBlock = 0;
      const blocked = new Float32Array(NT * NU);
      const { u, v } = basis(d);
      for (let k = 0; k < NT; k++) {
        const M = ring[k];
        const w = V.norm(V.sub(M, C));
        const col = [M];
        for (let i = 1; i < NU; i++) {
          const t = i / (NU - 1);
          const dir = V.norm(V.slerp(w, d, t));
          const h = j.prep.bvh.raycast(C, dir, { tMax: 16 });
          col.push(h ? h.point : col[i - 1].slice());
        }
        // blockout along the insertion axis: radius must not grow from margin toward the pole
        const rad = col.map((q) => { const rel = V.sub(q, O); return V.len(V.perp(rel, d)); });
        let rmax = 0;
        for (let i = NU - 1; i >= 1; i--) {
          if (rad[i] < rmax - 1e-4) {
            const rel = V.sub(col[i], O);
            const pr = V.perp(rel, d);
            const dirR = V.norm(pr);
            const add = rmax - rad[i];
            col[i] = V.madd(col[i], dirR, add);
            blocked[k * NU + i] = add;
            maxBlock = Math.max(maxBlock, add);
          } else rmax = rad[i];
        }
        for (let i = 0; i < NU; i++) pts.set(col[i], (k * NU + i) * 3);
      }
      // average pole
      let pole = [0, 0, 0];
      for (let k = 0; k < NT; k++) pole = V.add(pole, V.get(pts, k * NU + NU - 1));
      pole = V.scale(pole, 1 / NT);
      for (let k = 0; k < NT; k++) pts.set(pole, (k * NU + NU - 1) * 3);
      // cement space offset along the inner surface normal, ramped above the margin seal band
      const out = new Float32Array(pts.length);
      for (let k = 0; k < NT; k++) {
        let s = 0;
        for (let i = 0; i < NU; i++) {
          const id = k * NU + i;
          const pc = V.get(pts, id);
          if (i > 0) s += V.dist(pc, V.get(pts, id - 1));
          if (i === 0) { out.set(pc, id * 3); continue; }
          const kp = (k + 1) % NT, km = (k - 1 + NT) % NT;
          const ip = Math.min(NU - 1, i + 1), im = i - 1;
          const tA = V.sub(V.get(pts, kp * NU + i), V.get(pts, km * NU + i));
          const tB = V.sub(V.get(pts, k * NU + ip), V.get(pts, k * NU + im));
          let n = V.norm(V.cross(tA, tB));
          if (i === NU - 1 || !isFinite(n[0])) n = d;
          if (V.dot(n, V.sub(pc, C)) < 0) n = V.neg(n);
          const ramp = U.smoothstep(P.marginSeal, P.marginSeal + 0.4, s);
          const gap = P.cementGap * ramp + (P.occlusalGap || 0) * U.smoothstep(0.5, 0.75, i / (NU - 1));
          out.set(V.madd(pc, n, gap), id * 3);
        }
      }
      for (let k = 0; k < NT; k++) out.set(V.madd(pole, d, P.cementGap + (P.occlusalGap || 0)), (k * NU + NU - 1) * 3);
      this.inner = out;
      this.maxBlockout = maxBlock;
      // inner-only mesh for thickness queries
      const idx = [];
      for (let k = 0; k < NT; k++) {
        const k2 = (k + 1) % NT;
        for (let i = 0; i < NU - 1; i++) {
          const a = k * NU + i, b = k2 * NU + i, c = k2 * NU + i + 1, e = k * NU + i + 1;
          idx.push(a, b, c, a, c, e);
        }
      }
      this.innerMesh = new Mesh(out, Uint32Array.from(idx));
      this.innerBVH = new BVH(this.innerMesh);
    }

    // ---------------------------------------------- full rebuild
    build(opts = {}) {
      const j = this.job, P = j.params;
      if (!this.base) this.setup();
      if (opts.refit || this.H == null) {
        this.fitHeight();
        this.fitContacts();
        this.fitHeight();
      }
      const F = this.frame();
      const ringPol = polarLoop(j.margin, F.c, F, NT);
      const ring = ringPol.map((q) => q.p);
      const innerKey = [P.cementGap, P.occlusalGap, P.marginSeal, F.c.join(), F.x.join(), j.margin.length].join('|');
      if (!this.inner || this.innerKey !== innerKey) { this.buildInner(ring); this.innerKey = innerKey; }
      const T = this.template();
      const g = this.genOuter(F, T, ringPol);
      const outer = g.outer;
      this.arc = g.arc;
      this.outerBase = outer;
      this.outer = outer.slice();
      this.T = T;
      this.F = F;
      if (P.adaptContacts !== false) this.adaptContacts();
      if (P.adaptOcclusion !== false && j.antag) this.adaptOcclusion();
      if (this.disp) for (let i = 0; i < this.outer.length; i++) this.outer[i] += this.disp[i];
      if (P.enforceThickness !== false) this.enforceThickness();
      this.assemble();
      return this;
    }

    genOuter(F, T, ringPol) {
      const outer = new Float32Array(NT * NV * 3);
      const arc = new Float32Array(NT * NV);
      const ve = 0.2;
      for (let k = 0; k < NT; k++) {
        const th = (k / NT) * Math.PI * 2;
        const pr = T.profile(th, NV);
        const q = ringPol[k];
        const hm = q.h - this.hMean;
        const dirH = V.add(V.scale(F.x, Math.cos(th)), V.scale(F.y, Math.sin(th)));
        let s = 0, prev = null;
        for (let i = 0; i < NV; i++) {
          const t = i / (NV - 1);
          const e = U.smoothstep(0, ve, t);
          // emergence: leave the margin slightly outward, then blend into the anatomy
          let r = pr.r[i] + (q.r - pr.r[0]) * (1 - e);
          const z = pr.z[i] + (hm - pr.z[0]) * (1 - e);
          if (i === 1) r = Math.max(r, q.r + 0.12);
          const pt = i === 0 ? q.p : V.add(V.madd(F.c, F.d, this.hMean + z), V.scale(dirH, r));
          if (prev) s += V.dist(prev, pt);
          prev = pt;
          arc[k * NV + i] = s;
          outer.set(pt, (k * NV + i) * 3);
        }
      }
      let pole = [0, 0, 0];
      for (let k = 0; k < NT; k++) pole = V.add(pole, V.get(outer, k * NV + NV - 1));
      pole = V.scale(pole, 1 / NT);
      for (let k = 0; k < NT; k++) outer.set(pole, (k * NV + NV - 1) * 3);
      return { outer, arc };
    }

    // move and size the crown along the arch until both proximal contacts hit the target
    fitContacts() {
      const j = this.job, P = j.params, nb = this.neighbours, b = this.base;
      if (P.adaptContacts === false || (!nb.mesial && !nb.distal)) return;
      const target = -(P.proximal == null ? 0.02 : P.proximal);
      const zoneT = j.die.zoneT, pm = j.prep.mesh;
      const sMD = P.scaleMD || 1;
      for (let it = 0; it < 4; it++) {
        const F = this.frame();
        const ringPol = polarLoop(j.margin, F.c, F, NT);
        const g = this.genOuter(F, this.template(), ringPol);
        const saveOuter = this.outer, saveF = this.F;
        this.outer = g.outer; this.F = F;
        let gm = 3, gd = 3;
        const aEff = this.dims.a * sMD;
        for (let k = 0; k < NT; k += 2)
          for (let i = Math.floor(NV * 0.12); i < NV - 6; i++) {
            const pt = V.get(g.outer, k * NV + i);
            if (!this.inContactBand(k, i, pt)) continue;
            const side = V.dot(V.sub(pt, F.c), b.x);
            if (Math.abs(side) < aEff * 0.45) continue;
            const q = j.prep.bvh.closest(pt, 3, { skipTri: (t) => zoneT[t] === 1 });
            if (!q) continue;
            const fn = pm.faceNormal(q.tri).n;
            const sd = V.dot(V.sub(pt, q.point), fn) >= 0 ? q.d : -q.d;
            if (side > 0) gm = Math.min(gm, sd); else gd = Math.min(gd, sd);
          }
        this.outer = saveOuter; this.F = saveF;
        let da = 0, ds = 0;
        if (nb.mesial && nb.distal) { da = ((gm - target) + (gd - target)) / 2; ds = ((gm - target) - (gd - target)) / 2; }
        else if (nb.mesial) ds = gm - target;
        else ds = -(gd - target);
        da = U.clamp(da, -1.2, 1.2) * 0.9; ds = U.clamp(ds, -1.2, 1.2) * 0.9;
        this.dims.a = U.clamp(this.dims.a + da / sMD, 2.2, 7.8);
        this.shiftX = U.clamp(this.shiftX + ds, -1.8, 1.8);
        this.contactFit = { gm, gd, it };
        if (Math.abs(da) < 0.01 && Math.abs(ds) < 0.01) break;
      }
    }

    gridNeighbors(k, i) {
      return [[(k + 1) % NT, i], [(k - 1 + NT) % NT, i], [k, Math.min(NV - 1, i + 1)], [k, Math.max(0, i - 1)]];
    }
    smoothField(field, mask, iters) {
      // field: Float32Array NT*NV*3 displacement; mask: vertices allowed to move
      for (let it = 0; it < iters; it++) {
        const o = field.slice();
        for (let k = 0; k < NT; k++)
          for (let i = 2; i < NV - 1; i++) {
            const id = k * NV + i;
            if (mask && !mask[id]) continue;
            let sx = 0, sy = 0, sz = 0;
            for (const [kk, ii] of this.gridNeighbors(k, i)) { const n = kk * NV + ii; sx += field[n * 3]; sy += field[n * 3 + 1]; sz += field[n * 3 + 2]; }
            o[id * 3] = 0.5 * field[id * 3] + 0.125 * sx;
            o[id * 3 + 1] = 0.5 * field[id * 3 + 1] + 0.125 * sy;
            o[id * 3 + 2] = 0.5 * field[id * 3 + 2] + 0.125 * sz;
          }
        field.set(o);
      }
    }

    adaptContacts() {
      const j = this.job, P = j.params, zoneT = j.die.zoneT;
      const target = -(P.proximal == null ? 0.02 : P.proximal);
      const m = j.prep.mesh;
      const disp = new Float32Array(this.outer.length);
      const mask = new Uint8Array(NT * NV);
      let any = false;
      for (let k = 0; k < NT; k++)
        for (let i = Math.floor(NV * 0.12); i < NV - 6; i++) {
          const id = k * NV + i;
          const pt = V.get(this.outer, id);
          if (!this.inContactBand(k, i, pt)) continue;
          const q = j.prep.bvh.closest(pt, 2.5, { skipTri: (t) => zoneT[t] === 1 });
          if (!q) continue;
          const fn = m.faceNormal(q.tri).n;
          const s = V.dot(V.sub(pt, q.point), fn) >= 0 ? q.d : -q.d;
          if (s < target) {
            const push = Math.min(1.5, target - s);
            disp[id * 3] = fn[0] * push; disp[id * 3 + 1] = fn[1] * push; disp[id * 3 + 2] = fn[2] * push;
            mask[id] = 1; any = true;
          }
        }
      if (!any) return;
      // spread the correction a little so contact areas stay smooth
      const grow = new Uint8Array(mask);
      for (let k = 0; k < NT; k++) for (let i = 2; i < NV - 1; i++) if (mask[k * NV + i]) for (const [kk, ii] of this.gridNeighbors(k, i)) grow[kk * NV + ii] = 1;
      const keep = disp.slice();
      this.smoothField(disp, grow, 2);
      for (let n = 0; n < NT * NV; n++) if (mask[n]) for (let c = 0; c < 3; c++) if (Math.abs(keep[n * 3 + c]) > Math.abs(disp[n * 3 + c])) disp[n * 3 + c] = keep[n * 3 + c];
      for (let i = 0; i < disp.length; i++) this.outer[i] += disp[i];
    }

    // proximal contacts live above the cervical third, below the occlusal table
    inContactBand(k, i, pt) {
      const t = i / (NV - 1);
      if (t > 0.62) return false;
      const m0 = V.get(this.outer, k * NV);
      return V.dot(V.sub(pt, m0), this.F.d) > 1.0;
    }

    adaptOcclusion() {
      const j = this.job, P = j.params, d = this.F.d;
      const clr = P.occlusal == null ? 0.05 : P.occlusal;
      const am = j.antag.mesh;
      // vertical pass: catches deep interferences along the insertion axis
      for (let k = 0; k < NT; k++)
        for (let i = Math.floor(NV * 0.25); i < NV; i++) {
          const id = k * NV + i;
          const pt = V.get(this.outer, id);
          const o = V.madd(pt, d, -6);
          const h = j.antag.bvh.raycast(o, d, { tMax: 6 + clr + 0.5 });
          if (!h) continue;
          const za = h.t - 6;
          if (za < clr) {
            const push = Math.min(4, clr - za);
            this.outer[id * 3] -= d[0] * push; this.outer[id * 3 + 1] -= d[1] * push; this.outer[id * 3 + 2] -= d[2] * push;
          }
        }
      for (let pass = 0; pass < 2; pass++) {
        const disp = new Float32Array(this.outer.length);
        const mask = new Uint8Array(NT * NV);
        let any = false;
        for (let k = 0; k < NT; k++)
          for (let i = Math.floor(NV * 0.3); i < NV; i++) {
            const id = k * NV + i;
            const pt = V.get(this.outer, id);
            const q = j.antag.bvh.closest(pt, 2.5);
            if (!q) continue;
            const fn = am.faceNormal(q.tri).n;
            const s = V.dot(V.sub(pt, q.point), fn) >= 0 ? q.d : -q.d;
            if (s < clr) {
              const k2 = Math.max(0.35, -V.dot(d, fn));
              const push = Math.min(2.5, (clr - s) / k2);
              disp[id * 3] = -d[0] * push; disp[id * 3 + 1] = -d[1] * push; disp[id * 3 + 2] = -d[2] * push;
              mask[id] = 1; any = true;
            }
          }
        if (!any) break;
        for (let i = 0; i < disp.length; i++) this.outer[i] += disp[i];
      }
      // re-unify the pole
      let pole = [0, 0, 0];
      for (let k = 0; k < NT; k++) pole = V.add(pole, V.get(this.outer, k * NV + NV - 1));
      pole = V.scale(pole, 1 / NT);
      for (let k = 0; k < NT; k++) this.outer.set(pole, (k * NV + NV - 1) * 3);
    }

    requiredThickness(k, i) {
      const P = this.job.params;
      const s = this.arc[k * NV + i];
      const t = i / (NV - 1);
      const region = P.minAxial + (P.minOcclusal - P.minAxial) * U.smoothstep(0.45, 0.62, t);
      return 0.1 + (region - 0.1) * U.smoothstep(0.0, 1.1, s);
    }

    enforceThickness() {
      for (let pass = 0; pass < 3; pass++) {
        const disp = new Float32Array(this.outer.length);
        const mask = new Uint8Array(NT * NV);
        let any = false;
        for (let k = 0; k < NT; k++)
          for (let i = 1; i < NV; i++) {
            const id = k * NV + i;
            const pt = V.get(this.outer, id);
            const req = this.requiredThickness(k, i);
            const q = this.innerBVH.closest(pt, req + 0.5);
            if (!q || q.d >= req - 0.005) continue;
            let dir = V.sub(pt, q.point);
            const L = V.len(dir);
            dir = L > 1e-6 ? V.scale(dir, 1 / L) : this.F.d;
            const push = req - q.d + 0.01;
            disp[id * 3] = dir[0] * push; disp[id * 3 + 1] = dir[1] * push; disp[id * 3 + 2] = dir[2] * push;
            mask[id] = 1; any = true;
          }
        if (!any) break;
        for (let i = 0; i < disp.length; i++) this.outer[i] += disp[i];
        if (pass < 2) {
          // pole
          let pole = [0, 0, 0];
          for (let k = 0; k < NT; k++) pole = V.add(pole, V.get(this.outer, k * NV + NV - 1));
          pole = V.scale(pole, 1 / NT);
          for (let k = 0; k < NT; k++) this.outer.set(pole, (k * NV + NV - 1) * 3);
        }
      }
    }

    // ---------------------------------------------- sculpting
    sculpt(center, radius, strength, mode) {
      if (!this.disp) this.disp = new Float32Array(this.outer.length);
      const o = this.outer, nrm = this.outerNormals;
      const r2 = radius * radius;
      const changed = [];
      for (let k = 0; k < NT; k++)
        for (let i = 3; i < NV; i++) {
          const id = k * NV + i;
          const dx = o[id * 3] - center[0], dy = o[id * 3 + 1] - center[1], dz = o[id * 3 + 2] - center[2];
          const dd = dx * dx + dy * dy + dz * dz;
          if (dd > r2) continue;
          const w = Math.pow(1 - dd / r2, 2) * Math.min(1, (i - 2) / 4);
          changed.push([id, k, i, w]);
        }
      for (const [id, k, i, w] of changed) {
        let dv;
        if (mode === 'smooth') {
          let avg = [0, 0, 0];
          for (const [kk, ii] of this.gridNeighbors(k, i)) avg = V.add(avg, V.get(o, kk * NV + ii));
          avg = V.scale(avg, 0.25);
          dv = V.scale(V.sub(avg, V.get(o, id)), 0.5 * w * Math.min(1, strength * 8));
        } else {
          const sgn = mode === 'remove' ? -1 : 1;
          dv = V.scale(V.get(nrm, id), sgn * strength * w);
        }
        for (let c = 0; c < 3; c++) { this.disp[id * 3 + c] += dv[c]; o[id * 3 + c] += dv[c]; }
      }
      // keep the pole single
      let pole = [0, 0, 0];
      for (let k = 0; k < NT; k++) pole = V.add(pole, V.get(o, k * NV + NV - 1));
      pole = V.scale(pole, 1 / NT);
      for (let k = 0; k < NT; k++) o.set(pole, (k * NV + NV - 1) * 3);
      this.assemble();
    }

    // ---------------------------------------------- mesh assembly
    assemble() {
      const nOuter = (NV - 1) * NT + 1;
      const nInner = (NU - 2) * NT + 1;
      const pos = new Float32Array((nOuter + nInner) * 3);
      for (let i = 0; i < NV - 1; i++) for (let k = 0; k < NT; k++) pos.set(this.outer.subarray((k * NV + i) * 3, (k * NV + i) * 3 + 3), (i * NT + k) * 3);
      const poleO = (NV - 1) * NT;
      pos.set(this.outer.subarray((NV - 1) * 3, (NV - 1) * 3 + 3), poleO * 3);
      const innerBase = nOuter;
      for (let i = 1; i < NU - 1; i++) for (let k = 0; k < NT; k++) pos.set(this.inner.subarray((k * NU + i) * 3, (k * NU + i) * 3 + 3), (innerBase + (i - 1) * NT + k) * 3);
      const poleI = innerBase + (NU - 2) * NT;
      pos.set(this.inner.subarray((NU - 1) * 3, (NU - 1) * 3 + 3), poleI * 3);
      const oid = (i, k) => (i === NV - 1 ? poleO : i * NT + (k % NT));
      const iid = (i, k) => (i === 0 ? k % NT : i === NU - 1 ? poleI : innerBase + (i - 1) * NT + (k % NT));
      const idx = [];
      for (let i = 0; i < NV - 1; i++)
        for (let k = 0; k < NT; k++) {
          const a = oid(i, k), b = oid(i, k + 1), c = oid(i + 1, k + 1), d = oid(i + 1, k);
          if (i === NV - 2) idx.push(a, b, d);
          else idx.push(a, b, c, a, c, d);
        }
      for (let i = 0; i < NU - 1; i++)
        for (let k = 0; k < NT; k++) {
          const a = iid(i, k), b = iid(i, k + 1), c = iid(i + 1, k + 1), d = iid(i + 1, k);
          if (i === NU - 2) idx.push(a, d, b);
          else idx.push(a, c, b, a, d, c);
        }
      let mesh = new Mesh(pos, Uint32Array.from(idx));
      if (mesh.volume() < 0) {
        const f = mesh.idx;
        for (let t = 0; t < mesh.nT; t++) { const s = f[t * 3 + 1]; f[t * 3 + 1] = f[t * 3 + 2]; f[t * 3 + 2] = s; }
      }
      mesh.computeNormals();
      this.mesh = mesh;
      this.nOuterVerts = nOuter;
      // outer grid normals for sculpting
      const on = new Float32Array(this.outer.length);
      for (let k = 0; k < NT; k++) for (let i = 0; i < NV; i++) {
        const vi = oid(i, k);
        on.set(mesh.nrm.subarray(vi * 3, vi * 3 + 3), (k * NV + i) * 3);
      }
      this.outerNormals = on;
      this.gridToMesh = oid;
    }

    // ---------------------------------------------- analysis
    analyze() {
      const j = this.job, P = j.params, m = this.mesh;
      const nO = this.nOuterVerts;
      const thick = new Float32Array(m.nV).fill(NaN);
      const req = new Float32Array(m.nV).fill(NaN);
      const occ = new Float32Array(m.nV).fill(NaN);
      const prox = new Float32Array(m.nV).fill(NaN);
      let minOcc = Infinity, minAx = Infinity, minOccDist = Infinity, occContacts = 0;
      let mes = Infinity, dis = Infinity;
      const zoneT = j.die.zoneT, pm = j.prep.mesh;
      const F = this.F;
      let thinArea = 0;
      for (let k = 0; k < NT; k++)
        for (let i = 1; i < NV; i++) {
          const vi = this.gridToMesh(i, k);
          const pt = V.get(m.pos, vi);
          const q = this.innerBVH.closest(pt, 6);
          const th = q ? q.d : 6;
          thick[vi] = th;
          const rq = this.requiredThickness(k, i);
          req[vi] = rq;
          const s = this.arc[k * NV + i];
          if (s > 1.1) {
            if (i / (NV - 1) > 0.55) minOcc = Math.min(minOcc, th); else minAx = Math.min(minAx, th);
            if (th < rq - 0.02) thinArea++;
          }
          if (j.antag && i / (NV - 1) > 0.25) {
            const qa = j.antag.bvh.closest(pt, 3);
            if (qa) {
              const fn = j.antag.mesh.faceNormal(qa.tri).n;
              const sd = V.dot(V.sub(pt, qa.point), fn) >= 0 ? qa.d : -qa.d;
              occ[vi] = sd;
              minOccDist = Math.min(minOccDist, sd);
              if (sd < 0.1) occContacts++;
            }
          }
          if (this.inContactBand(k, i, pt)) {
            const qp = j.prep.bvh.closest(pt, 3, { skipTri: (t) => zoneT[t] === 1 });
            if (qp) {
              const fn = pm.faceNormal(qp.tri).n;
              const sd = V.dot(V.sub(pt, qp.point), fn) >= 0 ? qp.d : -qp.d;
              prox[vi] = sd;
              const side = V.dot(V.sub(pt, F.c), F.x);
              const isMesial = (side > 0) !== !!P.flipMD;
              if (Math.abs(side) > this.dims.a * 0.45) {
                if (isMesial) mes = Math.min(mes, sd); else dis = Math.min(dis, sd);
              }
            }
          }
        }
      const wt = m.watertight();
      this.analysis = {
        thick, req, occ, prox,
        minOcclusal: minOcc, minAxial: minAx, thinVerts: thinArea,
        occMin: Number.isFinite(minOccDist) ? minOccDist : null, occContacts,
        mesial: Number.isFinite(mes) ? mes : null, distal: Number.isFinite(dis) ? dis : null,
        closed: wt.closed, openEdges: wt.openEdges,
        volume: m.volume(), tris: m.nT, blockout: this.maxBlockout,
        margin: loopLength(j.margin),
      };
      return this.analysis;
    }

    colors(mode, baseColor) {
      const m = this.mesh, a = this.analysis, P = this.job.params;
      const col = new Float32Array(m.nV * 3);
      const ramp = (stops, x) => {
        if (!(x === x)) return null;
        for (let i = 0; i < stops.length - 1; i++) {
          const [x0, c0] = stops[i], [x1, c1] = stops[i + 1];
          if (x <= x1) return V.lerp(c0, c1, U.clamp((x - x0) / (x1 - x0), 0, 1));
        }
        return stops[stops.length - 1][1];
      };
      const red = [0.78, 0.14, 0.22], amber = [0.95, 0.66, 0.2], blue = [0.15, 0.3, 0.8], sky = [0.55, 0.72, 0.95];
      const base = baseColor;
      for (let i = 0; i < m.nV; i++) {
        let c = null;
        if (mode === 'thickness') {
          const ex = a.thick[i] - a.req[i];
          c = ramp([[-0.5, red], [-0.06, red], [0.0, amber], [0.25, [0.3, 0.7, 0.55]], [0.9, [0.2, 0.5, 0.75]], [2.5, [0.25, 0.35, 0.7]]], ex);
        } else if (mode === 'occlusal') {
          c = ramp([[-0.3, red], [-0.02, red], [0.0, blue], [0.12, blue], [0.3, sky], [0.6, base]], a.occ[i]);
        } else if (mode === 'proximal') {
          c = ramp([[-0.3, red], [-0.04, red], [-0.02, blue], [0.08, blue], [0.3, sky], [0.6, base]], a.prox[i]);
        }
        if (!c) c = base;
        col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      }
      return col;
    }

    export() { return this.mesh; }
  }

  // ================================================================ segmentation (curvature + region growing)
  function segment(scan, frame, opts = {}) {
    const m = scan.mesh, n = m.nV, off = m.adjOff, adj = m.adj, curv = m.curv, p = m.pos;
    const thr = opts.threshold || -0.42;
    const lab = new Int32Array(n).fill(-1);
    const isB = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (curv[i] < thr) isB[i] = 1;
    const sizes = [];
    const touchesBorder = [];
    const stack = new Uint32Array(n);
    for (let s = 0; s < n; s++) {
      if (lab[s] !== -1 || isB[s]) continue;
      const id = sizes.length;
      let sp = 0, size = 0, border = false;
      stack[sp++] = s; lab[s] = id;
      while (sp) {
        const v = stack[--sp]; size++;
        if (m.boundary[v]) border = true;
        for (let k = off[v]; k < off[v + 1]; k++) {
          const w = adj[k];
          if (lab[w] === -1 && !isB[w]) { lab[w] = id; stack[sp++] = w; }
        }
      }
      sizes.push(size); touchesBorder.push(border);
    }
    // gingiva = largest region touching the scan border
    let gum = -1;
    for (let i = 0; i < sizes.length; i++) if (touchesBorder[i] && (gum < 0 || sizes[i] > sizes[gum])) gum = i;
    const minTooth = Math.max(300, n * 0.0025);
    const map = new Int32Array(sizes.length).fill(-1);
    let nTeeth = 0;
    for (let i = 0; i < sizes.length; i++) {
      if (i === gum) map[i] = 0;
      else if (sizes[i] >= minTooth && !touchesBorder[i]) map[i] = ++nTeeth;
    }
    const L = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) if (lab[i] >= 0 && map[lab[i]] >= 0) L[i] = map[lab[i]];
    // grow labels into unlabelled vertices (boundary bands, small islands) by BFS
    let frontier = [];
    for (let i = 0; i < n; i++) if (L[i] >= 0) frontier.push(i);
    while (frontier.length) {
      const nx = [];
      for (const v of frontier)
        for (let k = off[v]; k < off[v + 1]; k++) {
          const w = adj[k];
          if (L[w] < 0) { L[w] = L[v]; nx.push(w); }
        }
      frontier = nx;
    }
    for (let i = 0; i < n; i++) if (L[i] < 0) L[i] = 0;
    // tooth centroids
    const cen = [];
    for (let t = 1; t <= nTeeth; t++) cen.push({ id: t, c: [0, 0, 0], n: 0 });
    for (let i = 0; i < n; i++) if (L[i] > 0) { const c = cen[L[i] - 1]; c.c[0] += p[i * 3]; c.c[1] += p[i * 3 + 1]; c.c[2] += p[i * 3 + 2]; c.n++; }
    for (const c of cen) c.c = V.scale(c.c, 1 / Math.max(1, c.n));
    const palette = {};
    const tints = [[0.97, 0.95, 0.88], [0.93, 0.92, 0.86], [0.96, 0.92, 0.84], [0.92, 0.9, 0.84]];
    for (let t = 1; t <= nTeeth; t++) palette[t] = tints[t % tints.length];
    return { labels: L, palette, teeth: cen.filter((c) => c.n > 0), nTeeth };
  }

  // number segmented teeth along the arch, anchored to the prepared tooth
  function numberTeeth(seg, frame, prepFdi, prepPoint, upper) {
    if (!seg.teeth.length) return [];
    const superior = upper ? V.neg(frame.up) : frame.up;
    const right = V.norm(V.cross(frame.anterior, superior));
    // angle around the arch centre, measured from posterior-right
    const c0 = frame.center;
    const items = seg.teeth.map((t) => {
      const rel = V.perp(V.sub(t.c, c0), frame.up);
      return { ...t, lat: V.dot(rel, right), ant: V.dot(rel, frame.anterior) };
    });
    // order: patient right posterior → anterior → left posterior
    items.forEach((t) => (t.ang = Math.atan2(t.ant - (Math.min(...items.map((q) => q.ant)) - 10), t.lat)));
    items.sort((a, b) => a.ang - b.ang);
    const q1 = upper ? 1 : 4, q2 = upper ? 2 : 3;
    if (prepPoint) {
      // anchor on the prepared tooth: robust to missing teeth on the far side
      let anchor = 0, bd = Infinity;
      items.forEach((t, i) => { const d = V.dist(t.c, prepPoint); if (d < bd) { bd = d; anchor = i; } });
      const seq = [];
      for (let k = 8; k >= 1; k--) seq.push(q1 * 10 + k);
      for (let k = 1; k <= 8; k++) seq.push(q2 * 10 + k);
      const ai = seq.indexOf(prepFdi);
      return items.map((t, i) => {
        const s2 = ai + (i - anchor);
        return { c: t.c, fdi: s2 >= 0 && s2 < seq.length ? seq[s2] : null, id: t.id };
      });
    }
    // no prep marked yet: place each tooth by its distance along the arch from the midline.
    // Fit ant = A + C*lat^2 through the tooth centres, then map arc length to library widths.
    let sxx = 0, sx = 0, sy = 0, sxy = 0;
    const n = items.length;
    for (const t of items) { const x = t.lat * t.lat; sx += x; sy += t.ant; sxx += x * x; sxy += x * t.ant; }
    const C = (n * sxy - sx * sy) / Math.max(1e-9, n * sxx - sx * sx);
    const k = Math.max(1e-4, 2 * Math.abs(C));
    const arc = (x) => { const a = Math.abs(x); return (a * Math.sqrt(1 + k * k * a * a)) / 2 + Math.asinh(k * a) / (2 * k); };
    const widths = upper ? [8.6, 6.6, 7.6, 7.0, 6.6, 10.2, 9.2, 8.6] : [5.0, 5.5, 7.0, 7.0, 7.2, 11.2, 10.6, 10.0];
    return items.map((t) => {
      const sArc = arc(t.lat);
      let acc = 0, pos = null;
      for (let i = 0; i < 8; i++) { if (sArc < acc + widths[i]) { pos = i + 1; break; } acc += widths[i]; }
      return { c: t.c, fdi: pos ? (t.lat >= 0 ? q1 : q2) * 10 + pos : null, id: t.id };
    });
  }

  CIQ.CAD = {
    prepareScan, archFrame, detectMargin, livewire, nearestVertex, polarLoop, loopLength, resampleLoop, loopCentroid,
    smoothLoop, projectToSurface, computeDie, optimizeAxis, undercutArea, scanColors, Crown, segment, numberTeeth,
    consts: { NT, NV, NU },
  };
})();
