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
