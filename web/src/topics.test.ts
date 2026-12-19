// Topics resolve against the shipped data: each has structures on the model and a view that exists.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { PRESETS } from './presets';
import { quizPool } from './quiz';
import { AREAS, TOPICS, areaNodes, areasLabel, liveAreas, studySetNodes, topicNodes, topicsUnder } from './topics';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('topics', () => {
  it('have unique ids, a view that exists and structures on the model', () => {
    expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
    for (const t of TOPICS) {
      expect(PRESETS.some((p) => p.id === t.view), t.view).toBe(true);
      if (!t.id.startsWith('body-')) expect(topicNodes(ds, t).length, t.id).toBeGreaterThan(2);
      for (const n of t.nodes ?? []) expect(ds.nodes.has(n), `${t.id}: ${n}`).toBe(true);
      for (const g of t.id.startsWith('body-') ? [] : t.groups ?? []) expect(ds.groups.get(g.split('/')[0] as never)?.includes(g.slice(g.indexOf('/') + 1)), `${t.id}: ${g}`).toBe(true);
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
  it('every topic sits in exactly one area', () => {
    const all = AREAS.flatMap(topicsUnder);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(TOPICS.map((t) => t.id).sort());
  });
  it('whole-body regions have structures, and empty topics are left out of the tree', () => {
    const live = liveAreas(ds);
    const ul = live.find((a) => typeof a !== 'string' && a.id === 'upper-limb');
    expect(ul).toBeTruthy();
    expect(topicNodes(ds, TOPICS.find((t) => t.id === 'body-upper-limb-muscles')!)).toEqual(expect.arrayContaining(['ag:biceps_brachii']));
    for (const id of live.flatMap(topicsUnder)) expect(topicNodes(ds, TOPICS.find((t) => t.id === id)!).length, id).toBeGreaterThan(0);
  });
  it('areas combine their topics and are named as wholes', () => {
    expect(areaNodes(ds, [])).toBeNull();
    const both = areaNodes(ds, ['orbit', 'larynx'])!;
    expect(both.has('ag:lateral_rectus')).toBe(true);
    expect(both.has('ag:cricoid_cartilage')).toBe(true);
    expect(areasLabel(ds, ['orbit'])).toBe('Orbit and eye');
    expect(areasLabel(ds, ['cranial-nerves', 'trigeminal', 'facial'])).toBe('Cranial nerves');
    expect(areasLabel(ds, [])).toBe('Everything');
  });
});
