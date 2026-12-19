// Going back to where you were: every jump to another mode (the nav buttons, Compare or a
// drill from Progress, a click on the model from Progress) saves the place it left, and
// "Back" returns to it: the mode, the selection and its link trail, an open condition and a
// Show in context or Compare view. Each mode's panel also stays mounted while hidden, so its
// scroll position and half-answered question are still there.
import type { Dataset } from './data';
import { useStore, type Mode } from './store';
import { exitContext, showContext } from './context';

export interface Place {
  mode: Mode;
  selectedNode: string | null;
  selectedMesh: string | null;
  history: string[];
  peek: string | null;
  context: { node: string; compare?: string } | null;
}

const MODE_NAME: Record<Mode, string> = { explore: 'Explore', quiz: 'Find the structure', identify: 'Identify', progress: 'Progress' };

function here(): Place {
  const s = useStore.getState();
  return {
    mode: s.mode, selectedNode: s.selectedNode, selectedMesh: s.selectedMesh, history: s.history, peek: s.peek,
    context: s.context ? { node: s.context.node, ...(s.context.compare ? { compare: s.context.compare } : {}) } : null,
  };
}

/** What the Back button says: the mode, and the structure or comparison that was open there. */
export function placeLabel(ds: Dataset, p: Place): string {
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  if (p.context?.compare) return `${name(p.context.node)} vs ${name(p.context.compare)}`;
  if (p.mode === 'explore' && (p.context?.node ?? p.selectedNode)) return name((p.context?.node ?? p.selectedNode)!);
  return MODE_NAME[p.mode];
}

const same = (a: Place, b: Place) => a.mode === b.mode && a.selectedNode === b.selectedNode && a.peek === b.peek
  && a.context?.node === b.context?.node && a.context?.compare === b.context?.compare;

/** Saves the current place, before a jump away from it. */
export function savePlace() {
  const st = useStore.getState();
  const p = here();
  const top = st.places[st.places.length - 1];
  if (top && same(top, p)) return;
  st.set({ places: [...st.places, p].slice(-30) });
}

/** Switches mode, saving the place left so Back can return to it. */
export function switchMode(mode: Mode, extra: Partial<ReturnType<typeof useStore.getState>> = {}) {
  const st = useStore.getState();
  if (st.mode === mode && !Object.keys(extra).length) return;
  savePlace();
  st.set({ ...extra, mode });
}

/** Back to the last place saved. */
export function backPlace(ds: Dataset) {
  const st = useStore.getState();
  const p = st.places[st.places.length - 1];
  if (!p) return;
  st.set({ places: st.places.slice(0, -1) });
  if (st.context) exitContext();
  st.set({ mode: p.mode });
  st.select(p.selectedNode, p.selectedMesh, false);
  st.set({ history: p.history, peek: p.peek });
  if (p.context) showContext(ds, p.context.node, p.context.compare);
}

/**
 * Leaves a Show in context or Compare view (Esc, or its Back button). One opened from
 * another mode (Compare from Progress) goes back there; otherwise the view is put back as it was.
 */
export function leaveContext(ds: Dataset) {
  const c = useStore.getState().context;
  if (!c) return;
  exitContext();
  if (c.returns) backPlace(ds);
}
