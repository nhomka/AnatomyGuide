// Builds the female pelvis set: the bony pelvis and reproductive organs of the
// HuBMAP Human Reference Atlas (HRA) Visible Human Female, fitted onto the Z-Anatomy body.
//
//   npm run female        (after `npm run assets`, whose Z-Anatomy download it reuses)
//
// 1. Downloads the HRA GLBs (pinned commit, cached in .cache/hra-src). CC BY 4.0.
// 2. Fits the HRA pelvis onto the Z-Anatomy one with one similarity transform (rotation,
//    translation, uniform scale: no warping). ICP on the bone surfaces near the hip joints and
//    the lumbosacral joint, so the female pelvis sits on the male femurs and spine. The same
//    transform moves every organ, so their places relative to the female bones are the HRA's own.
// 3. Writes one GLB per layer to public/models/female/, its meshes.json, and
//    public/data/female-mesh-map.json (mesh -> dataset node, plus the Z-Anatomy meshes that are
//    male only and hide when the female pelvis is shown).
// Mapping is by the HRA's own anatomical name, through the table below. Nothing is matched by
// guesswork, and every link is "candidate" until it is checked on the model.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds, prune, dedup, meshopt, weld, normals } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '..');
const HRA_REPO = 'hubmapconsortium/ccf-3d-reference-object-library';
const HRA_COMMIT = 'f1a3a63f110e27ff0736047d52d04dba5d3087f9';
const HRA_DIR = 'VH_Female/v1.2';
const ZA_REPO = 'nqwrc/3d-anatomy';
const ZA_COMMIT = '8ca3b7421bcfbe88b85859eb1983d5cf79f21749';
const hraCache = path.join(web, '.cache', 'hra-src', HRA_COMMIT.slice(0, 7));
const zaCache = path.join(web, '.cache', 'za-src', ZA_COMMIT.slice(0, 7));
const outModels = path.join(web, 'public', 'models', 'female');
const outData = path.join(web, 'public', 'data');

