// Questions for the Identify mode: name the highlighted structure, then answer what the
// dataset says about it. Pure logic, kept free of React so it can be unit tested.
import { isWithin, type Confidence, type Dataset, type GraphEdge, type GraphNode } from './data';
import { gradeItems, matchAnswer, normalize, type Match } from './answers';
import type { ConfidenceFilter } from './quiz';

export const ALLOWED: Record<ConfidenceFilter, Confidence[]> = {
  high: ['high'],
  'high+moderate': ['high', 'moderate'],
  all: ['high', 'moderate', 'contested'],
};

/** One answer: the node, the edge that states it, and for an inherited fact the branch it goes through. */
export interface Fact { node: GraphNode; edge: GraphEdge; via?: GraphNode; confidence: Confidence; confidence_note?: string }

const RANK: Record<Confidence, number> = { high: 2, moderate: 1, contested: 0 };
const weakest = (a: Confidence, b: Confidence) => (RANK[a] <= RANK[b] ? a : b);

/** The node's branches, at any depth, each with the weakest confidence along its branch_of chain. */
export function branchesOf(ds: Dataset, id: string): { node: GraphNode; confidence: Confidence; edge: GraphEdge }[] {
  const out: { node: GraphNode; confidence: Confidence; edge: GraphEdge }[] = [];
  const seen = new Set([id]);
  let frontier: { id: string; confidence: Confidence }[] = [{ id, confidence: 'high' }];
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const f of frontier) for (const e of ds.in.get(f.id) ?? []) {
      if (e.type !== 'branch_of' || seen.has(e.from) || !ds.nodes.has(e.from)) continue;
      seen.add(e.from);
      const c = weakest(f.confidence, e.confidence);
      out.push({ node: ds.nodes.get(e.from)!, confidence: c, edge: e });
      next.push({ id: e.from, confidence: c });
    }
    frontier = next;
  }
  return out;
}

/** What a nerve innervates, directly or through its branches. One fact per target, the most confident route kept. */
export function innervates(ds: Dataset, id: string): Fact[] {
  const best = new Map<string, Fact>();
  const routes = [{ node: ds.nodes.get(id)!, confidence: 'high' as Confidence, edge: null as GraphEdge | null }, ...branchesOf(ds, id)];
  for (const r of routes) for (const e of ds.in.get(r.node.id) ?? []) {
    if (e.type !== 'innervated_by' || !ds.nodes.has(e.from)) continue;
    const confidence = weakest(r.confidence, e.confidence);
    const note = [e.confidence_note, r.edge?.confidence_note].filter(Boolean).join(' ') || undefined;
    const f: Fact = { node: ds.nodes.get(e.from)!, edge: e, confidence, confidence_note: note, ...(r.node.id !== id ? { via: r.node } : {}) };
    const old = best.get(f.node.id);
    if (!old || RANK[confidence] > RANK[old.confidence] || (RANK[confidence] === RANK[old.confidence] && !f.via && old.via)) best.set(f.node.id, f);
  }
  return [...best.values()];
}

/** Muscles attached to a bone or landmark, directly or on any of its parts. One fact per muscle, a direct attachment preferred. */
export function attachedHere(ds: Dataset, id: string, type: 'origin' | 'insertion'): Fact[] {
  const best = new Map<string, Fact>();
  const places = [ds.nodes.get(id)!, ...[...ds.nodes.values()].filter((n) => n.id !== id && isWithin(ds, n.id, id) === 'part')];
  for (const place of places) for (const e of ds.in.get(place.id) ?? []) {
    if (e.type !== type || !ds.nodes.has(e.from)) continue;
    const f: Fact = { node: ds.nodes.get(e.from)!, edge: e, confidence: e.confidence, confidence_note: e.confidence_note, ...(place.id !== id ? { via: place } : {}) };
    const old = best.get(f.node.id);
    if (!old || (old.via && !f.via) || (!!old.via === !!f.via && RANK[f.confidence] > RANK[old.confidence])) best.set(f.node.id, f);
  }
  return [...best.values()];
}

export type Question =
  | { id: string; kind: 'list'; prompt: string; expected: Fact[]; extra: Fact[]; openEnded: boolean }
  | { id: string; kind: 'choice'; prompt: string; options: string[]; answer: string; confidence: Confidence; confidence_note?: string }
  | { id: string; kind: 'number'; prompt: string; answer: number; confidence: Confidence; confidence_note?: string }
  | { id: string; kind: 'recall'; prompt: string; answer: string; confidence: Confidence; confidence_note?: string };

