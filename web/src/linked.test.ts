import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { namedIn } from './Linked';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('names in notes', () => {
  it('finds structure names in free text, longest first, not the structure itself', () => {
    const text = 'Passes through the superior orbital fissure to reach the lateral rectus; the facial nerve is nearby.';
    const ids = namedIn(ds, text, 'ag:abducens_nerve').map((h) => h.id);
    expect(ids).toEqual(['ag:superior_orbital_fissure', 'ag:lateral_rectus', 'ag:facial_nerve']);
    expect(namedIn(ds, 'The abducens nerve', 'ag:abducens_nerve')).toEqual([]);
  });
  it('links condition names too', () => {
    const ids = namedIn(ds, 'Causes include cerumen impaction, otosclerosis and cholesteatoma.').map((h) => h.id);
    expect(ids).toContain('ag:otosclerosis');
  });
});
