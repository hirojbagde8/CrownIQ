/* CrownIQ tooth library: anatomical crown templates for FDI 11–48.
 *
 * Built from the classic descriptions of permanent tooth morphology (Wheeler's Dental Anatomy):
 *  - posterior occlusal tables from cusps with triangular ridges, marginal ridges,
 *    oblique / transverse ridges, developmental grooves, fossae and pits
 *  - type-specific occlusal outlines (rhomboid maxillary molars, pentagonal mandibular
 *    first molar, rectangular mandibular second molar, diamond mandibular first premolar …)
 *  - facial height of contour in the cervical third, lingual in the middle third
 *    (posteriors) or on the cingulum (anteriors); proximal contacts in the incisal third
 *    (anteriors) and near the occlusal/middle third junction (posteriors)
 *  - anterior teeth with incisal edge, mesio-/distoincisal angles, cingulum, marginal
 *    ridges and lingual fossa; canines with cusp ridges, labial and lingual ridges
 *
 * Local frame: +x mesial, +y buccal/labial, +z occlusal; origin at the cervical plane centre.
 * Units: millimetres.
 */
'use strict';
(function () {
  const CIQ = window.CIQ;
  const { U } = CIQ;

  // average crown dimensions: MD width, BL width, crown height (cervical line → cusp tip)
  const DIMS = {
    11: [8.6, 7.0, 10.5], 12: [6.6, 6.0, 9.0], 13: [7.6, 8.0, 10.0], 14: [7.0, 9.0, 8.5], 15: [6.6, 9.0, 7.8], 16: [10.2, 11.2, 7.5], 17: [9.2, 11.0, 7.0], 18: [8.6, 10.5, 6.5],
    31: [5.0, 5.8, 9.0], 32: [5.5, 6.2, 9.5], 33: [7.0, 7.5, 11.0], 34: [7.0, 7.6, 8.5], 35: [7.2, 8.2, 8.0], 36: [11.2, 10.4, 7.5], 37: [10.6, 10.0, 7.0], 38: [10.0, 9.6, 6.5],
  };
  const NAMES = { 1: 'central incisor', 2: 'lateral incisor', 3: 'canine', 4: 'first premolar', 5: 'second premolar', 6: 'first molar', 7: 'second molar', 8: 'third molar' };

  function layoutKey(upper, p) {
    if (upper) return ['', 'ui1', 'ui2', 'uc', 'upm1', 'upm2', 'um1', 'um2', 'um2'][p];
    return ['', 'li1', 'li2', 'lc', 'lpm1', 'lpm2', 'lm1', 'lm2', 'lm2'][p];
  }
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
      layout: layoutKey(upper, p),
    };
  }

  // ------------------------------------------------------------------ posterior layouts
  // coordinates normalised: u = x / (MD half width), v = y / (BL half width)
  // cusp: [name, u, v, drop below tallest tip (mm), {tip, slope, elong, to:[u,v]}]
  // ridge (marginal / oblique / transverse): {a:[u,v], b:[u,v], da, db, sag, slope}
  // groove (developmental fissure): {p:[[u,v]...], depth, width, out (reaches the axial surface)}
  // pit: [u, v, depth, radius]
  const POST = {
    // mandibular first molar: 5 cusps; ML highest and widest, then DL, MB, DB, D lowest.
    // central groove zig-zags MD; MB and DB grooves reach the buccal surface, lingual groove the lingual.
    lm1: {
      cusps: [
        ['ML', 0.46, -0.62, 0.0, { tip: 0.75, slope: 0.95 }],
        ['DL', -0.40, -0.62, 0.3, { tip: 0.75, slope: 0.95 }],
        ['MB', 0.55, 0.46, 0.55, { tip: 1.1, slope: 0.8, elong: 1.7 }],
        ['DB', -0.08, 0.50, 0.75, { tip: 1.1, slope: 0.8, elong: 1.7 }],
        ['D', -0.64, 0.28, 1.05, { tip: 0.8, slope: 0.85, to: [-0.42, -0.05] }],
      ],
      floor: 2.55,
      ridges: [
        { path: ['MB', [0.80, 0.30, 1.2], [0.84, -0.05, 1.3], [0.80, -0.42, 1.15], 'ML'] },
        { path: ['D', [-0.80, 0.10, 1.5], [-0.80, -0.30, 1.45], 'DL'] },
      ],
      grooves: [
        { p: [[0.70, -0.03], [0.40, -0.08], [0.14, -0.03], [-0.16, -0.08], [-0.40, -0.04], [-0.64, -0.07]], depth: 0.3, width: 0.32 },
        { p: [[0.14, -0.01], [0.24, 0.26], [0.28, 0.56]], depth: 0.3, width: 0.28, out: true },
        { p: [[-0.40, -0.02], [-0.44, 0.26], [-0.46, 0.48]], depth: 0.26, width: 0.26, out: true },
        { p: [[-0.04, -0.07], [0.02, -0.44], [0.04, -0.74]], depth: 0.28, width: 0.28, out: true },
        { p: [[0.40, -0.06], [0.52, -0.26]], depth: 0.12, width: 0.2 },
        { p: [[-0.16, -0.06], [-0.24, 0.26]], depth: 0.12, width: 0.2 },
      ],
      pits: [[0.66, -0.02, 0.26, 0.42], [0.10, -0.04, 0.3, 0.55], [-0.12, -0.08, 0.2, 0.4], [-0.60, -0.07, 0.22, 0.42]],
      shape: { am: 1.0, ad: 0.95, bb: 1.0, bl: 0.92, n: 2.5, taperL: 0.07, skew: 0, cerv: 0.80 },
      hoc: { B: 0.22, L: 0.50, M: 0.70, D: 0.62 },
    },
    // mandibular second molar: 4 nearly equal cusps, "+" groove pattern, rectangular outline
    lm2: {
      cusps: [
        ['ML', 0.47, -0.62, 0.0, { tip: 0.8, slope: 0.95 }],
        ['DL', -0.45, -0.62, 0.3, { tip: 0.8, slope: 0.95 }],
        ['MB', 0.50, 0.47, 0.5, { tip: 1.1, slope: 0.8, elong: 1.7 }],
        ['DB', -0.47, 0.47, 0.75, { tip: 1.1, slope: 0.8, elong: 1.7 }],
      ],
      floor: 2.4,
      ridges: [
        { path: ['MB', [0.82, 0.28, 1.2], [0.84, -0.06, 1.3], [0.82, -0.40, 1.15], 'ML'] },
        { path: ['DB', [-0.82, 0.26, 1.4], [-0.84, -0.08, 1.5], [-0.82, -0.40, 1.35], 'DL'] },
      ],
      grooves: [
        { p: [[0.66, -0.07], [0.0, -0.07], [-0.66, -0.07]], depth: 0.3, width: 0.3 },
        { p: [[0.0, -0.07], [0.02, 0.56]], depth: 0.28, width: 0.28, out: true },
        { p: [[0.0, -0.07], [0.0, -0.72]], depth: 0.26, width: 0.28, out: true },
      ],
      pits: [[0.6, -0.07, 0.24, 0.42], [0.0, -0.07, 0.3, 0.55], [-0.6, -0.07, 0.22, 0.42]],
      shape: { am: 1.0, ad: 0.97, bb: 1.0, bl: 0.96, n: 2.9, taperL: 0.02, skew: 0, cerv: 0.82 },
      hoc: { B: 0.22, L: 0.50, M: 0.70, D: 0.64 },
    },
    // maxillary first molar: rhomboid outline (acute MB and DL angles); MP largest,
    // MB, DB, DP smallest; oblique ridge MP→DB; cusp of Carabelli on the MP lingual surface
    um1: {
      cusps: [
        ['MP', 0.26, -0.47, 0.0, { tip: 0.8, slope: 0.9, to: [0.1, 0.08] }],
        ['MB', 0.50, 0.54, 0.15, { tip: 0.9, slope: 0.9 }],
        ['DB', -0.42, 0.55, 0.5, { tip: 0.9, slope: 0.9, to: [-0.1, 0.0] }],
        ['DP', -0.58, -0.55, 1.1, { tip: 0.5, slope: 0.95, to: [-0.45, -0.1] }],
      ],
      floor: 2.5,
      ridges: [
        { path: ['MB', [0.82, 0.36, 1.25], [0.86, 0.0, 1.35], [0.82, -0.30, 1.25], 'MP'] },
        { path: ['DB', [-0.84, 0.30, 1.55], [-0.84, -0.05, 1.65], [-0.78, -0.36, 1.55], 'DP'] },
        { path: ['MP', [-0.04, 0.05, 1.05], 'DB'], slope: 0.95, inner: true },
      ],
      grooves: [
        { p: [[0.68, 0.03], [0.40, 0.0], [0.10, 0.12]], depth: 0.32, width: 0.3 },
        { p: [[0.10, 0.12], [0.06, 0.40], [0.04, 0.64]], depth: 0.3, width: 0.28, out: true },
        { p: [[-0.64, 0.0], [-0.40, -0.10], [-0.22, -0.36], [-0.18, -0.66]], depth: 0.3, width: 0.28, out: true },
        { p: [[0.02, 0.06], [-0.14, -0.02]], depth: 0.1, width: 0.18 },
      ],
      pits: [[0.62, 0.02, 0.24, 0.42], [0.10, 0.12, 0.3, 0.5], [-0.50, -0.04, 0.24, 0.45]],
      shape: { am: 1.0, ad: 0.95, bb: 1.0, bl: 0.98, n: 2.4, taperL: 0.0, skew: 0.16, cerv: 0.80 },
      hoc: { B: 0.22, L: 0.45, M: 0.70, D: 0.62 },
      tubercle: { cusp: 'MP', z: 0.5, amount: 0.32, width: 0.32 },
    },
    // maxillary second molar: more rhomboid, small DP, weaker oblique ridge
    um2: {
      cusps: [
        ['MP', 0.22, -0.46, 0.0, { tip: 0.8, slope: 0.9, to: [0.08, 0.08] }],
        ['MB', 0.48, 0.54, 0.15, { tip: 0.9, slope: 0.9 }],
        ['DB', -0.45, 0.53, 0.6, { tip: 0.9, slope: 0.9, to: [-0.1, 0.0] }],
        ['DP', -0.58, -0.42, 1.6, { tip: 0.45, slope: 0.95, to: [-0.45, -0.1] }],
      ],
      floor: 2.4,
      ridges: [
        { path: ['MB', [0.82, 0.36, 1.25], [0.86, 0.0, 1.35], [0.82, -0.30, 1.25], 'MP'] },
        { path: ['DB', [-0.84, 0.28, 1.6], [-0.82, -0.04, 1.7], [-0.74, -0.30, 1.65], 'DP'] },
        { path: ['MP', [-0.08, 0.04, 1.3], 'DB'], slope: 0.95, inner: true },
      ],
      grooves: [
        { p: [[0.68, 0.03], [0.38, 0.0], [0.06, 0.12]], depth: 0.3, width: 0.3 },
        { p: [[0.06, 0.12], [0.04, 0.40], [0.02, 0.64]], depth: 0.28, width: 0.28, out: true },
        { p: [[-0.64, 0.0], [-0.42, -0.08], [-0.26, -0.34], [-0.22, -0.62]], depth: 0.28, width: 0.26, out: true },
      ],
      pits: [[0.62, 0.02, 0.24, 0.42], [0.06, 0.12, 0.28, 0.5], [-0.52, -0.04, 0.22, 0.42]],
      shape: { am: 1.0, ad: 0.90, bb: 1.0, bl: 0.86, n: 2.4, taperL: 0.06, skew: 0.24, cerv: 0.81 },
      hoc: { B: 0.22, L: 0.45, M: 0.70, D: 0.62 },
    },
    // maxillary first premolar: two cusps, buccal ~1 mm longer with its tip slightly distal;
    // long central groove, mesial marginal developmental groove crossing the mesial marginal ridge
    upm1: {
      cusps: [
        ['B', -0.08, 0.52, 0.0, { tip: 0.6, slope: 1.0, elong: 1.75, to: [0, 0] }],
        ['L', 0.10, -0.52, 1.0, { tip: 0.75, slope: 0.95, elong: 1.6, to: [0, 0] }],
      ],
      floor: 2.9,
      ridges: [
        { path: ['B', [0.80, 0.30, 1.6], [0.84, -0.05, 1.7], [0.80, -0.32, 1.65], 'L'] },
        { path: ['B', [-0.80, 0.30, 1.55], [-0.84, 0.0, 1.65], [-0.78, -0.32, 1.6], 'L'] },
      ],
      grooves: [
        { p: [[0.62, 0.0], [0.25, -0.03], [-0.25, 0.0], [-0.60, 0.0]], depth: 0.32, width: 0.3 },
        { p: [[0.62, 0.0], [0.84, -0.05]], depth: 0.14, width: 0.2 },
        { p: [[0.56, 0.0], [0.72, 0.30]], depth: 0.12, width: 0.18 },
        { p: [[-0.56, 0.0], [-0.72, 0.30]], depth: 0.12, width: 0.18 },
      ],
      pits: [[0.56, 0.0, 0.26, 0.42], [-0.56, 0.0, 0.26, 0.42]],
      shape: { am: 1.0, ad: 1.0, bb: 1.0, bl: 0.88, n: 2.2, taperL: 0.15, skew: 0, cerv: 0.85 },
      hoc: { B: 0.22, L: 0.50, M: 0.75, D: 0.70 },
    },
    // maxillary second premolar: cusps nearly equal, short central groove, supplemental grooves
    upm2: {
      cusps: [
        ['B', 0.0, 0.50, 0.0, { tip: 0.7, slope: 0.95, elong: 1.7, to: [0, 0] }],
        ['L', 0.02, -0.50, 0.35, { tip: 0.8, slope: 0.95, elong: 1.7, to: [0, 0] }],
      ],
      floor: 2.6,
      ridges: [
        { path: ['B', [0.80, 0.30, 1.5], [0.84, -0.02, 1.55], [0.80, -0.32, 1.5], 'L'] },
        { path: ['B', [-0.80, 0.30, 1.5], [-0.84, -0.02, 1.55], [-0.80, -0.32, 1.5], 'L'] },
      ],
      grooves: [
        { p: [[0.36, 0.0], [-0.36, 0.0]], depth: 0.3, width: 0.3 },
        { p: [[0.36, 0.0], [0.58, 0.30]], depth: 0.16, width: 0.2 },
        { p: [[0.36, 0.0], [0.58, -0.30]], depth: 0.16, width: 0.2 },
        { p: [[-0.36, 0.0], [-0.58, 0.30]], depth: 0.16, width: 0.2 },
        { p: [[-0.36, 0.0], [-0.58, -0.30]], depth: 0.16, width: 0.2 },
      ],
      pits: [[0.36, 0.0, 0.2, 0.4], [-0.36, 0.0, 0.2, 0.4]],
      shape: { am: 1.0, ad: 1.0, bb: 1.0, bl: 0.95, n: 2.3, taperL: 0.05, skew: 0, cerv: 0.85 },
      hoc: { B: 0.22, L: 0.50, M: 0.74, D: 0.70 },
    },
    // mandibular first premolar: large buccal cusp near the crown centre (lingual crown tilt),
    // small non-functional lingual cusp, prominent transverse ridge, mesiolingual groove
    lpm1: {
      cusps: [
        ['B', 0.04, 0.22, 0.0, { tip: 0.7, slope: 0.95, elong: 1.3, to: [0.06, -0.5] }],
        ['L', 0.10, -0.62, 2.1, { tip: 0.45, slope: 1.0, elong: 1.3, to: [0.06, 0.1] }],
      ],
      floor: 3.3,
      ridges: [
        { path: ['B', [0.07, -0.2, 1.3], 'L'], slope: 1.05, inner: true },
        { path: ['B', [0.74, 0.12, 1.9], [0.70, -0.28, 2.1], 'L'] },
        { path: ['B', [-0.76, 0.12, 1.8], [-0.72, -0.30, 2.05], 'L'] },
      ],
      grooves: [
        { p: [[0.42, -0.10], [0.56, -0.42], [0.62, -0.66]], depth: 0.26, width: 0.24, out: true },
      ],
      pits: [[0.38, -0.12, 0.22, 0.4], [-0.38, -0.12, 0.22, 0.48]],
      shape: { am: 1.0, ad: 1.0, bb: 1.0, bl: 0.86, n: 2.0, taperL: 0.22, skew: 0, cerv: 0.86 },
      hoc: { B: 0.25, L: 0.42, M: 0.72, D: 0.68 },
    },
    // mandibular second premolar, three-cusp ("Y") type: B large, ML larger than DL
    lpm2: {
      cusps: [
        ['B', 0.0, 0.40, 0.0, { tip: 0.75, slope: 0.95, elong: 1.6, to: [0, -0.1] }],
        ['ML', 0.40, -0.55, 0.75, { tip: 0.55, slope: 1.0 }],
        ['DL', -0.36, -0.56, 1.05, { tip: 0.5, slope: 1.0 }],
      ],
      floor: 2.6,
      ridges: [
        { path: ['B', [0.80, 0.25, 1.55], [0.82, -0.12, 1.65], 'ML'] },
        { path: ['B', [-0.80, 0.24, 1.6], [-0.82, -0.14, 1.75], 'DL'] },
      ],
      grooves: [
        { p: [[0.0, -0.06], [0.56, 0.0]], depth: 0.3, width: 0.3 },
        { p: [[0.0, -0.06], [-0.56, 0.0]], depth: 0.3, width: 0.3 },
        { p: [[0.0, -0.06], [0.02, -0.68]], depth: 0.26, width: 0.26, out: true },
      ],
      pits: [[0.0, -0.06, 0.3, 0.5], [0.52, 0.0, 0.2, 0.38], [-0.52, 0.0, 0.2, 0.38]],
      shape: { am: 1.0, ad: 1.0, bb: 1.0, bl: 0.98, n: 2.5, taperL: 0.04, skew: 0, cerv: 0.85 },
      hoc: { B: 0.24, L: 0.50, M: 0.72, D: 0.68 },
    },
  };

  // ------------------------------------------------------------------ anterior layouts
  // incisal edge from distoincisal (ud) to mesioincisal (um) angle, heights below H (dm, dd),
  // corner rounding radii rm/rd (mm), edge half thickness e; canines: cusp tip at ut with ridge slopes.
  const ANT = {
    // maxillary central: sharp mesioincisal angle, rounded distoincisal; prominent cingulum,
    // marginal ridges and lingual fossa; labial lobes shown by two shallow depressions
    ui1: { um: 0.95, ud: -0.93, dm: 0.0, dd: 0.35, rm: 0.35, rd: 1.0, e: 0.5, cing: 1.0, cingZ: 0.2, fossaD: 0.34, labZ: 0.18, depress: 0.035, cM: 0.82, cD: 0.74, cervMD: 0.80, shape: { n: 2.0, bl: 1.0, taperL: 0.34 } },
    // maxillary lateral: smaller, distoincisal angle well rounded, deeper fossa
    ui2: { um: 0.93, ud: -0.88, dm: 0.1, dd: 0.65, rm: 0.6, rd: 1.6, e: 0.48, cing: 0.94, cingZ: 0.2, fossaD: 0.4, labZ: 0.18, depress: 0.02, cM: 0.8, cD: 0.68, cervMD: 0.80, shape: { n: 2.0, bl: 1.0, taperL: 0.34 } },
    // maxillary canine: cusp tip slightly mesial, mesial cusp ridge shorter; labial ridge,
    // large cingulum, lingual ridge with mesial and distal lingual fossae
    uc: { canine: true, ut: 0.08, sm: 0.52, sd: 0.62, um: 0.92, ud: -0.94, rm: 0.6, rd: 0.9, tip: 0.55, e: 0.7, cing: 1.0, cingZ: 0.22, fossaD: 0.3, ridgeL: 0.35, labRidge: 0.07, labZ: 0.2, cM: 0.72, cD: 0.58, cervMD: 0.76, shape: { n: 2.0, bl: 1.0, taperL: 0.26 } },
    // mandibular central: symmetric, narrow, smooth lingual surface with small cingulum
    li1: { um: 0.95, ud: -0.95, dm: 0.0, dd: 0.05, rm: 0.3, rd: 0.35, e: 0.42, cing: 0.88, cingZ: 0.2, fossaD: 0.16, labZ: 0.15, depress: 0.0, cM: 0.86, cD: 0.86, cervMD: 0.78, shape: { n: 2.1, bl: 1.0, taperL: 0.26 } },
    // mandibular lateral: slightly larger, distoincisal angle a little rounder
    li2: { um: 0.95, ud: -0.93, dm: 0.0, dd: 0.2, rm: 0.3, rd: 0.7, e: 0.42, cing: 0.9, cingZ: 0.2, fossaD: 0.18, labZ: 0.15, depress: 0.0, cM: 0.85, cD: 0.8, cervMD: 0.78, shape: { n: 2.1, bl: 1.0, taperL: 0.26 } },
    // mandibular canine: mesial cusp ridge short and high, less prominent lingual anatomy
    lc: { canine: true, ut: 0.1, sm: 0.35, sd: 0.55, um: 0.92, ud: -0.94, rm: 0.5, rd: 0.8, tip: 0.6, e: 0.62, cing: 0.9, cingZ: 0.2, fossaD: 0.2, ridgeL: 0.25, labRidge: 0.05, labZ: 0.18, cM: 0.78, cD: 0.62, cervMD: 0.78, shape: { n: 2.0, bl: 1.0, taperL: 0.22 } },
  };

  const smax = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.max(a, b) + h * h * k * 0.25;
  };
  const gauss = (x, w) => Math.exp(-(x * x) / (2 * w * w));
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const TAB = 720;

  class Template {
    // opts: {fdi, a (MD half width at the contacts), b (BL half width), H (cervical → tallest tip), cusp}
    constructor(opts) {
      const inf = info(opts.fdi);
      this.inf = inf;
      this.a = opts.a; this.b = opts.b; this.H = opts.H;
      this.cusp = opts.cusp == null ? 1 : opts.cusp;
      this.anterior = inf.type === 'incisor' || inf.type === 'canine';
      // anatomy depth scales gently with crown size; the cusp slider scales it directly
      this.k = U.clamp(this.H / inf.dims[2], 0.8, 1.15) * this.cusp;
      if (this.anterior) this._initAnterior(ANT[inf.layout]);
      else this._initPosterior(POST[inf.layout]);
      this._tables();
    }

    // -------------------------------------------------------------- posterior setup
    _initPosterior(L) {
      this.L = L;
      const a = this.a, b = this.b, sk = L.shape.skew || 0, H = this.H, k = this.k;
      const mm = (u, v) => [u * a + sk * v * b, v * b];
      this.cuspEls = L.cusps.map(([name, u, v, drop, o]) => {
        const p = mm(u, v);
        const to = o.to ? mm(o.to[0], o.to[1]) : [0, 0];
        const dx = to[0] - p[0], dy = to[1] - p[1];
        const dl = Math.hypot(dx, dy) || 1;
        return { name, p, h: H - drop * k, tip: o.tip || 0.6, slope: o.slope || 0.95, elong: o.elong || 1.55, r: [dx / dl, dy / dl] };
      });
      // ridges run continuously from cusp tip to cusp tip (marginal ridges join the cusp ridges)
      const byName = {};
      for (const c of this.cuspEls) byName[c.name] = c;
      this.ridgeEls = L.ridges.map((r) => ({
        pts: r.path.map((e) => (typeof e === 'string' ? [byName[e].p[0], byName[e].p[1], byName[e].h - 0.15 * k] : [...mm(e[0] * 0.95, e[1] * 0.9), H - e[2] * k])),
        slope: r.slope || 1.15,
      }));
      this.floor = H - L.floor * k;
      // occlusal table outline: the chain of cusp ridges and marginal ridges, as a smooth closed curve
      const op = this.cuspEls.map((c) => [c.p[0] * 1.02, c.p[1] * 1.02]);
      for (const r of L.ridges) if (!r.inner) for (const e of r.path) if (typeof e !== 'string') op.push(mm(e[0] * 0.95, e[1] * 0.9));
      op.sort((p1, p2) => Math.atan2(p1[1], p1[0]) - Math.atan2(p2[1], p2[0]));
      const cr = (p0, p1, p2, p3, t) => {
        const tj = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || 1e-4;
        const t0 = 0, t1 = t0 + tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3);
        const tt = t1 + (t2 - t1) * t;
        const lp = (a, b, ta, tb) => [((tb - tt) * a[0] + (tt - ta) * b[0]) / (tb - ta), ((tb - tt) * a[1] + (tt - ta) * b[1]) / (tb - ta)];
        const A1 = lp(p0, p1, t0, t1), A2 = lp(p1, p2, t1, t2), A3 = lp(p2, p3, t2, t3);
        return lp(lp(A1, A2, t0, t2), lp(A2, A3, t1, t3), t1, t2);
      };
      const dense = [], n = op.length;
      for (let i = 0; i < n; i++) {
        const p0 = op[(i - 1 + n) % n], p1 = op[i], p2 = op[(i + 1) % n], p3 = op[(i + 2) % n];
        for (let q = 0; q < 16; q++) dense.push(cr(p0, p1, p2, p3, q / 16));
      }
      this.outlinePoly = dense;
      this.grooveEls = L.grooves.map((g) => ({ p: g.p.map(([u, v]) => mm(u, v)), depth: g.depth * 0.35 * Math.min(1.2, k), width: g.width * 1.1, out: !!g.out }));
      this.pitEls = L.pits.map(([u, v, dep, rad]) => ({ p: mm(u, v), depth: dep * 0.7 * Math.min(1.2, k), r: rad * 0.8 }));
      // occlusal outline anchors: cusp tips, marginal ridge ends, groove notches
      const anchors = [];
      for (const c of this.cuspEls) anchors.push([Math.atan2(c.p[1], c.p[0]), Math.hypot(c.p[0], c.p[1]) * 1.05 + 0.2]);
      for (const g of this.grooveEls) {
        if (!g.out) continue;
        const e = g.p[g.p.length - 1];
        anchors.push([Math.atan2(e[1], e[0]), Math.hypot(e[0], e[1]) * 0.97, true]);
      }
      anchors.sort((x, y) => x[0] - y[0]);
      this.notches = anchors.filter((x) => x[2]).map((x) => x[0]);
      const tb = L.tubercle;
      if (tb) {
        const c = this.cuspEls.find((q) => q.name === tb.cusp);
        this.tubercle = { ang: Math.atan2(c.p[1], c.p[0]), z: tb.z * H, amount: tb.amount, width: tb.width };
      }
    }

    // -------------------------------------------------------------- anterior setup
    _initAnterior(A) {
      this.A = A;
      this.xm = A.um * this.a;
      this.xd = A.ud * this.a;
      this.e = A.e;
    }

    // incisal edge height along x (anteriors)
    edgeZ(x) {
      const A = this.A, H = this.H, a = this.a, k = this.k;
      let z;
      if (A.canine) {
        const xt = A.ut * a;
        const s = (x > xt ? A.sm : A.sd) * Math.min(1.2, k);
        z = H - s * (Math.sqrt((x - xt) * (x - xt) + A.tip * A.tip) - A.tip);
      } else {
        z = x >= 0 ? H - A.dm * Math.pow(Math.min(1, x / this.xm), 1.5) : H - A.dd * Math.pow(Math.min(1, x / this.xd), 1.5);
      }
      // rounded mesio- and distoincisal angles
      const rm = A.rm, rd = A.rd;
      if (x > this.xm - rm) { const t = Math.min(rm, x - (this.xm - rm)); z -= rm - Math.sqrt(Math.max(0, rm * rm - t * t)); }
      if (x < this.xd + rd) { const t = Math.min(rd, this.xd + rd - x); z -= rd - Math.sqrt(Math.max(0, rd * rd - t * t)); }
      if (x > this.xm) z -= (x - this.xm) * 3;
      if (x < this.xd) z -= (this.xd - x) * 3;
      return z;
    }

    // -------------------------------------------------------------- occlusal / incisal surface
    occlusal(x, y) {
      if (this.anterior) {
        const e = this.e;
        const ay = Math.abs(y);
        const z = this.edgeZ(x);
        return ay <= e ? z - 0.14 * (ay / e) * (ay / e) : z - 0.14 - 2.4 * (ay - e);
      }
      // posterior: smooth maximum of cusp cones and ridges → developmental grooves where they meet
      let z = this.floor;
      let z1 = -Infinity, z2 = -Infinity;
      for (const c of this.cuspEls) {
        const dx = x - c.p[0], dy = y - c.p[1];
        const al = dx * c.r[0] + dy * c.r[1];
        const pe = -dx * c.r[1] + dy * c.r[0];
        const aa = al > 0 ? al / c.elong : al;
        const wpe = 1 + 0.4 * (1 - U.smoothstep(-0.6, 1.2, al));
        const d = Math.hypot(aa, pe / wpe);
        const zc = c.h - c.slope * (Math.sqrt(d * d + c.tip * c.tip) - c.tip) * (1 + 0.1 * d);
        z = smax(z, zc, 0.32);
        if (zc > z1) { z2 = z1; z1 = zc; } else if (zc > z2) z2 = zc;
      }
      for (const r of this.ridgeEls) {
        let zr = -Infinity;
        for (let i = 0; i + 1 < r.pts.length; i++) {
          const A = r.pts[i], B = r.pts[i + 1];
          const ex = B[0] - A[0], ey = B[1] - A[1];
          const L2 = ex * ex + ey * ey || 1;
          const t = U.clamp(((x - A[0]) * ex + (y - A[1]) * ey) / L2, 0, 1);
          const d = Math.hypot(x - A[0] - ex * t, y - A[1] - ey * t);
          const hz = A[2] + (B[2] - A[2]) * (t * t * (3 - 2 * t));
          zr = Math.max(zr, hz - r.slope * (Math.sqrt(d * d + 0.36) - 0.6));
        }
        z = smax(z, zr, 0.28);
        if (!r.inner) { const zm = zr - 0.12; if (zm > z1) { z2 = z1; z1 = zm; } else if (zm > z2) z2 = zm; }
      }
      // developmental grooves: the junction lines between lobes (where two lobes are equally high)
      if (z2 > -Infinity) {
        const g = (z1 - z2) / 0.3;
        const below = U.smoothstep(0.25, 0.9, z1 - z + 0.6); // not on the summit of a single lobe
        z -= 0.26 * this.k * Math.exp(-g * g) * below;
      }
      // developmental grooves (fissures) and pits
      for (const g of this.grooveEls) {
        let dmin = Infinity, along = 0, acc = 0;
        for (let i = 0; i + 1 < g.p.length; i++) {
          const A = g.p[i], B = g.p[i + 1];
          const ex = B[0] - A[0], ey = B[1] - A[1];
          const L2 = ex * ex + ey * ey || 1, Ls = Math.sqrt(L2);
          const t = U.clamp(((x - A[0]) * ex + (y - A[1]) * ey) / L2, 0, 1);
          const d = Math.hypot(x - A[0] - ex * t, y - A[1] - ey * t);
          if (d < dmin) { dmin = d; along = acc + t * Ls; }
          acc += Ls;
        }
        if (dmin < g.width) {
          const q = 1 - (dmin / g.width) * (dmin / g.width);
          const fade = g.out ? 1 - U.smoothstep(0.55, 0.95, along / acc) : 1;
          z -= g.depth * q * q * fade;
        }
      }
      for (const p of this.pitEls) {
        const d = Math.hypot(x - p.p[0], y - p.p[1]);
        if (d < p.r) { const q = 1 - (d / p.r) * (d / p.r); z -= p.depth * q * q; }
      }
      return z;
    }

    // -------------------------------------------------------------- outlines
    _tables() {
      this.Rm = new Float32Array(TAB);
      this.Ro = new Float32Array(TAB);
      for (let i = 0; i < TAB; i++) this.Rm[i] = this._footprint((i / TAB) * Math.PI * 2 - Math.PI);
      if (this.anterior) return;
      const P = this.outlinePoly, n = P.length;
      for (let i = 0; i < TAB; i++) {
        const th = (i / TAB) * Math.PI * 2 - Math.PI;
        const dx = Math.cos(th), dy = Math.sin(th);
        let best = 0;
        for (let j = 0; j < n; j++) {
          const A = P[j], B = P[(j + 1) % n];
          const ex = B[0] - A[0], ey = B[1] - A[1];
          const den = dx * -ey - dy * -ex;
          if (Math.abs(den) < 1e-12) continue;
          const t = (A[0] * -ey - A[1] * -ex) / den;
          const u = (dx * A[1] - dy * A[0]) / den;
          if (u >= 0 && u <= 1 && t > best) best = t;
        }
        this.Ro[i] = U.clamp(best || 0.7 * this.Rm[i], 0.42 * this.Rm[i], 0.9 * this.Rm[i]);
      }
    }

    _lookup(tab, th) {
      const f = ((wrap(th) + Math.PI) / (Math.PI * 2)) * TAB;
      const i0 = Math.floor(f) % TAB, i1 = (i0 + 1) % TAB, w = f - Math.floor(f);
      return tab[i0] * (1 - w) + tab[i1] * w;
    }
    footprint(th) { return this._lookup(this.Rm, th); }
    outline(th) { return this._lookup(this.Ro, th); }

    // height-of-contour outline (occlusal view) by bisection on a quadrant superellipse with skew
    _footprint(th) {
      const S = this.anterior ? Object.assign({ am: 1, ad: 1, bb: 1, skew: 0 }, this.A.shape) : this.L.shape;
      const a = this.a, b = this.b, n = S.n, sk = S.skew || 0;
      const cx = Math.cos(th), cy = Math.sin(th);
      const inside = (r) => {
        const y = cy * r, x = cx * r - sk * y;
        const B = y > 0 ? b * (S.bb || 1) : b * (S.bl || 1);
        let A = x > 0 ? a * (S.am || 1) : a * (S.ad || 1);
        if (y < 0) A *= 1 - (S.taperL || 0) * Math.min(1, -y / B);
        return Math.pow(Math.abs(x) / A, n) + Math.pow(Math.abs(y) / B, n) < 1;
      };
      let lo = 0, hi = 2.5 * Math.max(a, b);
      for (let it = 0; it < 28; it++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; }
      return lo;
    }

    // anteriors: boundary of the incisal edge band along a ray
    _edgeOutline(th) {
      const c = Math.cos(th), s = Math.sin(th);
      const band = this.e / Math.max(1e-6, Math.abs(s));
      const end = (c >= 0 ? this.xm : -this.xd) / Math.max(1e-6, Math.abs(c));
      const p = 6;
      return Math.pow(Math.pow(band, -p) + Math.pow(end, -p), -1 / p);
    }

    // -------------------------------------------------------------- axial profile control points
    _sidePosterior(th, Ro, zo) {
      const L = this.L, H = this.H;
      const c = Math.cos(th), s = Math.sin(th);
      const Rm = this.footprint(th);
      const wB = Math.max(0, s) ** 2, wL = Math.max(0, -s) ** 2, wM = Math.max(0, c) ** 2, wD = Math.max(0, -c) ** 2;
      let zhc = (wB * L.hoc.B + wL * L.hoc.L + wM * L.hoc.M + wD * L.hoc.D) * H;
      zhc = Math.min(zhc, zo - 0.7);
      // convex facial/lingual surface between the height of contour and the cusp ridge
      let r2 = Ro + (Rm - Ro) * 0.66;
      const z2 = zhc + (zo - zhc) * 0.55;
      // vertical developmental grooves on the axial surface fade toward the cervical third
      for (const na of this.notches) r2 -= 0.07 * (Rm - Ro) * gauss(wrap(th - na), 0.08);
      let r1 = Rm;
      if (this.tubercle) {
        const g = gauss(wrap(th - this.tubercle.ang), this.tubercle.width);
        r2 += this.tubercle.amount * g;
        r1 += this.tubercle.amount * 0.4 * g;
      }
      return [[Rm * L.shape.cerv, 0], [r1, zhc], [r2, z2], [Ro, zo]];
    }

    // anterior cross-section radius at level s (0 cervical … 1 incisal edge) along th
    _antLevel(sv, th) {
      const A = this.A, a = this.a, b = this.b;
      const c = Math.cos(th), sn = Math.sin(th);
      const eN = this.e / b;
      const ease = (x) => Math.sin((Math.PI / 2) * U.clamp(x, 0, 1));
      // mesiodistal: cervical constriction, widest at the contact areas, then the incisal angles
      const md = (cz, edge) => (sv < cz ? A.cervMD + (1 - A.cervMD) * ease(sv / cz) : 1 - (1 - edge) * Math.pow((sv - cz) / (1 - cz), 2));
      const am = md(A.cM, A.um), ad = md(A.cD, -A.ud);
      // labial: height of contour in the cervical third, convex toward the edge
      const bLab = sv < A.labZ ? 0.93 + 0.07 * ease(sv / A.labZ) : eN + (1 - eN) * Math.cos((Math.PI / 2) * Math.pow((sv - A.labZ) / (1 - A.labZ), 1.25));
      // lingual: cingulum in the cervical third, then a concave run to the edge
      const cg = A.cing;
      const bLin = sv < A.cingZ ? 0.9 * cg + 0.1 * cg * ease(sv / A.cingZ) : eN + (cg - eN) * Math.pow(1 - (sv - A.cingZ) / (1 - A.cingZ), 1.7);
      const n = 2.0 + 1.2 * U.smoothstep(0.8, 1.0, sv);
      const taper = (A.shape.taperL || 0) * (1 - U.smoothstep(0.0, 0.7, sv));
      let Ax = (c >= 0 ? am : ad) * a;
      const By = (sn >= 0 ? bLab : bLin) * b;
      if (sn < 0) Ax *= 1 - taper * Math.abs(sn);
      let r = Math.pow(Math.pow(Math.abs(c) / Ax, n) + Math.pow(Math.abs(sn) / By, n), -1 / n);
      if (sn < 0) {
        // lingual fossa framed by marginal ridges; canines: lingual ridge between two fossae
        const off = Math.abs(wrap(th + Math.PI / 2));
        const w = Math.sin(Math.PI * U.clamp((sv - 0.26) / 0.64, 0, 1));
        let g = gauss(off, 0.4) - 0.35 * gauss(off - 0.98, 0.18);
        if (A.canine) g = gauss(off - 0.45, 0.22) - A.ridgeL * gauss(off, 0.14) - 0.3 * gauss(off - 0.98, 0.18);
        r *= 1 - A.fossaD * w * g;
      } else {
        const off = wrap(th - Math.PI / 2);
        if (A.labRidge) r *= 1 + A.labRidge * gauss(off, 0.3) * U.smoothstep(0.2, 0.7, sv);
        if (A.depress) for (const d of [0.42, -0.42]) r *= 1 - A.depress * gauss(off - d, 0.13) * U.smoothstep(0.35, 0.85, sv);
      }
      return r;
    }

    // -------------------------------------------------------------- full profile (cervical → occlusal centre)
    profile(th, nv) {
      const cs = Math.cos(th), sn = Math.sin(th);
      const pts = [];
      let Ro;
      if (this.anterior) {
        Ro = this._antLevel(1, th);
        const zt = this.occlusal(Ro * cs, Ro * sn);
        const NL = 56;
        for (let i = 0; i <= NL; i++) { const lv = 1 - Math.pow(1 - i / NL, 1.35); pts.push([this._antLevel(lv, th), lv * zt]); }
      } else {
        Ro = this.outline(th);
        const zo = this.occlusal(Ro * cs, Ro * sn);
        const side = this._sidePosterior(th, Ro, zo);
        const rIn = Math.max(0, Ro - 0.45);
        const P = [[side[0][0] - 0.25, -0.8], ...side, [rIn, this.occlusal(rIn * cs, rIn * sn)]];
        this._spline(P, pts);
      }
      const nSide = pts.length;
      this._occlusalRun(Ro, cs, sn, pts, this.anterior ? 1 : 0);
      return this._resample(pts, nv, th, this.anterior ? 1.3 : 1.8, nSide);
    }

    // centripetal Catmull-Rom: no overshoot or hooks with unevenly spaced control points
    _spline(P, pts) {
      const tj = (p, q) => Math.pow(Math.hypot(q[0] - p[0], q[1] - p[1]), 0.5) || 1e-4;
      for (let sgi = 1; sgi < P.length - 2; sgi++) {
        const p0 = P[sgi - 1], p1 = P[sgi], p2 = P[sgi + 1], p3 = P[sgi + 2];
        const t0 = 0, t1 = t0 + tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3);
        const steps = 18;
        for (let i = 0; i < steps; i++) {
          const tt = t1 + ((t2 - t1) * i) / steps;
          const lp = (a, b2, ta, tb) => [((tb - tt) * a[0] + (tt - ta) * b2[0]) / (tb - ta), ((tb - tt) * a[1] + (tt - ta) * b2[1]) / (tb - ta)];
          const A1 = lp(p0, p1, t0, t1), A2 = lp(p1, p2, t1, t2), A3 = lp(p2, p3, t2, t3);
          pts.push(lp(lp(A1, A2, t0, t2), lp(A2, A3, t1, t3), t1, t2));
        }
      }
    }

    _occlusalRun(Ro, cs, sn, pts, i0) {
      const occSteps = 110;
      for (let i = i0; i <= occSteps; i++) {
        const rr = Ro * (1 - i / occSteps);
        pts.push([rr, this.occlusal(rr * cs, rr * sn)]);
      }
    }

    _resample(pts, nv, th, wOcc = 1, nSide = 0) {
      // arc-length resample, denser over the occlusal table
      const Lc = [0];
      for (let i = 1; i < pts.length; i++) Lc.push(Lc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * (i >= nSide ? wOcc : 1));
      const total = Lc[Lc.length - 1];
      const r = new Float32Array(nv), z = new Float32Array(nv), s = new Float32Array(nv);
      let j = 0;
      for (let i = 0; i < nv; i++) {
        const target = (i / (nv - 1)) * total;
        while (j < Lc.length - 2 && Lc[j + 1] < target) j++;
        const seg = Lc[j + 1] - Lc[j] || 1;
        const w = U.clamp((target - Lc[j]) / seg, 0, 1);
        r[i] = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * w;
        z[i] = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * w;
        s[i] = target;
      }
      r[nv - 1] = 0;
      z[nv - 1] = this.occlusal(0, 0);
      return { r, z, s, R: this.footprint(th), total };
    }
  }

  CIQ.Library = { info, DIMS, Template, POST, ANT };
})();
