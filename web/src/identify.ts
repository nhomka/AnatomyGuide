// Questions for the Identify mode: name the highlighted structure, then answer what the
// dataset says about it. Pure logic, kept free of React so it can be unit tested.
import { isWithin, type Confidence, type Dataset, type GraphEdge, type GraphNode } from './data';
import { gradeList, matchAnswer, normalize, type ListResult, type Match } from './answers';
import type { ConfidenceFilter } from './quiz';

export const ALLOWED: Record<ConfidenceFilter, Confidence[]> = {
  high: ['high'],
  'high+moderate': ['high', 'moderate'],
  all: ['high', 'moderate', 'contested'],
};

export interface Fact { node: GraphNode; edge: GraphEdge }

export type Question =
  | { id: string; kind: 'list'; prompt: string; expected: Fact[]; extra: Fact[] }
  | { id: string; kind: 'choice'; prompt: string; options: string[]; answer: string; confidence: Confidence; confidence_note?: string }
  | { id: string; kind: 'number'; prompt: string; answer: number; confidence: Confidence; confidence_note?: string }
  | { id: string; kind: 'recall'; prompt: string; answer: string; confidence: Confidence; confidence_note?: string };

// Which relations become questions, worded from the target's end: [type, outgoing, prompt].
const EDGE_QUESTIONS: [string, boolean, string][] = [
  ['branch_of', true, 'What is it a branch of?'],
  ['part_of', true, 'What is it part of?'],
  ['member_of_system', true, 'Which body system or systems is it part of?'],
  ['located_in', true, 'Where is it located?'],
  ['passes_through', true, 'What opening does it pass through?'],
  ['passes_through', false, 'What passes through it?'],
  ['innervated_by', true, 'What nerve innervates it?'],
  ['innervated_by', false, 'What does it innervate?'],
  ['branch_of', false, 'Name its branches.'],
  ['part_of', false, 'Name its parts.'],
  ['supplied_by', true, 'What is its arterial supply?'],
  ['drained_by', true, 'What drains it?'],
  ['affects', false, 'Name a condition that affects it.'],
];

const RECALL: Record<string, string> = {
  fiber_components: 'What fibre types does it carry?',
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
  for (const [type, outgoing, prompt] of EDGE_QUESTIONS) {
    const edges = (outgoing ? ds.out.get(node.id) : ds.in.get(node.id))?.filter((e) => e.type === type) ?? [];
    const facts = edges.map((edge) => ({ edge, node: ds.nodes.get(outgoing ? edge.to : edge.from)! })).filter((f) => f.node);
    const expected = facts.filter((f) => ok(f.edge.confidence));
    if (!expected.length) continue;
    const n = expected.length;
    qs.push({
      id: `${type}:${outgoing ? 'out' : 'in'}`, kind: 'list',
      prompt: n > 1 ? `${prompt} (${n} in the dataset)` : prompt,
      expected, extra: facts.filter((f) => !ok(f.edge.confidence)),
    });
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

/** Name step: is the typed name the target? A part or branch of it doesn't count as the name. */
export function checkName(ds: Dataset, target: GraphNode, typed: string): Match {
  return matchAnswer(typed, [target], [...ds.nodes.values()]);
}

export interface GradedList extends ListResult {
  broader: { typed: string; node: GraphNode }[]; // true but less specific, e.g. "nervous system" for the PNS
}

export function gradeListQuestion(ds: Dataset, q: Extract<Question, { kind: 'list' }>, text: string): GradedList {
  const r = gradeList(text, q.expected.map((f) => f.node), ds);
  const broader: GradedList['broader'] = [];
  const wrong = r.wrong.filter((w) => {
    if (w.other && q.expected.some((f) => isWithin(ds, f.node.id, w.other!.id) === 'part')) {
      broader.push({ typed: w.typed, node: w.other });
      return false;
    }
    return true;
  });
  return { ...r, wrong, broader };
}

/** Points for a list answer: the share of expected items named, close matches count once accepted. */
export const listPoints = (r: ListResult, expected: number) => (expected ? r.hits.length / expected : 0);
