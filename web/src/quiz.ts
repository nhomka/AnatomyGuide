// Pure quiz logic for the "find the structure" mode, kept free of React and three.js
// so it can be unit tested.
import { isWithin, type Confidence, type Dataset, type GraphNode } from './data';

export type ConfidenceFilter = 'high' | 'high+moderate' | 'all';

const allowed: Record<ConfidenceFilter, Confidence[]> = {
  high: ['high'],
  'high+moderate': ['high', 'moderate'],
  all: ['high', 'moderate', 'contested'],
};

/** Structures that can be asked: they have at least one mesh on the model and pass the confidence filter. */
export function quizPool(ds: Dataset, filter: ConfidenceFilter): GraphNode[] {
  return [...ds.meshesByNode.keys()]
    .map((id) => ds.nodes.get(id)!)
    .filter((n) => allowed[filter].includes(n.confidence))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type Verdict =
  | { kind: 'correct'; clicked: GraphNode }
  | { kind: 'part'; clicked: GraphNode } // clicked a mapped branch or part of the target
  | { kind: 'wrong'; clicked: GraphNode | null; meshId: string };

export function grade(ds: Dataset, target: string, meshId: string): Verdict {
  const link = ds.meshLinks.get(meshId);
  if (!link) return { kind: 'wrong', clicked: null, meshId };
  const clicked = ds.nodes.get(link.node)!;
  const rel = isWithin(ds, link.node, target);
  if (rel === 'exact') return { kind: 'correct', clicked };
  if (rel === 'part') return { kind: 'part', clicked };
  return { kind: 'wrong', clicked, meshId };
}

/** Next target: avoids repeating the last few, otherwise uniform. */
export function pickNext(pool: GraphNode[], recent: string[], rand = Math.random): GraphNode | null {
  if (!pool.length) return null;
  const avoid = new Set(recent.slice(-Math.min(5, pool.length - 1)));
  const options = pool.filter((n) => !avoid.has(n.id));
  return options[Math.floor(rand() * options.length)];
}
