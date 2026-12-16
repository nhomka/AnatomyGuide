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
  filter: ConfidenceFilter;
  quiz: QuizState;
  set: (p: Partial<State>) => void;
  setLayer: (l: Layer, m: LayerMode) => void;
  setQuiz: (p: Partial<QuizState>) => void;
  select: (node: string | null, mesh?: string | null, focus?: boolean) => void;
}

export const DEFAULT_LAYERS: Record<Layer, LayerMode> = {
  bones: 'ghost', muscles: 'solid', nerves: 'solid', vessels: 'hidden',
  organs: 'solid', ligaments: 'hidden', lymphatics: 'hidden',
};

export const useStore = create<State>((set, get) => ({
  mode: 'explore',
  layers: { ...DEFAULT_LAYERS },
  selectedNode: null,
  selectedMesh: null,
  hoverMesh: null,
  focusToken: 0,
  filter: 'high+moderate',
  quiz: { target: null, verdict: null, revealed: false, score: { right: 0, tries: 0 }, recent: [] },
  set: (p) => set(p),
  setLayer: (l, m) => set({ layers: { ...get().layers, [l]: m } }),
  setQuiz: (p) => set({ quiz: { ...get().quiz, ...p } }),
  select: (node, mesh = null, focus = false) =>
    set({ selectedNode: node, selectedMesh: mesh, focusToken: focus ? get().focusToken + 1 : get().focusToken }),
}));

export const layerList = LAYERS;
