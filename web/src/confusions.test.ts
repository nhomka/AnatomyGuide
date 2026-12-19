// Confusion pairs: found in the answer log, cleared by right answers, compared side by side.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { compareRows, confusions, mixupsOf, wrongNode } from './confusions';
import type { Answer } from './progress';
import { useStore } from './store';
import { exitContext, showContext } from './context';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));
const resolve = (w: string) => wrongNode(ds, w);
const a = (t: number, node: string, kind: Answer['kind'], score: number, wrong?: string): Answer => ({ t, node, kind, score, ...(wrong ? { wrong } : {}) });

describe('confusion pairs', () => {
  it('counts a pair from either side and from both quiz modes', () => {
    const mesh = ds.meshesByNode.get('ag:temporalis')![0];
    const log = [
      a(1, 'ag:masseter', 'find', 0, mesh), // a clicked mesh counts as its structure
      a(2, 'ag:temporalis', 'name', 0, 'ag:masseter'),
      a(3, 'ag:masseter', 'fact', 0, 'ag:temporalis'), // follow-ups aren't mix-ups of the structure
      a(4, 'ag:genioglossus', 'find', 0, 'Some unlinked mesh'),
    ];
    const c = confusions(log, resolve);
    expect(c).toEqual([{ a: 'ag:masseter', b: 'ag:temporalis', count: 2, last: 2, cleared: false }]);
    expect(mixupsOf(c, 'ag:temporalis')).toEqual([{ other: 'ag:masseter', c: c[0] }]);
  });
  it('clears once both are right twice since the last mix-up', () => {
    const log = [a(1, 'ag:masseter', 'find', 0, 'ag:temporalis'), a(2, 'ag:masseter', 'find', 1), a(3, 'ag:masseter', 'name', 1), a(4, 'ag:temporalis', 'find', 1)];
    expect(confusions(log, resolve)[0].cleared).toBe(false);
    expect(confusions([...log, a(5, 'ag:temporalis', 'find', 1)], resolve)[0].cleared).toBe(true);
    expect(mixupsOf(confusions([...log, a(5, 'ag:temporalis', 'find', 1)], resolve), 'ag:masseter')).toEqual([]);
  });
  it('compares two structures, differences first', () => {
    const rows = compareRows(ds, 'ag:masseter', 'ag:temporalis');
    const origin = rows.find((r) => r.label === 'Origin')!;
    expect(origin.same).toBe(false);
    expect(origin.a).toContain('Zygomatic arch');
    const firstSame = rows.findIndex((r) => r.same);
    if (firstSame >= 0) expect(rows.slice(firstSame).every((r) => r.same)).toBe(true);
  });
  it('shows the two side by side and goes back', () => {
    useStore.setState({ mode: 'explore', context: null, isolated: null });
    showContext(ds, 'ag:masseter', 'ag:temporalis');
    expect(useStore.getState()).toMatchObject({ related: ['ag:temporalis'], context: { node: 'ag:masseter', compare: 'ag:temporalis' } });
    exitContext();
    expect(useStore.getState()).toMatchObject({ context: null, isolated: null, related: [] });
  });
});
