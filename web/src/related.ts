// Showing a linked structure on the model: an answer in Identify, or a structure named in
// the info panel (origin, innervation, branches). Shown in green and framed by the camera.
import type { Dataset, Layer } from './data';
import { onModel } from './identify';
import { useStore } from './store';

const layersOf = (ds: Dataset, meshes: string[]) => [...new Set(meshes.map((m) => ds.meshes.get(m)?.layer).filter((l): l is Layer => !!l))];

/** Shows structures in green, makes sure they can be seen and frames the camera on them. */
export function showOnModel(ds: Dataset, nodes: string[]) {
  const st = useStore.getState();
  const meshes = nodes.flatMap((n) => ds.meshesByNode.get(n) ?? []);
  st.revealLayers(layersOf(ds, meshes));
  st.set({ related: nodes, relatedFocus: nodes, relatedFrom: null, hiddenMeshes: st.hiddenMeshes.filter((m) => !meshes.includes(m)) });
  useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
}

/** Back to the structure being studied. */
export function clearShown() {
  const st = useStore.getState();
  if (!st.related.length && !st.relatedFocus.length) return;
  st.set({ related: [], relatedFocus: [], relatedFrom: null });
  useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
}

/**
 * Follows a link to another structure. In Explore it becomes the selection, with Back to return;
 * while being quizzed the question stays, and the linked structure is shown in green.
 * A feature with no mesh of its own (a foramen) shows the bone it is on.
 */
export function goTo(ds: Dataset, id: string) {
  const st = useStore.getState();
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
  st.select(prev, null, true);
  st.set({ history: st.history.slice(0, -1) });
  const where = onModel(ds, prev);
  if (where?.via) { showOnModel(ds, [where.node]); st.set({ relatedFrom: prev }); }
}
