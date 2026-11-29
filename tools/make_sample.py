#!/usr/bin/env python3
"""Generate the CrownIQ demo case.

Builds two open "intraoral scan" surfaces with an implicit-surface model and
marching cubes:
  * lower arch with tooth 36 prepared for a full crown (chamfer finish line)
  * upper arch (antagonist) in maximum intercuspation with the original 36

Output: compact .ciqm meshes (float32 positions + uint32 indices) for the app,
and optional binary STL copies for testing the import path.

Coordinates are millimetres. +Z is occlusal for the lower arch, +Y is anterior,
+X is the patient's right.
"""
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

H = 0.25  # voxel size (mm)


def smin(a, b, k):
    h = np.clip(k - np.abs(a - b), 0, None) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


# ---------------------------------------------------------------- arch curve
def arch_polyline(W, D, xmax, step=0.05):
    xs = np.arange(0, xmax, 0.01)
    ys = D * (1 - (xs / W) ** 2)
    pts = np.stack([xs, ys], 1)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    return pts, s


def arch_frame(pts, s, sq):
    """Point, distal tangent and buccal normal at arc length sq (right side)."""
    i = np.searchsorted(s, sq)
    i = int(np.clip(i, 1, len(s) - 1))
    t = (sq - s[i - 1]) / (s[i] - s[i - 1])
    p = pts[i - 1] * (1 - t) + pts[i] * t
    tan = pts[i] - pts[i - 1]
    tan = tan / np.linalg.norm(tan)
    nrm = np.array([tan[1], -tan[0]])  # outward (buccal) for right side
    if nrm[1] * p[1] < 0 and p[1] > 0:
        nrm = -nrm
    return p, tan, nrm


# ------------------------------------------------------------ tooth library
# MD width, BL width, crown height, type
LOWER = [(5.0, 5.8, 9.0, 'inc'), (5.5, 6.2, 9.5, 'inc'), (7.0, 7.5, 11.0, 'can'),
         (7.0, 7.6, 8.5, 'pm'), (7.2, 8.2, 8.0, 'pm'), (11.2, 10.4, 7.5, 'm1'),
         (10.6, 10.0, 7.0, 'm2')]
UPPER = [(8.6, 7.0, 10.5, 'inc'), (6.6, 6.0, 9.0, 'inc'), (7.6, 8.0, 10.0, 'can'),
         (7.0, 9.0, 8.5, 'pm'), (6.6, 9.0, 7.8, 'pm'), (10.2, 11.2, 7.5, 'um1'),
         (9.2, 11.0, 7.0, 'um2')]

CUSPS = {
    # (u, v, height, sigma) in footprint-normalised coords, u: +distal, v: +buccal
    'm1': [(-0.52, 0.42, 1.55, 0.42), (0.02, 0.48, 1.45, 0.40), (0.60, 0.32, 1.2, 0.34),
           (-0.46, -0.45, 1.85, 0.42), (0.38, -0.46, 1.75, 0.40)],
    'm2': [(-0.45, 0.42, 1.5, 0.45), (0.42, 0.42, 1.35, 0.42),
           (-0.42, -0.45, 1.75, 0.45), (0.40, -0.45, 1.6, 0.43)],
    'um1': [(-0.48, 0.48, 1.6, 0.42), (0.42, 0.48, 1.45, 0.40),
            (-0.32, -0.42, 1.95, 0.50), (0.52, -0.48, 1.2, 0.36)],
    'um2': [(-0.45, 0.48, 1.5, 0.44), (0.42, 0.45, 1.3, 0.42),
            (-0.15, -0.45, 1.8, 0.52)],
    'pm': [(0.0, 0.42, 1.9, 0.55), (0.0, -0.48, 1.35, 0.45)],
}


def footprint(theta, a, b, n=2.6):
    c = np.abs(np.cos(theta)) / a
    s = np.abs(np.sin(theta)) / b
    return (c ** n + s ** n) ** (-1.0 / n)


def bump(d, sigma):
    q = np.clip(1 - (d / sigma) ** 2, 0, None)
    return q * q


