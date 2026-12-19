// Typed-answer checking: names, synonyms, cranial nerve numbers, common
// abbreviations, generic words left off ("endocrine" for "Endocrine system"),
// small typos and incomplete names.
import type { Dataset, GraphNode } from './data';

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

/** Lower case, no punctuation, "cn 12" -> "cn xii", "Bell's" -> "bell", "n." -> "nerve", no "the" or "muscle". */
export function normalize(s: string): string {
  let t = ` ${s.toLowerCase()} `
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(nervus|nervi)\b/g, ' nerve ')
    .replace(/[’']s\b/g, '')
    .replace(/[’']/g, '')
    .replace(/\bn\.?(?=\s|$)/g, ' nerve ')
    .replace(/\bm\.\s/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ');
  t = t.replace(/\b(cn|cranial nerve)\s*(1[0-2]|[1-9])\b/g, (_, __, n) => `cn ${ROMAN[Number(n)]}`);
  t = t.replace(/\bcranial nerve\s+([ivx]+)\b/g, 'cn $1');
  t = t.replace(/\b(the|muscle|muscles|musculus)\b/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  return ABBREVIATIONS[t] ?? t;
}

// Standard abbreviations, used only to read typed answers. They are not dataset synonyms and
// never appear as facts; the dataset's own synonyms (CNS, PNS, V1-V3, CN numbers) also count.
const ABBREVIATIONS: Record<string, string> = {
  scm: 'sternocleidomastoid',
  lps: 'levator palpebrae superioris',
  sof: 'superior orbital fissure',
  iam: 'internal acoustic meatus',
  ian: 'inferior alveolar nerve',
};

// Words that can be left off the end of a name when the rest is unambiguous.
const GENERIC_TAIL = / (nerve|system|gland|division)$/;
const GENERIC_WORDS = new Set(['nerve', 'system', 'gland', 'division', 'of', 'cn']);

// Extra accepted names by node id, such as the Latin TA98 name from the FMA. Not dataset synonyms.
const altNames = new Map<string, string[]>();
export function setAltNames(m: Map<string, string[]>) {
  altNames.clear();
  for (const [k, v] of m) altNames.set(k, v);
}

export function names(n: GraphNode): string[] {
  return [n.name, ...(n.synonyms ?? []), ...(altNames.get(n.id) ?? [])];
}

/** Every accepted spelling of a node: full names, plus the names without a generic last word. */
function forms(n: GraphNode): { full: string[]; short: string[]; loose: string[] } {
  const full = names(n).map(normalize);
  const short = full.map((f) => f.replace(GENERIC_TAIL, '')).filter((f) => f && !full.includes(f));
  const loose = [...new Set(full.map(dropGeneric))].filter((f) => f && !full.includes(f) && !short.includes(f));
  return { full, short, loose };
}

/** Each word without a plural or adjective ending: "ethmoidal cells" -> "ethmoid cell". Both sides are stemmed alike. */
export const stem = (s: string) => s.split(' ').map((w) => (w.length > 6 && w.endsWith('al') ? w.slice(0, -2)
  : w.length > 4 && w.endsWith('es') && !w.endsWith('ses') ? w.slice(0, -1) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

/** The name without generic words anywhere: "oculomotor nerve palsy" -> "oculomotor palsy". */
const dropGeneric = (s: string) => s.split(' ').filter((w) => !GENERIC_WORDS.has(w)).join(' ');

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
  | { kind: 'partial'; node: GraphNode; typed: string } // part of the name, e.g. "rectus" for "Superior rectus"
  | { kind: 'other'; node: GraphNode } // the name of a different structure
  | { kind: 'none' };

/** Best match of one typed answer against candidate nodes; `all` is used to spot names of other structures. */
export function matchAnswer(typed: string, candidates: GraphNode[], all: GraphNode[]): Match {
  const t = normalize(typed);
  if (!t) return { kind: 'none' };
  const others = all.filter((o) => !candidates.includes(o));
  for (const c of candidates) if (forms(c).full.includes(t)) return { kind: 'exact', node: c };
  const otherFull = others.find((o) => forms(o).full.includes(t));
  if (otherFull) return { kind: 'other', node: otherFull };
  // A name without its generic last word counts when only one structure in the whole dataset fits it.
  const short = all.filter((n) => forms(n).short.includes(t));
  if (short.length === 1) return candidates.includes(short[0]) ? { kind: 'exact', node: short[0] } : { kind: 'other', node: short[0] };
  const shortCand = candidates.filter((c) => short.includes(c));
  if (shortCand.length === 1) return { kind: 'exact', node: shortCand[0] };
  // Same for generic words left out of the middle ("oculomotor palsy" for "Oculomotor nerve palsy").
  const lt = dropGeneric(t);
  if (lt) {
    const loose = all.filter((n) => forms(n).loose.includes(lt) || (lt !== t && forms(n).full.some((f) => dropGeneric(f) === lt)));
    if (loose.length === 1) return candidates.includes(loose[0]) ? { kind: 'exact', node: loose[0] } : { kind: 'other', node: loose[0] };
    const looseCand = candidates.filter((c) => loose.includes(c));
    if (looseCand.length === 1) return { kind: 'exact', node: looseCand[0] };
  }

  // Word endings: "ethmoid air cells" for "Ethmoidal air cells", "nerves" for "nerve".
  const st = stem(t);
  const stemmed = all.filter((n) => [...forms(n).full, ...forms(n).short, ...forms(n).loose].some((f) => stem(f) === st));
  if (stemmed.length === 1) return candidates.includes(stemmed[0]) ? { kind: 'exact', node: stemmed[0] } : { kind: 'other', node: stemmed[0] };
  const stemCand = candidates.filter((c) => stemmed.includes(c));
  if (stemCand.length === 1) return { kind: 'exact', node: stemCand[0] };

  let best: { node: GraphNode; d: number } | null = null;
  for (const c of candidates) {
    const f = forms(c);
    for (const nx of [...f.full, ...f.short, ...f.loose]) {
      const d = editDistance(nx, t);
      if (d <= tolerance(nx) && (!best || d < best.d)) best = { node: c, d };
    }
  }
  if (best) return { kind: 'close', node: best.node, typed };

  // Incomplete names: every typed word is in the name, and at least one is not a generic word.
  const words = t.split(' ');
  if (words.some((w) => !GENERIC_WORDS.has(w))) {
    const part = candidates.find((c) => forms(c).full.some((f) => { const fw = f.split(' '); return fw.length > words.length && words.every((w) => fw.includes(w)); }));
    if (part) return { kind: 'partial', node: part, typed };
  }
  return { kind: 'none' };
}

export type ItemResult =
  | { typed: string; kind: 'hit'; node: GraphNode }
  | { typed: string; kind: 'close' | 'partial'; node: GraphNode }
  | { typed: string; kind: 'other'; node: GraphNode }
  | { typed: string; kind: 'unknown' };

/** Splits a comma, semicolon, newline or "and" separated list. */
export const splitList = (text: string) => text.split(/[,;\n]|\band\b|&/).map((s) => s.trim()).filter(Boolean);

/** Grades each typed item against the expected nodes not yet named. */
export function gradeItems(text: string, expected: GraphNode[], ds: Dataset): ItemResult[] {
  const all = [...ds.nodes.values()];
  const open = [...expected];
  return splitList(text).map((typed): ItemResult => {
    const m = matchAnswer(typed, open, all);
    if (m.kind === 'exact') { open.splice(open.indexOf(m.node), 1); return { typed, kind: 'hit', node: m.node }; }
    if (m.kind === 'close' || m.kind === 'partial') return { typed, kind: m.kind, node: m.node };
    if (m.kind === 'other') return { typed, kind: 'other', node: m.node };
    return { typed, kind: 'unknown' };
  });
}
