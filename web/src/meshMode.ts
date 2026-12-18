import type { Dataset, Layer } from './data';
import { useStore, type LayerMode } from './store';

/** How one mesh is drawn now: its layer's mode, overridden by hidden groups, hidden meshes and isolation. */
export function meshMode(ds: Dataset, id: string, layer: Layer): LayerMode {
  const st = useStore.getState();
  const lm = st.layers[layer];
  if (lm === 'hidden') return 'hidden';
  if (st.hiddenMeshes.includes(id)) return 'hidden';
  const group = ds.meshes.get(id)?.group;
  if (group && st.hiddenGroups.includes(`${layer}/${group}`)) return 'hidden';
  if (st.isolated && !st.isolated.includes(id)) return 'ghost';
  return lm;
}

/** True while Find or Identify asks on a cut face. */
export function sliceQuizActive(): boolean {
  const st = useStore.getState();
  return st.sliceQuiz.on && (st.mode === 'quiz' || st.mode === 'identify');
}

/** Makes a structure's layers solid and its meshes shown, so it gets a cut face. */
export function showSolid(ds: Dataset, ids: string[]) {
  const st = useStore.getState();
  const layers = { ...st.layers };
  const groups = new Set<string>();
  for (const id of ids) { const m = ds.meshes.get(id); if (!m) continue; layers[m.layer] = 'solid'; groups.add(`${m.layer}/${m.group}`); }
  st.set({ layers, hiddenGroups: st.hiddenGroups.filter((g) => !groups.has(g)), hiddenMeshes: st.hiddenMeshes.filter((m) => !ids.includes(m)), isolated: null });
}
