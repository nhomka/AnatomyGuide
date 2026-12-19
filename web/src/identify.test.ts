// Answer checking and Identify questions, run against the shipped dataset.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { editDistance, gradeItems, matchAnswer, normalize } from './answers';
import { search } from './search';
import { buildQuestions, checkName, gradeAttempt, onModel, parseCnNumber } from './identify';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'), undefined, read('data/mesh-names.json'));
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
  it('grades list items: hit, typo, unknown', () => {
    const r = gradeItems('vagus, glosopharyngeal; masseter & foo', [N('ag:vagus_nerve'), N('ag:glossopharyngeal_nerve'), N('ag:accessory_nerve')], ds);
    expect(r.map((x) => x.kind)).toEqual(['hit', 'close', 'other', 'unknown']);
  });
  it('accepts a name without its generic last word', () => {
    const all = [...ds.nodes.values()];
    expect(matchAnswer('Endocrine', [N('ag:endocrine_system')], all).kind).toBe('exact');
    expect(matchAnswer('endocrine', [N('ag:respiratory_system')], all)).toMatchObject({ kind: 'other', node: { id: 'ag:endocrine_system' } });
    expect(matchAnswer("Bell's palsy", [N('ag:bell_palsy')], all).kind).toBe('exact');
    // Generic words can be left out of the middle of a name too.
    expect(matchAnswer('oculomotor palsy', [N('ag:oculomotor_nerve_palsy')], all).kind).toBe('exact');
    expect(matchAnswer('oculomotor palsy', [N('ag:bell_palsy')], all)).toMatchObject({ kind: 'other', node: { id: 'ag:oculomotor_nerve_palsy' } });
    expect(matchAnswer('SCM', [N('ag:sternocleidomastoid')], all).kind).toBe('exact');
    expect(matchAnswer('facial n', [N('ag:facial_nerve')], all).kind).toBe('exact');
  });
  it('flags an incomplete name', () => {
    expect(matchAnswer('rectus', [N('ag:superior_rectus')], [...ds.nodes.values()]).kind).toBe('partial');
    expect(matchAnswer('nerve', [N('ag:facial_nerve')], [...ds.nodes.values()]).kind).toBe('none');
  });
});

