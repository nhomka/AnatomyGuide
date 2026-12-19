// Confusion pairs: structures a learner mixes up, found in the answer log (a wrong click in
// Find, a wrong name in Identify), and what tells the two apart in the dataset.
import { attrValue, edgePhrase, type Dataset } from './data';
import type { Answer } from './progress';

export interface Confusion {
  a: string; // the two structures, a < b
  b: string;
  count: number; // times one was taken for the other
  last: number; // the latest mix-up
  cleared: boolean; // both answered right twice since the latest mix-up
}

/** Answers right since the latest mix-up that clear a pair, for each of its two structures. */
export const CLEAR_AFTER = 2;

/** The structure a logged wrong answer stands for: a node id, or the node a clicked mesh belongs to. */
export function wrongNode(ds: Dataset, wrong: string): string | null {
  if (ds.nodes.has(wrong)) return wrong;
  return ds.meshLinks.get(wrong)?.node ?? null;
}

/** Every pair of structures mixed up in the log, most-confused active pairs first. */
export function confusions(log: Answer[], resolve: (wrong: string) => string | null): Confusion[] {
  const pairs = new Map<string, Confusion>();
  for (const x of log) {
    if (!x.wrong || (x.kind !== 'find' && x.kind !== 'name')) continue;
    const other = resolve(x.wrong);
    if (!other || other === x.node) continue;
    const [a, b] = x.node < other ? [x.node, other] : [other, x.node];
    const p = pairs.get(`${a}|${b}`) ?? { a, b, count: 0, last: 0, cleared: false };
    p.count++;
    p.last = Math.max(p.last, x.t);
    pairs.set(`${a}|${b}`, p);
  }
  // A pair is cleared once both structures have been answered right twice since it was last mixed up.
  for (const p of pairs.values()) {
    const right = (n: string) => log.filter((x) => x.node === n && x.t > p.last && x.score >= 1 && (x.kind === 'find' || x.kind === 'name')).length;
    p.cleared = right(p.a) >= CLEAR_AFTER && right(p.b) >= CLEAR_AFTER;
  }
  return [...pairs.values()].sort((x, y) => Number(x.cleared) - Number(y.cleared) || y.count - x.count || y.last - x.last);
}

/** Active mix-ups involving one structure, with the other structure of each. */
export function mixupsOf(all: Confusion[], node: string): { other: string; c: Confusion }[] {
  return all.filter((c) => !c.cleared && (c.a === node || c.b === node)).map((c) => ({ other: c.a === node ? c.b : c.a, c }));
}

export interface CompareRow { label: string; a: string[]; b: string[]; same: boolean }

// Links that tell two structures apart, in the order they are compared.
const EDGES = ['innervated_by', 'arterial_supply', 'supplied_by', 'venous_drainage', 'origin', 'insertion', 'passes_through', 'branch_of', 'part_of', 'tributary_of', 'lymphatic_drainage', 'member_of_system'];

/** A side-by-side of what the dataset says about two structures: rows where they differ first. */
export function compareRows(ds: Dataset, a: string, b: string): CompareRow[] {
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  const links = (id: string, type: string) => (ds.out.get(id) ?? []).filter((e) => e.type === type).map((e) => name(e.to)).sort();
  const rows: CompareRow[] = [];
  const add = (label: string, x: string[], y: string[]) => {
    if (!x.length && !y.length) return;
    rows.push({ label, a: x, b: y, same: x.join('|') === y.join('|') });
  };
  const na = ds.nodes.get(a);
  const nb = ds.nodes.get(b);
  add('Kind', [na?.subtype?.replace(/_/g, ' ') ?? ''].filter(Boolean), [nb?.subtype?.replace(/_/g, ' ') ?? ''].filter(Boolean));
  for (const t of EDGES) add(edgePhrase(t, true), links(a, t), links(b, t));
  // Branches and what passes through: the other direction of the same links.
  for (const t of ['branch_of', 'passes_through', 'innervated_by']) add(edgePhrase(t, false), (ds.in.get(a) ?? []).filter((e) => e.type === t).map((e) => name(e.from)).sort(), (ds.in.get(b) ?? []).filter((e) => e.type === t).map((e) => name(e.from)).sort());
  // Short facts (action, modality, cranial nerve number); long notes are left to the info panel.
  const facts = (n: typeof na) => new Map((n?.attributes ?? []).map((x) => [x.key, attrValue(x.value)] as const).filter(([, v]) => v.length <= 160));
  const fa = facts(na);
  const fb = facts(nb);
  for (const k of new Set([...fa.keys(), ...fb.keys()])) {
    const label = k.replace(/_/g, ' ');
    add(label[0].toUpperCase() + label.slice(1), fa.has(k) ? [fa.get(k)!] : [], fb.has(k) ? [fb.get(k)!] : []);
  }
  // Differences first; what they share after, since a shared nerve or system is why they get mixed up.
  // A shared kind ("muscle") says nothing worth listing.
  return [...rows.filter((r) => !r.same), ...rows.filter((r) => r.same && r.label !== 'Kind')];
}
