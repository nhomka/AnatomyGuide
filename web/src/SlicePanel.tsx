// Slice controls: the plane's axis, level and side, and the cut-face options for Find and Identify.
import { useMemo } from 'react';
import type { Dataset, Layer } from './data';
import { isPin } from './pins';
import { useStore, type LayerMode } from './store';
export { showSolid } from './meshMode';
import { AXES, AXIS_INDEX, AXIS_NAME, type Axis, type Slice } from './slice';
import { CAP_LEGEND, sliceBounds } from './SliceScene';
import { faceTheCut } from './Viewer';

const CUT_SIDE: Record<Axis, [string, string]> = {
  axial: ['Above the plane is cut away', 'Below the plane is cut away'],
  coronal: ['The front is cut away', 'The back is cut away'],
  sagittal: ["The body's left side is cut away", "The body's right side is cut away"],
};
const LEVEL_LABEL: Record<Axis, (p: number) => string> = {
  axial: (p) => `${(p * 100).toFixed(1)} cm up`,
  coronal: (p) => `${Math.abs(p * 100).toFixed(1)} cm ${p >= 0 ? 'in front of' : 'behind'} the origin`,
  sagittal: (p) => (Math.abs(p) < 0.0005 ? 'midline' : `${Math.abs(p * 100).toFixed(1)} cm to the ${p > 0 ? 'left' : 'right'}`),
};

/** A sensible first level for each plane: through the head for the head and neck set. */
function defaultLevel(axis: Axis, b: { min: number[]; max: number[] }) {
  const a = AXIS_INDEX[axis];
  if (axis === 'axial') return b.min[1] < 1.58 && b.max[1] > 1.58 ? 1.58 : Math.round(((b.min[1] + b.max[1]) / 2) * 10000) / 10000;
  if (axis === 'sagittal') return 0;
  return Math.round(((b.min[a] + b.max[a]) / 2) * 10000) / 10000;
}

export function SlicePanel({ ds }: { ds: Dataset }) {
  const slice = useStore((s) => s.slice);
  const behind = useStore((s) => s.sliceBehind);
  const fade = useStore((s) => s.sliceFade);
  const wholeBody = useStore((s) => s.wholeBody);
  const quizOn = useStore((s) => s.sliceQuiz.on && (s.mode === 'quiz' || s.mode === 'identify'));
  const bounds = useMemo(() => sliceBounds(ds, wholeBody), [ds, wholeBody]);
  const set = (p: Partial<Slice>) => { const s = useStore.getState().slice; if (s) useStore.getState().set({ slice: { ...s, ...p } }); };
  const turnOn = (axis: Axis) => useStore.getState().set({ slice: { axis, pos: defaultLevel(axis, bounds), remove: 1 } });
  // Turning the slice on makes the layers with substance solid, so the cut face is filled rather than see-through.
  const start = () => { solidSections(); turnOn('axial'); };
  const a = slice ? AXIS_INDEX[slice.axis] : 1;
  return (
    <div className="panel slicepanel">
      <h2>Slice</h2>
      <label className="clip">
        <input type="checkbox" checked={!!slice} onChange={(e) => (e.target.checked ? start() : useStore.getState().set({ slice: null }))} /> Slice the model
      </label>
      {slice && (
        <>
          <div className="seg axes">
            {AXES.map((ax) => (
              <button key={ax} className={slice.axis === ax ? 'on' : ''} onClick={() => slice.axis !== ax && turnOn(ax)}>{AXIS_NAME[ax]}</button>
            ))}
          </div>
          <input type="range" min={bounds.min[a]} max={bounds.max[a]} step={0.0005} value={slice.pos}
            onChange={(e) => set({ pos: Number(e.target.value) })} aria-label="Plane level" />
          <p className="muted">{AXIS_NAME[slice.axis]} plane, {LEVEL_LABEL[slice.axis](slice.pos)}. {CUT_SIDE[slice.axis][slice.remove === 1 ? 0 : 1]}.</p>
          <div className="actions">
            <button onClick={() => set({ remove: slice.remove === 1 ? -1 : 1 })}>Flip side</button>
            <button onClick={faceTheCut}>Face the cut</button>
          </div>
          <label className="clip">Behind the cut
            <select value={behind} aria-label="Behind the cut" onChange={(e) => useStore.getState().set({ sliceBehind: e.target.value as typeof behind })}>
              <option value="full">Full colour</option>
              <option value="fade">Fade with depth</option>
              <option value="gray">Gray</option>
              <option value="hidden">Hidden (cut face only)</option>
            </select>
          </label>
          {behind === 'fade' && (
            <label className="clip">Fade over {Math.round(fade * 100)} cm
              <input type="range" min={0.005} max={0.3} step={0.005} value={fade} aria-label="Fade depth"
                onChange={(e) => useStore.getState().set({ sliceFade: Number(e.target.value) })} />
            </label>
          )}
          <ul className="legend">
            {CAP_LEGEND.map(([name, c]) => <li key={name}><span style={{ background: c }} />{name}</li>)}
          </ul>
          <p className="hint">Drag the blue frame in the view, or press <b>[</b> and <b>]</b> (with Shift, 1 cm), to move the plane. Click a cut face to see what it is. Only solid layers are capped. These are sections of the 3D model, not a real scan.
            {quizOn && ' Find and Identify set the plane for each question; you can still move it.'}</p>
        </>
      )}
    </div>
  );
}