// Which relations become questions, worded from the target's end: [type, outgoing, one, many].
const EDGE_QUESTIONS: [string, boolean, string, string][] = [
  ['branch_of', true, 'What is it a branch of?', 'What is it a branch of?'],
  ['part_of', true, 'What is it part of?', 'What is it part of?'],
  ['member_of_system', true, 'Which body system is it part of?', 'Which body systems is it part of?'],
  ['located_in', true, 'Where is it located?', 'Where is it located?'],
  ['passes_through', true, 'What opening does it pass through?', 'Which openings does it pass through?'],
  ['passes_through', false, 'What passes through it?', 'What passes through it?'],
  ['innervated_by', true, 'What nerve innervates it?', 'Which nerves innervate it?'],
  ['innervated_by', false, 'What does it innervate?', 'What does it innervate?'],
  ['branch_of', false, 'Name its branch.', 'Name its branches.'],
  ['part_of', false, 'Name its part.', 'Name its parts.'],
  ['supplied_by', true, 'What is its arterial supply?', 'What is its arterial supply?'],
  ['arterial_supply', true, 'What artery supplies it?', 'Which arteries supply it?'],
  ['origin', true, 'Where does it originate?', 'Name its origins.'],
  ['insertion', true, 'Where does it insert?', 'Name its insertions.'],
  ['origin', false, 'Which muscle originates here?', 'Which muscles originate here?'],
  ['insertion', false, 'Which muscle inserts here?', 'Which muscles insert here?'],
  ['continuous_with', true, 'What is it continuous with?', 'What is it continuous with?'],
  ['articulates_with', true, 'What does it articulate with?', 'What does it articulate with?'],
  ['venous_drainage', true, 'Which vein drains it?', 'Which veins drain it?'],
  ['has_function', true, 'What physiological function does it serve?', 'What physiological functions does it serve?'],
  ['has_function', false, 'Which structure carries out this function?', 'Which structures carry out this function?'],
  ['drained_by', true, 'What drains it?', 'What drains it?'],
  ['tributary_of', true, 'What does it drain into?', 'What does it drain into?'],
  ['tributary_of', false, 'Name a tributary.', 'Name its tributaries.'],
  ['lymphatic_drainage', true, 'Which lymph nodes drain it?', 'Which lymph nodes drain it?'],
  ['lymphatic_drainage', false, 'What drains to these nodes?', 'What drains to these nodes?'],
  ['affects', false, 'Name a condition that affects it.', 'Name the conditions that affect it.'],
];

// Lists the dataset is known not to hold in full yet: answers outside them may still be right.
const OPEN_ENDED = new Set(['origin:in', 'insertion:in', 'tributary_of:in', 'lymphatic_drainage:in', 'innervated_by:in', 'affects:in', 'branch_of:in', 'part_of:in', 'passes_through:in']);

const RECALL: Record<string, string> = {
  action: 'What is its main action?',
  spinal_roots: 'Which spinal roots form it?',
  drainage_territory: 'What area does it drain?',
  secondary_action: 'What else does it do?',
  function: 'What does it carry or do?',
  course: 'Describe its course.',
  classic_presentation: 'What is the classic presentation?',
  bifurcation_level: 'Where does it divide?',
  clinical_pearl: 'What is the key clinical point?',
  fiber_components: 'What fiber types does it carry?',
  clinical_test: 'How do you test it at the bedside?',
  lesion_sign: 'What does a lesion look like?',
};

/**
 * Follow-up questions for one structure. Facts below the confidence filter are never asked;
 * they come back as `extra` so the answer can still mention them, with their badge.
 */
export function buildQuestions(ds: Dataset, node: GraphNode, filter: ConfidenceFilter): Question[] {
  const ok = (c: Confidence) => ALLOWED[filter].includes(c);
  const qs: Question[] = [];
  for (const [type, outgoing, one, many] of EDGE_QUESTIONS) {
    const edges = (outgoing ? ds.out.get(node.id) : ds.in.get(node.id))?.filter((e) => e.type === type) ?? [];
    const facts: Fact[] = type === 'innervated_by' && !outgoing ? innervates(ds, node.id)
      : (type === 'origin' || type === 'insertion') && !outgoing ? attachedHere(ds, node.id, type)
      : edges.filter((e) => ds.nodes.has(outgoing ? e.to : e.from))
        .map((edge) => ({ edge, node: ds.nodes.get(outgoing ? edge.to : edge.from)!, confidence: edge.confidence, confidence_note: edge.confidence_note }));
    const expected = facts.filter((f) => ok(f.confidence));
    if (!expected.length) continue;
    const id = `${type}:${outgoing ? 'out' : 'in'}`;
    let prompt = expected.length > 1 ? many : one;
    if (id === 'innervated_by:in' && expected.every((f) => f.node.subtype === 'muscle')) prompt = expected.length > 1 ? 'Which muscles does it innervate?' : 'Which muscle does it innervate?';
    const OPENINGS = ['foramen', 'canal', 'fissure', 'meatus'];
    if (id === 'part_of:in' && expected.every((f) => OPENINGS.includes(f.node.subtype ?? ''))) prompt = expected.length > 1 ? 'Which foramina and openings are in it?' : 'Which opening is in it?';
    if (id === 'continuous_with:out' && expected.every((f) => f.edge.qualifiers?.relation === 'drains into')) prompt = 'Where does it drain?';
    qs.push({ id, kind: 'list', prompt, expected, extra: facts.filter((f) => !ok(f.confidence)), openEnded: OPEN_ENDED.has(id) });
  }
  for (const a of node.attributes ?? []) {
    if (!ok(a.confidence)) continue;
    const base = { confidence: a.confidence, confidence_note: a.confidence_note };
    if (a.key === 'modality' && typeof a.value === 'string') {
      qs.push({ id: 'modality', kind: 'choice', prompt: 'Is it motor, sensory or mixed?', options: ['motor', 'sensory', 'mixed'], answer: a.value, ...base });
    } else if (a.key === 'cranial_nerve_number' && typeof a.value === 'number') {
      qs.push({ id: 'cn', kind: 'number', prompt: 'Which cranial nerve number is it?', answer: a.value, ...base });
    } else if (RECALL[a.key]) {
      const value = Array.isArray(a.value) ? a.value.join('; ') : String(a.value);
      qs.push({ id: a.key, kind: 'recall', prompt: RECALL[a.key], answer: value, ...base });
    }
  }
  return qs;
}

