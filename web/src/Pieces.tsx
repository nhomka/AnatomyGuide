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
  const l = ds.partLabels.labels[id] ?? ds.partLabels.labels[key];
  if (l) return { text: l.label, kind: l.status, note: l.note };
  return null;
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
  const key = labelKey(ds, id);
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
      <form className="labelform" onSubmit={(e) => { e.preventDefault(); setMyLabel(key, draft); setDraft(''); }}>
        <input list={`sugg-${key}`} placeholder="Name this piece, e.g. Temporal branches" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <datalist id={`sugg-${key}`}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        <button type="submit" disabled={!draft.trim()}>Save</button>
        {myLabels[key] && <button type="button" className="link" onClick={() => setMyLabel(key, '')}>clear mine</button>}
      </form>
      <p className="hint">{key === id ? 'This nerve is modelled differently on each side, so the label is for this side only.' : 'A label applies to both sides.'} Your labels stay in this browser until you send them to Claude (Copy below).</p>
      <details>
        <summary>All {siblings.length} pieces</summary>
        <ul className="pieces">
          {siblings.map((pid) => {
            const l = pieceLabel(ds, pid, myLabels);
            return (
              <li key={pid}>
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
