# CrownIQ

Scan. Design. Manufacture.

CrownIQ is an Android app that designs single-unit dental crowns from intraoral scans. Import the prepared and opposing arches, trace the finish line, and get a crown fitted to the neighbours and the bite, checked for thickness and exported as a closed STL for milling or 3D printing. Everything runs on the device and works offline.

<img src="icon-512.png" width="96" alt="CrownIQ icon">

## Download

**[Download CrownIQ.apk (latest release)](../../releases/latest/download/CrownIQ.apk)**

The same file is also kept in this repository at [`apk/CrownIQ.apk`](apk/CrownIQ.apk).

Open the file on your Android phone or tablet (Android 5.0 or newer) and tap **Install**. If Android asks, allow "Install unknown apps" for your browser or file manager. Every build is signed with the same key, so new versions install over old ones and keep your cases.

## Workflow

| Step | What happens |
|---|---|
| 1. Scans | Import the preparation scan and, optionally, the opposing scan (STL, PLY or OBJ, in millimetres). Metre and micron files are converted. |
| 2. Margin | **Detect**: tap the top of the prepared tooth and CrownIQ finds the finish line on every side. **Trace**: tap points and the line snaps to the sharpest edge between them. **Adjust**: drag the line; neighbouring points follow smoothly. |
| 3. Axis | Finds the insertion direction with the least undercut and shows undercut areas in red on the die. You can also set the axis from the current view. |
| 4. Crown | A library tooth for the chosen FDI position is fitted to the margin, sized to the gap between the neighbours, set to touch the opposing teeth, and thickened wherever it is thinner than the material allows. Shape sliders and add, remove and smooth sculpting tools refine it. |
| 5. Check | Colour maps for wall thickness, bite and proximal contacts, a section view through crown and die, and a checklist: closed surface, minimum thickness, bite, contacts, margin, blockout. |
| 6. Export | Saves the crown as a closed binary STL in the scan's own coordinates, plus a design report. |

Open **the demo case** from the home screen to try every step on a lower first molar (36) prepared with a chamfer. **Run every step** does the whole design in a couple of seconds. The demo scans are also in [`samples/`](samples) as STL files for testing the import.

## Features

| Feature | Details |
|---|---|
| 3D viewer | Rotate with one finger, pinch to zoom, two fingers to pan and roll. Mouse and wheel work too. Preset views: top, buccal, lingual, mesial, distal, fit. |
| Tooth selection | FDI chart covering all 32 permanent teeth. |
| Tooth finding (beta) | Separates teeth from gingiva by surface curvature and numbers them. |
| Margin | Automatic detection, edge-following tracing, drag editing, smoothing. |
| Crown library | Parametric anatomy for incisors, canines, premolars and molars, upper and lower, with cusps, ridges and fossae. |
| Fit | Cement space, extra occlusal space and a sealed band above the margin; undercuts are blocked out along the insertion axis. |
| Contacts | Proximal contact strength and occlusal clearance targets, applied automatically. |
| Thickness | Per-material minimums for occlusal and axial walls, enforced and colour-mapped. |
| Materials | Zirconia, lithium disilicate, PMMA provisional, printed crown resin. |
| Cases | Stored on the device (IndexedDB) with scans, margin, axis, settings and sculpting. |
| Export | Watertight STL, design report (HTML). |

### Material defaults

Minimum thickness defaults follow published guidance. Change them in the Crown step to match your material's instructions for use.

| Material | Minimum occlusal / axial | Cement space |
|---|---|---|
| Zirconia, monolithic | 0.5 mm | 0.08 mm |
| Lithium disilicate | 1.0 mm | 0.08 mm |
| PMMA provisional | 1.5 mm | 0.10 mm |
| Printed crown resin | 1.0 mm | 0.10 mm |

## Tooth library