/** "12", "XII", "CN 12", "cranial nerve xii" -> 12. */
export function parseCnNumber(s: string): number | null {
  const t = normalize(s).replace(/^cn\s*/, '');
  if (/^\d+$/.test(t)) return Number(t);
  const r = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'].indexOf(t);
  return r >= 0 ? r + 1 : null;
}

/** How a typed structure relates to an expected one. */
export type Relation = 'broader' | 'narrower' | null;
export function relation(ds: Dataset, typed: GraphNode, expected: GraphNode): Relation {
  if (isWithin(ds, expected.id, typed.id) === 'part') return 'broader'; // typed contains the answer
  if (isWithin(ds, typed.id, expected.id) === 'part') return 'narrower'; // typed is part of the answer
  return null;
}

/** Name step: the typed name against the target. */
export function checkName(ds: Dataset, target: GraphNode, typed: string): Match {
  return matchAnswer(typed, [target], [...ds.nodes.values()]);
}

export type Feedback =
  | { typed: string; kind: 'hit'; node: GraphNode }
  | { typed: string; kind: 'close'; node: GraphNode } // did you mean
  | { typed: string; kind: 'more'; node: GraphNode; why: 'broader' | 'narrower' | 'partial'; said?: GraphNode } // yes, and: be more specific
  | { typed: string; kind: 'unlisted'; said?: GraphNode }; // not among the dataset's answers

/** Grades one attempt at a list question against the answers not yet named. */
export function gradeAttempt(ds: Dataset, open: GraphNode[], text: string): Feedback[] {
  return gradeItems(text, open, ds).map((r): Feedback => {
    if (r.kind === 'hit') return r;
    if (r.kind === 'close') return { typed: r.typed, kind: 'close', node: r.node };
    if (r.kind === 'partial') return { typed: r.typed, kind: 'more', node: r.node, why: 'partial' };
    if (r.kind === 'other') {
      for (const e of open) {
        const rel = relation(ds, r.node, e);
        if (rel) return { typed: r.typed, kind: 'more', node: e, why: rel, said: r.node };
      }
      return { typed: r.typed, kind: 'unlisted', said: r.node };
    }
    return { typed: r.typed, kind: 'unlisted' };
  });
}

/** Where an answer can be shown: the structure itself, or for a feature with no mesh (a foramen) the nearest structure it is part of. */
export function onModel(ds: Dataset, id: string): { node: string; via?: GraphNode } | null {
  if (ds.meshesByNode.has(id)) return { node: id };
  const seen = new Set([id]);
  let frontier = [id];
  while (frontier.length) {
    const next: string[] = [];
    const found: string[] = [];
    for (const n of frontier) for (const e of ds.out.get(n) ?? []) {
      if ((e.type !== 'part_of' && e.type !== 'branch_of') || seen.has(e.to)) continue;
      seen.add(e.to);
      if (ds.meshesByNode.has(e.to)) found.push(e.to); else next.push(e.to);
    }
    // Among the nearest wholes, prefer one with a model of its own (the ethmoid bone for its
    // perpendicular plate) over one drawn from its other parts (the nasal septum, drawn as the vomer).
    if (found.length) {
      const best = found.find((f) => !ds.derivedFromParts.has(f)) ?? found[0];
      return { node: best, via: ds.nodes.get(best) };
    }
    frontier = next;
  }
  return null;
}
