/* CrownIQ I/O: STL (binary/ASCII), PLY (ASCII/binary), OBJ, CIQM readers; STL writer. */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const Mesh = () => CIQ.Mesh;

  function parseSTL(buf) {
    const dv = new DataView(buf);
    const isBinary = (() => {
      if (buf.byteLength < 84) return false;
      const n = dv.getUint32(80, true);
      if (84 + n * 50 === buf.byteLength) return true;
      const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(256, buf.byteLength)));
      return !/^\s*solid[\s\S]*facet/i.test(head);
    })();
    if (isBinary) {
      const n = dv.getUint32(80, true);
      const soup = new Float32Array(n * 9);
      let o = 84;
      for (let t = 0; t < n; t++) {
        o += 12;
        for (let k = 0; k < 9; k++) soup[t * 9 + k] = dv.getFloat32(o + k * 4, true);
        o += 38;
      }
      return Mesh().weld(soup);
    }
    const text = new TextDecoder().decode(new Uint8Array(buf));
    const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
    const vals = [];
    let m;
    while ((m = re.exec(text))) vals.push(+m[1], +m[2], +m[3]);
    const nt = Math.floor(vals.length / 9);
    return Mesh().weld(Float32Array.from(vals.slice(0, nt * 9)));
  }

  function parsePLY(buf) {
    const bytes = new Uint8Array(buf);
    // locate end_header
    let headerEnd = -1;
    const limit = Math.min(bytes.length, 65536);
    const tag = 'end_header';
    for (let i = 0; i < limit - tag.length; i++) {
      let ok = true;
      for (let k = 0; k < tag.length; k++) if (bytes[i + k] !== tag.charCodeAt(k)) { ok = false; break; }
      if (ok) {
        let j = i + tag.length;
        while (j < bytes.length && bytes[j] !== 10) j++;
        headerEnd = j + 1;
        break;
      }
    }
    if (headerEnd < 0) throw new Error('This PLY file has no end_header line.');
    const header = new TextDecoder().decode(bytes.subarray(0, headerEnd));
    const lines = header.split(/\r?\n/);
    let format = 'ascii';
    const elements = [];
    for (const ln of lines) {
      const t = ln.trim().split(/\s+/);
      if (t[0] === 'format') format = t[1];
      else if (t[0] === 'element') elements.push({ name: t[1], count: +t[2], props: [] });
      else if (t[0] === 'property' && elements.length) {
        const el = elements[elements.length - 1];
        if (t[1] === 'list') el.props.push({ list: true, countType: t[2], type: t[3], name: t[4] });
        else el.props.push({ type: t[1], name: t[2] });
      }
    }
    const size = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
    const vEl = elements.find((e) => e.name === 'vertex');
    const fEl = elements.find((e) => e.name === 'face');
    if (!vEl || !fEl) throw new Error('This PLY file needs vertex and face elements.');
    const pos = new Float32Array(vEl.count * 3);
    const pi = ['x', 'y', 'z'].map((n) => vEl.props.findIndex((p) => p.name === n));
    const ci = ['red', 'green', 'blue'].map((n) => vEl.props.findIndex((p) => p.name === n || p.name === n.slice(0, 1) || p.name === 'diffuse_' + n));
    const hasColor = ci.every((i) => i >= 0);
    const col = hasColor ? new Float32Array(vEl.count * 3) : null;
    const idx = [];
    if (format === 'ascii') {
      const body = new TextDecoder().decode(bytes.subarray(headerEnd)).split(/\s+/).filter(Boolean);
      let o = 0;
      for (const el of elements) {
        for (let i = 0; i < el.count; i++) {
          if (el === vEl) {
            const vals = [];
            for (const p of el.props) {
              if (p.list) { const c = +body[o++]; o += c; vals.push(0); } else vals.push(+body[o++]);
            }
            pos[i * 3] = vals[pi[0]]; pos[i * 3 + 1] = vals[pi[1]]; pos[i * 3 + 2] = vals[pi[2]];
            if (col) for (let k = 0; k < 3; k++) { const t = el.props[ci[k]].type; const v = vals[ci[k]]; col[i * 3 + k] = /float|double/.test(t) ? v : v / 255; }
          } else {
            for (const p of el.props) {
              if (p.list) {
                const c = +body[o++];
                const poly = [];
                for (let k = 0; k < c; k++) poly.push(+body[o++]);
                if (el === fEl && (p.name === 'vertex_indices' || p.name === 'vertex_index'))
                  for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], poly[k], poly[k + 1]);
              } else o++;
            }
          }
        }
      }
    } else {
      const le = format === 'binary_little_endian';
      const dv = new DataView(buf);
      let o = headerEnd;
      const rd = (type) => {
        let v;
        switch (type) {
          case 'char': case 'int8': v = dv.getInt8(o); break;
          case 'uchar': case 'uint8': v = dv.getUint8(o); break;
          case 'short': case 'int16': v = dv.getInt16(o, le); break;
          case 'ushort': case 'uint16': v = dv.getUint16(o, le); break;
          case 'int': case 'int32': v = dv.getInt32(o, le); break;
          case 'uint': case 'uint32': v = dv.getUint32(o, le); break;
          case 'float': case 'float32': v = dv.getFloat32(o, le); break;
          case 'double': case 'float64': v = dv.getFloat64(o, le); break;
          default: throw new Error('Unsupported PLY type ' + type);
        }
        o += size[type];
        return v;
      };
      for (const el of elements) {
        for (let i = 0; i < el.count; i++) {
          if (el === vEl) {
            for (let k = 0; k < el.props.length; k++) {
              const p = el.props[k];
              if (p.list) { const c = rd(p.countType); for (let q = 0; q < c; q++) rd(p.type); continue; }
              const v = rd(p.type);
              const a = pi.indexOf(k);
              if (a >= 0) pos[i * 3 + a] = v;
              if (col) { const b = ci.indexOf(k); if (b >= 0) col[i * 3 + b] = /float|double/.test(p.type) ? v : v / 255; }
            }
          } else {
            for (const p of el.props) {
              if (p.list) {
                const c = rd(p.countType);
                if (el === fEl && (p.name === 'vertex_indices' || p.name === 'vertex_index')) {
                  const first = rd(p.type);
                  let prev = rd(p.type);
                  for (let k = 2; k < c; k++) { const cur = rd(p.type); idx.push(first, prev, cur); prev = cur; }
                } else for (let q = 0; q < c; q++) rd(p.type);
              } else rd(p.type);
            }
          }
        }
      }
    }
    return new (Mesh())(pos, Uint32Array.from(idx), col);
  }

  function parseOBJ(buf) {
    const text = new TextDecoder().decode(new Uint8Array(buf));
    const pos = [];
    const idx = [];
    const lines = text.split('\n');
    for (const raw of lines) {
      const ln = raw.trim();
      if (ln.startsWith('v ')) {
        const t = ln.split(/\s+/);
        pos.push(+t[1], +t[2], +t[3]);
      } else if (ln.startsWith('f ')) {
        const t = ln.split(/\s+/).slice(1).map((s) => {
          const i = parseInt(s.split('/')[0], 10);
          return i < 0 ? pos.length / 3 + i : i - 1;
        });
        for (let k = 1; k + 1 < t.length; k++) idx.push(t[0], t[k], t[k + 1]);
      }
    }
    return new (Mesh())(Float32Array.from(pos), Uint32Array.from(idx));
  }

  function parseCIQM(buf) {
    const dv = new DataView(buf);
    const nv = dv.getUint32(4, true), nt = dv.getUint32(8, true);
    const pos = new Float32Array(buf.slice(12, 12 + nv * 12));
    const idx = new Uint32Array(buf.slice(12 + nv * 12, 12 + nv * 12 + nt * 12));
    return new (Mesh())(pos, idx);
  }

  function parse(buf, name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    let mesh;
    if (ext === 'stl') mesh = parseSTL(buf);
    else if (ext === 'ply') mesh = parsePLY(buf);
    else if (ext === 'obj') mesh = parseOBJ(buf);
    else if (ext === 'ciqm') mesh = parseCIQM(buf);
    else {
      const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(64, buf.byteLength)));
      if (head.startsWith('ply')) mesh = parsePLY(buf);
      else if (head.startsWith('CIQM')) mesh = parseCIQM(buf);
      else mesh = parseSTL(buf);
    }
    if (!mesh.nT) throw new Error('No triangles were found in ' + name + '.');
    // unit guess: dental scans are ~20–90 mm across. Metres or microns get rescaled.
    const b = mesh.bounds();
    const diag = Math.hypot(b.size[0], b.size[1], b.size[2]);
    let scale = 1, note = '';
    if (diag > 0 && diag < 0.5) { scale = 1000; note = 'Converted from metres to millimetres.'; }
    else if (diag > 2000) { scale = 0.001; note = 'Converted from microns to millimetres.'; }
    if (scale !== 1) for (let i = 0; i < mesh.pos.length; i++) mesh.pos[i] *= scale;
    mesh.unitNote = note;
    return mesh;
  }

  function writeSTL(mesh, header = 'CrownIQ') {
    const nT = mesh.nT, p = mesh.pos, f = mesh.idx;
    const buf = new ArrayBuffer(84 + nT * 50);
    const dv = new DataView(buf);
    const enc = new TextEncoder().encode(header.slice(0, 79));
    new Uint8Array(buf, 0, 80).set(enc);
    dv.setUint32(80, nT, true);
    let o = 84;
    for (let t = 0; t < nT; t++) {
      const n = mesh.faceNormal(t).n;
      dv.setFloat32(o, n[0], true); dv.setFloat32(o + 4, n[1], true); dv.setFloat32(o + 8, n[2], true);
      o += 12;
      for (let k = 0; k < 3; k++) {
        const v = f[t * 3 + k] * 3;
        dv.setFloat32(o, p[v], true); dv.setFloat32(o + 4, p[v + 1], true); dv.setFloat32(o + 8, p[v + 2], true);
        o += 12;
      }
      dv.setUint16(o, 0, true);
      o += 2;
    }
    return buf;
  }

  // compact storage form for IndexedDB
  function packMesh(m) {
    return { pos: m.pos.buffer.slice(m.pos.byteOffset, m.pos.byteOffset + m.pos.byteLength), idx: m.idx.buffer.slice(m.idx.byteOffset, m.idx.byteOffset + m.idx.byteLength), colors: m.colors ? m.colors.buffer.slice(0) : null };
  }
  function unpackMesh(o) {
    return new (Mesh())(new Float32Array(o.pos), new Uint32Array(o.idx), o.colors ? new Float32Array(o.colors) : null);
  }

  CIQ.IO = { parse, parseSTL, parsePLY, parseOBJ, parseCIQM, writeSTL, packMesh, unpackMesh };
})();