def occlusal_top(kind, u, v, h):
    """Height of the occlusal surface above the CEJ for posterior teeth."""
    if kind in CUSPS:
        top = np.full_like(u, h - 2.0)
        for cu, cv, ch, cs in CUSPS[kind]:
            top = top + ch * bump(np.hypot(u - cu, (v - cv) * 1.1), cs)
        # marginal ridges
        top = top + 0.9 * bump(np.abs(np.abs(u) - 0.86), 0.16) * bump(v, 0.75)
        # central groove
        top = top - 0.35 * bump(v + 0.02, 0.12) * (np.abs(u) < 0.75)
        return top
    if kind == 'can':
        return h - 2.2 * np.abs(u) ** 1.3 - 1.4 * (v + 0.05) ** 2
    # incisor: nearly flat incisal edge
    return h - 0.35 * u * u - 0.4 * v * v


def tooth_field(kind, a, b, h, xl, yl, zl, prep=None):
    """Implicit field (negative inside) in tooth-local coordinates.

    zl = 0 at the CEJ, crown tip near zl = h.
    """
    r = np.hypot(xl, yl)
    th = np.arctan2(yl, xl)
    zz = np.clip(zl / h, -2, 1.2)
    if kind in ('inc',):
        sa = 0.80 + 0.20 * np.exp(-((zz - 0.70) / 0.35) ** 2)
        sb = np.where(zz < 0.25, 0.86 + 0.14 * np.exp(-((zz - 0.2) / 0.25) ** 2),
                      np.clip(1.0 - 1.05 * (zz - 0.25), 0.16, 1.0))
    elif kind == 'can':
        sa = 0.78 + 0.22 * np.exp(-((zz - 0.62) / 0.32) ** 2)
        sb = np.where(zz < 0.3, 0.9 + 0.1 * np.exp(-((zz - 0.25) / 0.25) ** 2),
                      np.clip(1.0 - 0.75 * (zz - 0.3), 0.3, 1.0))
    else:
        sa = 0.84 + 0.16 * np.exp(-((zz - 0.62) / 0.30) ** 2)
        sb = 0.86 + 0.14 * np.exp(-((zz - 0.30) / 0.30) ** 2) - 0.10 * np.clip(zz - 0.6, 0, 1)
    below = zl < 0
    sa = np.where(below, 0.84 - 0.035 * (-zl), sa)
    sb = np.where(below, 0.86 - 0.035 * (-zl), sb)
    R = footprint(th, a * sa, b * sb)
    side = r - R
    u = xl / a
    v = yl / b
    top = occlusal_top(kind, u, v, h)
    f = smax(side, zl - top, 0.9 if kind not in ('inc', 'can') else 0.5)
    if prep is None:
        return f
    # ---- full-crown preparation with chamfer
    zm, c, hp, taper = prep['zm'], prep['c'], prep['hp'], np.tan(np.radians(prep['taper']))
    Rm = footprint(th, a * (0.84 + 0.16 * np.exp(-((zm / h - 0.62) / 0.30) ** 2)),
                   b * (0.86 + 0.14 * np.exp(-((zm / h - 0.30) / 0.30) ** 2)))
    dz = zl - zm
    inset = np.where(dz < c, np.sqrt(np.clip(c * c - (c - np.clip(dz, 0, c)) ** 2, 0, None)), c)
    rp = Rm - inset - taper * np.clip(dz - c, 0, None)
    topp = zm + hp - 1.05 + 0.55 * np.clip((occlusal_top(kind, u, v, h) - (h - 2.0)) / 1.8, 0, 1.2)
    fp = smax(r - rp, zl - topp, 0.7)
    return np.where(zl < zm, f, fp)


