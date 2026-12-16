// Answer checking and Identify questions, run against the shipped dataset.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { editDistance, gradeList, matchAnswer, normalize } from './answers';
import { buildQuestions, checkName, gradeListQuestion, parseCnNumber } from './identify';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));
const N = (id: string) => ds.nodes.get(id)!;

describe('normalize and matching', () => {
  it('normalizes cranial nerve numbers, case and filler words', () => {
    expect(normalize('CN 12')).toBe('cn xii');
    expect(normalize('Cranial nerve VII')).toBe('cn vii');
    expect(normalize('The Masseter Muscle')).toBe('masseter');
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
  it('accepts synonyms, CN numbers and a bare name', () => {
    const t = N('ag:hypoglossal_nerve');
    for (const s of ['hypoglossal nerve', 'CN 12', 'cn xii', 'Hypoglossal', 'cranial nerve 12']) expect(checkName(ds, t, s).kind, s).toBe('exact');
  });
  it('offers "did you mean" for a small typo, not for a different word', () => {
    expect(checkName(ds, N('ag:hypoglossal_nerve'), 'hypoglosal nerve').kind).toBe('close');
    expect(checkName(ds, N('ag:hypoglossal_nerve'), 'tongue').kind).not.toBe('exact');
  });
  it('recognises the name of a different structure', () => {
    const m = checkName(ds, N('ag:hypoglossal_nerve'), 'glossopharyngeal nerve');
    expect(m.kind).toBe('other');
    if (m.kind === 'other') expect(m.node.id).toBe('ag:glossopharyngeal_nerve');
  });
  it('short names need an exact match', () => {
    expect(matchAnswer('CN XI', [N('ag:hypoglossal_nerve')], [...ds.nodes.values()]).kind).toBe('other');
  });
  it('grades a list with hits, close, wrong and missed', () => {
    const r = gradeList('vagus, glosopharyngeal; masseter', [N('ag:vagus_nerve'), N('ag:glossopharyngeal_nerve'), N('ag:accessory_nerve')], ds);
    expect(r.hits.map((n) => n.id)).toEqual(['ag:vagus_nerve']);
    expect(r.close.map((c) => c.node.id)).toEqual(['ag:glossopharyngeal_nerve']);
    expect(r.wrong.map((w) => w.typed)).toEqual(['masseter']);
    expect(r.missed.map((n) => n.id)).toEqual(['ag:accessory_nerve']);
  });
});

describe('identify questions', () => {
  it('asks the jugular foramen for what passes through it', () => {
    const qs = buildQuestions(ds, N('ag:jugular_foramen'), 'high+moderate');
    const q = qs.find((x) => x.id === 'passes_through:in');
    expect(q?.kind).toBe('list');
    if (q?.kind !== 'list') return;
    const r = gradeListQuestion(ds, q, 'CN IX, vagus and accessory');
    expect(r.hits.map((n) => n.id).sort()).toEqual(expect.arrayContaining(['ag:accessory_nerve', 'ag:glossopharyngeal_nerve', 'ag:vagus_nerve']));
  });
  it('builds modality and number questions for a cranial nerve', () => {
    const ids = buildQuestions(ds, N('ag:hypoglossal_nerve'), 'high+moderate').map((q) => q.id);
    expect(ids).toEqual(expect.arrayContaining(['modality', 'cn', 'innervated_by:in', 'passes_through:out', 'member_of_system:out']));
  });
  it('never asks a fact below the filter', () => {
    for (const n of ds.nodes.values()) for (const q of buildQuestions(ds, n, 'high')) {
      if (q.kind === 'list') expect(q.expected.every((f) => f.edge.confidence === 'high')).toBe(true);
      else expect(q.confidence).toBe('high');
    }
  });
  it('parses cranial nerve numbers', () => {
    expect(parseCnNumber('12')).toBe(12);
    expect(parseCnNumber('XII')).toBe(12);
    expect(parseCnNumber('CN 7')).toBe(7);
    expect(parseCnNumber('seven')).toBe(null);
  });
});
