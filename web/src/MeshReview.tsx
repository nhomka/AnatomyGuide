// Mesh label review: checking on the model that the mesh drawn for a structure really is it.
// Every mesh link was matched by name, so each stays "not yet reviewed" until a person
// checks it. Reviews made here are kept in this browser and copied out to Claude, who adds
// them to data/mesh-reviews.json for everyone (the same way as landmark pins).
import { useEffect, useMemo, useState } from 'react';
import type { Dataset, Layer, MeshReview } from './data';
import { useStore } from './store';
import { studySetName, studySetNodes } from './topics';
import { savePlace } from './nav';

const today = () => new Date().toISOString().slice(0, 10);

/** The review that stands for a structure: one made in this browser, else the repo's. */
export function reviewOf(ds: Dataset, node: string): { r: MeshReview; mine: boolean } | null {
  const mine = useStore.getState().myMeshReviews[node];
  if (mine) return { r: mine, mine: true };
  const repo = ds.meshReviews?.[node];
  return repo ? { r: repo, mine: false } : null;
}

/** Structures whose mesh label can be reviewed: drawn from a mesh of their own, matched by name. */
export function reviewable(ds: Dataset, scope: Set<string> | null): string[] {
  const out: { id: string; key: string }[] = [];
  for (const [id, meshes] of ds.meshesByNode) {
    const n = ds.nodes.get(id);
    if (!n || n.kind === 'pathology' || ds.derivedFromParts.has(id) || (scope && !scope.has(id))) continue;
    const link = ds.meshLinks.get(meshes[0]);
    if (!link || link.mapping_method === 'pin') continue;
    const m = ds.meshes.get(meshes[0]);
    // Grouped by layer and group, so neighbouring structures come up together.
    out.push({ id, key: `${m?.layer}/${m?.group}/${n.name}` });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key)).map((x) => x.id);
}

/** In a structure's info: mark its mesh right or wrong, or see the review it has. */
export function ReviewControls({ ds, node }: { ds: Dataset; node: string }) {
  useStore((s) => s.myMeshReviews[node]); // re-render when it changes
  const [wrong, setWrong] = useState(false);
  const [note, setNote] = useState('');
  const rev = reviewOf(ds, node);
  const set = (r: MeshReview | null) => useStore.getState().setMyMeshReview(node, r);
  if (rev && !rev.mine) {
    return rev.r.status === 'wrong' ? <p className="note">Flagged as the wrong mesh{rev.r.by ? ` by ${rev.r.by}` : ''}{rev.r.note ? `: ${rev.r.note}` : ''}.</p> : null;
  }
  if (rev?.mine) {
    return (
      <p className="meshrev">{rev.r.status === 'verified' ? '✓ You marked this mesh as right' : `✗ You marked this mesh as wrong${rev.r.note ? `: ${rev.r.note}` : ''}`}
        <span className="muted"> (saved in this browser; copy it from Mesh review to send it to Claude)</span>{' '}
        <button className="link" onClick={() => set(null)}>undo</button></p>
    );
  }
  if (wrong) {
    return (
      <div className="meshrev">
        <input type="text" placeholder="What's wrong? e.g. this is the hyoglossus" value={note} onChange={(e) => setNote(e.target.value)} autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') { set({ status: 'wrong', note: note.trim() || undefined, on: today() }); setWrong(false); } }} />
        <button onClick={() => { set({ status: 'wrong', note: note.trim() || undefined, on: today() }); setWrong(false); }}>Save</button>
        <button className="link" onClick={() => setWrong(false)}>cancel</button>
      </div>
    );
  }
  return (
    <p className="meshrev">Is this the right mesh?{' '}
      <button onClick={() => set({ status: 'verified', on: today() })}>✓ Right</button>{' '}
      <button onClick={() => setWrong(true)}>✗ Wrong…</button></p>
  );
}

/** Left panel: how far the review has got, a way to step through what's left, and Copy. */
export function MeshReviewPanel({ ds }: { ds: Dataset }) {
  const mine = useStore((s) => s.myMeshReviews);
  const studySet = useStore((s) => s.studySet);
  const [inTopic, setInTopic] = useState(true);
  const [copied, setCopied] = useState(false);
  const scope = inTopic ? studySetNodes(ds, studySet) : null;
  const all = useMemo(() => reviewable(ds, scope), [ds, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = all.filter((id) => mine[id] || ds.meshReviews?.[id]);
  const left = all.filter((id) => !mine[id] && !ds.meshReviews?.[id]);
  // Reviews already added to the repo no longer need copying: drop them from this browser's list.
  useEffect(() => {
    for (const [id, r] of Object.entries(mine)) if (ds.meshReviews?.[id]?.status === r.status) useStore.getState().setMyMeshReview(id, null);
  }, [ds, mine]);
  const n = Object.keys(mine).length;
  const next = () => {
    const id = left.find((x) => x !== useStore.getState().selectedNode) ?? left[0];
    if (!id) return;
    const st = useStore.getState();
    if (st.mode !== 'explore') { savePlace(); st.set({ mode: 'explore', review: null }); }
    const layers = [...new Set((ds.meshesByNode.get(id) ?? []).map((m) => ds.meshes.get(m)?.layer).filter((l): l is Layer => !!l))];
    st.revealLayers(layers);
    st.select(id, null, true);
    // Everything else see-through, so a deep structure can be seen; Esc or Show all brings the rest back.
    st.set({ history: [], isolated: ds.meshesByNode.get(id) ?? [] });
  };
  return (
    <details className="panel">
      <summary>Mesh review ({done.length} of {all.length} checked)</summary>
      <p className="hint">Each mesh was matched to its structure by name. Check that the mesh drawn really is the structure: the info panel has ✓ Right and ✗ Wrong buttons under the mesh label. "Review next" steps through the unchecked ones, grouped by region, with the rest of the model see-through (Esc brings it back).</p>
      {studySet && <label className="filter"><input type="checkbox" checked={inTopic} onChange={(e) => setInTopic(e.target.checked)} /> Only {studySetName(studySet).toLowerCase()}</label>}
      <div className="actions">
        <button className="primary" disabled={!left.length} onClick={next}>{left.length ? `Review next (${left.length} left)` : 'All checked'}</button>
      </div>
      {n > 0 && (
        <div>
          <p className="hint">You've checked {n} in this browser ({Object.values(mine).filter((r) => r.status === 'wrong').length} marked wrong). Copy them and paste them to Claude to add them for everyone.</p>
          <div className="actions">
            <button onClick={async () => {
              try { await navigator.clipboard.writeText(JSON.stringify(mine, null, 1)); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
            }}>{copied ? 'Copied' : 'Copy my reviews'}</button>
          </div>
        </div>
      )}
    </details>
  );
}