# ----------------------------------------------------------------- the arch
def build_arch(upper, prep_tooth=None, low_height=None, grid=None, prep=None):
    teeth = UPPER if upper else LOWER
    W, D = (27.5, 32.0) if upper else (25.0, 28.0)
    pts, s = arch_polyline(W, D, 40.0)
    total = sum(t[0] for t in teeth)
    sgn_z = -1.0 if upper else 1.0

    def tip_z(sq):
        curve = -1.0 * np.clip((sq - 20.0) / 33.0, 0, None) ** 1.5
        return curve

    # tooth placement (both sides)
    placed = []
    for side in (+1, -1):  # +1 patient's right (+X)
        acc = 0.0
        for idx, (md, bl, hc, kind) in enumerate(teeth):
            sc = acc + md / 2
            acc += md
            p, tan, nrm = arch_frame(pts, s, sc)
            p = p.copy()
            if side < 0:
                p[0] = -p[0]
                tan = np.array([-tan[0], tan[1]])
                nrm = np.array([-nrm[0], nrm[1]])
            quadrant = (1 if side > 0 else 2) if upper else (4 if side > 0 else 3)
            fdi = quadrant * 10 + idx + 1
            tz = tip_z(sc)
            if upper:
                tz = tz - (2.4 if kind == 'inc' else (1.4 if kind == 'can' else 0.6))
            placed.append(dict(fdi=fdi, md=md, bl=bl, h=hc, kind=kind, c=p, t=tan, n=nrm,
                               s=sc, side=side, tip=tz, cej=tz - sgn_z * hc, s0=acc - md, s1=acc))
            if prep_tooth == fdi:
                placed[-1]['prep'] = prep

    xs = np.arange(grid[0][0], grid[0][1], H)
    ys = np.arange(grid[1][0], grid[1][1], H)
    zs = np.arange(grid[2][0], grid[2][1], H)
    X, Y = np.meshgrid(xs, ys, indexing='ij')

    # ---- gingiva: horseshoe around the arch
    full = np.concatenate([pts * [-1, 1], pts])[::5]
    full_s = np.concatenate([-s, s])[::5]
    tree = cKDTree(full)
    dist, ii = tree.query(np.stack([X.ravel(), Y.ravel()], 1))
    ss = np.abs(full_s[ii]).reshape(X.shape)
    near = full[ii].reshape(X.shape + (2,))
    vec = np.stack([X, Y], -1) - near
    # outward direction: away from arch interior (approx centroid (0, D*0.45))
    out = near - np.array([0.0, D * 0.42])
    sgn = np.sign((vec * out).sum(-1))
    d = dist.reshape(X.shape) * sgn  # + buccal

    # crest height along the arch from tooth CEJs + papillae
    def crest_at(sq, d_signed):
        cr = np.zeros_like(sq)
        for t in placed:
            if t['side'] != 1:
                continue
            w = t['md']
            m = (sq >= t['s0']) & (sq < t['s1'])
            ph = (sq - t['s0']) / w
            pap = np.cos(np.pi * ph) ** 2
            pap = pap ** 2
            base = t['cej'] + sgn_z * 1.1
            amp = 1.9 if t['kind'] in ('inc', 'can') else 1.5
            cr = np.where(m, base + sgn_z * amp * pap, cr)
        last = [t for t in placed if t['side'] == 1][-1]
        base_last = last['cej'] + sgn_z * 1.1
        tail = np.clip((sq - last['s1']) / 3.0, 0, 1)
        cr = np.where(sq >= last['s1'], base_last + sgn_z * 1.5 * (1 - tail) - sgn_z * 0.5 * tail, cr)
        return cr

    crest = crest_at(ss, d)
    # prep site: gingiva retracted below the finish line
    if prep_tooth is not None:
        pt = [t for t in placed if t['fdi'] == prep_tooth][0]
        side_ok = np.sign(X) == np.sign(pt['c'][0])
        inrange = (ss > pt['s0'] - 2.5) & (ss < pt['s1'] + 2.5) & side_ok
        # distance-weighted blend to the retracted level
        wgt = np.clip(1 - (np.maximum(pt['s0'] - ss, ss - pt['s1']).clip(0) / 2.5), 0, 1)
        retract = pt['cej'] + sgn_z * (pt['prep']['zm'] - 0.55)
        crest = np.where(inrange, crest * (1 - wgt) + np.minimum(crest, retract) * wgt, crest)
        if upper:
            crest = np.where(inrange, crest * (1 - wgt) + np.maximum(crest, retract) * wgt, crest)

    tt = np.clip((ss - 10.0) / 14.0, 0, 1)
    half_w = 5.6 + 1.2 * tt * tt * (3 - 2 * tt)
    A = np.abs(d) - half_w
    # dome: crest falls away buccally/lingually
    B = crest - sgn_z * 0.10 * d * d
    Z = zs[None, None, :]
    if upper:
        G = smax(A[..., None], (B[..., None] - Z), 1.2)
    else:
        G = smax(A[..., None], (Z - B[..., None]), 1.2)
    F = G.astype(np.float32)

    # ---- teeth
    for t in placed:
        cx, cy = t['c']
        rad = max(t['md'], t['bl']) * 0.75 + 1.5
        i0 = max(0, int((cx - rad - xs[0]) / H)); i1 = min(len(xs), int((cx + rad - xs[0]) / H) + 1)
        j0 = max(0, int((cy - rad - ys[0]) / H)); j1 = min(len(ys), int((cy + rad - ys[0]) / H) + 1)
        sub = (slice(i0, i1), slice(j0, j1), slice(None))
        PX = xs[i0:i1][:, None, None] - cx
        PY = ys[j0:j1][None, :, None] - cy
        xl = PX * t['t'][0] + PY * t['t'][1]
        yl = PX * t['n'][0] + PY * t['n'][1]
        zl = sgn_z * (zs[None, None, :] - t['cej'])
        xl, yl, zl = np.broadcast_arrays(xl, yl, zl)
        if t['side'] < 0:
            pass  # mirrored frames already make +x distal and +y buccal
        prep = t.get('prep')
        f = tooth_field(t['kind'], t['md'] * 0.492, t['bl'] * 0.5, t['h'], xl, yl, zl, prep)
        if upper and low_height is not None:
            # keep the antagonist out of the lower arch: conform to it in contact zones
            LH = low_height[0](xs[i0:i1], ys[j0:j1])[..., None]
            f = np.maximum(f, (LH + 0.04) - zs[None, None, :])
        F[sub] = smin(F[sub], f.astype(np.float32), 0.45)
    return F, xs, ys, zs, placed


