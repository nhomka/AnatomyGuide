// Named ContextPanel, not Context, so it doesn't clash with context.ts on case-insensitive disks.
// The panel side of "Show in context": the button that opens it, and the bar that says what
// is shown and leads back.
import type { Dataset } from './data';
import { useStore } from './store';
import { clearShown } from './related';
import { CompareBar } from './Mixups';
import { contextBack, exitContext, selfOnModel, shownNodes, showContext, standInNodes, walkContext } from './context';

/** "Show in context" for a structure or condition, unless its context is already shown. */
export function ContextButton({ ds, id, primary = false }: { ds: Dataset; id: string; primary?: boolean }) {
  const on = useStore((s) => s.context?.node === id);
  if (on || !ds.nodes.has(id)) return null;
  return <button className={primary ? 'primary' : ''} title="Show it with everything it links to (C)" onClick={() => showContext(ds, id)}>Show in context</button>;
}

/** Above the structure's info while its context is shown: what the colours mean, and the way back. */
export function ContextBar({ ds }: { ds: Dataset }) {
  const c = useStore((s) => s.context);
  const mode = useStore((s) => s.mode);
  if (!c) return null;
  if (c.compare) return <CompareBar ds={ds} a={c.node} b={c.compare} />;
  const node = ds.nodes.get(c.node);
  const self = selfOnModel(ds, c.node);
  const green = shownNodes(ds, c.node, c.items);
  const off = c.items.filter((i) => !i.at);
  const standIns = standInNodes(ds, c.node, c.items);
  const prev = c.trail[c.trail.length - 1];
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  return (
    <div className="contextbar">
      <p><b>In context: {node?.name}</b></p>
      <p className="muted">
        {node?.kind === 'pathology' ? 'What it affects is in green.'
          : !self ? 'It has no model of its own yet.'
          : self !== c.node ? `No model of its own yet: shown as the ${name(self)}, in blue.` : 'In blue.'}
        {green.length ? ` ${green.length} linked structure${green.length === 1 ? '' : 's'} in green, labelled on the model with the link; click a label or a name to see its context.` : standIns.length ? '' : ' Nothing it links to is on the model yet.'}
        {standIns.length ? ` Features with no model of their own are labelled on what they are part of (${standIns.map(name).join(', ')}), drawn solid but not in green.` : ''}
        {' '}The rest of the model is see-through.
      </p>
      {off.length > 0 && (
        <p className="muted">Not on the model: {off.map((i, k) => (
          <span key={i.id + i.rel}>{k > 0 && ', '}<button className="link" onClick={() => walkContext(ds, i.id)}>{name(i.id)}</button> ({i.rel.toLowerCase()})</span>
        ))}.</p>
      )}
      <div className="actions">
        {prev && <button className="link" onClick={() => contextBack(ds)}>← Back to {name(prev)}</button>}
        <button className="link" onClick={mode === 'explore' ? exitContext : clearShown}>{mode === 'explore' ? 'Back to the view' : 'Back to the question'} (Esc)</button>
      </div>
    </div>
  );
}
