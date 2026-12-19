// Mesh label review: what can be reviewed, and which review stands.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { useStore } from './store';
import { reviewOf, reviewable } from './MeshReview';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = { ...buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json')), meshReviews: { 'ag:temporalis': { status: 'verified' as const, by: 'nathan' } } };

describe('mesh label review', () => {
  it('lists structures with a mesh of their own, not ones drawn from parts', () => {
    const all = reviewable(ds, null);
    expect(all).toContain('ag:genioglossus');
    for (const id of all) expect(ds.derivedFromParts.has(id)).toBe(false);
    expect(reviewable(ds, new Set(['ag:genioglossus', 'ag:otosclerosis']))).toEqual(['ag:genioglossus']);
  });
  it("a review made in this browser stands over the repo's", () => {
    useStore.getState().setMyMeshReview('ag:temporalis', null);
    expect(reviewOf(ds, 'ag:temporalis')).toEqual({ r: { status: 'verified', by: 'nathan' }, mine: false });
    useStore.getState().setMyMeshReview('ag:temporalis', { status: 'wrong', note: 'that is masseter' });
    expect(reviewOf(ds, 'ag:temporalis')?.mine).toBe(true);
    useStore.getState().setMyMeshReview('ag:temporalis', null);
    expect(reviewOf(ds, 'ag:masseter')).toBeNull();
  });
});