// HRA node -> our mesh id, dataset node (null = shown and clickable, but no dataset node yet),
// and layer. Mesh ids that clash with a Z-Anatomy name get "(female)".
// Side: the HRA's "_L" objects sit at +X, which is the body's left in both models. The HRA's
// round ligaments are the exception: "right_round_ligament" lies at +X. Sides here go by position.
const TABLE = [
  // Bony pelvis (compact bone surfaces; the spongy bone inside is left out)
  ['VH_F_ilium_compact_bone_L', 'Ilium (female).l', 'ag:ilium', 'bones'],
  ['VH_F_ilium_compact_bone_R', 'Ilium (female).r', 'ag:ilium', 'bones'],
  ['VH_F_ischium_compact_bone_L', 'Ischium (female).l', 'ag:ischium', 'bones'],
  ['VH_F_ischium_compact_bone_R', 'Ischium (female).r', 'ag:ischium', 'bones'],
  ['VH_F_pubis_compact_bone_L', 'Pubis (female).l', 'ag:pubis', 'bones'],
  ['VH_F_pubis_compact_bone_R', 'Pubis (female).r', 'ag:pubis', 'bones'],
  ['VH_F_sacrum', 'Sacrum (female)', 'ag:sacrum', 'bones'],
  ['VH_F_coccyx', 'Coccyx (female)', 'ag:coccyx', 'bones'],
  // Uterus (outer surfaces; the HRA's anterior and posterior wall shells repeat the body and are left out)
  ['VH_F_fundus_of_uterus', 'Fundus of uterus', 'ag:fundus_of_uterus', 'organs'],
  ['VH_F_body_of_uterus', 'Body of uterus', 'ag:body_of_uterus', 'organs'],
  ['VH_F_cornua', 'Uterine horns (cornua)', null, 'organs'],
  ['VH_F_lower_uterine_segment', 'Lower uterine segment', null, 'organs'],
  ['VH_F_cervix', 'Cervix of uterus', 'ag:cervix', 'organs'],
  ['VH_F_internal_cervical_os', 'Internal os of cervix', null, 'organs'],
  ['VH_F_external_cervical_os', 'External os of cervix', null, 'organs'],
  // Uterine tubes
  ['VH_F_isthmus_of_fallopian_tube_L', 'Isthmus of uterine tube.l', 'ag:isthmus_of_uterine_tube', 'organs'],
  ['VH_F_isthmus_of_fallopian_tube_R', 'Isthmus of uterine tube.r', 'ag:isthmus_of_uterine_tube', 'organs'],
  ['VH_F_ampulla_of_uterine_tube_L', 'Ampulla of uterine tube.l', 'ag:ampulla_of_uterine_tube', 'organs'],
  ['VH_F_ampulla_of_uterine_tube_R', 'Ampulla of uterine tube.r', 'ag:ampulla_of_uterine_tube', 'organs'],
  ['VH_F_uterine_tube_infundibulum_L', 'Infundibulum of uterine tube.l', 'ag:infundibulum_of_uterine_tube', 'organs'],
  ['VH_F_uterine_tube_infundibulum_R', 'Infundibulum of uterine tube.r', 'ag:infundibulum_of_uterine_tube', 'organs'],
  ['VH_F_fibria_of_uterine_tube_L', 'Fimbriae of uterine tube.l', 'ag:fimbriae_of_uterine_tube', 'organs'],
  ['VH_F_fibria_of_uterine_tube_R', 'Fimbriae of uterine tube.r', 'ag:fimbriae_of_uterine_tube', 'organs'],
  // Ovaries and vagina
  ['VH_F_left_ovary', 'Ovary.l', 'ag:ovary', 'organs'],
  ['VH_F_right_ovary', 'Ovary.r', 'ag:ovary', 'organs'],
  ['VH_F_vagina', 'Vagina', 'ag:vagina', 'organs'],
  ['VH_F_cervicovaginal_junction', 'Cervicovaginal junction', null, 'organs'],
  // Ligaments and peritoneal folds
  ['VH_F_broad_ligament', 'Broad ligament of uterus', 'ag:broad_ligament', 'ligaments'],
  ['VH_F_mesosalpinx_L', 'Mesosalpinx.l', null, 'ligaments'],
  ['VH_F_mesosalpinx_R', 'Mesosalpinx.r', null, 'ligaments'],
  ['VH_F_mesovarium_L', 'Mesovarium.l', null, 'ligaments'],
  ['VH_F_mesovarium_R', 'Mesovarium.r', null, 'ligaments'],
  ['VH_F_right_round_ligament_of_uterus', 'Round ligament of uterus.l', 'ag:round_ligament_of_uterus', 'ligaments'],
  ['VH_F_left_round_ligament_of_uterus', 'Round ligament of uterus.r', 'ag:round_ligament_of_uterus', 'ligaments'],
  ['VH_F_ovarian_ligament_L', 'Ovarian ligament.l', 'ag:ovarian_ligament', 'ligaments'],
  ['VH_F_ovarian_ligament_R', 'Ovarian ligament.r', 'ag:ovarian_ligament', 'ligaments'],
  ['VH_F_suspensory_ligament_of_ovary_L', 'Suspensory ligament of ovary.l', 'ag:suspensory_ligament_of_ovary', 'ligaments'],
  ['VH_F_suspensory_ligament_of_ovary_R', 'Suspensory ligament of ovary.r', 'ag:suspensory_ligament_of_ovary', 'ligaments'],
  ['VH_F_left_cardinal_ligament_of_uterus', 'Cardinal ligament.l', null, 'ligaments'],
  ['VH_F_right_cardinal_ligament_of_uterus', 'Cardinal ligament.r', null, 'ligaments'],
  ['VH_F_left_uterosacral_ligament', 'Uterosacral ligament.l', null, 'ligaments'],
  ['VH_F_right_uterosacral_ligament', 'Uterosacral ligament.r', null, 'ligaments'],
  // Vessels
  ['VH_F_left_uterine_artery', 'Uterine artery.l', 'ag:uterine_artery', 'vessels'],
  ['VH_F_right_uterine_artery', 'Uterine artery.r', 'ag:uterine_artery', 'vessels'],
  ['VH_F_left_uterine_vein', 'Uterine vein.l', null, 'vessels'],
  ['VH_F_right_uterine_vein', 'Uterine vein.r', null, 'vessels'],
];
const SOURCES = ['Pelvis', 'Uterus', 'Fallopian_Tube_L', 'Fallopian_Tube_R', 'Ovary_L', 'Ovary_R', 'Vagina',
  'Ligaments_Uterus_Ovaries', 'Blood_Vasculature_Uterus'];
