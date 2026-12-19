// Builds the head and neck 3D assets and the mesh map for the prototype.
//
//   npm run assets
//
// 1. Downloads the Z-Anatomy GLB exports (pinned commit, cached in .cache/za-src).
// 2. Matches mesh names to dataset nodes (public/data/graph.json) by name only:
//    exact name or synonym, the same name + " muscle", or a hand-listed parts table
//    (scripts/mesh-parts.json). Nothing is matched by guesswork. Every match is
//    written with mapping_status "candidate" until it is reviewed on the model.
// 3. Keeps meshes in the head and neck box (plus any matched mesh that reaches the
//    neck), drops the licence-excluded meshes, and writes one meshopt-compressed GLB
//    per layer to public/models/head-neck/.
// 4. Writes public/data/mesh-map.json and public/data/mesh-gaps.json.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds, clearNodeParent, prune, dedup, meshopt } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupMeshes, ruleFor } from './group-meshes.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '..');
const SRC_REPO = 'nqwrc/3d-anatomy';
const SRC_COMMIT = '8ca3b7421bcfbe88b85859eb1983d5cf79f21749';
const LAYERS = { skeletal: 'bones', muscular: 'muscles', nervous: 'nerves', cardiovascular: 'vessels',
  visceral: 'organs', joints: 'ligaments', lymphatic: 'lymphatics' };
const cache = path.join(web, '.cache', 'za-src', SRC_COMMIT.slice(0, 7));
const outModels = path.join(web, 'public', 'models', 'head-neck');
const outBody = path.join(web, 'public', 'models', 'body'); // everything outside the head and neck, loaded on demand
const outData = path.join(web, 'public', 'data');

// Head and neck box (metres, Y up, model faces +Z, its left is +X).
const MIN_Y = 1.40, MAX_ABS_X = 0.11;
// A mapped mesh that reaches into the box is kept even if centred a little wider (the scapula, for omohyoid).
const MAPPED_MAX_ABS_X = 0.13;
// Structures from the whole-body batches never stretch the head and neck set: they live in the body files.
const BODY_BATCHES = ['thorax', 'abdomen', 'kidney-pelvis', 'upper-limb', 'lower-limb', 'back-trunk'];
const bodyNodeIds = new Set(BODY_BATCHES.flatMap((b) => {
  const f = path.join(web, '..', 'data', 'body', `${b}.yaml`);
  return fs.existsSync(f) ? [...fs.readFileSync(f, 'utf8').matchAll(/^- id: (ag:\S+)/gm)].map((m) => m[1]) : [];
}));
// Excluded on licence grounds (see public/models/head-neck/LICENSE-ASSETS.md).
const EXCLUDE = [
  /^Cochlea(\.[lr])?$/, /^Vestibule(\.[lr])?$/,                // inner ear, Univ. of Dundee, CC BY-NC-SA 4.0
  /gyr(us|i)\b/i, /sulc(us|i)\b/i, /^Lat_Fis/, /pole\.[lr]$/i,  // cerebral cortex parcellation ("Brainder", UW, no stated licence)
  /^(Cuneus|Precuneus|Insula|Temporal plane|Superior parietal lobule)/,
  /^White matter of telencephalon/,                              // "White matter", UW, no stated licence
];