describe('identify questions', () => {
  it('asks the jugular foramen for what passes through it', () => {
    const qs = buildQuestions(ds, N('ag:jugular_foramen'), 'high+moderate');
    const q = qs.find((x) => x.id === 'passes_through:in');
    expect(q?.kind).toBe('list');
    if (q?.kind !== 'list') return;
    const fb = gradeAttempt(ds, q.expected.map((f) => f.node), 'CN IX, vagus and accessory');
    expect(fb.map((f) => f.kind)).toEqual(['hit', 'hit', 'hit']);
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
  it('answers "nervous system" for a cranial nerve with "yes, and"', () => {
    const q = buildQuestions(ds, N('ag:trochlear_nerve'), 'high+moderate').find((x) => x.id === 'member_of_system:out');
    if (q?.kind !== 'list') throw new Error('no systems question');
    expect(q.prompt).toBe('Which body system is it part of?');
    expect(gradeAttempt(ds, q.expected.map((f) => f.node), 'Nervous system')).toMatchObject([{ kind: 'more', why: 'broader', node: { id: 'ag:peripheral_nervous_system' } }]);
    expect(gradeAttempt(ds, q.expected.map((f) => f.node), 'peripheral')).toMatchObject([{ kind: 'more', why: 'partial' }]);
    expect(gradeAttempt(ds, q.expected.map((f) => f.node), 'PNS')[0].kind).toBe('hit');
  });
  it('follows branches for what a nerve innervates', () => {
    const q = buildQuestions(ds, N('ag:vagus_nerve'), 'high+moderate').find((x) => x.id === 'innervated_by:in');
    if (q?.kind !== 'list') throw new Error('no innervates question');
    const ct = q.expected.find((f) => f.node.id === 'ag:cricothyroid');
    expect(ct?.via?.id).toBe('ag:external_laryngeal_nerve');
    expect(q.openEnded).toBe(true);
    // an inherited fact is never more confident than any link in its chain
    for (const f of [...q.expected, ...q.extra]) if (f.edge.confidence === 'contested') expect(f.confidence).toBe('contested');
  });
  it('asks origins and insertions, and gathers muscles attached to a bone\'s parts', () => {
    const qs = buildQuestions(ds, N('ag:masseter'), 'high+moderate');
    expect(qs.find((x) => x.id === 'origin:out')?.kind).toBe('list');
    const ins = qs.find((x) => x.id === 'insertion:out');
    if (ins?.kind !== 'list') throw new Error('no insertion question');
    expect(ins.expected.map((f) => f.node.id).sort()).toEqual(['ag:angle_of_mandible', 'ag:ramus_of_mandible']);
    // "mandible" is a broader answer for the ramus: "yes, and"
    expect(gradeAttempt(ds, ins.expected.map((f) => f.node), 'mandible')[0].kind).toBe('more');
    const hy = buildQuestions(ds, N('ag:hyoid_bone'), 'high+moderate').find((x) => x.id === 'insertion:in');
    if (hy?.kind !== 'list') throw new Error('no hyoid insertions');
    expect(hy.expected.find((f) => f.node.id === 'ag:stylohyoid')?.via?.id).toBe('ag:body_of_hyoid');
    expect(hy.expected.find((f) => f.node.id === 'ag:digastric')?.via).toBeUndefined();
    expect(hy.openEnded).toBe(true);
  });
  it('parses cranial nerve numbers', () => {
    expect(parseCnNumber('12')).toBe(12);
    expect(parseCnNumber('XII')).toBe(12);
    expect(parseCnNumber('CN 7')).toBe(7);
    expect(parseCnNumber('seven')).toBe(null);
  });
});

describe('Latin names and search', () => {
  it('accepts the Latin TA98 name as an answer', () => {
    for (const s of ['Nervus hypoglossus', 'nervus hypoglossus [XII]']) expect(checkName(ds, N('ag:hypoglossal_nerve'), s).kind, s).toBe('exact');
  });
  it('finds dataset structures by Latin and meshes outside the dataset', () => {
    expect(search(ds, 'hypoglossus')[0]).toMatchObject({ kind: 'node', node: { id: 'ag:hypoglossal_nerve' } });
    const unlinked = search(ds, 'scalenus anterior');
    expect(unlinked[0]).toMatchObject({ kind: 'mesh', official: { latin: 'Musculus scalenus anterior' } });
  });
  it('mesh names agree with the dataset FMA ids, except for named parts', () => {
    for (const [mesh, link] of ds.meshLinks) {
      const n = ds.meshNames.get(mesh.replace(/#\d+$/, '').replace(/\.(l|r)$/, ''));
      if (n && link.fma && link.mapping_method !== 'name-parts') expect(n.fma, mesh).toBe(link.fma);
    }
  });
});

describe('landmark pins', () => {
  it('a pin makes a bone feature a studyable structure', async () => {
    const { withPins, pinId } = await import('./pins');
    const { quizPool } = await import('./quiz');
    const node = 'ag:foramen_ovale';
    expect(quizPool(ds, 'all').some((n) => n.id === node)).toBe(false);
    const d2 = withPins(ds, { [node]: { l: { point: [0.02, 1.6, 0.01], status: 'candidate', by: 'test' } } });
    expect(d2.meshesByNode.get(node)).toEqual([pinId(node, 'l')]);
    expect(d2.meshLinks.get('pin:ag:foramen_ovale.l')?.side).toBe('left');
    expect(quizPool(d2, 'all').some((n) => n.id === node)).toBe(true);
    expect(d2.unmapped.some((u) => u.node === node)).toBe(false);
    expect(ds.meshesByNode.has(node)).toBe(false); // the original is untouched
  });
});

describe('structures drawn from their parts', () => {
  it('the digastric is drawn from its bellies, and clicking a belly counts', async () => {
    const { grade } = await import('./quiz');
    expect(ds.derivedFromParts.has('ag:digastric')).toBe(true);
    const belly = ds.meshesByNode.get('ag:anterior_belly_of_digastric')![0];
    expect(ds.meshesByNode.get('ag:digastric')).toContain(belly);
    expect(grade(ds, 'ag:digastric', belly).kind).toBe('part');
  });
});

describe('showing answers on the model', () => {
  it('shows a structure itself, or for an opening with no mesh the bone it is in', () => {
    expect(onModel(ds, 'ag:masseter')).toEqual({ node: 'ag:masseter' });
    expect(onModel(ds, 'ag:superior_orbital_fissure')).toMatchObject({ node: 'ag:sphenoid_bone', via: { id: 'ag:sphenoid_bone' } });
  });
});

describe('feedback batch 2026-12-18', () => {
  const all = [...ds.nodes.values()];
  it('accepts adjective and plural endings, e.g. ethmoid air cells', () => {
    expect(matchAnswer('ethmoid air cells', [N('ag:ethmoidal_sinus')], all).kind).toBe('exact');
    expect(matchAnswer('ethmoid air cell', [N('ag:ethmoidal_sinus')], all).kind).toBe('exact');
  });
  it('a part with no mesh shows the bone it belongs to, not a structure drawn from other parts', () => {
    expect(onModel(ds, 'ag:perpendicular_plate_of_ethmoid')?.node).toBe('ag:ethmoid_bone');
  });
});
