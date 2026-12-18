// Setting up the model for one quiz question, and taking it down again before the next.
// A question may need a layer or group the current view doesn't show (an artery while
// studying the orbit). Only what that question needs is added, and it is removed again
// before the next question, so the view stays the one the topic or the learner chose.
import type { Dataset, Layer } from './data';
import { useStore, type LayerMode } from './store';

/** What one question added to the view, so it can be undone. */
export interface QuizDelta {
  layers: Partial<Record<Layer, { from: LayerMode; to: LayerMode }>>;
  hidMeshes: string[]; // meshes hidden so only the topic's structures of a newly shown layer appear
  hidGroups: string[]; // groups hidden so only the target's group of a newly shown layer appears
  shownGroups: string[]; // groups the view hid that the target is in
  shownMeshes: string[]; // the target's own meshes the view hid
}

/** Takes away what the last question added, where the learner hasn't changed it since. */
export function undoQuizView() {
  const st = useStore.getState();
  const d = st.quizDelta;
  if (!d) return;
  const layers = { ...st.layers };
  for (const [l, c] of Object.entries(d.layers) as [Layer, { from: LayerMode; to: LayerMode }][]) if (layers[l] === c.to) layers[l] = c.from;
  const hm = new Set(d.hidMeshes);
  const hg = new Set(d.hidGroups);
  st.set({
    layers,
    hiddenMeshes: [...new Set([...st.hiddenMeshes.filter((m) => !hm.has(m)), ...d.shownMeshes])],
    hiddenGroups: [...new Set([...st.hiddenGroups.filter((g) => !hg.has(g)), ...d.shownGroups])],
    quizDelta: null,
  });
}

/**
 * Makes the target visible (solid, so it can be clicked in Find; at least ghosted in Identify).
 * A layer the view had off comes on showing only the study topic's structures, or with no
 * topic only the target's own group, rather than everything in it.
 */
export function applyQuizView(ds: Dataset, target: string, scope: Set<string> | null, solid: boolean) {
  undoQuizView();
  const st = useStore.getState();
  const ids = ds.meshesByNode.get(target) ?? [];
  const idSet = new Set(ids);
  const d: QuizDelta = { layers: {}, hidMeshes: [], hidGroups: [], shownGroups: [], shownMeshes: [] };
  const layers = { ...st.layers };
  let hiddenMeshes = [...st.hiddenMeshes];
  let hiddenGroups = [...st.hiddenGroups];
  const targetGroups = new Set(ids.map((id) => ds.meshes.get(id)).filter((m) => !!m).map((m) => `${m!.layer}/${m!.group}`));
  const targetLayers = new Set(ids.map((id) => ds.meshes.get(id)?.layer).filter((l): l is Layer => !!l));
  for (const l of targetLayers) {
    const from = layers[l];
    const to: LayerMode = solid ? 'solid' : from === 'hidden' ? 'ghost' : from;
    if (from === to) continue;
    layers[l] = to;
    d.layers[l] = { from, to };
    // The layer was off or see-through: bring on only what belongs to this study, not all of it.
    if (scope) {
      for (const m of ds.meshes.values()) {
        if (m.layer !== l || idSet.has(m.id) || hiddenMeshes.includes(m.id)) continue;
        const node = ds.meshLinks.get(m.id)?.node;
        if (!node || !scope.has(node)) { hiddenMeshes.push(m.id); d.hidMeshes.push(m.id); }
      }
    } else if (from === 'hidden') {
      for (const g of ds.groups.get(l) ?? []) {
        const key = `${l}/${g}`;
        if (!targetGroups.has(key) && !hiddenGroups.includes(key)) { hiddenGroups.push(key); d.hidGroups.push(key); }
      }
    }
  }
  for (const g of targetGroups) {
    if (!hiddenGroups.includes(g)) continue;
    d.shownGroups.push(g);
    hiddenGroups = hiddenGroups.filter((x) => x !== g);
    // A group the view had hidden: with a topic, only the topic's structures in it come back.
    if (scope) for (const m of ds.meshes.values()) {
      if (`${m.layer}/${m.group}` !== g || idSet.has(m.id) || hiddenMeshes.includes(m.id)) continue;
      const node = ds.meshLinks.get(m.id)?.node;
      if (!node || !scope.has(node)) { hiddenMeshes.push(m.id); d.hidMeshes.push(m.id); }
    }
  }
  for (const id of ids) if (hiddenMeshes.includes(id)) { d.shownMeshes.push(id); hiddenMeshes = hiddenMeshes.filter((x) => x !== id); }
  st.set({ layers, hiddenMeshes, hiddenGroups, isolated: null, quizDelta: d });
}
