// Topics resolve against the shipped data: each has structures on the model and a view that exists.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { PRESETS } from './presets';
import { quizPool } from './quiz';
import { TOPICS, studySetNodes, topicNodes } from './topics';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('topics', () => {
  it('have unique ids, a view that exists and structures on the model', () => {
    expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
    for (const t of TOPICS) {
      expect(PRESETS.some((p) => p.id === t.view), t.view).toBe(true);
      expect(topicNodes(ds, t).length, t.id).toBeGreaterThan(2);
      for (const n of t.nodes ?? []) expect(ds.nodes.has(n), `${t.id}: ${n}`).toBe(true);
      for (const g of t.groups ?? []) expect(ds.groups.get(g.split('/')[0] as never)?.includes(g.slice(g.indexOf('/') + 1)), `${t.id}: ${g}`).toBe(true);
    }
  });
  it('a branch tree brings in the branches', () => {
    const tri = topicNodes(ds, TOPICS.find((t) => t.id === 'trigeminal')!);
    expect(tri).toEqual(expect.arrayContaining(['ag:trigeminal_nerve', 'ag:mandibular_nerve', 'ag:lingual_nerve', 'ag:inferior_alveolar_nerve']));
  });
  it('limit the quiz pool', () => {
    const only = studySetNodes(ds, { kind: 'topic', id: 'orbit' })!;
    const pool = quizPool(ds, 'all', only);
    expect(pool.length).toBe(only.size);
    expect(pool.every((n) => only.has(n.id))).toBe(true);
    expect(quizPool(ds, 'all', studySetNodes(ds, { kind: 'drill', name: 'x', ids: ['ag:masseter'] })).map((n) => n.id)).toEqual(['ag:masseter']);
  });
});