def mesh_from_field(F, xs, ys, zs, cut_z, keep_below):
    verts, faces, _, _ = marching_cubes(-F, level=0.0, spacing=(H, H, H))
    verts += np.array([xs[0], ys[0], zs[0]])
    # drop the base to make an open scan surface
    vz = verts[faces][:, :, 2]
    if keep_below:
        keep = (vz < cut_z).all(1)
    else:
        keep = (vz > cut_z).all(1)
    faces = faces[keep]
    used = np.unique(faces)
    remap = -np.ones(len(verts), np.int64)
    remap[used] = np.arange(len(used))
    verts = verts[used]
    faces = remap[faces]
    # keep the largest connected component only
    import scipy.sparse as sp
    import scipy.sparse.csgraph as cg
    n = len(verts)
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    g = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n))
    ncomp, lab = cg.connected_components(g, directed=False)
    big = np.bincount(lab).argmax()
    fk = lab[faces[:, 0]] == big
    faces = faces[fk]
    used = np.unique(faces)
    remap = -np.ones(len(verts), np.int64)
    remap[used] = np.arange(len(used))
    verts = verts[used]
    faces = remap[faces]
    # orient faces outward: faces at the occlusal extreme must face away from the base
    tri = verts[faces]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    cz = tri[:, :, 2].mean(1)
    if keep_below:
        sel = cz < np.percentile(cz, 3)
        flip = fn[sel, 2].sum() > 0
    else:
        sel = cz > np.percentile(cz, 97)
        flip = fn[sel, 2].sum() < 0
    if flip:
        faces = faces[:, [0, 2, 1]]
    return verts.astype(np.float32), faces.astype(np.uint32)


def taubin(verts, faces, iters=4, lam=0.5, mu=-0.53):
    import scipy.sparse as sp
    n = len(verts)
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    A.data[:] = 1
    deg = np.asarray(A.sum(1)).ravel()
    # boundary vertices stay fixed
    fe = np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), 1)
    uq, cnt = np.unique(fe, axis=0, return_counts=True)
    bnd = np.zeros(n, bool)
    bnd[uq[cnt == 1].ravel()] = True
    v = verts.astype(np.float64)
    for _ in range(iters):
        for k in (lam, mu):
            avg = (A @ v) / deg[:, None]
            dv = k * (avg - v)
            dv[bnd] = 0
            v = v + dv
    return v.astype(np.float32)


