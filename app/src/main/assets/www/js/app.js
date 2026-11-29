/* CrownIQ application: cases, workflow steps, viewport tools, export. */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const { V, U, CAD, IO, Store, Library, Geo } = CIQ;

  const MATERIALS = {
    zirconia: { label: 'Zirconia', long: 'Monolithic zirconia', minOcclusal: 0.5, minAxial: 0.5, cementGap: 0.08, color: [0.86, 0.85, 0.82] },
    lds: { label: 'Lithium disilicate', long: 'Lithium disilicate, monolithic', minOcclusal: 1.0, minAxial: 1.0, cementGap: 0.08, color: [0.86, 0.82, 0.74] },
    pmma: { label: 'PMMA provisional', long: 'Milled PMMA provisional', minOcclusal: 1.5, minAxial: 1.5, cementGap: 0.1, color: [0.88, 0.8, 0.71] },
    resin: { label: 'Printed crown resin', long: '3D-printed permanent crown resin', minOcclusal: 1.0, minAxial: 1.0, cementGap: 0.1, color: [0.87, 0.83, 0.75] },
  };
  const STEPS = [
    { id: 'scans', label: 'Scans' },
    { id: 'margin', label: 'Margin' },
    { id: 'axis', label: 'Axis' },
    { id: 'crown', label: 'Crown' },
    { id: 'check', label: 'Check' },
    { id: 'export', label: 'Export' },
  ];
  const DEMO_SEED_XY = [-24.18, 1.81];

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mm = (x, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d) + ' mm');

  function defaultParams(material) {
    const M = MATERIALS[material] || MATERIALS.zirconia;
    return {
      material, cementGap: M.cementGap, occlusalGap: 0.0, marginSeal: 0.5, minOcclusal: M.minOcclusal, minAxial: M.minAxial,
      proximal: 0.02, occlusal: 0.05, scaleMD: 1, scaleBL: 1, scaleH: 1, cusp: 1, rotate: 0, shiftM: 0, shiftB: 0, flipMD: false,
      adaptContacts: true, adaptOcclusion: true, enforceThickness: true,
    };
  }

  const App = {
    rec: null,
    rt: null,
    step: 'scans',
    marginMode: 'detect',
    mapMode: 'thickness',
    sculpt: { mode: 'off', radius: 1.6, strength: 0.05 },
    section: { on: false, offset: 0, dir: 'bl' },

    // ============================================================ boot
    async init() {
      try {
        this.r = new CIQ.Renderer($('#gl'));
      } catch (e) {
        document.body.innerHTML = '<div style="padding:24px;font-family:sans-serif"><h2>3D graphics are unavailable</h2><p>CrownIQ needs WebGL. Update Android System WebView or Chrome, then open CrownIQ again.</p></div>';
        return;
      }
      this.ctl = new CIQ.Controls(this.r, $('#gl'));
      this.r.onAfterRender = () => this.updateLabels();
      const ro = new ResizeObserver(() => this.r.resize());
      ro.observe($('#viewport'));
      window.addEventListener('resize', () => this.r.resize());
      document.addEventListener('click', (e) => this.onClick(e));
      document.addEventListener('input', (e) => this.onInput(e));
      document.addEventListener('change', (e) => this.onChange(e));
      $('#file-input').addEventListener('change', (e) => this.onFile(e));
      window.ciqBack = () => this.back();
      window.ciqPause = () => this.saveNow();
      await this.renderHome();
    },

    // ============================================================ helpers
    toast(msg, bad) {
      const t = $('#toast');
      t.textContent = msg;
      t.className = 'show' + (bad ? ' bad' : '');
      clearTimeout(this._tt);
      this._tt = setTimeout(() => (t.className = ''), bad ? 4200 : 2600);
    },
    async busy(msg, fn) {
      $('#busy-msg').textContent = msg;
      $('#busy').hidden = false;
      await U.frame();
      try { return await fn(); }
      catch (e) { console.error(e); this.toast(e.message || String(e), true); return undefined; }
      finally { $('#busy').hidden = true; }
    },
    modal(html, onMount) {
      const root = $('#modal-root');
      root.innerHTML = `<div class="scrim" data-act="close-modal-bg"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
      if (onMount) onMount(root.querySelector('.sheet'));
    },
    closeModal() { $('#modal-root').innerHTML = ''; },
    back() {
      if ($('#modal-root').innerHTML) { this.closeModal(); return true; }
      if (!$('#work').hidden) { this.goHome(); return true; }
      return false;
    },
    saveSoon() {
      clearTimeout(this._st);
      this._st = setTimeout(() => this.saveNow(), 500);
    },
    async saveNow() {
      if (!this.rec) return;
      const rt = this.rt;
      if (rt) {
        this.rec.margin = rt.margin ? rt.margin.map((p) => p.map((x) => +x.toFixed(4))) : null;
        this.rec.axis = rt.axis || null;
        this.rec.hasCrown = !!rt.crown;
      }
      this.rec.step = this.step;
      try { await Store.putCase(this.rec); } catch (e) { console.warn(e); }
    },
    statusOf(rec) {
      if (rec.exported) return { label: 'Exported', cls: 'done' };
      if (rec.hasCrown) return { label: 'Crown designed', cls: '' };
      if (rec.margin) return { label: 'Margin marked', cls: '' };
      if (rec.scans && rec.scans.prep) return { label: 'Scans imported', cls: '' };
      return { label: 'New', cls: 'new' };
    },

    // ============================================================ home
    async renderHome() {
      const list = await Store.listCases();
      const ul = $('#case-list');
      $('#case-count').textContent = list.length ? list.length + (list.length === 1 ? ' case' : ' cases') : '';
      if (!list.length) {
        ul.innerHTML = '<li class="empty">No cases yet. Start a new case from your scans, or open the demo case to try every step on a prepared lower first molar.</li>';
        return;
      }
      ul.innerHTML = list.map((c) => {
        const st = this.statusOf(c);
        const inf = Library.info(c.tooth);
        const d = new Date(c.updated);
        return `<li><button class="case-row" data-act="open" data-id="${c.id}">
          <span class="fdi-tile">${c.tooth}</span>
          <span class="case-main"><strong>${esc(c.name)}</strong><span>${esc(inf.name)}, ${esc(MATERIALS[c.material].label.toLowerCase())}</span></span>
          <span class="case-meta"><span class="status ${st.cls}">${st.label}</span><time>${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</time></span>
        </button></li>`;
      }).join('');
    },
    goHome() {
      this.saveNow();
      this.ctl.tool = null;
      $('#work').hidden = true;
      $('#home').hidden = false;
      this.r.clear();
      this.rt = null;
      this.rec = null;
      this.renderHome();
    },

    odontogram(selected) {
      const upper = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
      const lower = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
      const w = (n) => { const p = n % 10; return p >= 6 ? 26 : p >= 4 ? 21 : p === 3 ? 19 : 18; };
      const row = (teeth, y0, sign) => {
        const total = teeth.reduce((a, n) => a + w(n) + 3, 0) - 3;
        let x = (480 - total) / 2;
        return teeth.map((n, i) => {
          const ww = w(n);
          const cx = x + ww / 2;
          const k = (cx - 240) / 240;
          const y = y0 + sign * 26 * k * k;
          const g = `<g class="t${n === selected ? ' on' : ''}" data-tooth="${n}" tabindex="0" role="button" aria-label="Tooth ${n}"><rect x="${x.toFixed(1)}" y="${(y - 15).toFixed(1)}" width="${ww}" height="30" rx="${ww / 3}"/><text x="${cx.toFixed(1)}" y="${y.toFixed(1)}">${n}</text></g>`;
          x += ww + 3;
          return g;
        }).join('');
      };
      return `<svg class="odonto" viewBox="0 0 480 150" aria-label="Tooth chart">
        <text class="side" x="6" y="76">Right</text><text class="side" x="474" y="76" text-anchor="end">Left</text>
        <line x1="240" y1="8" x2="240" y2="142" stroke="#d4dad9" stroke-dasharray="3 3"/>
        ${row(upper, 48, -1)}${row(lower, 104, 1)}</svg>`;
    },
    newCaseModal() {
      const state = { tooth: 36, material: 'zirconia' };
      const mats = Object.entries(MATERIALS).map(([k, m]) => `<label class="mat"><input type="radio" name="mat" value="${k}" ${k === state.material ? 'checked' : ''}><b style="font-weight:500">${m.label}</b><span>min ${m.minOcclusal.toFixed(1)} mm</span></label>`).join('');
      this.modal(`
        <h2>New case</h2>
        <p class="lede">Pick the prepared tooth and the crown material. You can import scans next.</p>
        <div class="form-row"><label for="nc-name">Patient or case name</label><input id="nc-name" class="text-input" autocomplete="off" placeholder="e.g. R. Sharma"></div>
        <div class="form-row"><label>Prepared tooth</label><div id="nc-odonto">${this.odontogram(state.tooth)}</div><div class="tooth-readout" id="nc-tooth-read"><b>36</b> ${Library.info(36).name}</div></div>
        <div class="form-row"><label>Material</label><div class="materials">${mats}</div></div>
        <div class="sheet-actions"><button class="btn quiet" data-act="close-modal">Cancel</button><button class="btn primary" data-act="create-case">Create case</button></div>`,
        (el) => {
          el.addEventListener('click', (e) => {
            const t = e.target.closest('[data-tooth]');
            if (!t) return;
            state.tooth = +t.dataset.tooth;
            $('#nc-odonto').innerHTML = this.odontogram(state.tooth);
            $('#nc-tooth-read').innerHTML = `<b>${state.tooth}</b> ${Library.info(state.tooth).name}`;
          });
          el.addEventListener('change', (e) => { if (e.target.name === 'mat') state.material = e.target.value; });
          this._newCase = state;
          setTimeout(() => $('#nc-name') && $('#nc-name').focus(), 60);
        });
    },
    async createCase() {
      const s = this._newCase;
      const name = ($('#nc-name').value || '').trim() || 'Case ' + new Date().toLocaleDateString();
      const rec = { id: U.uid(), name, tooth: s.tooth, material: s.material, created: Date.now(), updated: Date.now(), scans: {}, params: defaultParams(s.material), step: 'scans' };
      await Store.putCase(rec);
      this.closeModal();
      await this.openCase(rec.id);
    },
    async openDemo() {
      const list = await Store.listCases();
      let rec = list.find((c) => c.demo);
      if (!rec) {
        rec = { id: U.uid(), name: 'Demo patient', demo: true, tooth: 36, material: 'zirconia', created: Date.now(), updated: Date.now(), scans: { prep: { name: 'demo_lower_prep36.stl' }, antag: { name: 'demo_upper.stl' } }, params: defaultParams('zirconia'), step: 'scans' };
        await Store.putCase(rec);
      }
      await this.openCase(rec.id);
    },

    // ============================================================ open case
    async openCase(id) {
      const rec = await Store.getCase(id);
      if (!rec) { this.toast('That case could not be found.', true); return; }
      rec.params = Object.assign(defaultParams(rec.material), rec.params || {});
      this.rec = rec;
      this.rt = { prep: null, antag: null, frame: null, margin: null, die: null, axis: null, crown: null, seg: null, trace: null, vis: { antag: 'solid', crown: true } };
      $('#home').hidden = true;
      $('#work').hidden = false;
      this.r.resize();
      this.r.clear();
      this.r.clip = null;
      this.updateHeader();
      this.step = 'scans';
      this.renderStepper();
      this.renderPanel();
      await this.busy('Loading scans', async () => {
        let prepMesh = null, antMesh = null;
        if (rec.demo) {
          const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('Demo scan missing: ' + u); return IO.parseCIQM(await r.arrayBuffer()); };
          prepMesh = await get('sample/lower.ciqm');
          antMesh = await get('sample/upper.ciqm');
        } else {
          const p = await Store.getBlob(id + ':prep');
          if (p) prepMesh = IO.unpackMesh(p);
          const a = await Store.getBlob(id + ':antag');
          if (a) antMesh = IO.unpackMesh(a);
        }
        if (prepMesh) this.rt.prep = CAD.prepareScan(prepMesh);
        if (antMesh) this.rt.antag = CAD.prepareScan(antMesh);
        if (this.rt.prep) this.rt.frame = CAD.archFrame(this.rt.prep, this.rt.antag);
        this.uploadScans();
        if (rec.margin && this.rt.prep) {
          this.rt.margin = rec.margin;
          this.rt.axis = rec.axis || this.rt.frame.up;
          this.rt.die = CAD.computeDie(this.rt.prep, this.rt.margin, this.rt.axis);
          this.rt.undercut = CAD.undercutArea(this.rt.prep, this.rt.die, this.rt.axis);
        }
        if (rec.hasCrown && this.rt.margin) {
          const disp = await Store.getBlob(id + ':sculpt');
          this.buildCrown({ fresh: true, disp: disp ? new Float32Array(disp) : null });
        }
      });
      const want = rec.step || 'scans';
      this.setStep(this.canEnter(want) ? want : this.rt.prep ? (this.rt.margin ? 'axis' : 'margin') : 'scans', { silent: true });
      this.viewPreset(this.rt.margin ? 'occlusal' : 'fit', false);
    },
    updateHeader() {
      const rec = this.rec;
      const inf = Library.info(rec.tooth);
      $('#w-tooth').textContent = rec.tooth;
      $('#w-name').textContent = rec.name;
      $('#w-sub').textContent = inf.name + ', ' + MATERIALS[rec.params.material].label.toLowerCase();
    },

    // ============================================================ scene
    uploadScans() {
      const rt = this.rt;
      if (rt.prep) {
        const m = rt.prep.mesh;
        this.r.set('prep', { pos: m.pos, nrm: m.nrm, idx: m.idx, col: this.prepColors() }, { vertexColors: true, spec: 0.1, shine: 24, back: [0.62, 0.56, 0.5], order: 0 });
      } else this.r.remove('prep');
      if (rt.antag) {
        const m = rt.antag.mesh;
        this.r.set('antag', { pos: m.pos, nrm: m.nrm, idx: m.idx }, { color: [0.73, 0.77, 0.83], spec: 0.08, shine: 20, order: 5 });
      } else this.r.remove('antag');
      this.applyVisibility();
    },
    prepColors() {
      const rt = this.rt;
      return CAD.scanColors(rt.prep, {
        die: rt.die && this.step !== 'scans' ? rt.die : null,
        axis: rt.axis,
        undercut: this.step === 'axis',
        seg: rt.seg,
        useScanColor: !!rt.prep.mesh.colors,
      });
    },
    recolorPrep() { if (this.rt && this.rt.prep) this.r.setColors('prep', this.prepColors()); },
    applyVisibility() {
      const rt = this.rt, v = rt.vis;
      if (this.r.has('antag')) {
        this.r.show('antag', v.antag !== 'hidden');
        this.r.material('antag', { opacity: v.antag === 'ghost' ? 0.38 : 1 });
      }
      if (this.r.has('crown')) this.r.show('crown', v.crown);
      this.renderVisTools();
    },
    drawMargin() {
      const rt = this.rt;
      this.r.remove('margin'); this.r.remove('handles');
      if (rt.margin) {
        const g = Geo.tube(rt.margin, 0.07, true, 8);
        this.r.set('margin', g, { color: [0.16, 0.3, 0.86], unlit: true, order: 10 });
        if (this.step === 'margin' && this.marginMode === 'adjust') {
          const pts = rt.margin.filter((_, i) => i % 6 === 0);
          this.r.set('handles', Geo.spheres(pts, 0.16), { color: [1, 1, 1], spec: 0.2, order: 11 });
        }
        this.r.show('margin', this.step !== 'export' || !rt.crown);
      }
      this.drawTrace();
    },
    drawTrace() {
      const rt = this.rt;
      this.r.remove('trace'); this.r.remove('tracePts');
      if (!rt.trace || !rt.trace.pts.length) return;
      const m = rt.prep.mesh;
      const path = rt.trace.path.map((vi) => V.get(m.pos, vi));
      if (path.length > 1) this.r.set('trace', Geo.tube(path, 0.06, false, 6), { color: [0.74, 0.14, 0.22], order: 10 });
      this.r.set('tracePts', Geo.spheres(rt.trace.pts.map((vi) => V.get(m.pos, vi)), 0.15), { color: [0.74, 0.14, 0.22], order: 11 });
    },
    drawAxis() {
      const rt = this.rt;
      this.r.remove('axis');
      if (!rt.axis || !rt.die || this.step !== 'axis') return;
      const top = V.madd(rt.die.O, rt.axis, Math.max(2, rt.die.height + 1.2));
      this.r.set('axis', Geo.arrow(top, rt.axis, 7, 0.14), { color: [0.12, 0.16, 0.2], spec: 0.3, order: 12, clip: false });
    },
    drawCrown() {
      const rt = this.rt;
      if (!rt.crown) { this.r.remove('crown'); return; }
      const c = rt.crown, m = c.mesh;
      const mode = this.step === 'check' ? this.mapMode : 'off';
      const base = MATERIALS[this.rec.params.material].color;
      const mat = { color: base, spec: 0.42, shine: 64, rim: 0.16, back: [0.7, 0.55, 0.5], vertexColors: mode !== 'off', order: 8 };
      const geom = { pos: m.pos, nrm: m.nrm, idx: m.idx, dynamic: true };
      if (mode !== 'off' && c.analysis) geom.col = c.colors(mode, base);
      this.r.set('crown', geom, mat);
      this.applyVisibility();
      this.drawLegend();
    },
    drawLegend() {
      const el = $('#legend');
      const c = this.rt && this.rt.crown;
      if (this.step !== 'check' || !c || this.mapMode === 'off') { el.hidden = true; return; }
      const P = this.rec.params;
      const minT = Math.min(P.minAxial, P.minOcclusal);
      let title, bar, ticks;
      if (this.mapMode === 'thickness') {
        title = 'Thickness above the minimum';
        bar = 'linear-gradient(90deg,#c7243a 0%,#c7243a 18%,#f2a733 26%,#4db38c 45%,#3380bf 75%,#4059b3 100%)';
        ticks = ['under', '0', '+0.3', '+1.5 mm'];
        void minT;
      } else {
        title = this.mapMode === 'occlusal' ? 'Distance to opposing teeth' : 'Distance to neighbours';
        bar = 'linear-gradient(90deg,#c7243a 0%,#c7243a 30%,#2a4dcc 36%,#2a4dcc 55%,#8cb8f2 75%,#f4f2ec 100%)';
        ticks = ['overlap', '0', '0.2', '0.6 mm'];
      }
      el.innerHTML = `<div>${title}</div><div class="bar" style="background:${bar}"></div><div class="ticks num">${ticks.map((t) => `<span>${t}</span>`).join('')}</div>`;
      el.hidden = false;
    },
    updateLabels() {
      const box = $('#labels');
      const rt = this.rt;
      if (!rt || !rt.seg || !rt.segLabels || this.step !== 'scans') { if (box.innerHTML) box.innerHTML = ''; return; }
      const shown = [];
      box.innerHTML = rt.segLabels.filter((l) => {
        if (!l.fdi || shown.some((o) => o.fdi === l.fdi && V.dist(o.c, l.c) < 4)) return false;
        shown.push(l);
        return true;
      }).map((l) => {
        const s = this.r.project(V.madd(l.c, rt.frame.up, 3));
        if (s.behind) return '';
        return `<span class="tlabel${l.fdi === this.rec.tooth ? ' prep' : ''}" style="left:${s.x.toFixed(0)}px;top:${s.y.toFixed(0)}px">${l.fdi}</span>`;
      }).join('');
    },

    // ============================================================ views
    focusFrame() {
      const rt = this.rt;
      if (rt.crown && rt.crown.F) return { c: rt.crown.F.c, x: rt.crown.F.x, y: rt.crown.F.y, d: rt.crown.F.d };
      if (rt.margin) {
        const c = CAD.loopCentroid(rt.margin);
        const d = rt.axis || rt.frame.up;
        const toC = V.norm(V.perp(V.sub(rt.frame.center, c), d));
        const y = V.neg(toC);
        return { c, x: V.cross(y, d), y, d };
      }
      return null;
    },
    viewPreset(name, animate = true) {
      const rt = this.rt;
      if (!rt || !rt.prep) return;
      const f = this.focusFrame();
      const up = rt.frame.up;
      if (name === 'fit' || !f) {
        const b = rt.prep.mesh.bounds();
        if (rt.antag && rt.vis.antag !== 'hidden') {
          const b2 = rt.antag.mesh.bounds();
          const mn = b.min.map((v, i) => Math.min(v, b2.min[i])), mx = b.max.map((v, i) => Math.max(v, b2.max[i]));
          b.min = mn; b.max = mx; b.center = V.scale(V.add(mn, mx), 0.5); b.size = V.sub(mx, mn);
        }
        const both = rt.antag && rt.vis.antag !== 'hidden';
        const lowerArch = !Library.info(this.rec.tooth).upper;
        // both arches: look from the front; one arch: look onto its occlusal surface
        const dir = both ? V.norm(V.add(V.neg(rt.frame.anterior), V.scale(up, lowerArch ? -0.5 : 0.5))) : V.norm(V.add(V.scale(up, -1), V.scale(rt.frame.anterior, -0.55)));
        this.r.fit(b, dir, both ? (lowerArch ? up : V.neg(up)) : rt.frame.anterior, animate);
        this.activeView = 'fit';
        this.renderViewTools();
        return;
      }
      const target = V.madd(f.c, f.d, 2.5);
      let dir, vup = f.d;
      switch (name) {
        case 'occlusal': dir = V.neg(f.d); vup = rt.frame.anterior; break;
        case 'buccal': dir = V.norm(V.add(V.neg(f.y), V.scale(f.d, -0.25))); break;
        case 'lingual': dir = V.norm(V.add(f.y, V.scale(f.d, -0.25))); break;
        case 'mesial': dir = V.norm(V.add(V.neg(f.x), V.scale(f.d, -0.2))); break;
        case 'distal': dir = V.norm(V.add(f.x, V.scale(f.d, -0.2))); break;
      }
      this.r.flyTo(target, 42, dir, vup, animate);
      this.activeView = name;
      this.renderViewTools();
    },
    renderViewTools() {
      const views = [['occlusal', 'Top'], ['buccal', 'Buccal'], ['lingual', 'Lingual'], ['mesial', 'Mesial'], ['distal', 'Distal'], ['fit', 'Fit']];
      $('#view-tools').innerHTML = views.map(([k, l]) => `<button class="vbtn${this.activeView === k ? ' on' : ''}" data-act="view" data-v="${k}">${l}</button>`).join('');
    },
    renderVisTools() {
      const rt = this.rt;
      if (!rt) return;
      const out = [];
      if (rt.antag) {
        const lab = { solid: 'Opposing: shown', ghost: 'Opposing: see-through', hidden: 'Opposing: hidden' }[rt.vis.antag];
        out.push(`<button class="vbtn" data-act="vis-antag">${lab}</button>`);
      }
      if (rt.crown) out.push(`<button class="vbtn${rt.vis.crown ? '' : ' on'}" data-act="vis-crown">${rt.vis.crown ? 'Hide crown' : 'Show crown'}</button>`);
      $('#vis-tools').innerHTML = out.join('');
    },
    hint(text) {
      const el = $('#hint');
      if (!text) { el.hidden = true; return; }
      el.textContent = text;
      el.hidden = false;
    },

    // ============================================================ steps
    canEnter(id) {
      const rt = this.rt;
      if (!rt) return false;
      switch (id) {
        case 'scans': return true;
        case 'margin': return !!rt.prep;
        case 'axis': case 'crown': return !!rt.margin;
        case 'check': case 'export': return !!rt.crown;
      }
      return false;
    },
    stepDone(id) {
      const rt = this.rt;
      switch (id) {
        case 'scans': return !!rt.prep;
        case 'margin': return !!rt.margin;
        case 'axis': return !!rt.axis && !!rt.margin && !!(rt.axisAuto || (this.rec.visited || {}).axis);
        case 'crown': return !!rt.crown;
        case 'check': return !!(rt.crown && rt.crown.analysis && (this.rec.visited || {}).check);
        case 'export': return !!this.rec.exported;
      }
      return false;
    },
    renderStepper() {
      $('#stepper').innerHTML = STEPS.map((s, i) => {
        const on = this.step === s.id, done = this.stepDone(s.id) && !on;
        return `<button class="step${on ? ' on' : ''}${done ? ' done' : ''}" data-act="step" data-step="${s.id}" ${this.canEnter(s.id) ? '' : 'disabled'}><i>${done ? '✓' : i + 1}</i>${s.label}</button>`;
      }).join('');
    },
    async setStep(id, opts = {}) {
      if (!this.canEnter(id)) return;
      const prev = this.step;
      this.step = id;
      this.rec.visited = Object.assign(this.rec.visited || {}, { [id]: true });
      const rt = this.rt;
      this.ctl.tool = null;
      this.r.clip = null;
      this.hint(null);
      if (rt.trace && id !== 'margin') rt.trace = null;
      // per-step visibility
      if (id === 'scans') rt.vis.antag = 'solid';
      if (id === 'margin' || id === 'axis') rt.vis.antag = 'hidden';
      if ((id === 'crown' || id === 'check') && (prev !== 'crown' && prev !== 'check')) rt.vis.antag = 'ghost';
      if (id === 'axis' && rt.margin && !rt.axisAuto) await this.autoAxis(true);
      if (id === 'crown' && !rt.crown) await this.generateCrown();
      if (id === 'check' && rt.crown && !rt.crown.analysis) await this.busy('Measuring the crown', () => rt.crown.analyze());
      if (id === 'check') { rt.vis.crown = true; rt.vis.antag = this.mapMode === 'occlusal' ? 'ghost' : 'hidden'; }
      this.recolorPrep();
      this.drawMargin();
      this.drawAxis();
      this.drawCrown();
      this.applySection();
      this.applyVisibility();
      this.setTool();
      this.renderStepper();
      this.renderPanel();
      if (prev !== id) $('#panel').scrollTop = 0;
      this.renderViewTools();
      if (!opts.silent) this.saveSoon();
      const sel = $('#stepper .step.on');
      if (sel) sel.scrollIntoView({ inline: 'center', block: 'nearest' });
    },
    setTool() {
      const id = this.step;
      if (id === 'margin') {
        if (this.marginMode === 'detect') { this.ctl.tool = this.toolDetect(); this.hint(`Tap the top of tooth ${this.rec.tooth}`); }
        else if (this.marginMode === 'trace') { this.ctl.tool = this.toolTrace(); this.hint('Tap points along the finish line'); }
        else { this.ctl.tool = this.toolAdjust(); this.hint('Drag the line to move it'); }
      } else if (id === 'crown' && this.sculpt.mode !== 'off') {
        this.ctl.tool = this.toolSculpt();
        this.hint({ add: 'Drag on the crown to add material', remove: 'Drag on the crown to remove material', smooth: 'Drag on the crown to smooth it' }[this.sculpt.mode]);
      } else this.ctl.tool = null;
    },

    // ============================================================ panels
    renderPanel() {
      const fn = this['panel_' + this.step];
      $('#panel').innerHTML = fn ? fn.call(this) : '';
      $('#panel').querySelectorAll('input[type=range]').forEach((r) => this.paintRange(r));
    },
    paintRange(r) {
      const p = ((r.value - r.min) / (r.max - r.min)) * 100;
      r.style.setProperty('--p', p + '%');
    },
    range(param, label, min, max, step, fmt) {
      const v = this.rec.params[param];
      return `<div class="field"><label for="p-${param}">${label}</label><output id="o-${param}">${fmt(v)}</output><input type="range" id="p-${param}" data-param="${param}" min="${min}" max="${max}" step="${step}" value="${v}"></div>`;
    },
    toggle(param, label) {
      return `<label class="switch"><span>${label}</span><input type="checkbox" data-param="${param}" ${this.rec.params[param] ? 'checked' : ''}></label>`;
    },
    nextBtn(step, label) {
      return `<div class="spacer"></div><button class="btn primary block" data-act="step" data-step="${step}" ${this.canEnter(step) ? '' : 'disabled'}>${label}</button>`;
    },

    panel_scans() {
      const rt = this.rt, sc = this.rec.scans || {};
      const slot = (key, title, empty) => {
        const has = key === 'prep' ? rt.prep : rt.antag;
        const m = has ? has.mesh : null;
        const info = has ? `${esc((sc[key] && sc[key].name) || 'scan')}, ${(m.nT / 1000).toFixed(0)}k triangles` : empty;
        const btns = this.rec.demo ? '' : has ? `<button class="btn small" data-act="import" data-slot="${key}">Replace</button>${key === 'antag' ? `<button class="btn small quiet danger" data-act="remove-scan" data-slot="antag">Remove</button>` : ''}` : `<button class="btn small primary" data-act="import" data-slot="${key}">Import</button>`;
        return `<div class="slot${has ? ' filled' : ''}"><span class="glyph"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"><path d="${key === 'prep' ? 'M4 15c0-5 2-9 4-9 1.5 0 2 1.5 4 1.5S14.5 6 16 6c2 0 4 4 4 9' : 'M4 9c0 5 2 9 4 9 1.5 0 2-1.5 4-1.5s2.5 1.5 4 1.5c2 0 4-4 4-9'}" stroke-linecap="round"/></svg></span><div><strong>${title}</strong><span>${info}</span></div><div class="row">${btns}</div></div>`;
      };
      const notes = [];
      if (rt.prep && rt.frame) notes.push(`Occlusal direction set from the ${rt.frame.upSource}.`);
      if (sc.prep && sc.prep.unitNote) notes.push(sc.prep.unitNote);
      const segBtn = rt.prep ? `<div class="group"><h3>Teeth <small>beta</small></h3><p class="lede">Separate the teeth from the gingiva by surface curvature and number them from tooth ${this.rec.tooth}.</p><button class="btn small" data-act="segment">${rt.seg ? 'Hide tooth numbers' : 'Find and number teeth'}</button></div>` : '';
      const demo = this.rec.demo ? `<div class="group"><h3>Demo case</h3><p class="lede">A lower arch with tooth 36 prepared with a chamfer, and the opposing upper arch. Step through by hand, or let CrownIQ run every step.</p><button class="btn block" data-act="auto-demo">Run every step</button></div>` : '';
      return `<h2>Scans</h2>
        <p class="lede">Import the arch with the preparation and the opposing arch, exported from your intraoral scanner in millimetres. STL, PLY and OBJ files work.</p>
        ${slot('prep', 'Preparation scan', 'Required. The arch with tooth ' + this.rec.tooth + ' prepared.')}
        ${slot('antag', 'Opposing scan', 'Optional. Sets occlusal contacts. Must be in bite position.')}
        ${notes.map((n) => `<div class="note">${esc(n)}</div>`).join('')}
        ${demo}${segBtn}
        ${this.nextBtn('margin', 'Mark the margin')}`;
    },

    panel_margin() {
      const rt = this.rt, mode = this.marginMode;
      const text = {
        detect: `Tap the top of tooth ${this.rec.tooth}. CrownIQ walks down every side of the preparation and places the line on the finish line.`,
        trace: 'Tap points along the finish line. Between taps the line follows the sharpest edge. Tap the first point again to close the loop.',
        adjust: 'Drag any part of the line to move it. Neighbouring points follow smoothly and stay on the scan.',
      }[mode];
      const tr = rt.trace;
      const traceBtns = mode === 'trace' ? `<div class="row"><button class="btn small" data-act="trace-undo" ${tr && tr.pts.length ? '' : 'disabled'}>Undo point</button><button class="btn small" data-act="trace-close" ${tr && tr.pts.length >= 3 ? '' : 'disabled'}>Close loop</button></div>` : '';
      const adjustBtns = mode === 'adjust' && rt.margin ? `<div class="row"><button class="btn small" data-act="margin-smooth">Smooth line</button></div>` : '';
      const stats = rt.margin ? `<div class="group"><dl class="stats"><div><dt>Margin length</dt><dd class="num">${CAD.loopLength(rt.margin).toFixed(1)} <small>mm</small></dd></div><div><dt>Outline</dt><dd class="num">${this.marginSpan()}</dd></div></dl></div>` : '';
      return `<h2>Margin</h2>
        <div class="seg" role="tablist">${['detect', 'trace', 'adjust'].map((m) => `<button class="${mode === m ? 'on' : ''}" data-act="margin-mode" data-mode="${m}" ${m === 'adjust' && !rt.margin ? 'disabled' : ''}>${{ detect: 'Detect', trace: 'Trace', adjust: 'Adjust' }[m]}</button>`).join('')}</div>
        <p class="lede" style="margin-top:12px">${text}</p>
        ${traceBtns}${adjustBtns}
        ${stats}
        ${rt.margin ? '<button class="btn small quiet danger" data-act="margin-clear">Clear margin</button>' : ''}
        ${this.nextBtn('axis', 'Set the insertion axis')}`;
    },
    marginSpan() {
      const f = this.focusFrame();
      if (!f) return '–';
      let mx = 0, my = 0;
      for (const p of this.rt.margin) { const r = V.sub(p, f.c); mx = Math.max(mx, Math.abs(V.dot(r, f.x))); my = Math.max(my, Math.abs(V.dot(r, f.y))); }
      return `${(2 * mx).toFixed(1)} × ${(2 * my).toFixed(1)} <small>mm</small>`;
    },

    panel_axis() {
      const rt = this.rt;
      const tilt = rt.axis ? (Math.acos(U.clamp(V.dot(rt.axis, rt.frame.up), -1, 1)) * 180) / Math.PI : 0;
      const uc = rt.undercut || 0;
      const note = uc > 1.5 ? `<div class="note warn">${uc.toFixed(1)} mm² of the die is undercut from this direction. It will be blocked out in the fitting surface, which leaves extra cement space there.</div>` : `<div class="note">No significant undercuts from this direction. The crown seats without blockout.</div>`;
      return `<h2>Insertion axis</h2>
        <p class="lede">The crown seats onto the die along the arrow. Red areas on the die are hidden from this direction.</p>
        <dl class="stats"><div><dt>Undercut area</dt><dd class="num">${uc.toFixed(1)} <small>mm²</small></dd></div><div><dt>Tilt from the occlusal plane normal</dt><dd class="num">${tilt.toFixed(1)}°</dd></div></dl>
        ${note}
        <div class="row"><button class="btn small" data-act="axis-auto">Find the best axis</button><button class="btn small" data-act="axis-view">Use the current view</button></div>
        ${this.nextBtn('crown', 'Design the crown')}`;
    },

    panel_crown() {
      const rt = this.rt, P = this.rec.params, c = rt.crown;
      if (!c) return `<h2>Crown</h2><p class="lede">Mark the margin first.</p>`;
      const mdW = 2 * c.dims.a * P.scaleMD, blW = 2 * c.dims.b * P.scaleBL, hh = c.H * P.scaleH;
      const matOpts = Object.entries(MATERIALS).map(([k, m]) => `<option value="${k}" ${k === P.material ? 'selected' : ''}>${m.label}, min ${m.minOcclusal.toFixed(1)} mm</option>`).join('');
      const nb = c.neighbours;
      const nbText = nb.mesial && nb.distal ? 'Width set from the gap between both neighbours.' : nb.mesial || nb.distal ? 'Only one neighbour was found; the library width is used on the open side.' : 'No neighbours were found; library width is used.';
      const sm = this.sculpt;
      return `<h2>Crown</h2>
        <p class="lede">${esc(Library.info(this.rec.tooth).shortName)} from the library, fitted to the margin and the bite. ${nbText}</p>
        <div class="group"><h3>Material</h3><select class="select" data-param="material">${matOpts}</select></div>
        <div class="group"><h3>Shape <small class="num">${mdW.toFixed(1)} × ${blW.toFixed(1)} × ${hh.toFixed(1)} mm</small></h3>
          ${this.range('scaleMD', 'Mesiodistal width', 0.8, 1.2, 0.01, (v) => (v * 2 * c.dims.a).toFixed(2) + ' mm')}
          ${this.range('scaleBL', 'Buccolingual width', 0.8, 1.2, 0.01, (v) => (v * 2 * c.dims.b).toFixed(2) + ' mm')}
          ${this.range('scaleH', 'Height', 0.8, 1.2, 0.01, (v) => (v * c.H).toFixed(2) + ' mm')}
          ${this.range('cusp', 'Cusp height', 0.5, 1.5, 0.05, (v) => Math.round(v * 100) + '%')}
          ${this.range('rotate', 'Rotation', -25, 25, 1, (v) => v + '°')}
          ${this.range('shiftM', 'Move mesial', -1, 1, 0.05, (v) => (+v).toFixed(2) + ' mm')}
          ${this.range('shiftB', 'Move buccal', -1, 1, 0.05, (v) => (+v).toFixed(2) + ' mm')}
          ${this.toggle('flipMD', 'Mirror mesial and distal')}
        </div>
        <div class="group"><h3>Sculpt</h3>
          <div class="seg">${['off', 'add', 'remove', 'smooth'].map((m) => `<button class="${sm.mode === m ? 'on' : ''}" data-act="sculpt-mode" data-mode="${m}">${{ off: 'Off', add: 'Add', remove: 'Remove', smooth: 'Smooth' }[m]}</button>`).join('')}</div>
          <div class="spacer"></div>
          <div class="field"><label for="s-radius">Brush size</label><output id="o-s-radius">${sm.radius.toFixed(1)} mm</output><input type="range" id="s-radius" data-sculpt="radius" min="0.6" max="3.5" step="0.1" value="${sm.radius}"></div>
          <div class="field"><label for="s-strength">Strength</label><output id="o-s-strength">${Math.round(sm.strength * 1000)} µm</output><input type="range" id="s-strength" data-sculpt="strength" min="0.01" max="0.15" step="0.005" value="${sm.strength}"></div>
          ${c.disp ? '<button class="btn small quiet danger" data-act="sculpt-clear">Undo all sculpting</button>' : ''}
        </div>
        <div class="group"><h3>Fit</h3>
          ${this.range('cementGap', 'Cement space', 0.02, 0.2, 0.005, (v) => (+v).toFixed(3) + ' mm')}
          ${this.range('occlusalGap', 'Extra occlusal space', 0, 0.2, 0.005, (v) => (+v).toFixed(3) + ' mm')}
          ${this.range('marginSeal', 'Sealed band above the margin', 0.2, 1.5, 0.05, (v) => (+v).toFixed(2) + ' mm')}
        </div>
        <div class="group"><h3>Contacts</h3>
          ${this.range('proximal', 'Proximal contact strength', -0.1, 0.1, 0.005, (v) => (+v).toFixed(3) + ' mm')}
          ${this.range('occlusal', 'Occlusal clearance', -0.1, 0.3, 0.005, (v) => (+v).toFixed(3) + ' mm')}
          ${this.toggle('adaptContacts', 'Fit to neighbours')}
          ${this.toggle('adaptOcclusion', 'Fit to opposing teeth')}
        </div>
        <div class="group"><h3>Minimum thickness <small>${esc(MATERIALS[P.material].label)}</small></h3>
          ${this.range('minOcclusal', 'Occlusal', 0.3, 2.5, 0.05, (v) => (+v).toFixed(2) + ' mm')}
          ${this.range('minAxial', 'Axial walls', 0.3, 2.5, 0.05, (v) => (+v).toFixed(2) + ' mm')}
          ${this.toggle('enforceThickness', 'Add material where it is too thin')}
          <p class="lede" style="font-size:12.5px;margin:4px 0 0">Defaults follow published manufacturer guidance. Check your material's instructions for use.</p>
        </div>
        <div class="row"><button class="btn small" data-act="crown-refit">Refit to the bite</button><button class="btn small quiet" data-act="crown-reset">Reset shape</button></div>
        ${this.nextBtn('check', 'Check the design')}`;
    },

    panel_check() {
      const c = this.rt.crown, a = c.analysis, P = this.rec.params;
      const checks = this.checks();
      const sec = this.section;
      return `<h2>Check</h2>
        <div class="seg">${[['thickness', 'Thickness'], ['occlusal', 'Bite'], ['proximal', 'Contacts'], ['off', 'Plain']].map(([k, l]) => `<button class="${this.mapMode === k ? 'on' : ''}" data-act="map" data-mode="${k}">${l}</button>`).join('')}</div>
        <div class="group" style="margin-top:12px"><ul class="checks">${checks.map((ck) => `<li><span class="mark ${ck.s}">${ck.s === 'ok' ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>' : '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="7" y="3" width="2.2" height="7" rx="1.1"/><circle cx="8.1" cy="12.6" r="1.3"/></svg>'}</span><div><b>${ck.t}</b><span class="detail">${ck.d}</span></div></li>`).join('')}</ul></div>
        <div class="group"><h3>Section</h3>
          <label class="switch"><span>Cut through the crown and die</span><input type="checkbox" data-sec="on" ${sec.on ? 'checked' : ''}></label>
          ${sec.on ? `<div class="seg" style="margin:6px 0 10px">${[['bl', 'Buccal to lingual'], ['md', 'Mesial to distal']].map(([k, l]) => `<button class="${sec.dir === k ? 'on' : ''}" data-act="sec-dir" data-dir="${k}">${l}</button>`).join('')}</div>
          <div class="field"><label for="sec-off">Position</label><output id="o-sec-off">${(+sec.offset).toFixed(1)} mm</output><input type="range" id="sec-off" data-sec="offset" min="-5" max="5" step="0.1" value="${sec.offset}"></div>` : ''}
        </div>
        <div class="group"><dl class="stats">
          <div><dt>Volume</dt><dd class="num">${a.volume.toFixed(1)} <small>mm³</small></dd></div>
          <div><dt>Triangles</dt><dd class="num">${a.tris.toLocaleString()}</dd></div>
          <div><dt>Occlusal minimum</dt><dd class="num">${mm(a.minOcclusal)}</dd></div>
          <div><dt>Axial minimum</dt><dd class="num">${mm(a.minAxial)}</dd></div>
          <div><dt>Cement space</dt><dd class="num">${mm(P.cementGap, 3)}</dd></div>
          <div><dt>Blockout depth</dt><dd class="num">${mm(a.blockout)}</dd></div>
        </dl></div>
        ${this.nextBtn('export', 'Export for manufacturing')}`;
    },
    checks() {
      const c = this.rt.crown, a = c.analysis, P = this.rec.params;
      const out = [];
      out.push(a.closed ? { s: 'ok', t: 'Closed surface', d: 'Watertight and consistently oriented, ready for CAM or slicing.' } : { s: 'bad', t: 'Open surface', d: `${a.openEdges} open edges. Rebuild the crown.` });
      const tOk = a.minOcclusal >= P.minOcclusal - 0.02 && a.minAxial >= P.minAxial - 0.02;
      out.push({ s: tOk ? 'ok' : a.minOcclusal >= P.minOcclusal * 0.8 && a.minAxial >= P.minAxial * 0.8 ? 'warn' : 'bad', t: 'Minimum thickness', d: `Occlusal ${mm(a.minOcclusal)} (needs ${P.minOcclusal.toFixed(2)}), axial ${mm(a.minAxial)} (needs ${P.minAxial.toFixed(2)}).` });
      if (this.rt.antag) {
        const om = a.occMin;
        const st = om == null ? 'warn' : om < -0.05 ? 'bad' : a.occContacts < 3 ? 'warn' : 'ok';
        const d = om == null ? 'The crown does not reach the opposing teeth.' : om < -0.05 ? `Deepest overlap ${Math.abs(om).toFixed(2)} mm with the opposing teeth. Remove material there, rebuild with Fit to opposing teeth on, or reduce the prep if thickness is the limit.` : `${a.occContacts} contact points, closest ${om.toFixed(2)} mm.`;
        out.push({ s: st, t: 'Bite', d });
      } else out.push({ s: 'warn', t: 'Bite', d: 'No opposing scan, so occlusal contacts were not checked.' });
      const prox = (v) => (v == null ? 'none found' : v < 0 ? `${Math.abs(v).toFixed(2)} mm tight` : `${v.toFixed(2)} mm open`);
      const proxOk = (v) => v != null && v < 0.05 && v > -0.1;
      const nbs = c.neighbours;
      const expected = (nbs.mesial ? 1 : 0) + (nbs.distal ? 1 : 0);
      const good = (nbs.mesial ? proxOk(a.mesial) : true) && (nbs.distal ? proxOk(a.distal) : true);
      out.push({ s: expected === 0 ? 'warn' : good ? 'ok' : 'warn', t: 'Proximal contacts', d: `Mesial ${prox(a.mesial)}, distal ${prox(a.distal)}.` });
      out.push({ s: 'ok', t: 'Margin', d: `Closed line, ${a.margin.toFixed(1)} mm long. Crown edge follows it exactly.` });
      if (a.blockout > 0.15) out.push({ s: 'warn', t: 'Undercut blocked out', d: `Up to ${a.blockout.toFixed(2)} mm of extra space where the die is undercut.` });
      return out;
    },

    panel_export() {
      const c = this.rt.crown, a = c.analysis || c.analyze(), P = this.rec.params;
      const name = this.fileName();
      const bad = this.checks().filter((k) => k.s === 'bad');
      return `<h2>Export</h2>
        <p class="lede">The crown is saved as a closed binary STL in millimetres, in the same coordinates as your scan, so it drops straight onto the model in your CAM or slicer.</p>
        ${bad.length ? `<div class="note bad">${bad.map((b) => esc(b.t)).join(' and ')} ${bad.length > 1 ? 'need' : 'needs'} attention before manufacturing.</div>` : ''}
        <div class="form-row"><label for="x-name">File name</label><input id="x-name" class="text-input" value="${esc(name)}"></div>
        <dl class="stats">
          <div><dt>Tooth</dt><dd class="num">${this.rec.tooth}</dd></div>
          <div><dt>Material</dt><dd style="font-size:15px">${esc(MATERIALS[P.material].label)}</dd></div>
          <div><dt>Volume</dt><dd class="num">${a.volume.toFixed(1)} <small>mm³</small></dd></div>
          <div><dt>File size</dt><dd class="num">${((84 + a.tris * 50) / 1024).toFixed(0)} <small>KB</small></dd></div>
        </dl>
        <div class="spacer"></div>
        <button class="btn primary block" data-act="export-stl">Export crown STL</button>
        <div class="spacer"></div>
        <button class="btn block" data-act="export-report">Export design report</button>
        <p class="fine">Mill or print with the settings your material requires. Try the restoration on the model before clinical use.</p>`;
    },
    fileName() {
      const clean = (s) => String(s).replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
      return `CrownIQ_${clean(this.rec.name)}_${this.rec.tooth}_${clean(MATERIALS[this.rec.params.material].label)}.stl`;
    },

    // ============================================================ events
    onClick(e) {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      if (act === 'close-modal-bg') { if (e.target === el) this.closeModal(); return; }
      const fn = this.actions[act];
      if (fn) fn.call(this, el, e);
    },
    onInput(e) {
      const t = e.target;
      if (t.type === 'range') this.paintRange(t);
      if (t.dataset.param && t.type === 'range') {
        const k = t.dataset.param;
        const o = $('#o-' + k);
        const c = this.rt && this.rt.crown;
        const fmts = {
          scaleMD: (v) => (v * 2 * c.dims.a).toFixed(2) + ' mm', scaleBL: (v) => (v * 2 * c.dims.b).toFixed(2) + ' mm', scaleH: (v) => (v * c.H).toFixed(2) + ' mm',
          cusp: (v) => Math.round(v * 100) + '%', rotate: (v) => v + '°',
        };
        if (o) o.textContent = fmts[k] ? fmts[k](+t.value) : (+t.value).toFixed(k === 'cementGap' || k === 'occlusalGap' || k === 'proximal' || k === 'occlusal' ? 3 : 2) + ' mm';
        this.rec.params[k] = +t.value;
        this.rebuildSoon(k);
      }
      if (t.dataset.sculpt) {
        this.sculpt[t.dataset.sculpt] = +t.value;
        const o = $('#o-s-' + t.dataset.sculpt);
        if (o) o.textContent = t.dataset.sculpt === 'radius' ? (+t.value).toFixed(1) + ' mm' : Math.round(+t.value * 1000) + ' µm';
      }
      if (t.dataset.sec === 'offset') {
        this.section.offset = +t.value;
        $('#o-sec-off').textContent = (+t.value).toFixed(1) + ' mm';
        this.applySection();
      }
    },
    onChange(e) {
      const t = e.target;
      if (t.dataset.param && t.type === 'checkbox') {
        this.rec.params[t.dataset.param] = t.checked;
        if (t.dataset.param === 'flipMD' && this.rt.crown) this.rt.crown.disp = null;
        this.rebuildSoon(t.dataset.param, 0);
      }
      if (t.dataset.param === 'material') {
        const M = MATERIALS[t.value];
        Object.assign(this.rec.params, { material: t.value, minOcclusal: M.minOcclusal, minAxial: M.minAxial, cementGap: M.cementGap });
        this.rec.material = t.value;
        this.updateHeader();
        this.rebuildSoon('material', 0, true);
      }
      if (t.dataset.sec === 'on') { this.section.on = t.checked; this.applySection(); this.renderPanel(); }
    },
    rebuildSoon(key, delay = 260, rerender = false) {
      clearTimeout(this._rb);
      this._rb = setTimeout(async () => {
        if (!this.rt || !this.rt.crown) return;
        const refit = key === 'scaleH' ? false : false;
        await this.busyLight(() => this.buildCrown({ refit }));
        if (rerender || key === 'material') this.renderPanel();
        else {
          const c = this.rt.crown, P = this.rec.params;
          const h3 = $('#panel .group h3 small.num');
          if (h3) h3.textContent = `${(2 * c.dims.a * P.scaleMD).toFixed(1)} × ${(2 * c.dims.b * P.scaleBL).toFixed(1)} × ${(c.H * P.scaleH).toFixed(1)} mm`;
        }
        this.saveSoon();
      }, delay);
    },
    async busyLight(fn) {
      // quick operations: show the overlay only if it takes a while
      const timer = setTimeout(() => { $('#busy-msg').textContent = 'Updating the crown'; $('#busy').hidden = false; }, 350);
      await U.frame();
      try { return fn(); } catch (e) { console.error(e); this.toast(e.message, true); } finally { clearTimeout(timer); $('#busy').hidden = true; }
    },

    actions: {
      'new-case'() { this.newCaseModal(); },
      'create-case'() { this.createCase(); },
      'close-modal'() { this.closeModal(); },
      demo() { this.openDemo(); },
      open(el) { this.openCase(el.dataset.id); },
      home() { this.goHome(); },
      step(el) { this.setStep(el.dataset.step); },
      view(el) { this.viewPreset(el.dataset.v); },
      'vis-antag'() {
        const order = ['solid', 'ghost', 'hidden'];
        const v = this.rt.vis;
        v.antag = order[(order.indexOf(v.antag) + 1) % 3];
        this.applyVisibility();
      },
      'vis-crown'() { this.rt.vis.crown = !this.rt.vis.crown; this.applyVisibility(); },
      import(el) {
        this._slot = el.dataset.slot;
        const fi = $('#file-input');
        fi.value = '';
        fi.setAttribute('accept', '.stl,.ply,.obj,.STL,.PLY,.OBJ');
        fi.click();
      },
      async 'remove-scan'() {
        this.rt.antag = null;
        delete this.rec.scans.antag;
        await Store.deleteBlob(this.rec.id + ':antag');
        this.r.remove('antag');
        if (this.rt.prep) this.rt.frame = CAD.archFrame(this.rt.prep, null);
        if (this.rt.crown) this.buildCrown({ fresh: true });
        this.renderPanel();
        this.saveSoon();
      },
      segment() {
        const rt = this.rt;
        if (rt.seg) { rt.seg = null; rt.segLabels = null; this.recolorPrep(); this.renderPanel(); this.r.dirty = true; return; }
        this.busy('Finding teeth', () => {
          rt.seg = CAD.segment(rt.prep, rt.frame);
          const anchor = rt.margin ? CAD.loopCentroid(rt.margin) : this.demoSeed();
          rt.segLabels = CAD.numberTeeth(rt.seg, rt.frame, this.rec.tooth, anchor, Library.info(this.rec.tooth).upper);
          this.recolorPrep();
          this.toast(`${rt.seg.nTeeth} teeth found`);
        }).then(() => { this.renderPanel(); this.r.dirty = true; });
      },
      'auto-demo'() { this.autoDemo(); },
      'margin-mode'(el) {
        this.marginMode = el.dataset.mode;
        if (this.marginMode === 'trace') this.rt.trace = { pts: [], path: [], segs: [] };
        else this.rt.trace = null;
        this.drawMargin();
        this.setTool();
        this.renderPanel();
      },
      'trace-undo'() {
        const tr = this.rt.trace;
        if (!tr || !tr.pts.length) return;
        tr.pts.pop();
        const seg = tr.segs.pop();
        if (seg) tr.path.length -= seg;
        if (!tr.pts.length) tr.path = [];
        this.drawTrace();
        this.renderPanel();
      },
      'trace-close'() { this.closeTrace(); },
      'margin-smooth'() {
        this.rt.margin = CAD.resampleLoop(CAD.smoothLoop(this.rt.prep, this.rt.margin, 3, 0.5), 120);
        this.marginChanged();
      },
      'margin-clear'() {
        const rt = this.rt;
        rt.margin = null; rt.die = null; rt.axis = null; rt.axisAuto = false; rt.crown = null;
        this.rec.hasCrown = false;
        this.r.remove('crown');
        this.marginMode = 'detect';
        this.recolorPrep(); this.drawMargin(); this.setTool(); this.renderStepper(); this.renderPanel();
        this.saveSoon();
      },
      'axis-auto'() { this.autoAxis(false); },
      'axis-view'() {
        const rt = this.rt;
        const back = this.r.camera.axes().back;
        rt.axis = V.dot(back, rt.frame.up) < 0 && Library.info(this.rec.tooth).upper ? V.neg(back) : back;
        if (V.dot(rt.axis, rt.frame.up) < 0) rt.axis = V.neg(rt.axis);
        this.axisChanged();
        this.toast('Axis set to the current view direction');
      },
      'sculpt-mode'(el) { this.sculpt.mode = el.dataset.mode; this.setTool(); this.renderPanel(); },
      'sculpt-clear'() { this.rt.crown.disp = null; Store.deleteBlob(this.rec.id + ':sculpt'); this.buildCrown({}); this.renderPanel(); },
      'crown-refit'() { this.busy('Refitting the crown', () => { this.rt.crown.setup(); this.buildCrown({ refit: true }); }).then(() => this.renderPanel()); },
      'crown-reset'() {
        const P = this.rec.params;
        Object.assign(P, { scaleMD: 1, scaleBL: 1, scaleH: 1, cusp: 1, rotate: 0, shiftM: 0, shiftB: 0, flipMD: false });
        this.rt.crown.disp = null;
        Store.deleteBlob(this.rec.id + ':sculpt');
        this.busy('Rebuilding the crown', () => this.buildCrown({ refit: true })).then(() => this.renderPanel());
      },
      map(el) {
        this.mapMode = el.dataset.mode;
        if (this.rt.antag) this.rt.vis.antag = this.mapMode === 'occlusal' ? 'ghost' : this.mapMode === 'off' ? 'solid' : 'hidden';
        this.drawCrown();
        this.renderPanel();
      },
      'sec-dir'(el) { this.section.dir = el.dataset.dir; this.applySection(); this.renderPanel(); },
      'export-stl'() { this.exportSTL(); },
      'export-report'() { this.exportReport(); },
      'case-menu'() {
        this.modal(`<h2>${esc(this.rec.name)}</h2><p class="lede">${esc(Library.info(this.rec.tooth).name)}</p>
          <ul class="menu-list"><li><button data-act="rename">Rename case</button></li><li><button data-act="about">About CrownIQ</button></li><li><button class="danger" data-act="delete-case">Delete case</button></li></ul>
          <div class="sheet-actions"><button class="btn quiet" data-act="close-modal">Close</button></div>`);
      },
      rename() {
        this.modal(`<h2>Rename case</h2><div class="form-row"><label for="rn">Name</label><input id="rn" class="text-input" value="${esc(this.rec.name)}"></div>
          <div class="sheet-actions"><button class="btn quiet" data-act="close-modal">Cancel</button><button class="btn primary" data-act="do-rename">Save name</button></div>`, () => setTimeout(() => $('#rn').select(), 50));
      },
      'do-rename'() { const v = $('#rn').value.trim(); if (v) { this.rec.name = v; this.updateHeader(); this.saveNow(); } this.closeModal(); },
      'delete-case'() {
        this.modal(`<h2>Delete this case?</h2><p class="lede">${esc(this.rec.name)}, its scans and its crown design will be removed from this device.</p>
          <div class="sheet-actions"><button class="btn quiet" data-act="close-modal">Keep case</button><button class="btn primary" style="background:var(--carmine);border-color:var(--carmine)" data-act="do-delete">Delete case</button></div>`);
      },
      async 'do-delete'() {
        const id = this.rec.id;
        this.closeModal();
        this.rec = null;
        await Store.deleteCase(id);
        this.goHome();
        this.toast('Case deleted');
      },
      about() {
        this.modal(`<h2>About CrownIQ</h2>
          <p class="lede">Version 1.1. Designs single-unit crowns from intraoral scans on your device. Nothing is uploaded.</p>
          <p class="lede">Margin detection, tooth finding and crown fitting use geometric analysis of the scan surface: curvature, ray casting and distance fields.</p>
          <p class="lede">Crown shapes come from an anatomical library of all permanent teeth built from standard dental anatomy: cusps with triangular ridges, marginal, oblique and transverse ridges, developmental grooves and pits, cingulum and lingual fossae, and the classic heights of contour and contact areas.</p>
          <p class="lede">CrownIQ is a design aid, not a certified medical device. Verify every restoration before clinical use.</p>
          <div class="sheet-actions"><button class="btn primary" data-act="close-modal">Close</button></div>`);
      },
    },

    // ============================================================ scans import
    async onFile(e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const slot = this._slot || 'prep';
      await this.busy('Reading ' + file.name, async () => {
        const buf = file.arrayBuffer ? await file.arrayBuffer() : await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsArrayBuffer(file); });
        let mesh = IO.parse(buf, file.name);
        mesh = mesh.removeSmallComponents(0.01);
        const note = mesh.unitNote || '';
        const scan = CAD.prepareScan(mesh);
        this.rt[slot] = scan;
        this.rec.scans = this.rec.scans || {};
        this.rec.scans[slot] = { name: file.name, nT: mesh.nT, unitNote: note };
        await Store.putBlob(this.rec.id + ':' + slot, IO.packMesh(mesh));
        if (this.rt.prep) this.rt.frame = CAD.archFrame(this.rt.prep, this.rt.antag);
        if (slot === 'prep') {
          // a new preparation scan invalidates the design
          Object.assign(this.rt, { margin: null, die: null, axis: null, axisAuto: false, crown: null, seg: null, segLabels: null });
          this.rec.hasCrown = false;
          this.r.remove('crown'); this.r.remove('margin');
        } else if (this.rt.crown) this.buildCrown({ fresh: true });
        this.uploadScans();
        this.viewPreset('fit', true);
        this.toast(`${slot === 'prep' ? 'Preparation' : 'Opposing'} scan imported, ${(mesh.nT / 1000).toFixed(0)}k triangles`);
      });
      this.renderStepper();
      this.renderPanel();
      this.saveSoon();
    },

    // ============================================================ margin
    pick(x, y, targets) {
      const rt = this.rt, ray = this.r.ray(x, y);
      let best = null;
      for (const t of targets) {
        let bvh = null;
        if (t === 'prep' && rt.prep) bvh = rt.prep.bvh;
        if (t === 'antag' && rt.antag && rt.vis.antag !== 'hidden') bvh = rt.antag.bvh;
        if (t === 'crown' && rt.crown && rt.vis.crown) bvh = this.crownBVH || (this.crownBVH = new CIQ.BVH(rt.crown.mesh));
        if (!bvh) continue;
        const h = bvh.raycast(ray.origin, ray.dir);
        if (h && (!best || h.t < best.t)) best = Object.assign(h, { target: t });
      }
      return best;
    },
    toolDetect() {
      return { onTap: (x, y) => { const h = this.pick(x, y, ['prep']); if (h) this.detectAt(h.point); return true; } };
    },
    async detectAt(point) {
      const rt = this.rt;
      const res = await this.busy('Finding the finish line', () => CAD.detectMargin(rt.prep, point, rt.frame.up));
      if (!res) return;
      if (!res.ok) { this.toast(res.message, true); return; }
      rt.margin = res.points;
      rt.seedAxis = res.axis;
      rt.axis = res.axis;
      rt.axisAuto = false;
      this.marginChanged(true);
      this.toast('Margin placed. Check it from every side.');
    },
    toolTrace() {
      return {
        onTap: (x, y) => {
          const rt = this.rt;
          const h = this.pick(x, y, ['prep']);
          if (!h) return true;
          const vi = CAD.nearestVertex(rt.prep.mesh, h.tri, h.point);
          const tr = rt.trace || (rt.trace = { pts: [], path: [], segs: [] });
          if (tr.pts.length >= 3) {
            const first = this.r.project(V.get(rt.prep.mesh.pos, tr.pts[0]));
            if (Math.hypot(first.x - x, first.y - y) < 26) { this.closeTrace(); return true; }
          }
          if (tr.pts.length) {
            const seg = CAD.livewire(rt.prep, tr.pts[tr.pts.length - 1], vi);
            const add = seg.slice(1);
            tr.path.push(...add);
            tr.segs.push(add.length);
          } else tr.path.push(vi);
          tr.pts.push(vi);
          this.drawTrace();
          this.renderPanel();
          return true;
        },
      };
    },
    closeTrace() {
      const rt = this.rt, tr = rt.trace;
      if (!tr || tr.pts.length < 3) return;
      const seg = CAD.livewire(rt.prep, tr.pts[tr.pts.length - 1], tr.pts[0]);
      const loop = tr.path.concat(seg.slice(1, -1)).map((vi) => V.get(rt.prep.mesh.pos, vi));
      const rough = CAD.resampleLoop(CAD.smoothLoop(rt.prep, CAD.resampleLoop(loop, 160), 2, 0.5), 120);
      // snap the traced line onto the finish line it was drawn along
      const refined = CAD.detectMargin(rt.prep, null, rt.frame.up, { hint: rough });
      rt.margin = refined.ok ? refined.points : rough;
      rt.trace = null;
      rt.axisAuto = false;
      if (!rt.axis) rt.axis = rt.frame.up;
      this.marginMode = 'adjust';
      this.marginChanged(true);
      this.toast('Margin closed');
    },
    toolAdjust() {
      let idx = -1;
      return {
        onDown: (x, y) => {
          const rt = this.rt;
          if (!rt.margin) return false;
          let bd = 30;
          idx = -1;
          rt.margin.forEach((p, i) => { const s = this.r.project(p); const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; idx = i; } });
          return idx >= 0;
        },
        onMove: (x, y) => {
          const rt = this.rt;
          const h = this.pick(x, y, ['prep']);
          if (!h || idx < 0) return;
          const n = rt.margin.length;
          const delta = V.sub(h.point, rt.margin[idx]);
          const sig = 5;
          for (let k = -14; k <= 14; k++) {
            const j = (idx + k + n) % n;
            const w = Math.exp(-(k * k) / (2 * sig * sig));
            rt.margin[j] = V.madd(rt.margin[j], delta, w);
          }
          for (let k = -14; k <= 14; k++) { const j = (idx + k + n) % n; rt.margin[j] = CAD.projectToSurface(rt.prep, rt.margin[j], 1.5); }
          this.drawMargin();
        },
        onUp: () => { if (idx >= 0) { this.rt.margin = CAD.resampleLoop(this.rt.margin, 120); this.marginChanged(); } idx = -1; },
      };
    },
    marginChanged(viewAfter) {
      const rt = this.rt;
      rt.die = CAD.computeDie(rt.prep, rt.margin, rt.axis || rt.frame.up);
      rt.undercut = CAD.undercutArea(rt.prep, rt.die, rt.axis || rt.frame.up);
      if (rt.crown) {
        rt.crown.job.margin = rt.margin;
        rt.crown.job.die = rt.die;
        rt.crown.setup();
        this.buildCrown({ refit: true });
      }
      this.recolorPrep();
      this.drawMargin();
      this.renderStepper();
      this.renderPanel();
      if (viewAfter) this.viewPreset('occlusal');
      this.saveSoon();
    },

    // ============================================================ axis
    async autoAxis(quiet) {
      const rt = this.rt;
      await this.busy('Finding the insertion axis', () => {
        const d0 = rt.seedAxis || rt.frame.up;
        const die0 = CAD.computeDie(rt.prep, rt.margin, d0);
        const res = CAD.optimizeAxis(rt.prep, die0, d0);
        rt.axis = res.axis;
        rt.axisAuto = true;
        rt.die = CAD.computeDie(rt.prep, rt.margin, rt.axis);
        rt.undercut = CAD.undercutArea(rt.prep, rt.die, rt.axis);
      });
      if (!quiet) this.axisChanged();
      else if (rt.crown) { rt.crown.job.axis = rt.axis; rt.crown.job.die = rt.die; rt.crown.setup(); this.buildCrown({ refit: true }); }
    },
    axisChanged() {
      const rt = this.rt;
      rt.die = CAD.computeDie(rt.prep, rt.margin, rt.axis);
      rt.undercut = CAD.undercutArea(rt.prep, rt.die, rt.axis);
      if (rt.crown) { rt.crown.job.axis = rt.axis; rt.crown.job.die = rt.die; rt.crown.setup(); this.buildCrown({ refit: true }); }
      this.recolorPrep();
      this.drawAxis();
      this.renderPanel();
      this.saveSoon();
    },

    // ============================================================ crown
    async generateCrown() {
      await this.busy('Designing the crown', () => this.buildCrown({ fresh: true }));
      if (this.rt.crown) this.toast('Crown fitted to the margin, neighbours and bite');
    },
    buildCrown(opts = {}) {
      const rt = this.rt;
      if (!rt.margin) return;
      if (!rt.axis) rt.axis = rt.frame.up;
      if (!rt.die) rt.die = CAD.computeDie(rt.prep, rt.margin, rt.axis);
      const t0 = performance.now();
      if (opts.fresh || !rt.crown) {
        const prevDisp = rt.crown ? rt.crown.disp : null;
        rt.crown = new CAD.Crown({ prep: rt.prep, antag: rt.antag, fdi: this.rec.tooth, margin: rt.margin, axis: rt.axis, die: rt.die, frame: rt.frame, params: this.rec.params });
        rt.crown.disp = opts.disp || prevDisp || null;
        rt.crown.setup();
        rt.crown.build({ refit: true });
      } else {
        rt.crown.job.params = this.rec.params;
        rt.crown.job.antag = rt.antag;
        rt.crown.build({ refit: !!opts.refit });
      }
      rt.crown.analyze();
      this.crownBVH = null;
      this.rec.hasCrown = true;
      this.drawCrown();
      this.renderStepper();
      this.lastBuildMs = performance.now() - t0;
    },
    toolSculpt() {
      let last = null;
      const dab = (x, y) => {
        const h = this.pick(x, y, ['crown']);
        if (!h || h.target !== 'crown') return false;
        if (last && V.dist(last, h.point) < this.sculpt.radius * 0.2) return true;
        last = h.point;
        this.rt.crown.sculpt(h.point, this.sculpt.radius, this.sculpt.strength, this.sculpt.mode);
        const m = this.rt.crown.mesh;
        this.r.updatePositions('crown', m.pos, m.nrm);
        return true;
      };
      return {
        onDown: (x, y) => { last = null; this.crownBVH = null; return dab(x, y); },
        onMove: (x, y) => { dab(x, y); },
        onUp: () => {
          const c = this.rt.crown;
          if (this.rec.params.enforceThickness) { c.enforceThickness(); c.assemble(); }
          c.analyze();
          this.crownBVH = null;
          this.drawCrown();
          if (c.disp) Store.putBlob(this.rec.id + ':sculpt', c.disp.buffer.slice(0));
          if (!$('[data-act="sculpt-clear"]')) this.renderPanel();
          this.saveSoon();
        },
      };
    },
    applySection() {
      const c = this.rt && this.rt.crown;
      if (!c || this.step !== 'check' || !this.section.on) { this.r.clip = null; this.r.dirty = true; return; }
      const n = this.section.dir === 'bl' ? c.F.x : c.F.y;
      const p = V.madd(c.F.c, n, this.section.offset);
      this.r.clip = [n[0], n[1], n[2], -V.dot(n, p)];
      this.r.dirty = true;
      if (this._secView !== this.section.dir) {
        this._secView = this.section.dir;
        this.viewPreset(this.section.dir === 'bl' ? 'mesial' : 'buccal');
      }
    },

    // ============================================================ export
    async saveFile(name, mime, buf) {
      if (window.CrownIQNative && window.CrownIQNative.saveFile) {
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const b64 = btoa(bin);
        return new Promise((resolve) => {
          window.CIQNativeSaved = (ok, msg) => { resolve(!!ok); this.toast(ok ? 'Saved ' + name : msg || 'Not saved', !ok); };
          window.CrownIQNative.saveFile(name, mime, b64);
        });
      }
      const blob = new Blob([buf], { type: mime });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      this.toast('Saved ' + name);
      return true;
    },
    async exportSTL() {
      const c = this.rt.crown;
      let name = ($('#x-name') && $('#x-name').value.trim()) || this.fileName();
      if (!/\.stl$/i.test(name)) name += '.stl';
      const buf = IO.writeSTL(c.mesh, `CrownIQ ${this.rec.tooth} ${MATERIALS[this.rec.params.material].label}`);
      const ok = await this.saveFile(name, 'model/stl', buf);
      if (ok) { this.rec.exported = Date.now(); this.saveNow(); this.renderStepper(); }
    },
    async exportReport() {
      const c = this.rt.crown, a = c.analysis, P = this.rec.params, inf = Library.info(this.rec.tooth);
      const rows = (pairs) => pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
      const checks = this.checks().map((k) => `<li class="${k.s}"><b>${esc(k.t)}</b>: ${esc(k.d)}</li>`).join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>CrownIQ report ${esc(this.rec.name)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 20px;color:#1d2a31}h1{font-size:24px;margin:0}p.s{color:#52616a;margin:4px 0 24px}table{border-collapse:collapse;width:100%;margin:0 0 24px}th,td{text-align:left;padding:7px 4px;border-bottom:1px solid #d4dad9;font-size:14px}th{font-weight:500;color:#52616a;width:50%}td{font-variant-numeric:tabular-nums}h2{font-size:16px;margin:24px 0 8px}li{margin:6px 0;font-size:14px}li.bad b{color:#bd2438}li.warn b{color:#a86c0c}li.ok b{color:#2c7556}footer{color:#85929a;font-size:12px;margin-top:32px}</style></head><body>
<h1>Crown design report</h1><p class="s">${esc(this.rec.name)}, tooth ${this.rec.tooth} (${esc(inf.name)}), ${new Date().toLocaleString()}</p>
<h2>Restoration</h2><table>${rows([['Material', MATERIALS[P.material].long], ['Mesiodistal width', mm(2 * c.dims.a * P.scaleMD)], ['Buccolingual width', mm(2 * c.dims.b * P.scaleBL)], ['Height above margin', mm(c.H * P.scaleH)], ['Volume', a.volume.toFixed(1) + ' mm³'], ['Triangles', String(a.tris)], ['Margin length', mm(a.margin, 1)]])}</table>
<h2>Fit settings</h2><table>${rows([['Cement space', mm(P.cementGap, 3)], ['Extra occlusal space', mm(P.occlusalGap, 3)], ['Sealed band above margin', mm(P.marginSeal)], ['Proximal contact strength', mm(P.proximal, 3)], ['Occlusal clearance', mm(P.occlusal, 3)], ['Minimum occlusal thickness', mm(P.minOcclusal)], ['Minimum axial thickness', mm(P.minAxial)]])}</table>
<h2>Measured</h2><table>${rows([['Thinnest occlusal', mm(a.minOcclusal)], ['Thinnest axial', mm(a.minAxial)], ['Closest to opposing teeth', a.occMin == null ? 'not in contact' : mm(a.occMin)], ['Mesial contact', a.mesial == null ? 'none' : mm(a.mesial)], ['Distal contact', a.distal == null ? 'none' : mm(a.distal)], ['Deepest undercut blockout', mm(a.blockout)], ['Insertion axis tilt', ((Math.acos(U.clamp(V.dot(this.rt.axis, this.rt.frame.up), -1, 1)) * 180) / Math.PI).toFixed(1) + '°']])}</table>
<h2>Checks</h2><ul>${checks}</ul>
<footer>Generated by CrownIQ 1.0. A design aid: verify fit on the physical restoration before clinical use.</footer></body></html>`;
      const name = this.fileName().replace(/\.stl$/, '_report.html');
      await this.saveFile(name, 'text/html', new TextEncoder().encode(html).buffer);
    },

    // ============================================================ demo autopilot
    demoSeed() {
      const rt = this.rt;
      if (!this.rec || !this.rec.demo || !rt.prep) return null;
      const h = rt.prep.bvh.raycast([DEMO_SEED_XY[0], DEMO_SEED_XY[1], 20], [0, 0, -1]);
      return h ? h.point : null;
    },
    async autoDemo() {
      const rt = this.rt;
      const seed = this.demoSeed();
      if (!seed) return;
      await this.setStep('margin');
      const res = await this.busy('Finding the finish line', () => CAD.detectMargin(rt.prep, seed, rt.frame.up));
      if (!res || !res.ok) { this.toast((res && res.message) || 'Margin detection failed', true); return; }
      rt.margin = res.points; rt.seedAxis = res.axis; rt.axis = res.axis; rt.axisAuto = false;
      this.marginChanged(false);
      await U.sleep(250);
      await this.setStep('axis');
      await U.sleep(250);
      await this.setStep('crown');
      await U.sleep(250);
      await this.setStep('check');
      this.viewPreset('buccal');
    },
  };

  window.App = App;
  window.addEventListener('DOMContentLoaded', () => App.init());
})();
