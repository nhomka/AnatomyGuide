// "Show in context": one structure with everything the dataset links it to. The structure is
// drawn in blue, what it links to in green and labelled with the link, and the rest of the
// model is see-through. Built from the graph alone, so every structure has one. The view it
// replaced is kept, so Esc or "Back to the view" returns to it.
import { edgePhrase, type Dataset, type Layer } from './data';
import { onModel } from './identify';
import { useStore, type LayerMode, type SavedView } from './store';

export interface ContextItem {
  id: string; // the linked node
  at: string | null; // what shows it on the model: itself, the whole it is part of (a foramen's bone), or nothing
  rel: string; // the link, read from the structure in context: "Innervates", "Passes through"
  type: string; // the edge type
}

// Links that say what a structure is grouped under, not what it touches: left out of the view.
const SKIP = new Set(['member_of_system', 'located_in', 'has_function']);
// The order the links are listed in: what a learner asks about first.
const ORDER = ['innervated_by', 'passes_through', 'origin', 'insertion', 'arterial_supply', 'supplied_by', 'venous_drainage', 'drained_by', 'tributary_of',
  'lymphatic_drainage', 'branch_of', 'part_of', 'continuous_with', 'articulates_with', 'affects'];
const rank = (t: string) => { const i = ORDER.indexOf(t); return i < 0 ? ORDER.length : i; };

/** Everything the dataset links a structure (or condition) to, with where each shows on the model. */
export function contextOf(ds: Dataset, id: string): ContextItem[] {
  const rows: (ContextItem & { k: number })[] = [];
  const seen = new Set<string>();
  const add = (other: string, type: string, outgoing: boolean) => {
    const o = ds.nodes.get(other);
    if (!o || other === id || SKIP.has(type) || o.kind === 'system' || o.kind === 'physiology') return;
    const rel = edgePhrase(type, outgoing);
    if (seen.has(`${rel}|${other}`)) return;
    seen.add(`${rel}|${other}`);
    rows.push({ id: other, at: o.kind === 'pathology' ? null : onModel(ds, other)?.node ?? null, rel, type, k: rank(type) * 2 + (outgoing ? 0 : 1) });
  };
  for (const e of ds.out.get(id) ?? []) add(e.to, e.type, true);
  for (const e of ds.in.get(id) ?? []) add(e.from, e.type, false);
  return rows.sort((a, b) => a.k - b.k).map(({ k: _k, ...r }) => r); // eslint-disable-line @typescript-eslint/no-unused-vars
}

/** What stands for the structure itself on the model: its own meshes, or the whole it is part of. */
export function selfOnModel(ds: Dataset, id: string): string | null {
  return ds.nodes.get(id)?.kind === 'pathology' ? null : onModel(ds, id)?.node ?? null;
}

/** Linked structures with a model of their own, shown in green: each once, and not the structure itself. */
export function shownNodes(ds: Dataset, id: string, items: ContextItem[]): string[] {
  const self = selfOnModel(ds, id);
  // A structure compared with this one is green even when drawn as its whole.
  return [...new Set(items.filter((i) => (i.at === i.id || i.type === 'compare') && i.at && i.at !== self).map((i) => i.at!))];
}

/**
 * Wholes that stand in for linked features with no model of their own (the occipital bone for the
 * hypoglossal canal): drawn solid and labelled with the feature, but not in green, so a whole skull
 * doesn't light up for one landmark on it.
 */
export function standInNodes(ds: Dataset, id: string, items: ContextItem[]): string[] {
  const self = selfOnModel(ds, id);
  const green = new Set(shownNodes(ds, id, items));
  return [...new Set(items.map((i) => i.at).filter((n): n is string => !!n && n !== self && !green.has(n)))];
}

/** Items grouped by their link, in list order. */
export function groupItems(items: ContextItem[]): [string, ContextItem[]][] {
  const g = new Map<string, ContextItem[]>();
  for (const i of items) g.set(i.rel, [...(g.get(i.rel) ?? []), i]);
  return [...g];
}

function snapshot(): SavedView {
  const { layers, hiddenGroups, hiddenMeshes, isolated, preset, wholeBody } = useStore.getState();
  return { layers: { ...layers }, hiddenGroups, hiddenMeshes, isolated, preset, wholeBody };
}

/**
 * Sets up the view for `id` in context. Showing another structure's context from one keeps the
 * first view to return to. With `compare`, the view is the structure beside one it gets mixed up with.
 */