async function fetchSources() {
  fs.mkdirSync(cache, { recursive: true });
  for (const f of [...Object.keys(LAYERS).map((s) => `${s}.glb`), 'License.txt']) {
    const dest = path.join(cache, f);
    if (fs.existsSync(dest)) continue;
    const url = `https://raw.githubusercontent.com/${SRC_REPO}/${SRC_COMMIT}/public/models/${f}`;
    console.log('download', url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  }
}

// Navigation group for a whole-body mesh, from where it sits (metres, Y up). Approximate: for finding things only.
function regionOf(b) {
  const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
  if (Math.abs(cx) > 0.17 && cy > 0.75) return 'Upper limb';
  if (cy < 0.82) return 'Lower limb';
  if (cy >= 1.08) return 'Thorax and upper back';
  if (cy >= 0.93) return 'Abdomen and lower back';
  return 'Pelvis';
}

const base = (n) => n.replace(/\.(l|r)$/, '').replace(/\s*\([IVX]+\)\s*$/, '').replace(/\s+/g, ' ').trim();
const sideOf = (n) => (/\.l$/.test(n) ? 'left' : /\.r$/.test(n) ? 'right' : 'midline');

function matchNodes(graph, parts, meshNames) {
  const byBase = new Map();
  for (const m of meshNames) {
    const k = base(m).toLowerCase();
    if (!byBase.has(k)) byBase.set(k, []);
    byBase.get(k).push(m);
  }
  const map = {};
  const add = (mesh, node, method, note) => {
    if (map[mesh]) throw new Error(`mesh ${mesh} matched twice: ${map[mesh].node} and ${node.id}`);
    map[mesh] = { node: node.id, fma: node.xrefs?.fma ?? null, side: sideOf(mesh), mapping_method: method,
      mapping_status: 'candidate', ...(note ? { note } : {}) };
  };
  for (const node of graph.nodes) {
    if (node.kind !== 'structure') continue;
    const p = parts[node.id];
    if (p) {
      for (const part of p.parts) for (const m of byBase.get(part.toLowerCase()) ?? []) add(m, node, 'name-parts', p.note);
      continue;
    }
    const names = [node.name, ...(node.synonyms ?? [])];
    let hits = [];
    for (const nm of names) hits.push(...(byBase.get(nm.toLowerCase()) ?? []));
    let method = 'name-exact';
    if (!hits.length) { for (const nm of names) hits.push(...(byBase.get(`${nm} muscle`.toLowerCase()) ?? [])); method = 'name-plus-muscle'; }
    for (const m of new Set(hits)) add(m, node, method);
  }
  return map;
}


// Nerve meshes in the source fuse several separately modelled tubes (trunk, branches,
// rootlets) into one object. Split them into their connected pieces so each piece can be
// clicked and labelled. Pieces are numbered by size (#1 largest). Labels live in
// scripts/part-labels.json; nothing here names a piece.
const SPLIT_GROUPS = ['Cranial nerves', 'Trigeminal divisions and branches'];
function splitIntoPieces(doc, node, name) {
  const mesh = node.getMesh();
  const prims = mesh.listPrimitives();
  if (prims.length !== 1) return null;
  const prim = prims[0];
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
  if (!idx) return null;
  const N = pos.getCount(); const v = [0, 0, 0];
  const key = new Map(); const rep = new Int32Array(N);
  for (let i = 0; i < N; i++) { pos.getElement(i, v); const k = v.map((x) => Math.round(x * 1e5)).join(','); if (!key.has(k)) key.set(k, i); rep[i] = key.get(k); }
  const par = new Int32Array(N).map((_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const tri = idx.getCount();
  for (let t = 0; t < tri; t += 3) {
    const a = find(rep[idx.getScalar(t)]), b = find(rep[idx.getScalar(t + 1)]);
    par[a] = b; const c = find(rep[idx.getScalar(t + 2)]); par[find(b)] = c;
  }
  const comps = new Map();
  for (let t = 0; t < tri; t += 3) { const r = find(rep[idx.getScalar(t)]); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(t); }
  if (comps.size < 2) return null;
  // Largest first; equal sizes ordered by height (centroid y, highest first) so both sides number alike.
  const cy = (tris) => { let s = 0, n = 0; for (const t of tris) for (let j = 0; j < 3; j++) { pos.getElement(idx.getScalar(t + j), v); s += v[1]; n++; } return s / n; };
  const ordered = [...comps.values()].map((t) => ({ t, y: cy(t) })).sort((a, b) => b.t.length - a.t.length || b.y - a.y).map((o) => o.t);
  const attrs = prim.listSemantics().map((sem) => [sem, prim.getAttribute(sem)]);
  const buffer = doc.getRoot().listBuffers()[0];
  const out = [];
  ordered.forEach((tris, i) => {
    const remap = new Map(); const order = [];
    const newIdx = new Uint32Array(tris.length * 3);
    let w = 0;
    for (const t of tris) for (let j = 0; j < 3; j++) {
      const old = idx.getScalar(t + j);
      if (!remap.has(old)) { remap.set(old, order.length); order.push(old); }
      newIdx[w++] = remap.get(old);
    }
    const p2 = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode())
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(newIdx).setBuffer(buffer));
    for (const [sem, acc] of attrs) {
      const size = acc.getElementSize(); const src = acc.getArray();
      const arr = new src.constructor(order.length * size);
      order.forEach((o, k) => { for (let c = 0; c < size; c++) arr[k * size + c] = src[o * size + c]; });
      p2.setAttribute(sem, doc.createAccessor().setType(acc.getType()).setArray(arr).setNormalized(acc.getNormalized()).setBuffer(buffer));
    }
    const id = `${name}#${i + 1}`;
    const n2 = doc.createNode(id).setMatrix(node.getMatrix()).setMesh(doc.createMesh(id).addPrimitive(p2))
      .setExtras({ za_name: id, part_of: name });
    out.push(n2);
  });
  return out;
}

await fetchSources();
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const graph = JSON.parse(fs.readFileSync(path.join(outData, 'graph.json'), 'utf8'));
const parts = JSON.parse(fs.readFileSync(path.join(here, 'mesh-parts.json'), 'utf8'));
delete parts._about;

// The inner ear (bony labyrinth) from an openly licensed micro-CT dataset, placed in the
// model by scripts/inner-ear.py (CC BY 4.0; see LICENSE-ASSETS.md). It replaces the excluded
// Dundee inner ear and goes into the nerves file next to the other ear meshes.
function addInnerEar(doc, src) {
  const buffer = doc.getRoot().listBuffers()[0];
  const scene = doc.getRoot().listScenes()[0];
  const copy = (acc) => doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setBuffer(buffer);
  for (const n of src.getRoot().listNodes()) {
    const m = n.getMesh(); if (!m) continue;
    const name = n.getName();
    const mesh = doc.createMesh(name);
    for (const p of m.listPrimitives()) {
      const sm = p.getMaterial();
      const mat = doc.createMaterial(name).setBaseColorFactor(sm?.getBaseColorFactor() ?? [0.86, 0.75, 0.66, 1])
        .setRoughnessFactor(0.65).setMetallicFactor(0);
      const p2 = doc.createPrimitive().setMaterial(mat).setIndices(copy(p.getIndices()));
      for (const sem of ['POSITION', 'NORMAL']) if (p.getAttribute(sem)) p2.setAttribute(sem, copy(p.getAttribute(sem)));
      mesh.addPrimitive(p2);
    }
    scene.addChild(doc.createNode(name).setMesh(mesh).setMatrix(n.getWorldMatrix()).setExtras({ za_name: name }));
  }
}

const docs = {};
const allNames = [];
for (const sys of Object.keys(LAYERS)) {
  docs[sys] = await io.read(path.join(cache, `${sys}.glb`));
  if (sys === 'nervous') addInnerEar(docs[sys], await io.read(path.join(here, 'sources', 'inner-ear.glb')));
  for (const n of docs[sys].getRoot().listNodes()) if (n.getMesh()) allNames.push(n.getExtras()?.za_name ?? n.getName());
}
const fullMap = matchNodes(graph, parts, allNames);

const meshes = [];
const bodyMeshes = [];
fs.mkdirSync(outModels, { recursive: true });
for (const [sys, layer] of Object.entries(LAYERS)) {
  const doc = docs[sys];
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  const nodes = root.listNodes();
  for (const n of nodes) if (n.getParentNode()) clearNodeParent(n); // flatten, keeping world transforms
  for (const n of nodes) {
    const name = n.getExtras()?.za_name ?? n.getName();
    let keep = !!n.getMesh() && !EXCLUDE.some((re) => re.test(name));
    let b;
    if (keep) {
      b = getBounds(n);
      const cy = (b.min[1] + b.max[1]) / 2, cx = (b.min[0] + b.max[0]) / 2;
      keep = (Math.abs(cx) < MAX_ABS_X && cy >= MIN_Y) || (!!fullMap[name] && !bodyNodeIds.has(fullMap[name].node) && Math.abs(cx) < MAPPED_MAX_ABS_X && b.max[1] >= MIN_Y);
    }
    if (!keep) { n.dispose(); continue; }
    n.setName(name); // the exact Z-Anatomy object name is the mesh id
    const rule = ruleFor(layer, name);
    const pieces = SPLIT_GROUPS.includes(rule?.group) ? splitIntoPieces(doc, n, name) : null;
    if (pieces) {
      for (const p of pieces) {
        scene.addChild(p);
        const pb = getBounds(p);
        meshes.push({ id: p.getName(), parent: name, layer, min: pb.min.map((v) => +v.toFixed(4)), max: pb.max.map((v) => +v.toFixed(4)) });
      }
      n.dispose();
      continue;
    }
    if (!scene.listChildren().includes(n)) scene.addChild(n);
    meshes.push({ id: name, layer, min: b.min.map((v) => +v.toFixed(4)), max: b.max.map((v) => +v.toFixed(4)) });
  }
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'KHR_draco_mesh_compression') e.dispose();
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(path.join(outModels, `${layer}.glb`), doc);
  console.log(`${layer}.glb`, (fs.statSync(path.join(outModels, `${layer}.glb`)).size / 1e6).toFixed(1), 'MB');

  // The rest of the body: every other mesh of this source, in its own file.
  const kept = new Set(meshes.filter((m) => m.layer === layer).map((m) => m.parent ?? m.id));
  const body = await io.read(path.join(cache, `${sys}.glb`));
  const bRoot = body.getRoot(), bScene = bRoot.listScenes()[0], bNodes = bRoot.listNodes();
  for (const n of bNodes) if (n.getParentNode()) clearNodeParent(n);
  for (const n of bNodes) {
    const name = n.getExtras()?.za_name ?? n.getName();
    if (!n.getMesh() || EXCLUDE.some((re) => re.test(name)) || kept.has(name)) { n.dispose(); continue; }
    const bb = getBounds(n);
    n.setName(name);
    if (!bScene.listChildren().includes(n)) bScene.addChild(n);
    // Body fasciae and sheaths wrap the muscles like a skin: file them with the ligaments (hidden by default).
    const sheet = layer === 'muscles' && /fascia|aponeuros|sheath|retinacul|septum|tract/i.test(name);
    bodyMeshes.push({ id: name, file: `body-${layer}`, layer: sheet ? 'ligaments' : ruleFor(layer, name)?.layer ?? layer, group: sheet ? 'Fasciae and sheaths' : regionOf(bb),
      min: bb.min.map((v) => +v.toFixed(4)), max: bb.max.map((v) => +v.toFixed(4)) });
  }
  for (const e of bRoot.listExtensionsUsed()) if (e.extensionName === 'KHR_draco_mesh_compression') e.dispose();
  await body.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(outBody, { recursive: true });
  await io.write(path.join(outBody, `${layer}.glb`), body);
  console.log(`body/${layer}.glb`, (fs.statSync(path.join(outBody, `${layer}.glb`)).size / 1e6).toFixed(1), 'MB');
}
fs.copyFileSync(path.join(cache, 'License.txt'), path.join(outModels, 'UPSTREAM-License.txt'));

