// Showing a linked structure on the model: an answer in Identify, or a structure named in
// the info panel (origin, innervation, branches). Shown in green and framed by the camera.
import type { Dataset, Layer } from './data';
import { onModel } from './identify';
import { useStore } from './store';
import { exitContext, walkContext } from './context';

const layersOf = (ds: Dataset, meshes: string[]) => [...new Set(meshes.map((m) => ds.meshes.get(m)?.layer).filter((l): l is Layer => !!l))];

/** Shows structures in green, makes sure they can be seen and frames the camera on them. */
export function showOnModel(ds: Dataset, nodes: string[]) {
  exitContext();
  const st = useStore.getState();
  const meshes = nodes.flatMap((n) => ds.meshesByNode.get(n) ?? []);
  st.revealLayers(layersOf(ds, meshes));
  st.set({ related: nodes, relatedFocus: nodes, relatedFrom: null, hiddenMeshes: st.hiddenMeshes.filter((m) => !meshes.includes(m)) });
  useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
}

/** Back to the structure being studied. */
export function clearShown() {
  exitContext();
  const st = useStore.getState();
  if (st.peek) st.set({ peek: null });
  if (!st.related.length && !st.relatedFocus.length) return;
  st.set({ related: [], relatedFocus: [], relatedFrom: null });
  useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
}

/** A condition has no model of its own: it is shown as the structures it affects that are on the model. */
export function affectedOnModel(ds: Dataset, id: string): string[] {
  if (ds.nodes.get(id)?.kind !== 'pathology') return [];
  const out = new Set<string>();
  for (const e of ds.out.get(id) ?? []) if (e.type === 'affects') { const w = onModel(ds, e.to); if (w) out.add(w.node); }
  return [...out];
}

/** Can a link to this node do something: show a structure, or open a condition? */
export const canGo = (ds: Dataset, id: string) => !!onModel(ds, id) || ds.nodes.get(id)?.kind === 'pathology';

/**
 * Follows a link to another structure. In Explore it becomes the selection, with Back to return;
 * while being quizzed the question stays, and the linked structure is shown in green.
 * A feature with no mesh of its own (a foramen) shows the bone it is on.
 */
export function goTo(ds: Dataset, id: string) {
  const st = useStore.getState();
  // In the context view a link shows the linked structure's context.
  if (st.context) { walkContext(ds, id); return; }
  const affected = affectedOnModel(ds, id);
  if (ds.nodes.get(id)?.kind === 'pathology') {
    // A condition opens in Explore (with Back) and shows what it affects in green.
    if (st.mode === 'explore') {
      const from = st.selectedNode;
      st.select(id, null, false);
      if (from && from !== id) st.set({ history: [...st.history, from].slice(-30) });
    } else st.set({ peek: id }); // while quizzed it opens beside the question
    if (affected.length) showOnModel(ds, affected);
    return;
  }
  const where = onModel(ds, id);
  if (st.mode === 'explore') {
    const from = st.selectedNode;
    st.revealLayers(layersOf(ds, ds.meshesByNode.get(where?.node ?? id) ?? []));
    st.select(id, null, !where?.via);
    if (from && from !== id) st.set({ history: [...st.history, from].slice(-30) });
    if (where?.via) { showOnModel(ds, [where.node]); st.set({ relatedFrom: id }); }
    return;
  }
  if (where) { showOnModel(ds, [where.node]); if (where.via) st.set({ relatedFrom: id }); }
}

/** Explore: back to the structure the last link was followed from. */
export function goBack(ds: Dataset) {
  const st = useStore.getState();
  const prev = st.history[st.history.length - 1];
  if (!prev) return;
  const affected = affectedOnModel(ds, prev);
  st.select(prev, null, !affected.length);
  st.set({ history: st.history.slice(0, -1) });
  if (affected.length) { showOnModel(ds, affected); return; }
  const where = onModel(ds, prev);
  if (where?.via) { showOnModel(ds, [where.node]); st.set({ relatedFrom: prev }); }
}
