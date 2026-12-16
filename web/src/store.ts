import { create } from 'zustand';
import { LAYERS, type Layer } from './data';
import type { ConfidenceFilter, Verdict } from './quiz';

export type LayerMode = 'solid' | 'ghost' | 'hidden';

interface QuizState {
  target: string | null;
  verdict: Verdict | null;
  revealed: boolean;
  score: { right: number; tries: number };
  recent: string[];
}

interface State {
  mode: 'explore' | 'quiz';
  layers: Record<Layer, LayerMode>;
  selectedNode: string | null;
  selectedMesh: string | null;
  hoverMesh: string | null;
  focusToken: number; // bump to ask the viewer to frame the selection
  hiddenGroups: string[]; // "layer/group"
  hiddenMeshes: string[];
  isolated: string[] | null; // when set, everything else is ghosted
  filter: ConfidenceFilter;
  quiz: QuizState;
  set: (p: Partial<State>) => void;
  setLayer: (l: Layer, m: LayerMode) => void;
  setQuiz: (p: Partial<QuizState>) => void;
  select: (node: string | null, mesh?: string | null, focus?: boolean) => void;
  hideMeshes: (ids: string[]) => void;
  showAll: () => void;
}

export const DEFAULT_LAYERS: Record<Layer, LayerMode> = {
  bones: 'ghost', muscles: 'solid', nerves: 'solid', brain: 'ghost', senses: 'solid', vessels: 'hidden',
  organs: 'solid', ligaments: 'hidden', lymphatics: 'hidden',
};

export const useStore = create<State>((set, get) => ({
  mode: 'explore',
  layers: { ...DEFAULT_LAYERS },
  selectedNode: null,
  selectedMesh: null,
  hoverMesh: null,
  focusToken: 0,
  hiddenGroups: [],
  hiddenMeshes: [],
  isolated: null,
  filter: 'high+moderate',
  quiz: { target: null, verdict: null, revealed: false, score: { right: 0, tries: 0 }, recent: [] },
  set: (p) => set(p),
  setLayer: (l, m) => set({ layers: { ...get().layers, [l]: m } }),
  setQuiz: (p) => set({ quiz: { ...get().quiz, ...p } }),
  select: (node, mesh = null, focus = false) =>
    set({ selectedNode: node, selectedMesh: mesh, focusToken: focus ? get().focusToken + 1 : get().focusToken }),
  hideMeshes: (ids) => set({ hiddenMeshes: [...new Set([...get().hiddenMeshes, ...ids])], selectedNode: null, selectedMesh: null }),
  showAll: () => set({ hiddenMeshes: [], hiddenGroups: [], isolated: null }),
}));

export const layerList = LAYERS;