const COLOR = { bones: '#e9e1cf', organs: '#d98c8c', ligaments: '#c9b6d9', vessels: '#c0392b' };
const COLOR_BY_ID = [[/^Ovary/, '#e8c3a8'], [/^Vagina|Cervicovaginal/, '#c9737a'], [/vein/, '#3b5ba5'], [/^Broad/, '#d8c9e6']];

// Z-Anatomy meshes hidden while the female pelvis is shown: the male organs, and the male
// pelvic bones the female ones replace. The male bladder, rectum, pelvic floor and perineal
// muscles stay: the HRA has no female perineum or pelvic floor (see LICENSE-ASSETS.md).
const MALE_ONLY = /penis|^Glans|corpus (cavernosum|spongiosum)|\btestis\b|testicular|epididymis|ductus deferens|ejaculatory|prostat|seminal gland|bulbo-?urethral|scrot|spermatic|cremaster|^Urethra$|^(Hip bone\.[lr]|Sacrum|Coccyx)$/i;

async function download(url, dest) {
  if (fs.existsSync(dest)) return;
  console.log('download', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

// --- small linear algebra for the fit ---
const mean = (P) => { const s = [0, 0, 0]; for (const p of P) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return s.map((x) => x / P.length); };
const apply = (T, p) => [0, 1, 2].map((r) => T.s * (T.R[r][0] * p[0] + T.R[r][1] * p[1] + T.R[r][2] * p[2]) + T.t[r]);
const compose = (A, B) => ({ R: [0, 1, 2].map((r) => [0, 1, 2].map((c) => A.R[r][0] * B.R[0][c] + A.R[r][1] * B.R[1][c] + A.R[r][2] * B.R[2][c])), s: A.s * B.s, t: apply(A, B.t) });
function topEigenvector(A) { // Jacobi, symmetric 4x4
  const a = A.map((r) => r.slice()); const V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) off += a[i][j] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 4; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < 4; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < 4; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
  }
  let bi = 0; for (let i = 1; i < 4; i++) if (a[i][i] > a[bi][bi]) bi = i;
  return V.map((r) => r[bi]);
}
/** Horn's closed-form similarity transform taking points P onto Q. */
function horn(P, Q) {
  const mp = mean(P), mq = mean(Q); const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let pp = 0;
  for (let i = 0; i < P.length; i++) {
    const p = [0, 1, 2].map((k) => P[i][k] - mp[k]), q = [0, 1, 2].map((k) => Q[i][k] - mq[k]);
    pp += p[0] ** 2 + p[1] ** 2 + p[2] ** 2;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += p[r] * q[c];
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const [w, x, y, z] = topEigenvector([[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]]);
  const R = [[w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z]];
  let num = 0;
  for (let i = 0; i < P.length; i++) {
    const p = [0, 1, 2].map((k) => P[i][k] - mp[k]), q = [0, 1, 2].map((k) => Q[i][k] - mq[k]);
    for (let r = 0; r < 3; r++) num += (R[r][0] * p[0] + R[r][1] * p[1] + R[r][2] * p[2]) * q[r];
  }
  const s = num / pp;
  return { R, s, t: [0, 1, 2].map((r) => mq[r] - s * (R[r][0] * mp[0] + R[r][1] * mp[1] + R[r][2] * mp[2])) };
}
function sphereFit(P) { // least squares: |p|^2 = 2c.p + d
  const M = Array.from({ length: 4 }, () => Array(5).fill(0));
  for (const p of P) { const a = [2 * p[0], 2 * p[1], 2 * p[2], 1], b = p[0] ** 2 + p[1] ** 2 + p[2] ** 2; for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) M[r][c] += a[r] * a[c]; M[r][4] += a[r] * b; } }
  for (let i = 0; i < 4; i++) { let m = i; for (let r = i + 1; r < 4; r++) if (Math.abs(M[r][i]) > Math.abs(M[m][i])) m = r; [M[i], M[m]] = [M[m], M[i]]; for (let r = 0; r < 4; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 5; c++) M[r][c] -= f * M[i][c]; } }
  const x = M.map((r, i) => r[4] / r[i]);
  return { c: x.slice(0, 3), r: Math.sqrt(x[3] + x[0] ** 2 + x[1] ** 2 + x[2] ** 2) };
}
function worldVerts(doc, pick) {
  const out = [];
  for (const n of doc.getRoot().listNodes()) {
    const nm = n.getExtras()?.za_name ?? n.getName();
    if (!n.getMesh() || !pick(nm)) continue;
    const M = n.getWorldMatrix(); const v = [0, 0, 0];
    for (const p of n.getMesh().listPrimitives()) {
      const a = p.getAttribute('POSITION');
      for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); out.push([M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]]); }
    }
  }
  return out;
}
function nearestIndex(points, cell = 0.01) {
  const grid = new Map(); const key = (x, y, z) => `${x},${y},${z}`;
  for (const q of points) { const k = key(...q.map((v) => Math.floor(v / cell))); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(q); }
  return (p) => {
    const c = p.map((v) => Math.floor(v / cell)); let best = null, bd = Infinity;
    for (let r = 0; r < 8; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        for (const q of grid.get(key(c[0] + dx, c[1] + dy, c[2] + dz)) ?? []) { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (d < bd) { bd = d; best = q; } }
      }
      if (best && Math.sqrt(bd) < r * cell) break;
    }
    return [best, Math.sqrt(bd)];
  };
}
const r4 = (v) => +v.toFixed(4);
const mm = (v) => +(v * 1000).toFixed(1);