def write_ciqm(path, verts, faces):
    with open(path, 'wb') as f:
        f.write(b'CIQM')
        f.write(struct.pack('<II', len(verts), len(faces)))
        f.write(verts.astype('<f4').tobytes())
        f.write(faces.astype('<u4').tobytes())


def write_stl(path, verts, faces):
    tri = verts[faces]
    nrm = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
    rec = np.zeros(len(faces), dtype=[('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')])
    rec['n'] = nrm
    rec['v'] = tri
    with open(path, 'wb') as f:
        f.write(b'CrownIQ demo scan'.ljust(80, b' '))
        f.write(struct.pack('<I', len(faces)))
        f.write(rec.tobytes())


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else 'app/src/main/assets/www/sample')
    stl_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    out.mkdir(parents=True, exist_ok=True)

    prep = dict(zm=0.9, c=0.75, hp=4.6, taper=6.0)
    grid_low = ((-36, 36), (-22, 37), (-15.0, 2.6))

    # original lower arch (for the antagonist's occlusal contacts)
    import time
    t0 = time.time()
    Fo, xs, ys, zs, placed_o = build_arch(False, grid=grid_low)
    inside = Fo < 0
    zidx = np.where(inside.any(2), inside.shape[2] - 1 - np.argmax(inside[:, :, ::-1], axis=2), -1)
    top = np.where(zidx >= 0, zs[np.clip(zidx, 0, None)], -99.0)
    from scipy.interpolate import RegularGridInterpolator
    interp = RegularGridInterpolator((xs, ys), top, bounds_error=False, fill_value=-99.0)

    def low_height(qx, qy):
        QX, QY = np.meshgrid(qx, qy, indexing='ij')
        return interp(np.stack([QX.ravel(), QY.ravel()], 1)).reshape(QX.shape)

    print('original lower field', time.time() - t0)

    t0 = time.time()
    F, xs, ys, zs, placed = build_arch(False, prep_tooth=36, grid=grid_low, prep=prep)
    print('prepared lower field', time.time() - t0)
    v, f = mesh_from_field(F, xs, ys, zs, cut_z=-13.6, keep_below=False)
    v = taubin(v, f, iters=3)
    print('lower', len(v), len(f))
    write_ciqm(out / 'lower.ciqm', v, f)
    if stl_dir:
        stl_dir.mkdir(parents=True, exist_ok=True)
        write_stl(stl_dir / 'demo_lower_prep36.stl', v, f)

    t0 = time.time()
    grid_up = ((-38, 38), (-22, 40), (-4.0, 15.0))
    # the antagonist keeps its own cusp anatomy; it is then lowered until the posterior
    # teeth just touch (natural point contacts instead of an imprint of the lower arch)
    Fu, xs_u, ys_u, zs_u, placed_u = build_arch(True, low_height=None, grid=grid_up)
    ins = Fu < 0
    has = ins.any(2)
    zlow_idx = np.argmax(ins, axis=2)
    up_bottom = np.where(has, zs_u[zlow_idx], 99.0)
    from scipy.interpolate import RegularGridInterpolator as RGI
    up_interp = RGI((xs_u, ys_u), up_bottom, bounds_error=False, fill_value=99.0)
    QX, QY = np.meshgrid(xs, ys, indexing='ij')
    ub = up_interp(np.stack([QX.ravel(), QY.ravel()], 1)).reshape(QX.shape)
    # posterior teeth only, excluding the prepared 36 region
    post = (np.abs(QX) > 14) & (top > -50) & (ub < 50) & ~((QX < -19) & (QX > -29.5) & (QY > -3.5) & (QY < 7.5))
    gap = (ub - top)[post]
    shift = -(np.percentile(gap, 0.05) - 0.03)
    print('upper field', time.time() - t0, 'min posterior gap before %.2f, shifting %.2f' % (gap.min(), shift))
    v, f = mesh_from_field(Fu, xs_u, ys_u, zs_u, cut_z=13.6, keep_below=True)
    v = taubin(v, f, iters=3)
    v[:, 2] += shift
    print('upper', len(v), len(f))
    write_ciqm(out / 'upper.ciqm', v, f)
    if stl_dir:
        write_stl(stl_dir / 'demo_upper.stl', v, f)


if __name__ == '__main__':
    main()
