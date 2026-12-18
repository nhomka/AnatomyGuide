// Contract test: the shipped graph, mesh map and mesh list fit together.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset, datasetForSex, mergeFemale } from './data';
import { pieceLabel, similarPieces } from './Pieces';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));

describe('shipped data', () => {
  const meshes = read('models/head-neck/meshes.json');
  const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), meshes, read('data/mesh-gaps.json'));
  it('every mapped mesh exists in the shipped model', () => {
    for (const id of ds.meshLinks.keys()) expect(ds.meshes.has(id), id).toBe(true);
  });
  it('no mapping is marked verified without review', () => {
    // Flip this test when Nathan's review lands and statuses change on purpose.
    for (const l of ds.meshLinks.values()) expect(l.mapping_status).toBe('candidate');
  });
  it('gap list and mapped list do not overlap', () => {
    for (const g of ds.unmapped) expect(ds.meshesByNode.has(g.node)).toBe(false);
  });
});

describe('nerve pieces', () => {
  const meshes = read('models/head-neck/meshes.json');
  const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), meshes, read('data/mesh-gaps.json'), read('data/part-labels.json'));
  it('every piece belongs to its source mesh and inherits its dataset link', () => {
    for (const [src, ids] of ds.pieces) {
      expect(ids.length).toBeGreaterThan(1);
      for (const id of ids) {
        expect(id.startsWith(`${src}#`)).toBe(true);
        const parentLink = ds.meshLinks.get(id);
        if (parentLink) expect(ds.meshLinks.get(ids[0])!.node).toBe(parentLink.node);
      }
    }
    expect(ds.pieces.get('Facial nerve (VII).l')?.length).toBe(12);
  });
  it('piece labels name pieces that exist', () => {
    for (const key of Object.keys(ds.partLabels.labels)) {
      const [base, n] = key.split('#');
      const last = Number(n.split('-').pop()); // "#2-22" names a run of pieces
      expect([...ds.pieces.keys()].some((src) => src.replace(/\.[lr]$/, '') === base && ds.pieces.get(src)!.length >= last), key).toBe(true);
    }
  });
  it('a label for a run of pieces names each piece in it, on both sides', () => {
    for (const side of ['l', 'r']) {
      expect(pieceLabel(ds, `Olfactory nerve (I).${side}#7`, {})?.text).toMatch(/filaments/);
      expect(pieceLabel(ds, `Olfactory nerve (I).${side}#23`, {})?.text).toBe('Olfactory stria');
    }
  });
  it('look-alike pieces are offered for labelling together', () => {
    expect(similarPieces(ds, 'Olfactory nerve (I).l#5')).toHaveLength(21);
    expect(similarPieces(ds, 'Olfactory nerve (I).l#1')).toEqual(['Olfactory nerve (I).l#1']);
  });
});

describe('female pelvis', () => {
  const female = read('data/female-mesh-map.json');
  const merged = mergeFemale(read('data/mesh-map.json'), read('models/head-neck/meshes.json'), female, read('models/female/meshes.json'));
  const male = buildDataset(read('data/graph.json'), merged.meshMap, merged.meshes, read('data/mesh-gaps.json'));
  const fem = datasetForSex(male, 'female');
  it('each body shows only its own pelvic organs', () => {
    expect(male.meshesByNode.has('ag:prostate')).toBe(true);
    expect(male.meshesByNode.has('ag:uterus')).toBe(false);
    expect(fem.meshesByNode.has('ag:prostate')).toBe(false);
    expect(fem.meshesByNode.get('ag:ovary')).toEqual(['Ovary.l', 'Ovary.r']);
  });
  it('wholes are drawn from the female parts', () => {
    expect(fem.derivedFromParts.has('ag:uterus')).toBe(true);
    expect(fem.derivedFromParts.has('ag:hip_bone')).toBe(true);
    expect(fem.meshesByNode.get('ag:hip_bone')).toContain('Ilium (female).l');
  });
  it('a structure only the other body has is known, not a gap', () => {
    expect(male.otherSexNodes.has('ag:uterus')).toBe(true);
    expect(male.otherSexNodes.has('ag:cervix')).toBe(true);
    expect(fem.otherSexNodes.has('ag:testis')).toBe(true);
    expect(male.unmapped.some((u) => u.node === 'ag:uterus')).toBe(false);
  });
  it('every female mapped mesh exists, and male-only meshes exist in Z-Anatomy', () => {
    for (const id of Object.keys(female.meshes)) expect(fem.meshes.has(id), id).toBe(true);
    for (const id of female.male_only) expect(male.meshes.has(id), id).toBe(true);
  });
});
