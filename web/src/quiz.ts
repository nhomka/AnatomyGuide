// Pure quiz logic for the "find the structure" mode, kept free of React and three.js
// so it can be unit tested.
import { isBodyFile, isWithin, type Confidence, type Dataset, type GraphNode } from './data';

export type ConfidenceFilter = 'high' | 'high+moderate' | 'all';

const allowed: Record<ConfidenceFilter, Confidence[]> = {
  high: ['high'],
  'high+moderate': ['high', 'moderate'],
  all: ['high', 'moderate', 'contested'],
};

/** Structures that can be asked: they have at least one mesh on the model, pass the confidence filter and are in the study set, if one is chosen.
 * With no study set and without the whole body, only structures with a mesh in the head and neck set. */
export function quizPool(ds: Dataset, filter: ConfidenceFilter, only: Set<string> | null = null, wholeBody = true): GraphNode[] {
  return [...ds.meshesByNode.entries()]
    .filter(([id]) => !only || only.has(id))
    .filter(([, ids]) => only || wholeBody || ids.some((m) => { const f = ds.meshes.get(m)?.file; return !f || !isBodyFile(f); }))
    .map(([id]) => ds.nodes.get(id)!)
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
/** A random number in [0, 1) from the browser's crypto source, so the order can't repeat between visits even where Math.random is seeded. */
export function cryptoRandom(): number {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) return Math.random();
  return c.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

/** Deals the pool like a shuffled deck: nothing comes back until everything else has been seen. */
export function pickNext(pool: GraphNode[], recent: string[], rand = cryptoRandom): GraphNode | null {
  if (!pool.length) return null;
  const avoid = new Set(recent.slice(-(pool.length - 1)));
  const options = pool.filter((n) => !avoid.has(n.id));
  return options[Math.floor(rand() * options.length)];
}
