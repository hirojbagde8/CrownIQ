/* CrownIQ renderer: WebGL1 scene, trackball camera, touch + mouse controls, picking. */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const { V, M4, Q } = CIQ;

  const VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol;
uniform mat4 uMVP; uniform mat4 uView;
varying vec3 vN; varying vec3 vCol; varying vec3 vW; varying vec3 vV;
void main(){
  vN = (uView * vec4(aNrm,0.0)).xyz;
  vV = (uView * vec4(aPos,1.0)).xyz;
  vCol = aCol; vW = aPos;
  gl_Position = uMVP * vec4(aPos,1.0);
}`;
  const FS = `
precision highp float;
varying vec3 vN; varying vec3 vCol; varying vec3 vW; varying vec3 vV;
uniform vec3 uColor; uniform float uUseV; uniform float uOpacity;
uniform float uSpec; uniform float uShine; uniform float uRim; uniform vec3 uBack;
uniform float uClipOn; uniform vec4 uClip; uniform float uUnlit;
void main(){
  if (uClipOn > 0.5 && dot(vec4(vW,1.0), uClip) > 0.0) discard;
  vec3 n = normalize(vN);
  vec3 base = mix(uColor, vCol, uUseV);
  if (!gl_FrontFacing) { n = -n; base = base * uBack; }
  if (uUnlit > 0.5) { gl_FragColor = vec4(base * uOpacity, uOpacity); return; }
  vec3 v = normalize(-vV);
  vec3 L1 = normalize(vec3(-0.35, 0.55, 0.75));
  vec3 L2 = normalize(vec3(0.6, -0.2, 0.45));
  float d1 = max(dot(n, L1), 0.0), d2 = max(dot(n, L2), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  vec3 amb = mix(vec3(0.30, 0.31, 0.33), vec3(0.42, 0.42, 0.40), hemi);
  vec3 col = base * (amb + 0.56 * d1 + 0.2 * d2);
  vec3 h = normalize(L1 + v);
  col += uSpec * pow(max(dot(n, h), 0.0), uShine);
  float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  col += uRim * fr * vec3(0.9, 0.95, 1.0);
  gl_FragColor = vec4(col * uOpacity, uOpacity);
}`;

  class Camera {
    constructor() {
      this.target = [0, 0, 0];
      this.dist = 80;
      this.q = Q.identity(); // camera->world rotation
      this.fov = (28 * Math.PI) / 180;
      this.aspect = 1;
    }
    axes() {
      return { right: Q.rotate(this.q, [1, 0, 0]), up: Q.rotate(this.q, [0, 1, 0]), back: Q.rotate(this.q, [0, 0, 1]) };
    }
    eye() { return V.madd(this.target, this.axes().back, this.dist); }
    view() { const a = this.axes(); return M4.lookAt(this.eye(), this.target, a.up); }
    proj() {
      const near = Math.max(0.05, this.dist * 0.02), far = this.dist * 20 + 400;
      return M4.perspective(this.fov, this.aspect, near, far);
    }
    // look along -dir with given up
    setView(dir, up) {
      const back = V.norm(V.neg(dir));
      let u = V.norm(V.perp(up, back));
      if (V.len(V.perp(up, back)) < 1e-4) u = V.ortho(back);
      const right = V.cross(u, back);
      this.q = Q.fromBasis(right, u, back);
    }
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false }) || canvas.getContext('experimental-webgl');
      if (!gl) throw new Error('WebGL is not available on this device.');
      this.gl = gl;
      this.uint32 = !!gl.getExtension('OES_element_index_uint');
      this.prog = this._program(VS, FS);
      this.loc = {};
      for (const n of ['aPos', 'aNrm', 'aCol']) this.loc[n] = gl.getAttribLocation(this.prog, n);
      for (const n of ['uMVP', 'uView', 'uColor', 'uUseV', 'uOpacity', 'uSpec', 'uShine', 'uRim', 'uBack', 'uClipOn', 'uClip', 'uUnlit']) this.loc[n] = gl.getUniformLocation(this.prog, n);
      this.objects = new Map();
      this.camera = new Camera();
      this.clip = null; // [a,b,c,d]: discard where dot(p,n)+d > 0
      this.dirty = true;
      this.anim = null;
      this.onAfterRender = null;
      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
      this.resize();
    }

    _program(vs, fs) {
      const gl = this.gl;
      const mk = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.camera.aspect = w / h;
      this.dirty = true;
    }

    // geometry: {pos, nrm, idx, col?}; material: {color, opacity, spec, shine, rim, vertexColors, order, unlit, back}
    set(id, geom, mat = {}) {
      const gl = this.gl;
      let o = this.objects.get(id);
      if (!o) {
        o = { id, vbo: gl.createBuffer(), nbo: gl.createBuffer(), cbo: gl.createBuffer(), ibo: gl.createBuffer(), visible: true };
        this.objects.set(id, o);
      }
      if (geom) {
        let idx = geom.idx;
        const big = geom.pos.length / 3 > 65535;
        if (big && !this.uint32) throw new Error('This device cannot draw meshes this large.');
        o.type = big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        if (!big && !(idx instanceof Uint16Array)) idx = Uint16Array.from(idx);
        if (big && !(idx instanceof Uint32Array)) idx = Uint32Array.from(idx);
        gl.bindBuffer(gl.ARRAY_BUFFER, o.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, geom.pos, geom.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, o.nbo);
        gl.bufferData(gl.ARRAY_BUFFER, geom.nrm, geom.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
        o.count = idx.length;
        o.nV = geom.pos.length / 3;
        if (geom.col) this.setColors(id, geom.col);
        else o.hasCol = false;
      }
      o.mat = Object.assign({ color: [0.8, 0.8, 0.8], opacity: 1, spec: 0.15, shine: 30, rim: 0.0, vertexColors: false, order: 0, unlit: false, back: [0.55, 0.5, 0.5], clip: true }, o.mat || {}, mat);
      this.dirty = true;
      return o;
    }
    material(id, mat) { const o = this.objects.get(id); if (o) { Object.assign(o.mat, mat); this.dirty = true; } }
    setColors(id, col) {
      const gl = this.gl, o = this.objects.get(id);
      if (!o) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, o.cbo);
      gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
      o.hasCol = true;
      this.dirty = true;
    }
    updatePositions(id, pos, nrm) {
      const gl = this.gl, o = this.objects.get(id);
      if (!o) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, o.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.nbo);
      gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.DYNAMIC_DRAW);
      this.dirty = true;
    }
    show(id, v) { const o = this.objects.get(id); if (o && o.visible !== v) { o.visible = v; this.dirty = true; } }
    has(id) { return this.objects.has(id); }
    remove(id) {
      const o = this.objects.get(id);
      if (!o) return;
      const gl = this.gl;
      gl.deleteBuffer(o.vbo); gl.deleteBuffer(o.nbo); gl.deleteBuffer(o.cbo); gl.deleteBuffer(o.ibo);
      this.objects.delete(id);
      this.dirty = true;
    }
    clear() { for (const id of [...this.objects.keys()]) this.remove(id); }

    _loop(t) {
      if (this.anim) {
        const a = this.anim;
        const k = Math.min(1, (t - a.t0) / a.dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        this.camera.q = Q.slerp(a.q0, a.q1, e);
        this.camera.target = V.lerp(a.t0v, a.t1v, e);
        this.camera.dist = a.d0 + (a.d1 - a.d0) * e;
        this.dirty = true;
        if (k >= 1) this.anim = null;
      }
      if (this.dirty) { this.dirty = false; this.render(); }
      requestAnimationFrame(this._loop);
    }

    render() {
      const gl = this.gl, L = this.loc, cam = this.camera;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(this.prog);
      const view = cam.view(), proj = cam.proj();
      const mvp = M4.mul(proj, view);
      gl.uniformMatrix4fv(L.uMVP, false, mvp);
      gl.uniformMatrix4fv(L.uView, false, view);
      this.vp = mvp;
      const list = [...this.objects.values()].filter((o) => o.visible && o.count);
      const opaque = list.filter((o) => o.mat.opacity >= 0.999).sort((a, b) => a.mat.order - b.mat.order);
      const trans = list.filter((o) => o.mat.opacity < 0.999).sort((a, b) => a.mat.order - b.mat.order);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      for (const o of opaque) this._draw(o);
      if (trans.length) {
        // depth pre-pass: only the nearest layer of a see-through object is blended
        gl.colorMask(false, false, false, false);
        for (const o of trans) this._draw(o);
        gl.colorMask(true, true, true, true);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.depthFunc(gl.LEQUAL);
        for (const o of trans) this._draw(o);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      if (this.onAfterRender) this.onAfterRender();
    }

    _draw(o) {
      const gl = this.gl, L = this.loc, m = o.mat;
      gl.bindBuffer(gl.ARRAY_BUFFER, o.vbo);
      gl.enableVertexAttribArray(L.aPos);
      gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.nbo);
      gl.enableVertexAttribArray(L.aNrm);
      gl.vertexAttribPointer(L.aNrm, 3, gl.FLOAT, false, 0, 0);
      const useV = m.vertexColors && o.hasCol;
      if (useV && L.aCol >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, o.cbo);
        gl.enableVertexAttribArray(L.aCol);
        gl.vertexAttribPointer(L.aCol, 3, gl.FLOAT, false, 0, 0);
      } else if (L.aCol >= 0) {
        gl.disableVertexAttribArray(L.aCol);
        gl.vertexAttrib3f(L.aCol, 1, 1, 1);
      }
      gl.uniform3fv(L.uColor, m.color);
      gl.uniform1f(L.uUseV, useV ? 1 : 0);
      gl.uniform1f(L.uOpacity, m.opacity);
      gl.uniform1f(L.uSpec, m.spec);
      gl.uniform1f(L.uShine, m.shine);
      gl.uniform1f(L.uRim, m.rim);
      gl.uniform3fv(L.uBack, m.back);
      gl.uniform1f(L.uUnlit, m.unlit ? 1 : 0);
      const clipOn = this.clip && m.clip;
      gl.uniform1f(L.uClipOn, clipOn ? 1 : 0);
      gl.uniform4fv(L.uClip, this.clip || [0, 0, 0, 0]);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.ibo);
      gl.drawElements(gl.TRIANGLES, o.count, o.type, 0);
    }

    // ---------------------------------------------------------- camera helpers
    fit(bounds, dir, up, animate = true) {
      const r = Math.max(5, 0.5 * Math.hypot(bounds.size[0], bounds.size[1], bounds.size[2]));
      const d = r / Math.sin(this.camera.fov / 2) * (this.camera.aspect < 1 ? 1.15 / Math.max(0.55, this.camera.aspect) : 1.0);
      this.flyTo(bounds.center, d, dir, up, animate);
    }
    flyTo(target, dist, dir, up, animate = true) {
      const cam = this.camera;
      const q0 = cam.q.slice(), t0v = cam.target.slice(), d0 = cam.dist;
      if (dir) cam.setView(dir, up || [0, 0, 1]);
      const q1 = cam.q.slice();
      cam.q = q0;
      if (!animate) { cam.q = q1; cam.target = target.slice(); cam.dist = dist; this.dirty = true; return; }
      this.anim = { t0: performance.now(), dur: 450, q0, q1, t0v, t1v: target.slice(), d0, d1: dist };
      this.dirty = true;
    }
    orbit(dx, dy) {
      const cam = this.camera, a = cam.axes();
      const k = 0.0085;
      const q1 = Q.axisAngle(a.up, -dx * k);
      const q2 = Q.axisAngle(a.right, -dy * k);
      cam.q = Q.norm(Q.mul(Q.mul(q2, q1), cam.q));
      this.dirty = true;
    }
    roll(angle) {
      const cam = this.camera, a = cam.axes();
      cam.q = Q.norm(Q.mul(Q.axisAngle(a.back, angle), cam.q));
      this.dirty = true;
    }
    pan(dx, dy) {
      const cam = this.camera, a = cam.axes();
      const h = this.canvas.clientHeight || 1;
      const s = (2 * cam.dist * Math.tan(cam.fov / 2)) / h;
      cam.target = V.add(cam.target, V.add(V.scale(a.right, -dx * s), V.scale(a.up, dy * s)));
      this.dirty = true;
    }
    zoom(f, cx, cy) {
      const cam = this.camera;
      const nd = Math.min(800, Math.max(3, cam.dist * f));
      if (cx !== undefined) {
        // keep the point under the cursor fixed on the focal plane
        const r = this.ray(cx, cy);
        const focal = V.madd(cam.eye(), r.dir, cam.dist / Math.max(0.2, V.dot(r.dir, V.neg(cam.axes().back))));
        cam.target = V.lerp(focal, cam.target, nd / cam.dist);
      }
      cam.dist = nd;
      this.dirty = true;
    }
    // ray through css pixel (x,y relative to canvas)
    ray(x, y) {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      const nx = (x / w) * 2 - 1, ny = 1 - (y / h) * 2;
      const inv = M4.invert(M4.mul(this.camera.proj(), this.camera.view()));
      const p0 = M4.xform(inv, [nx, ny, -1]), p1 = M4.xform(inv, [nx, ny, 1]);
      return { origin: p0, dir: V.norm(V.sub(p1, p0)) };
    }
    project(p) {
      const m = this.vp || M4.mul(this.camera.proj(), this.camera.view());
      const x = p[0], y = p[1], z = p[2];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      const sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
      const sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
      return { x: (sx * 0.5 + 0.5) * this.canvas.clientWidth, y: (0.5 - sy * 0.5) * this.canvas.clientHeight, behind: w < 0 };
    }
  }

  // ---------------------------------------------------------------- input
  class Controls {
    constructor(renderer, el) {
      this.r = renderer;
      this.el = el;
      this.pointers = new Map();
      this.tool = null; // {onDown(x,y,e)->bool capture, onMove, onUp, onTap}
      this.onTap = null;
      this.enabled = true;
      el.addEventListener('pointerdown', (e) => this._down(e));
      el.addEventListener('pointermove', (e) => this._move(e));
      el.addEventListener('pointerup', (e) => this._up(e));
      el.addEventListener('pointercancel', (e) => this._up(e, true));
      el.addEventListener('wheel', (e) => { e.preventDefault(); const p = this._xy(e); this.r.zoom(Math.exp(e.deltaY * 0.0012), p.x, p.y); }, { passive: false });
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    _xy(e) { const b = this.el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
    _down(e) {
      if (!this.enabled) return;
      this.el.setPointerCapture(e.pointerId);
      const p = this._xy(e);
      this.pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), button: e.button });
      if (this.pointers.size === 1) {
        this.captured = false;
        this.moved = false;
        if (this.tool && this.tool.onDown && e.button === 0) this.captured = !!this.tool.onDown(p.x, p.y, e);
      } else if (this.pointers.size === 2) {
        if (this.captured && this.tool && this.tool.onUp) this.tool.onUp(p.x, p.y, true);
        this.captured = false;
        this.moved = true;
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ang: Math.atan2(b.y - a.y, b.x - a.x) };
      }
    }
    _move(e) {
      const pt = this.pointers.get(e.pointerId);
      const p = this._xy(e);
      if (!pt) { if (this.tool && this.tool.onHover) this.tool.onHover(p.x, p.y); return; }
      const dx = p.x - pt.x, dy = p.y - pt.y;
      pt.x = p.x; pt.y = p.y;
      if (Math.hypot(p.x - pt.sx, p.y - pt.sy) > 6) this.moved = true;
      if (this.pointers.size === 1) {
        if (this.captured) { if (this.tool.onMove) this.tool.onMove(p.x, p.y, e); return; }
        if (!this.moved) return;
        if (pt.button === 2 || pt.button === 1 || e.shiftKey) this.r.pan(dx, dy);
        else this.r.orbit(dx, dy);
      } else if (this.pointers.size === 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        if (d > 10 && this.pinch.d > 10) this.r.zoom(this.pinch.d / d, cx, cy);
        this.r.pan(cx - this.pinch.cx, cy - this.pinch.cy);
        let da = ang - this.pinch.ang;
        if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        if (Math.abs(da) < 0.3) this.r.roll(-da);
        this.pinch = { d, cx, cy, ang };
      }
    }
    _up(e, cancel) {
      const pt = this.pointers.get(e.pointerId);
      if (!pt) return;
      const p = this._xy(e);
      const wasSingle = this.pointers.size === 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (!wasSingle) { this.moved = true; return; }
      if (this.captured) {
        this.captured = false;
        if (this.tool && this.tool.onUp) this.tool.onUp(p.x, p.y, cancel);
        return;
      }
      if (!cancel && !this.moved && performance.now() - pt.t < 600) {
        if (this.tool && this.tool.onTap) { if (this.tool.onTap(p.x, p.y, e) !== false) return; }
        if (this.onTap) this.onTap(p.x, p.y, e);
      }
    }
  }

  // ---------------------------------------------------------------- primitive geometry
  const Geo = {
    // closed or open polyline as a tube
    tube(points, radius, closed = true, sides = 8) {
      const n = points.length;
      if (n < 2) return null;
      const pos = new Float32Array(n * sides * 3), nrm = new Float32Array(n * sides * 3);
      let prevN = null;
      for (let i = 0; i < n; i++) {
        const a = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
        const b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
        const t = V.norm(V.sub(b, a));
        let nn = prevN ? V.norm(V.perp(prevN, t)) : V.ortho(t);
        if (!isFinite(nn[0]) || V.len(nn) < 0.5) nn = V.ortho(t);
        prevN = nn;
        const bn = V.cross(t, nn);
        for (let s = 0; s < sides; s++) {
          const ang = (s / sides) * Math.PI * 2;
          const dir = V.add(V.scale(nn, Math.cos(ang)), V.scale(bn, Math.sin(ang)));
          const k = (i * sides + s) * 3;
          pos[k] = points[i][0] + dir[0] * radius; pos[k + 1] = points[i][1] + dir[1] * radius; pos[k + 2] = points[i][2] + dir[2] * radius;
          nrm[k] = dir[0]; nrm[k + 1] = dir[1]; nrm[k + 2] = dir[2];
        }
      }
      const segs = closed ? n : n - 1;
      const idx = new Uint32Array(segs * sides * 6);
      let m = 0;
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % n;
        for (let s = 0; s < sides; s++) {
          const s2 = (s + 1) % sides;
          const a = i * sides + s, b = i * sides + s2, c = j * sides + s2, d = j * sides + s;
          idx[m++] = a; idx[m++] = d; idx[m++] = c;
          idx[m++] = a; idx[m++] = c; idx[m++] = b;
        }
      }
      return { pos, nrm, idx };
    },
    // merged low-poly spheres
    spheres(points, radius) {
      const ico = Geo._ico || (Geo._ico = Geo._icosphere(1));
      const nv = ico.pos.length / 3, ni = ico.idx.length;
      const pos = new Float32Array(points.length * nv * 3), nrm = new Float32Array(points.length * nv * 3);
      const idx = new Uint32Array(points.length * ni);
      points.forEach((p, k) => {
        for (let i = 0; i < nv; i++) {
          pos[(k * nv + i) * 3] = p[0] + ico.pos[i * 3] * radius;
          pos[(k * nv + i) * 3 + 1] = p[1] + ico.pos[i * 3 + 1] * radius;
          pos[(k * nv + i) * 3 + 2] = p[2] + ico.pos[i * 3 + 2] * radius;
          nrm.set(ico.pos.subarray(i * 3, i * 3 + 3), (k * nv + i) * 3);
        }
        for (let i = 0; i < ni; i++) idx[k * ni + i] = ico.idx[i] + k * nv;
      });
      return { pos, nrm, idx };
    },
    _icosphere(sub) {
      const t = (1 + Math.sqrt(5)) / 2;
      let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
      let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
      for (let s = 0; s < sub; s++) {
        const cache = new Map();
        const mid = (a, b) => {
          const k = a < b ? a + '_' + b : b + '_' + a;
          if (cache.has(k)) return cache.get(k);
          verts.push(V.norm(V.lerp(verts[a], verts[b], 0.5)));
          cache.set(k, verts.length - 1);
          return verts.length - 1;
        };
        const nf = [];
        for (const [a, b, c] of faces) {
          const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
          nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
        }
        faces = nf;
      }
      return { pos: Float32Array.from(verts.flat()), idx: Uint32Array.from(faces.flat()) };
    },
    // arrow from p along dir
    arrow(p, dir, length, radius) {
      const d = V.norm(dir), a = V.ortho(d), b = V.cross(d, a);
      const sides = 16, pos = [], nrm = [], idx = [];
      const shaft = length * 0.78;
      const ring = (center, r, nOff) => {
        const base = pos.length / 3;
        for (let s = 0; s < sides; s++) {
          const ang = (s / sides) * Math.PI * 2;
          const dv = V.add(V.scale(a, Math.cos(ang)), V.scale(b, Math.sin(ang)));
          const q = V.madd(center, dv, r);
          pos.push(...q);
          nrm.push(...V.norm(V.madd(dv, d, nOff)));
        }
        return base;
      };
      const r0 = ring(p, radius, 0), r1 = ring(V.madd(p, d, shaft), radius, 0);
      const r2 = ring(V.madd(p, d, shaft), radius * 2.6, 0.5);
      const tip = pos.length / 3;
      pos.push(...V.madd(p, d, length)); nrm.push(...d);
      for (let s = 0; s < sides; s++) {
        const s2 = (s + 1) % sides;
        idx.push(r0 + s, r1 + s, r1 + s2, r0 + s, r1 + s2, r0 + s2);
        idx.push(r2 + s, tip, r2 + s2);
        idx.push(r1 + s, r2 + s, r2 + s2, r1 + s, r2 + s2, r1 + s2);
      }
      return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), idx: Uint32Array.from(idx) };
    },
  };

  CIQ.Renderer = Renderer;
  CIQ.Controls = Controls;
  CIQ.Geo = Geo;
})();