/** Moves the plane by a step, for the [ and ] keys. */
export function nudgeSlice(ds: Dataset, step: number) {
  const st = useStore.getState();
  if (!st.slice) return;
  const b = sliceBounds(ds, st.wholeBody);
  const a = AXIS_INDEX[st.slice.axis];
  const pos = Math.min(b.max[a], Math.max(b.min[a], st.slice.pos + step));
  st.set({ slice: { ...st.slice, pos: Math.round(pos * 10000) / 10000 } });
}

// Layers a section shows by default: everything with substance, so the cut face is filled.
const SECTION_LAYERS: Layer[] = ['bones', 'muscles', 'nerves', 'brain', 'senses', 'vessels', 'organs'];
function solidSections() {
  const st = useStore.getState();
  const layers = { ...st.layers };
  for (const l of SECTION_LAYERS) layers[l] = 'solid' as LayerMode;
  st.set({ layers, isolated: null });
}

/** Find and Identify: ask on a cut face through the structure instead of on the whole model. */
export function SliceQuizOptions() {
  const sq = useStore((s) => s.sliceQuiz);
  const toggle = (on: boolean) => {
    const st = useStore.getState();
    if (on) { solidSections(); st.set({ sliceQuiz: { ...sq, on: true }, aimToken: st.aimToken + 1 }); } else st.set({ sliceQuiz: { ...sq, on: false }, slice: null });
  };
  return (
    <div className="slicequiz">
      <label><input type="checkbox" checked={sq.on} onChange={(e) => toggle(e.target.checked)} /> On a cut face</label>
      {sq.on && (
        <select value={sq.axis} aria-label="Plane" onChange={(e) => {
          const st = useStore.getState();
          st.set({ sliceQuiz: { ...sq, axis: e.target.value as Axis | 'any' }, aimToken: st.aimToken + 1 });
        }}>
          <option value="any">Any plane</option>
          {AXES.map((a) => <option key={a} value={a}>{AXIS_NAME[a]}</option>)}
        </select>
      )}
      {sq.on && <p className="hint">The plane goes through the structure. Axial cuts are seen from the feet, coronal from the front, sagittal from the left, as scans are shown.</p>}
    </div>
  );
}

/** Structures that can be asked on a cut face: not landmark pins, which have no inside. */
export const hasBody = (ds: Dataset, node: string) => (ds.meshesByNode.get(node) ?? []).some((id) => !isPin(id));

