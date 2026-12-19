import { create } from 'zustand';
import { LAYERS, type Layer, type Sex } from './data';
import type { Pin, Pins } from './pins';
import type { ConfidenceFilter, Verdict } from './quiz';
import type { StudySet } from './topics';
import type { Axis, Slice } from './slice';

export type LayerMode = 'solid' | 'ghost' | 'hidden';

interface QuizState {
  target: string | null;
  verdict: Verdict | null;
  revealed: boolean;
  score: { right: number; tries: number };
  recent: string[];
  shownAt: number; // when the current question appeared, for answer timing
}

export interface IdentifyState {
  target: string | null;
  recent: string[];
  shownAt: number;
  score: { points: number; max: number };
}

export interface ReviewSession { last: string | null; done: boolean; isNew: boolean; count: number }

/** The view a "Show in context" replaced, to go back to. */
export interface SavedView { layers: Record<Layer, LayerMode>; hiddenGroups: string[]; hiddenMeshes: string[]; isolated: string[] | null; preset: string | null; wholeBody: boolean }

/** "Show in context": a structure with everything the dataset links it to. */
export interface ContextView {
  node: string;
  self: string[]; // the structure's own meshes (or, for a feature with none, the bone it is on)
  items: import('./context').ContextItem[];
  saved: SavedView; // the view before it, for what isn't tracked in `added`
  added: { layers: Layer[]; groups: string[]; meshes: string[] }; // layers it made solid, groups and meshes it unhid: only these are undone
  trail: string[]; // structures whose context was shown before this one, for Back
  returns?: boolean; // opened from another mode (Compare from Progress): leaving it goes back there
  compare?: string; // set when this is a side-by-side with a structure it gets mixed up with
}

export type Mode = 'explore' | 'quiz' | 'identify' | 'progress';

interface State {
  mode: Mode;
  layers: Record<Layer, LayerMode>;
  wholeBody: boolean; // load the rest of the body (body-* model files)
  sex: Sex; // which pelvis the body shows: Z-Anatomy's male one, or the fitted HRA female one
  selectedNode: string | null;
  selectedMesh: string | null;
  hoverMesh: string | null;
  focusToken: number; // bump to ask the viewer to frame the selection
  hiddenGroups: string[]; // "layer/group"
  hiddenMeshes: string[];
  isolated: string[] | null; // when set, everything else is ghosted
  slice: Slice | null; // cutting plane through the model: everything on its cut-away side is hidden and the cut faces are capped
  sliceQuiz: { on: boolean; axis: Axis | 'any' }; // Find and Identify ask on a cut face through the structure
  sliceBehind: 'full' | 'fade' | 'gray' | 'hidden'; // how the model behind the cut face is drawn
  sliceFade: number; // metres behind the plane over which 'fade' fades the model out
  sliceMiss: string | null; // a quiz target whose meshes give no closed cut face anywhere, so it is skipped
  aimToken: number; // bump to move the plane through the current Find or Identify structure
  capsVersion: number; // bumped when the cut faces are rebuilt, so they get styled
  preset: string | null;
  myLabels: Record<string, string>;
  myPins: Pins; // landmark pins placed in this browser; not yet in the repo
  myMeshReviews: Record<string, import('./data').MeshReview>; // mesh label reviews made in this browser; not yet in the repo
  placing: string | null; // node id whose pin the next click on a bone places
  pinNotice: string | null; // feedback on the last pin placed // piece labels typed in this browser, by pieceKey; not yet in the repo
  filter: ConfidenceFilter;
  studySet: StudySet; // the topic or drill list the quiz modes ask from; null = everything
  masteryMap: boolean; // tint the model by how well each structure is known
  related: string[]; // structures shown on the model in green (a linked answer or fact)
  relatedFocus: string[]; // what the camera frames on the next focus, when set
  relatedFrom: string | null; // the linked structure clicked, when what is shown is the bone it is on
  history: string[];
  quizDelta: import('./quizView').QuizDelta | null; // what the current quiz question added to the view
 // Explore: structures visited through links, for Back
  modelsLoaded: number; // bumped when a model file finishes loading, so it gets styled
  quiz: QuizState;
  identify: IdentifyState;
  context: ContextView | null; // "Show in context", while it is on
  places: import('./nav').Place[]; // places left by a jump to another mode, for Back
  wrongFlash: string | null; // Find: the mesh just clicked wrongly, tinted red for a moment
  peek: string | null; // a condition opened from a quiz question, shown beside it
  review: ReviewSession | null; // the daily review, while it runs: it drives the Find and Identify modes
  set: (p: Partial<State>) => void;
  setLayer: (l: Layer, m: LayerMode) => void;
  revealLayers: (layers: Layer[]) => void;
  setQuiz: (p: Partial<QuizState>) => void;
  setIdentify: (p: Partial<IdentifyState>) => void;
  select: (node: string | null, mesh?: string | null, focus?: boolean) => void;
  hideMeshes: (ids: string[]) => void;
  hideUndo: string[][]; // each hide, newest last, so Ctrl+Z can bring the last one back
  undoHide: () => void;
  showAll: () => void;
  unhide: (id: string) => void;
  setMyLabel: (key: string, label: string) => void;
  setMyPin: (node: string, side: string, pin: Pin | null) => void;
  setMyMeshReview: (node: string, r: import('./data').MeshReview | null) => void;
}