/** Fits the HRA pelvis onto Z-Anatomy's. Returns the transform and a report of how well it sits. */
function fitPelvis(za, hra) {
  const zaV = worldVerts(za, (n) => /^(Hip bone\.[lr]|Sacrum|Coccyx)$/.test(n));
  const hV = worldVerts(hra, (n) => /compact_bone_[LR]$|^VH_F_(sacrum|coccyx)$/.test(n));
  const nn = nearestIndex(zaV);
  // Joint centres in Z-Anatomy: the femoral heads (sphere fit to the top of each femur) and the
  // bottom of L5.
  const heads = ['l', 'r'].map((side) => {
    const fem = worldVerts(za, (n) => n === `Femur.${side}`); const ymax = Math.max(...fem.map((p) => p[1]));
    const top = fem.filter((p) => p[1] > ymax - 0.045); const mx = top.reduce((s, p) => s + Math.abs(p[0]), 0) / top.length;
    return sphereFit(top.filter((p) => Math.abs(p[0]) < mx));
  });
  const l5 = worldVerts(za, (n) => n === 'Vertebra L5'); const l5min = Math.min(...l5.map((p) => p[1]));
  const l5c = mean(l5.filter((p) => p[1] < l5min + 0.006));
  // Start: centroids and overall size matched.
  const mh = mean(hV), mz = mean(zaV);
  const spread = (P, m) => Math.sqrt(P.reduce((s, p) => s + (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 + (p[2] - m[2]) ** 2, 0) / P.length);
  const s0 = spread(zaV, mz) / spread(hV, mh);
  let T = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], s: s0, t: [0, 1, 2].map((i) => mz[i] - s0 * mh[i]) };
  const step = (pick, pts) => {
    const pairs = pts.map((p) => { const tp = apply(T, p); if (pick && !pick(tp)) return null; const [q, d] = nn(tp); return { tp, q, d }; })
      .filter(Boolean).sort((a, b) => a.d - b.d);
    const keep = pairs.slice(0, Math.floor(pairs.length * 0.8)); // trimmed: the two pelves differ in shape
    T = compose(horn(keep.map((k) => k.tp), keep.map((k) => k.q)), T);
  };
  const sub = hV.filter((_, i) => i % 4 === 0), half = hV.filter((_, i) => i % 2 === 0);
  for (let i = 0; i < 40; i++) step(null, sub); // whole pelvis first
  const centres = [heads[0].c, heads[1].c, l5c];
  const nearJoint = (q) => centres.some((c) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < 0.05);
  for (let i = 0; i < 40; i++) step(nearJoint, half); // then the joint surfaces
  // Report.
  const d = sub.map((p) => nn(apply(T, p))[1]).sort((a, b) => a - b);
  const hip = (side, i) => {
    const pts = hV.filter((p) => (side === 'l' ? p[0] > mh[0] : p[0] < mh[0])).map((p) => apply(T, p));
    let bd = Infinity; for (const q of pts) bd = Math.min(bd, Math.hypot(q[0] - heads[i].c[0], q[1] - heads[i].c[1], q[2] - heads[i].c[2]));
    return mm(bd - heads[i].r);
  };
  const sac = worldVerts(hra, (n) => n === 'VH_F_sacrum').map((p) => apply(T, p));
  const s1top = Math.max(...sac.filter((p) => Math.hypot(p[0] - l5c[0], p[2] - l5c[2]) < 0.02).map((p) => p[1]));
  const angle = Math.acos(Math.min(1, (T.R[0][0] + T.R[1][1] + T.R[2][2] - 1) / 2)) * 180 / Math.PI;
  return {
    T,
    report: {
      method: 'Similarity transform (rotation, translation, uniform scale). Trimmed ICP of the HRA hip bones, sacrum and coccyx onto Z-Anatomy\'s, first over the whole pelvis, then over the bone within 5 cm of the hip and lumbosacral joints.',
      scale: +T.s.toFixed(4), rotation_deg: +angle.toFixed(2),
      surface_distance_mm: { median: mm(d[d.length >> 1]), p90: mm(d[Math.floor(d.length * 0.9)]) },
      hip_seat_mm: { left: hip('l', 0), right: hip('r', 1), note: 'Nearest female bone to the Z-Anatomy femoral head centre, minus the head radius. 0 = seated; negative = the acetabulum overlaps the head.' },
      lumbosacral_gap_mm: { value: mm(l5min - s1top), note: 'Bottom of Z-Anatomy L5 to the top of the female sacrum, in the midline.' },
    },
  };
}

