// Pieces of split nerve meshes: show which piece was clicked, its label, and let the
// viewer name it in this browser (labels are reviewed before they go into the repo).
import { useState } from 'react';
import { pieceKey, pieceNumber, sourceBase, type Dataset } from './data';
import { useStore } from './store';

/** Where the two sides are modelled differently (different piece counts), labels are per side. */
export function labelKey(ds: Dataset, id: string) {
  const src = ds.meshes.get(id)?.parent;
  if (!src) return pieceKey(id);
  const other = src.endsWith('.l') ? src.replace(/\.l$/, '.r') : src.replace(/\.r$/, '.l');
  return ds.pieces.get(other)?.length === ds.pieces.get(src)?.length ? pieceKey(id) : id;
}

export function pieceLabel(ds: Dataset, id: string, mine: Record<string, string>) {
  const key = labelKey(ds, id);
  if (mine[key]) return { text: mine[key], kind: 'mine' as const, note: undefined };
  const l = ds.partLabels.labels[id] ?? ds.partLabels.labels[key] ?? rangeLabel(ds, id, key);
  if (l) return { text: l.label, kind: l.status, note: l.note };
  return null;
}

/** A label stored for a run of pieces, keyed like "Olfactory nerve (I)#2-22" (or with a side, "...l#2-22"). */
function rangeLabel(ds: Dataset, id: string, key: string) {
  const n = pieceNumber(id);
  for (const k of [id, key]) {
    const stem = k.replace(/#\d+$/, '#');
    for (const [rk, l] of Object.entries(ds.partLabels.labels)) {
      const m = rk.match(/^(.*#)(\d+)-(\d+)$/);
      if (m && m[1] === stem && n >= Number(m[2]) && n <= Number(m[3])) return l;
    }
  }
  return null;
}

/** Sorted bounding-box sizes of a piece, for comparing shapes. */
const dims = (ds: Dataset, id: string) => { const m = ds.meshes.get(id)!; return m.max.map((v, i) => v - m.min[i]).sort((a, b) => a - b); };

/**
 * Pieces of the same nerve that look like this one: every bounding-box dimension within 30%.
 * Rootlets and filaments (olfactory filaments, hypoglossal rootlets) come out as one set,
 * so they can be named together. Only a set of three or more counts; otherwise just this piece.
 */
export function similarPieces(ds: Dataset, id: string): string[] {
  const src = ds.meshes.get(id)?.parent;
  if (!src) return [id];
  const d = dims(ds, id);
  const alike = (ds.pieces.get(src) ?? []).filter((p) => dims(ds, p).every((x, i) => {
    const a = Math.max(x, d[i]), b = Math.min(x, d[i]);
    return a < 0.002 || b / a >= 0.7; // dimensions under 2 mm (tube thickness) always match
  }));
  return alike.length >= 3 ? alike : [id];
}

/** Display name of any mesh, piece-aware: "Facial nerve (VII) (left), piece 3: Temporal branches". */
export function meshName(ds: Dataset, id: string, mine: Record<string, string>) {
  const info = ds.meshes.get(id);
  const side = /\.l(#\d+)?$/.test(id) ? ' (left)' : /\.r(#\d+)?$/.test(id) ? ' (right)' : '';
  if (!info?.parent) return id.replace(/\.l$/, ' (left)').replace(/\.r$/, ' (right)');
  const l = pieceLabel(ds, id, mine);
  return `${sourceBase(id)}${side}, piece ${pieceNumber(id)}${l ? `: ${l.text}` : ''}`;
}

export function PieceInfo({ ds, id }: { ds: Dataset; id: string }) {
  const myLabels = useStore((s) => s.myLabels);
  const setMyLabel = useStore((s) => s.setMyLabel);
  const info = ds.meshes.get(id)!;
  const siblings = ds.pieces.get(info.parent!) ?? [];
  const base = sourceBase(id);
  const label = pieceLabel(ds, id, myLabels);
  const [draft, setDraft] = useState('');
  const similar = similarPieces(ds, id);
  // Pieces the next label goes to: this one, plus the ones that look alike, plus any ticked in the list.
  const [chosen, setChosen] = useState<string[]>(similar);
  const key = labelKey(ds, id);
  const toggle = (pid: string) => setChosen(chosen.includes(pid) ? chosen.filter((x) => x !== pid) : [...chosen, pid]);
  const save = () => {
    // One label per key: both sides share a key where they are modelled alike.
    for (const k of new Set(chosen.map((pid) => labelKey(ds, pid)))) setMyLabel(k, draft);
    setDraft('');
  };
  const suggestions = ds.partLabels.suggestions[base] ?? [];
  const select = (pid: string) => useStore.getState().select(ds.meshLinks.get(pid)?.node ?? null, pid);
  return (
    <div className="piece">
      <h4>Piece {pieceNumber(id)} of {siblings.length} (shown in orange)</h4>
      <p>
        {label ? <><b>{label.text}</b> <span className={`badge ${label.kind === 'verified' ? 'high' : 'unreviewed'}`}>
          {label.kind === 'mine' ? 'Your label, not saved to the app yet' : label.kind === 'verified' ? 'Label reviewed' : 'Suggested by Claude, not yet reviewed'}</span>
          {label.note && <span className="note" style={{ display: 'block' }}>{label.note}</span>}</>
          : <span className="muted">Not named yet. The model draws this nerve as {siblings.length} separate pieces; this one has no branch name yet.</span>}
      </p>
      {similar.length > 1 && (
        <p className="more">This piece looks like {similar.length - 1} others of this nerve (same size and shape, e.g. filaments or rootlets). They are ticked below, so one label names all {similar.length}. Untick any that differ.</p>
      )}
      <form className="labelform" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input list={`sugg-${key}`} placeholder="Name this piece, e.g. Temporal branches" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <datalist id={`sugg-${key}`}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        <button type="submit" disabled={!draft.trim() || !chosen.length}>{chosen.length > 1 ? `Save for ${chosen.length} pieces` : 'Save'}</button>
        {myLabels[key] && <button type="button" className="link" onClick={() => setMyLabel(key, '')}>clear mine</button>}
      </form>
      <p className="hint">{key === id ? 'This nerve is modelled differently on each side, so the label is for this side only.' : 'A label applies to both sides.'} Your labels stay in this browser until you send them to Claude (Copy below).</p>
      <details open={similar.length > 1}>
        <summary>All {siblings.length} pieces ({chosen.length} ticked to label)</summary>
        <ul className="pieces">
          {siblings.map((pid) => {
            const l = pieceLabel(ds, pid, myLabels);
            return (
              <li key={pid}>
                <input type="checkbox" aria-label={`Label piece ${pieceNumber(pid)}`} checked={chosen.includes(pid)} onChange={() => toggle(pid)} />{' '}
                <button className={`link${pid === id ? ' current' : ''}`} onClick={() => select(pid)}>Piece {pieceNumber(pid)}</button>
                {l ? ` ${l.text}` : <span className="muted"> unnamed</span>}
                <button className="link" onClick={() => useStore.getState().hideMeshes([pid])}>hide</button>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}

export function CopyLabels() {
  const myLabels = useStore((s) => s.myLabels);
  const [copied, setCopied] = useState(false);
  const n = Object.keys(myLabels).length;
  if (!n) return null;
  const text = JSON.stringify(myLabels, null, 1);
  return (
    <div className="panel">
      <h2>Your piece labels ({n})</h2>
      <p className="hint">Copy these and paste them to Claude to add them to the app for everyone.</p>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
      }}>{copied ? 'Copied' : 'Copy labels'}</button>
      <details><summary>Show</summary><pre className="labels">{text}</pre></details>
    </div>
  );
}
