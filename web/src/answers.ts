// Typed-answer checking: names, synonyms, cranial nerve numbers, small typos.
import type { Dataset, GraphNode } from './data';

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

/** Lower case, no punctuation, "cn 12" -> "cn xii", "m." -> "", "n." -> "nerve", no "the". */
export function normalize(s: string): string {
  let t = ` ${s.toLowerCase()} `
    .replace(/[’']/g, '')
    .replace(/\bn\.\s/g, ' nerve ')
    .replace(/\bm\.\s/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ');
  t = t.replace(/\b(cn|cranial nerve)\s*(1[0-2]|[1-9])\b/g, (_, __, n) => `cn ${ROMAN[Number(n)]}`);
  t = t.replace(/\bcranial nerve\s+([ivx]+)\b/g, 'cn $1');
  t = t.replace(/\b(the|muscle|muscles|musculus)\b/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function names(n: GraphNode): string[] {
  return [n.name, ...(n.synonyms ?? [])];
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

const tolerance = (s: string) => (s.length <= 4 ? 0 : s.length <= 8 ? 1 : 2);

export type Match =
  | { kind: 'exact'; node: GraphNode }
  | { kind: 'close'; node: GraphNode; typed: string } // a near miss: ask "did you mean"
  | { kind: 'other'; node: GraphNode } // exactly the name of a different structure
  | { kind: 'none' };

/** Best match of one typed answer against candidate nodes; `all` is used to spot names of other structures. */
export function matchAnswer(typed: string, candidates: GraphNode[], all: GraphNode[]): Match {
  const t = normalize(typed);
  if (!t) return { kind: 'none' };
  for (const c of candidates) if (names(c).some((x) => normalize(x) === t)) return { kind: 'exact', node: c };
  // a bare name without "nerve" is accepted when it is the only candidate it fits
  const bare = candidates.filter((c) => names(c).some((x) => normalize(x).replace(/ nerve$/, '') === t));
  if (bare.length === 1) return { kind: 'exact', node: bare[0] };
  const other = all.find((o) => !candidates.includes(o) && names(o).some((x) => normalize(x) === t));
  if (other) return { kind: 'other', node: other };
  let best: { node: GraphNode; d: number } | null = null;
  for (const c of candidates) for (const x of names(c)) {
    const full = normalize(x);
    for (const nx of new Set([full, full.replace(/ nerve$/, '')])) {
      const d = editDistance(nx, t);
      if (d <= tolerance(nx) && (!best || d < best.d)) best = { node: c, d };
    }
  }
  return best ? { kind: 'close', node: best.node, typed } : { kind: 'none' };
}

export interface ListResult {
  hits: GraphNode[];
  close: { typed: string; node: GraphNode }[];
  wrong: { typed: string; other?: GraphNode }[];
  missed: GraphNode[];
}

/** Grades a comma, semicolon or newline separated list against the expected nodes. */
export function gradeList(text: string, expected: GraphNode[], ds: Dataset): ListResult {
  const all = [...ds.nodes.values()];
  const items = text.split(/[,;\n]|\band\b/).map((s) => s.trim()).filter(Boolean);
  const hits = new Set<GraphNode>();
  const close: ListResult['close'] = [];
  const wrong: ListResult['wrong'] = [];
  for (const it of items) {
    const m = matchAnswer(it, expected.filter((e) => !hits.has(e)), all);
    if (m.kind === 'exact') hits.add(m.node);
    else if (m.kind === 'close') close.push({ typed: it, node: m.node });
    else wrong.push({ typed: it, ...(m.kind === 'other' ? { other: m.node } : {}) });
  }
  const closeNodes = new Set(close.map((c) => c.node));
  return { hits: [...hits], close, wrong, missed: expected.filter((e) => !hits.has(e) && !closeNodes.has(e)) };
}
