// Confusion pairs in the app: the side-by-side compare, the line after a question that names
// a known mix-up, and the Progress list of mix-ups to drill.
import { useMemo } from 'react';
import type { Dataset } from './data';
import { useStore, type Mode } from './store';
import { useStudy } from './study';
import { compareRows, confusions, mixupsOf, wrongNode, CLEAR_AFTER, type Confusion } from './confusions';
import { exitContext, showContext } from './context';
import { clearShown } from './related';
import { leaveContext, placeLabel, savePlace } from './nav';

export function useConfusions(ds: Dataset): Confusion[] {
  const log = useStudy((s) => s.log);
  return useMemo(() => confusions(log, (w) => wrongNode(ds, w)), [log, ds]);
}

const ago = (t: number) => {
  const d = Math.floor((Date.now() - t) / 864e5);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

/** Opens the side-by-side of two structures: in Explore from Progress, in place while quizzed. */
export function openCompare(ds: Dataset, a: string, b: string) {
  const st = useStore.getState();
  const from = st.mode === 'progress';
  if (from) {
    savePlace();
    st.set({ mode: 'explore' });
    st.select(a, null, false);
    st.set({ history: [] });
  }
  showContext(ds, a, b);
  // Leaving the comparison goes back to Progress, where it was opened.
  const c = useStore.getState().context;
  if (from && c) useStore.getState().set({ context: { ...c, returns: true } });
}

/** Drill one pair: Find or Identify asks only these two, so they come up one after the other. */
export function drillPair(ds: Dataset, c: Confusion, mode: Mode, name: (id: string) => string) {
  void ds;
  const st = useStore.getState();
  savePlace();
  st.set({ studySet: { kind: 'drill', name: `${name(c.a)} vs ${name(c.b)}`, ids: [c.a, c.b] }, mode, review: null });
  st.setQuiz({ target: null, verdict: null, revealed: false });
  st.setIdentify({ target: null });
}

/** After a question: the structures this one has been mixed up with, and a way to compare them. */
export function MixupLine({ ds, node }: { ds: Dataset; node: string }) {
  const all = useConfusions(ds);
  const mine = mixupsOf(all, node);
  const on = useStore((s) => s.context?.compare);
  if (!mine.length) return null;
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  return (
    <p className="mixup">You've mixed this up with {mine.slice(0, 3).map(({ other, c }, i) => (
      <span key={other}>{i > 0 && ', '}the <b>{name(other)}</b> ({c.count}×){on === other
        ? <span className="muted"> (comparing)</span>
        : <> <button className="link" onClick={() => showContext(ds, node, other)}>compare</button></>}</span>
    ))}.</p>
  );
}

/** Above the info panel while two structures are compared: the colours, and what tells them apart. */
export function CompareBar({ ds, a, b }: { ds: Dataset; a: string; b: string }) {
  const mode = useStore((s) => s.mode);
  const returns = useStore((s) => s.context?.returns);
  const back = useStore((s) => s.places[s.places.length - 1]);
  const rows = useMemo(() => compareRows(ds, a, b), [ds, a, b]);
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  const diff = rows.filter((r) => !r.same);
  const same = rows.filter((r) => r.same);
  const cell = (v: string[]) => v.length ? v.join(', ') : <span className="muted">none listed</span>;
  return (
    <div className="contextbar compare">
      <p><b>{name(a)}</b> <span className="swatch blue" /> beside <b>{name(b)}</b> <span className="swatch green" /></p>
      <p className="muted">The rest of the model is see-through. Rotate to see how they sit against each other.</p>
      {diff.length > 0 && (
        <table className="compare">
          <thead><tr><th>How they differ</th><th>{name(a)}</th><th>{name(b)}</th></tr></thead>
          <tbody>{diff.map((r) => <tr key={r.label}><td>{r.label}</td><td>{cell(r.a)}</td><td>{cell(r.b)}</td></tr>)}</tbody>
        </table>
      )}
      {same.length > 0 && <p className="muted">Both: {same.map((r) => `${r.label.toLowerCase()} ${r.a.join(', ')}`).join('; ')}.</p>}
      {!rows.length && <p className="muted">The dataset has no facts on either yet to set them apart.</p>}
      <div className="actions">
        {returns && back
          ? <button className="link" onClick={() => leaveContext(ds)}>Back to {placeLabel(ds, back)} (Esc)</button>
          : <button className="link" onClick={mode === 'explore' ? exitContext : clearShown}>{mode === 'explore' ? 'Back to the view' : 'Back to the question'} (Esc)</button>}
      </div>
    </div>
  );
}

/** Progress: the pairs mixed up most, to compare or drill. */
export function MixupSection({ ds }: { ds: Dataset }) {
  const all = useConfusions(ds);
  const active = all.filter((c) => !c.cleared);
  const cleared = all.length - active.length;
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  return (
    <section>
      <h3>Mix-ups</h3>
      {active.length ? (
        <ul className="mixups">
          {active.slice(0, 10).map((c) => (
            <li key={c.a + c.b}>
              <span><b>{name(c.a)}</b> and <b>{name(c.b)}</b> <span className="muted">{c.count}× · last {ago(c.last)}</span></span>
              <span className="actions">
                <button onClick={() => openCompare(ds, c.a, c.b)}>Compare</button>
                <button onClick={() => drillPair(ds, c, 'quiz', name)}>Drill in Find</button>
                <button onClick={() => drillPair(ds, c, 'identify', name)}>Drill in Identify</button>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No mix-ups yet. When you click or name one structure for another, the pair shows up here.</p>}
      <p className="hint">A pair is counted each time you click or name one for the other. It clears once you've got each of them right {CLEAR_AFTER} times since the last mix-up{cleared ? ` (${cleared} cleared so far)` : ''}. Misses also bring both back sooner in the daily review.</p>
    </section>
  );
}