export function showContext(ds: Dataset, id: string, compare?: string) {
  const st = useStore.getState();
  if (!ds.nodes.has(id)) return;
  const items: ContextItem[] = compare ? [{ id: compare, at: onModel(ds, compare)?.node ?? null, rel: 'Mixed up with', type: 'compare' }] : contextOf(ds, id);
  const selfAt = selfOnModel(ds, id);
  const green = shownNodes(ds, id, items);
  const standIns = standInNodes(ds, id, items);
  const self = selfAt ? ds.meshesByNode.get(selfAt) ?? [] : [];
  const all = [...new Set([...self, ...[...green, ...standIns].flatMap((n) => ds.meshesByNode.get(n) ?? [])])];
  const saved = st.context?.saved ?? snapshot();
  const trail = st.context && (st.context.node !== id || st.context.compare) && !compare ? [...st.context.trail, st.context.node].slice(-30) : st.context?.trail ?? [];
  // Every layer something in the view is on is drawn solid; isolation makes the rest see-through.
  const layers: Record<Layer, LayerMode> = { ...st.layers };
  const groups = new Set<string>();
  for (const m of all) { const info = ds.meshes.get(m); if (!info) continue; layers[info.layer] = 'solid'; groups.add(`${info.layer}/${info.group}`); }
  const inView = new Set(all);
  // What this view changes, so leaving undoes only that and keeps anything changed meanwhile.
  const prev = st.context?.added ?? { layers: [], groups: [], meshes: [] };
  const added = {
    layers: [...new Set([...prev.layers, ...(Object.keys(layers) as Layer[]).filter((l) => layers[l] !== st.layers[l])])],
    groups: [...new Set([...prev.groups, ...st.hiddenGroups.filter((g) => groups.has(g))])],
    meshes: [...new Set([...prev.meshes, ...st.hiddenMeshes.filter((m) => inView.has(m))])],
  };
  st.set({
    layers,
    hiddenGroups: st.hiddenGroups.filter((g) => !groups.has(g)),
    hiddenMeshes: st.hiddenMeshes.filter((m) => !inView.has(m)),
    isolated: all,
    related: green,
    // The camera frames the structure and what is in green; whole bones standing in for a landmark only when nothing else is shown.
    relatedFocus: [...(selfAt ? [selfAt] : []), ...(green.length || selfAt ? green : standIns)],
    relatedFrom: null,
    context: { node: id, self, items, saved, added, trail, ...(compare ? { compare } : {}) },
  });
  useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
}

/**
 * Leaves the context view: undoes only what it changed (the layers it made solid, the groups
 * and meshes it unhid, the see-through rest), so anything else changed meanwhile stays, and
 * the camera stays where it is.
 */
export function exitContext() {
  const st = useStore.getState();
  const c = st.context;
  if (!c) return;
  const layers = { ...st.layers };
  for (const l of c.added.layers) if (layers[l] === 'solid') layers[l] = c.saved.layers[l];
  st.set({
    layers,
    hiddenGroups: [...new Set([...st.hiddenGroups, ...c.added.groups])],
    hiddenMeshes: [...new Set([...st.hiddenMeshes, ...c.added.meshes])],
    isolated: c.saved.isolated,
    wholeBody: c.saved.wholeBody,
    context: null, related: [], relatedFocus: [], relatedFrom: null,
  });
}

/**
 * Follows a link from the context view: the linked structure's context is shown next.
 * In Explore it becomes the selection; while quizzed it opens beside the question.
 */
export function walkContext(ds: Dataset, id: string) {
  const st = useStore.getState();
  if (st.mode === 'explore') {
    st.select(id, null, false);
    st.set({ history: [] });
  } else {
    const target = st.mode === 'quiz' ? st.quiz.target : st.identify.target;
    st.set({ peek: id === target ? null : id });
  }
  showContext(ds, id);
}

/** Back to the structure whose context was shown before this one. */
export function contextBack(ds: Dataset) {
  const st = useStore.getState();
  const c = st.context;
  const prev = c?.trail[c.trail.length - 1];
  if (!c || !prev) return;
  // Marked as already there, so walking to it adds nothing to the trail.
  st.set({ context: { ...c, trail: c.trail.slice(0, -1), node: prev } });
  walkContext(ds, prev);
}

// Leaving a mode leaves its context view too.
useStore.subscribe((s, prev) => { if (s.context && s.mode !== prev.mode) exitContext(); });