const meshMap = {
  _about: 'Mesh id (exact Z-Anatomy object name) -> dataset node. Generated by scripts/extract-head-neck.mjs. mapping_status is "candidate" (name match, not yet checked on the model) until reviewed.',
  source: { repo: SRC_REPO, commit: SRC_COMMIT },
  meshes: Object.fromEntries([
    ...meshes.filter((m) => fullMap[m.parent ?? m.id]).map((m) => [m.id, { ...fullMap[m.parent ?? m.id], file: m.layer, ...(m.parent ? { piece_of: m.parent } : {}) }]),
    ...bodyMeshes.filter((m) => fullMap[m.id]).map((m) => [m.id, { ...fullMap[m.id], file: m.file }]),
  ]),
};
fs.writeFileSync(path.join(outData, 'mesh-map.json'), JSON.stringify(meshMap, null, 1));
fs.writeFileSync(path.join(outModels, 'meshes.json'), JSON.stringify([...groupMeshes(meshes.map((m) => ({ ...m, file: m.layer }))), ...bodyMeshes])); // file = GLB; layer/group = viewer navigation

// Gap report: dataset structures with no mesh in the scene.
const mappedNodes = new Set(Object.values(meshMap.meshes).map((v) => v.node));
const hn = graph.nodes.filter((n) => n.kind === 'structure');
const gaps = hn.filter((n) => !mappedNodes.has(n.id)).map((n) => ({ node: n.id, name: n.name, subtype: n.subtype ?? null }));
fs.writeFileSync(path.join(outData, 'mesh-gaps.json'), JSON.stringify({ unmapped: gaps }, null, 1));
console.log('meshes kept', meshes.length, '| mapped meshes', Object.keys(meshMap.meshes).length, '| mapped nodes', mappedNodes.size, '| gaps', gaps.length);