const LABELS_KEY = 'ag-piece-labels-v1';
const PINS_KEY = 'ag-landmark-pins-v1';
const REVIEWS_KEY = 'ag-mesh-reviews-v1';
function loadMyReviews(): Record<string, import('./data').MeshReview> {
  try { return JSON.parse(localStorage.getItem(REVIEWS_KEY) ?? '{}'); } catch { return {}; }
}
function loadMyPins(): Pins {
  try { return JSON.parse(localStorage.getItem(PINS_KEY) ?? '{}'); } catch { return {}; }
}
function loadMyLabels(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(LABELS_KEY) ?? '{}'); } catch { return {}; }
}

export const DEFAULT_LAYERS: Record<Layer, LayerMode> = {
  landmarks: 'solid',
  bones: 'ghost', muscles: 'solid', nerves: 'solid', brain: 'ghost', senses: 'solid', vessels: 'hidden',
  organs: 'solid', ligaments: 'hidden', lymphatics: 'hidden',
};

export const useStore = create<State>((set, get) => ({
  mode: 'explore',
  layers: { ...DEFAULT_LAYERS },
  wholeBody: false,
  sex: 'male',
  selectedNode: null,
  selectedMesh: null,
  hoverMesh: null,
  focusToken: 0,
  hiddenGroups: [],
  hiddenMeshes: [],
  isolated: null,
  slice: null,
  sliceQuiz: { on: false, axis: 'any' },
  sliceMiss: null,
  sliceBehind: 'full',
  sliceFade: 0.04,
  capsVersion: 0,
  aimToken: 0,
  preset: null,
  myLabels: loadMyLabels(),
  myPins: loadMyPins(),
  myMeshReviews: loadMyReviews(),
  placing: null,
  pinNotice: null,
  filter: 'high+moderate',
  studySet: null,
  masteryMap: false,
  related: [],
  relatedFocus: [],
  relatedFrom: null,
  history: [],
  quizDelta: null,
  modelsLoaded: 0,
  quiz: { target: null, verdict: null, revealed: false, score: { right: 0, tries: 0 }, recent: [], shownAt: 0 },
  identify: { target: null, recent: [], score: { points: 0, max: 0 }, shownAt: 0 },
  review: null,
  context: null,
  places: [],
  wrongFlash: null,
  peek: null,
  set: (p) => set(p),
  setLayer: (l, m) => set({ layers: { ...get().layers, [l]: m } }),
  setQuiz: (p) => set({ quiz: { ...get().quiz, ...p } }),
  setIdentify: (p) => set({ identify: { ...get().identify, ...p } }),
  select: (node, mesh = null, focus = false) =>
    set({ selectedNode: node, selectedMesh: mesh, related: [], relatedFocus: [], relatedFrom: null, focusToken: focus ? get().focusToken + 1 : get().focusToken }),
  revealLayers: (layers) => {
    // A hidden layer's model may not be loaded at all: ghost it so the highlighted structure can show.
    const cur = { ...get().layers };
    let changed = false;
    for (const l of layers) if (cur[l] === 'hidden') { cur[l] = 'ghost'; changed = true; }
    if (changed) set({ layers: cur });
  },
  hideMeshes: (ids) => {
    const added = ids.filter((id) => !get().hiddenMeshes.includes(id));
    set({ hiddenMeshes: [...new Set([...get().hiddenMeshes, ...ids])], selectedNode: null, selectedMesh: null,
      hideUndo: added.length ? [...get().hideUndo, added].slice(-50) : get().hideUndo });
  },
  hideUndo: [],
  undoHide: () => {
    // Hides already undone some other way (Esc, a view) are skipped.
    const stack = [...get().hideUndo];
    while (stack.length && !stack[stack.length - 1].some((m) => get().hiddenMeshes.includes(m))) stack.pop();
    const last = stack.pop();
    set({ hideUndo: stack, ...(last ? { hiddenMeshes: get().hiddenMeshes.filter((m) => !last.includes(m)) } : {}) });
  },
  showAll: () => set({ hiddenMeshes: [], hiddenGroups: [], isolated: null, slice: null, hideUndo: [] }),
  unhide: (id) => set({ hiddenMeshes: get().hiddenMeshes.filter((m) => m !== id) }),
  setMyLabel: (key, label) => {
    const myLabels = { ...get().myLabels };
    if (label.trim()) myLabels[key] = label.trim(); else delete myLabels[key];
    try { localStorage.setItem(LABELS_KEY, JSON.stringify(myLabels)); } catch { /* storage may be unavailable */ }
    set({ myLabels });
  },
  setMyMeshReview: (node, r) => {
    const myMeshReviews = { ...get().myMeshReviews };
    if (r) myMeshReviews[node] = r; else delete myMeshReviews[node];
    try { localStorage.setItem(REVIEWS_KEY, JSON.stringify(myMeshReviews)); } catch { /* storage may be unavailable */ }
    set({ myMeshReviews });
  },
  setMyPin: (node, side, pin) => {
    const myPins: Pins = { ...get().myPins, [node]: { ...get().myPins[node] } };
    if (pin) myPins[node][side] = pin; else delete myPins[node][side];
    if (!Object.keys(myPins[node]).length) delete myPins[node];
    try { localStorage.setItem(PINS_KEY, JSON.stringify(myPins)); } catch { /* storage may be unavailable */ }
    set({ myPins });
  },
}));

export const layerList = LAYERS;
