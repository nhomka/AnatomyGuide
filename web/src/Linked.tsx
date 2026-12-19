// Structure and condition names inside free text (notes for learners, clinical pearls, courses) become links,
// like the names in the relation lists: they select or show the structure on the model.
import { Fragment, type ReactNode } from 'react';
import type { Dataset } from './data';
import { onModel } from './identify';
import { goTo } from './related';

interface Matcher { re: RegExp | null; byName: Map<string, string> }
const cache = new WeakMap<Dataset, Matcher>();

// Names that are also everyday words in notes ("the HPA axis", "the back of the tongue").
const COMMON = new Set(['axis', 'body', 'head', 'neck', 'base', 'root', 'trunk', 'face', 'back', 'heart rate']);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every name and synonym of a structure that can be shown on the model, longest first. */
function matcher(ds: Dataset): Matcher {
  const hit = cache.get(ds);
  if (hit) return hit;
  const byName = new Map<string, string>();
  for (const n of ds.nodes.values()) {
    if (!(n.kind === 'structure' && onModel(ds, n.id)) && n.kind !== 'pathology') continue;
    for (const name of [n.name, ...(n.synonyms ?? [])]) {
      const k = name.toLowerCase();
      // Short abbreviations ("V1", "CNS") read as ordinary text too often to link.
      if (k.length < 4 || COMMON.has(k) || byName.has(k)) continue;
      byName.set(k, n.id);
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  const m = { re: names.length ? new RegExp(`(?<![A-Za-z])(${names.map(escape).join('|')})(?![A-Za-z])`, 'gi') : null, byName };
  cache.set(ds, m);
  return m;
}

/** The structures a text names, in order, each once. */
export function namedIn(ds: Dataset, text: string, self?: string): { start: number; end: number; id: string }[] {
  const { re, byName } = matcher(ds);
  if (!re) return [];
  const out: { start: number; end: number; id: string }[] = [];
  for (const m of text.matchAll(re)) {
    const id = byName.get(m[0].toLowerCase());
    if (id && id !== self) out.push({ start: m.index!, end: m.index! + m[0].length, id });
  }
  return out;
}

/** Text with each structure it names turned into a link. */
export function LinkedText({ ds, text, self }: { ds: Dataset; text: string; self?: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const h of namedIn(ds, text, self)) {
    if (h.start > at) parts.push(text.slice(at, h.start));
    parts.push(<button key={h.start} className="link inline" title={`Show the ${ds.nodes.get(h.id)?.name} on the model`} onClick={() => goTo(ds, h.id)}>{text.slice(h.start, h.end)}</button>);
    at = h.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <Fragment>{parts}</Fragment>;
}
