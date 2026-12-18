import { describe, expect, it } from 'vitest';
import { buildDataset, isWithin, pieceKey, pieceNumber, sourceBase } from './data';
import { grade, pickNext, quizPool } from './quiz';

const node = (id: string, confidence: 'high' | 'moderate' | 'contested' = 'high') =>
  ({ id, kind: 'structure', name: id.slice(3), status: 'verified', confidence });
const edge = (type: string, from: string, to: string) => ({ type, from, to, status: 'verified', confidence: 'high' as const });
const link = (n: string) => ({ node: n, fma: null, side: 'left' as const, file: 'nerves' as const, mapping_method: 'name-exact' as const, mapping_status: 'candidate' as const });

const ds = buildDataset(
  {
    format_version: 2,
    nodes: [node('ag:trigeminal_nerve'), node('ag:mandibular_nerve', 'moderate'), node('ag:hypoglossal_nerve'), node('ag:styloglossus')],
    edges: [edge('branch_of', 'ag:mandibular_nerve', 'ag:trigeminal_nerve'), edge('innervated_by', 'ag:styloglossus', 'ag:hypoglossal_nerve')],
    sources: [],
  },
  {
    source: { repo: 'x', commit: 'y' },
    meshes: {
      'Trigeminal nerve (V).l': link('ag:trigeminal_nerve'),
      'Anterior division of mandibular nerve.l': link('ag:mandibular_nerve'),
      'Hypoglossal nerve (XII).l': link('ag:hypoglossal_nerve'),
      'Rejected.l': { ...link('ag:hypoglossal_nerve'), mapping_status: 'rejected' },
    },
  },
  [],
  { unmapped: [] },
);

describe('dataset', () => {
  it('refuses an unknown format_version', () => {
    expect(() => buildDataset({ format_version: 3, nodes: [], edges: [], sources: [] }, { source: { repo: '', commit: '' }, meshes: {} }, [], { unmapped: [] })).toThrow(/format_version/);
  });
  it('drops rejected mesh links', () => {
    expect(ds.meshLinks.has('Rejected.l')).toBe(false);
  });
  it('follows branch_of upward only', () => {
    expect(isWithin(ds, 'ag:mandibular_nerve', 'ag:trigeminal_nerve')).toBe('part');
    expect(isWithin(ds, 'ag:trigeminal_nerve', 'ag:mandibular_nerve')).toBe(null);
    // innervated_by is not containment
    expect(isWithin(ds, 'ag:styloglossus', 'ag:hypoglossal_nerve')).toBe(null);
  });
});

describe('quiz', () => {
  it('pool only has structures with meshes, filtered by confidence', () => {
    expect(quizPool(ds, 'high').map((n) => n.id)).toEqual(['ag:hypoglossal_nerve', 'ag:trigeminal_nerve']);
    expect(quizPool(ds, 'high+moderate').map((n) => n.id)).toContain('ag:mandibular_nerve');
  });
  it('grades exact, part and wrong clicks', () => {
    expect(grade(ds, 'ag:trigeminal_nerve', 'Trigeminal nerve (V).l').kind).toBe('correct');
    expect(grade(ds, 'ag:trigeminal_nerve', 'Anterior division of mandibular nerve.l').kind).toBe('part');
    expect(grade(ds, 'ag:mandibular_nerve', 'Trigeminal nerve (V).l').kind).toBe('wrong');
    const v = grade(ds, 'ag:hypoglossal_nerve', 'Some unmapped mesh');
    expect(v).toEqual({ kind: 'wrong', clicked: null, meshId: 'Some unmapped mesh' });
  });
  it('does not repeat recent targets', () => {
    const pool = quizPool(ds, 'all');
    for (let i = 0; i < 20; i++) expect(pickNext(pool, ['ag:hypoglossal_nerve', 'ag:trigeminal_nerve'])!.id).toBe('ag:mandibular_nerve');
  });
  it('deals every structure once before repeating, in a different order each time', () => {
    const big = Array.from({ length: 30 }, (_, i) => node(`ag:s${i}`));
    const deal = () => { const seen: string[] = []; for (let i = 0; i < big.length; i++) seen.push(pickNext(big, seen.slice(-big.length))!.id); return seen; };
    const a = deal(), b = deal();
    expect(new Set(a).size).toBe(big.length);
    expect(a).not.toEqual(b);
  });
});

describe('piece ids', () => {
  it('share a label key across sides', () => {
    expect(pieceKey('Facial nerve (VII).l#3')).toBe('Facial nerve (VII)#3');
    expect(pieceKey('Facial nerve (VII).r#3')).toBe('Facial nerve (VII)#3');
    expect(sourceBase('Facial nerve (VII).r#12')).toBe('Facial nerve (VII)');
    expect(pieceNumber('Facial nerve (VII).r#12')).toBe(12);
  });
});