Every crown starts from an anatomical model of the chosen tooth, built from the standard descriptions of permanent tooth morphology (Wheeler's Dental Anatomy) and then fitted to the case.

| Teeth | Modelled anatomy |
|---|---|
| Mandibular first molar | Five cusps: mesiolingual highest, then distolingual, mesiobuccal, distobuccal, distal lowest. Pentagonal outline, occlusal table set lingually, zig-zag central groove, mesiobuccal, distobuccal and lingual grooves, mesial and distal marginal ridges, triangular fossae and pits. |
| Mandibular second molar | Four nearly equal cusps, rectangular outline, "+" groove pattern. |
| Maxillary first molar | Rhomboid outline with acute mesiobuccal and distolingual angles, mesiopalatal cusp largest, distopalatal smallest, oblique ridge, distolingual groove, cusp of Carabelli contour. |
| Maxillary second molar | More rhomboid, small distopalatal cusp, weaker oblique ridge. |
| Maxillary first premolar | Buccal cusp about 1 mm longer with its tip slightly distal, long central groove, mesial marginal developmental groove. |
| Maxillary second premolar | Nearly equal cusps, short central groove, supplemental grooves. |
| Mandibular first premolar | Large buccal cusp near the crown centre, small lingual cusp, transverse ridge, mesial and distal fossae, mesiolingual groove. |
| Mandibular second premolar | Three-cusp "Y" type with buccal, mesiolingual and distolingual cusps. |
| Incisors | Incisal edge with a sharp mesioincisal and rounder distoincisal angle, labial convexity with lobe depressions, cingulum, marginal ridges and lingual fossa. |
| Canines | Cusp tip with a shorter mesial cusp ridge, labial ridge, cingulum, lingual ridge between mesial and distal lingual fossae. |

Across all teeth, the facial height of contour sits in the cervical third. The lingual height of contour sits in the middle third on posteriors and on the cingulum on anteriors. Proximal contacts sit in the incisal third on anteriors and near the junction of the occlusal and middle thirds on posteriors. Developmental grooves are generated where the cusp lobes meet, so they always follow the cusps.

## How it works

CrownIQ uses geometric analysis of the scan surface rather than a trained neural network.

- **Margin detection** casts rays from inside the prepared tooth in every direction, builds a profile down each side and picks the convex corner that follows the chamfer or shoulder. Outliers are rejected around the loop, then the line is smoothed onto the surface.
- **Tracing** runs a shortest-path search over the mesh where sharp convex edges are cheap, so the line follows the finish line between taps.
- **Insertion axis** searches directions within 24° of the occlusal direction for the least undercut area on the die.
- **The fitting surface** is sampled from the die by ray casting, blocked out along the insertion axis and offset by the cement space.
- **The outer surface** comes from the parametric library tooth. It is fitted to the margin with a smooth emergence profile, then sized and shifted until both proximal contacts hit the target. Its height is set against the opposing scan, interferences are ground into contact facets, and walls thinner than the minimum are thickened.
- **The crown mesh** joins the outer and fitting surfaces at the margin, so it is always closed and manifold.

## Project layout

```
app/src/main/assets/www/   the app (HTML, CSS, JavaScript, WebGL; no libraries)
  js/core.js               vectors, matrices, quaternions, PCA, heap
  js/mesh.js               indexed mesh, welding, adjacency, curvature, watertight check
  js/io.js                 STL / PLY / OBJ readers, STL writer
  js/bvh.js                bounding volume hierarchy: ray casts and closest points
  js/render.js             WebGL renderer, trackball camera, touch controls
  js/library.js            parametric tooth library (FDI 11–48)
  js/cad.js                margin, die, axis, crown generation, analysis, segmentation
  js/app.js                screens, workflow, export
app/src/main/java/.../MainActivity.java   Android host: file picker, file saving, offline https origin
tools/make_sample.py       generates the demo scans
samples/                   demo scans as STL
```

You can also run the app in a desktop browser: serve `app/src/main/assets/www` with any static web server and open `index.html`.

## Building

Every push to `main` runs [GitHub Actions](.github/workflows/build-apk.yml). The workflow builds the APK, publishes it as a release, and commits it to `apk/CrownIQ.apk`. To build locally you need JDK 17, the Android SDK and Gradle 8.9: run `gradle assembleRelease`.

### Signing

Builds are signed with `keystore/crowniq-debug.keystore`. It is committed on purpose so every build installs over the last one. Because it is public, use your own key before distributing CrownIQ more widely or publishing it to Google Play. Add these repository secrets and the workflow will use them instead:

- `CROWNIQ_KEYSTORE_BASE64`: your keystore, base64-encoded
- `CROWNIQ_KEYSTORE_PASSWORD`
- `CROWNIQ_KEY_ALIAS`
- `CROWNIQ_KEY_PASSWORD`

## Limits

- Single-unit crowns. Bridges, inlays, onlays, veneers and implant crowns are not covered yet.
- The scans must already be in bite position, which is how intraoral scanners export them. CrownIQ does not register a separate bite scan.
- Tooth finding is a beta feature and may merge teeth that touch.

CrownIQ is a design aid, not a certified medical device. Confirm marginal fit, internal fit, contacts and occlusion on the physical restoration before seating it in a patient.

## License

The Fira Sans font is used under the SIL Open Font License (see `app/src/main/assets/www/fonts/OFL.txt`).