// --- main ---
for (const f of SOURCES) await download(`https://raw.githubusercontent.com/${HRA_REPO}/${HRA_COMMIT}/${HRA_DIR}/VH_F_${f}.glb`, path.join(hraCache, `VH_F_${f}.glb`));
await download(`https://raw.githubusercontent.com/${HRA_REPO}/${HRA_COMMIT}/LICENSE`, path.join(hraCache, 'LICENSE'));
await download(`https://raw.githubusercontent.com/${ZA_REPO}/${ZA_COMMIT}/public/models/skeletal.glb`, path.join(zaCache, 'skeletal.glb'));
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const za = await io.read(path.join(zaCache, 'skeletal.glb'));
const pelvis = await io.read(path.join(hraCache, 'VH_F_Pelvis.glb'));
const { T, report } = fitPelvis(za, pelvis);
console.log('fit', JSON.stringify(report));
// Column-major 4x4 for glTF.
const TM = [T.s * T.R[0][0], T.s * T.R[1][0], T.s * T.R[2][0], 0, T.s * T.R[0][1], T.s * T.R[1][1], T.s * T.R[2][1], 0, T.s * T.R[0][2], T.s * T.R[1][2], T.s * T.R[2][2], 0, T.t[0], T.t[1], T.t[2], 1];
const mul = (A, B) => { const C = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; };

// Collect the table's source nodes with their world matrices.
const byHra = new Map(TABLE.map((row) => [row[0], row]));
const found = new Map();
for (const f of SOURCES) {
  const doc = f === 'Pelvis' ? pelvis : await io.read(path.join(hraCache, `VH_F_${f}.glb`));
  for (const n of doc.getRoot().listNodes()) if (byHra.has(n.getName()) && n.getMesh()) found.set(n.getName(), { n, file: f });
}
const missing = TABLE.filter((r) => !found.has(r[0]));
if (missing.length) throw new Error(`HRA nodes not found: ${missing.map((r) => r[0]).join(', ')}`);

