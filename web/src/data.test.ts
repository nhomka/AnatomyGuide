// Contract test: the shipped graph, mesh map and mesh list fit together.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';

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
      expect([...ds.pieces.keys()].some((src) => src.replace(/\.[lr]$/, '') === base && ds.pieces.get(src)!.length >= Number(n)), key).toBe(true);
    }
  });
});