const graph = JSON.parse(fs.readFileSync(path.join(outData, 'graph.json'), 'utf8'));
const nodeIds = new Map(graph.nodes.map((n) => [n.id, n]));
fs.mkdirSync(outModels, { recursive: true });
const meshes = [], links = {};
const layers = [...new Set(TABLE.map((r) => r[3]))];
for (const layer of layers) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('female');
  for (const [hraName, id, node, l] of TABLE.filter((r) => r[3] === layer)) {
    const { n } = found.get(hraName);
    const M = mul(TM, n.getWorldMatrix());
    const prims = n.getMesh().listPrimitives();
    const mesh = doc.createMesh(id);
    const color = COLOR_BY_ID.find(([re]) => re.test(id))?.[1] ?? COLOR[l];
    const hex = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
    const mat = doc.createMaterial(id).setBaseColorFactor([...hex, 1]).setRoughnessFactor(0.65).setMetallicFactor(0);
    for (const p of prims) {
      // Bake the world transform and the fit into the vertices.
      const pos = p.getAttribute('POSITION'); const v = [0, 0, 0]; const out = new Float32Array(pos.getCount() * 3);
      for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); for (let r = 0; r < 3; r++) out[i * 3 + r] = M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]; }
      const idx = p.getIndices();
      const p2 = doc.createPrimitive().setMaterial(mat)
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(out).setBuffer(buffer));
      if (idx) p2.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx.getArray())).setBuffer(buffer));
      mesh.addPrimitive(p2);
    }
    const node2 = doc.createNode(id).setMesh(mesh).setExtras({ za_name: id, source: `HRA ${hraName}` });
    scene.addChild(node2);
    const b = getBounds(node2);
    meshes.push({ id, file: `female-${layer}`, layer, group: 'Female pelvis', sex: 'female', min: b.min.map(r4), max: b.max.map(r4) });
    if (node) {
      if (!nodeIds.has(node)) throw new Error(`${id}: unknown dataset node ${node}`);
      const side = /\.l$/.test(id) ? 'left' : /\.r$/.test(id) ? 'right' : 'midline';
      links[id] = { node, fma: nodeIds.get(node).xrefs?.fma ?? null, side, file: `female-${layer}`, mapping_method: 'source-name', mapping_status: 'candidate', note: `HRA object ${hraName}` };
    }
  }
  await doc.transform(weld(), normals({ overwrite: true }), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(path.join(outModels, `${layer}.glb`), doc);
  console.log(`female/${layer}.glb`, (fs.statSync(path.join(outModels, `${layer}.glb`)).size / 1e6).toFixed(2), 'MB');
}
fs.copyFileSync(path.join(hraCache, 'LICENSE'), path.join(outModels, 'UPSTREAM-LICENSE.txt'));
fs.writeFileSync(path.join(outModels, 'meshes.json'), JSON.stringify(meshes));

const zaMeshes = JSON.parse(fs.readFileSync(path.join(web, 'public', 'models', 'head-neck', 'meshes.json'), 'utf8'));
const maleOnly = [...new Set(zaMeshes.map((m) => m.parent ?? m.id).filter((id) => MALE_ONLY.test(id)))].sort();
fs.writeFileSync(path.join(outData, 'female-mesh-map.json'), JSON.stringify({
  _about: 'Female pelvis set: mesh id -> dataset node, generated by scripts/build-female.mjs from the HuBMAP HRA Visible Human Female (CC BY 4.0). mapping_status is "candidate" until reviewed. male_only lists the Z-Anatomy meshes hidden while the female pelvis is shown.',
  source: { repo: HRA_REPO, commit: HRA_COMMIT, dir: HRA_DIR },
  fit: report,
  male_only: maleOnly,
  meshes: links,
}, null, 1));
console.log('female meshes', meshes.length, '| mapped', Object.keys(links).length, '| male-only Z-Anatomy meshes', maleOnly.length);
