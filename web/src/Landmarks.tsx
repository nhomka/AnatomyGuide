// Landmark pins panel: place a pin for a bone feature by clicking the model, and copy
// the pins out so they can be added to data/landmarks.json for everyone.
import { useState } from 'react';
import type { Dataset } from './data';
import { useStore } from './store';
import { PINNABLE } from './pins';

const SIDE = { l: 'left', r: 'right', m: 'midline' } as Record<string, string>;

export function Landmarks({ ds }: { ds: Dataset }) {
  const placing = useStore((s) => s.placing);
  const notice = useStore((s) => s.pinNotice);
  const myPins = useStore((s) => s.myPins);
  const features = [...ds.nodes.values()].filter((n) => PINNABLE.has(n.subtype ?? '')).sort((a, b) => a.name.localeCompare(b.name));
  const placingNode = placing ? ds.nodes.get(placing) : null;
  const start = (id: string) => {
    const st = useStore.getState();
    // The skull has to be visible to click on it.
    if (st.layers.bones === 'hidden') st.setLayer('bones', 'ghost');
    st.set({ placing: id, pinNotice: null });
  };
  return (
    <details className="panel" open={!!placing}>
      <summary>Landmark pins ({features.filter((f) => ds.pins[f.id]).length} of {features.length} placed)</summary>
      <p className="hint">Foramina, canals and fissures have no mesh of their own. A pin marks one on the skull so it can be found and studied. Pins are placed by hand, never guessed: choose a feature, then click the bone where it is. Each side gets its own pin. It helps to make bones solid or use the cranial base view.</p>
      {placingNode && (
        <p className="more">Click the bone where the <b>{placingNode.name}</b> is. <button className="link" onClick={() => useStore.getState().set({ placing: null })}>Cancel (Esc)</button></p>
      )}
      {notice && !placing && <p className={notice.includes('but the dataset') ? 'bad' : 'ok'}>{notice}</p>}
      <ul className="landmarks">
        {features.map((f) => {
          const sides = ds.pins[f.id] ?? {};
          return (
            <li key={f.id}>
              <span>{f.name}</span>
              <span className="muted">{Object.keys(sides).length ? ` ${Object.keys(sides).map((s) => SIDE[s]).join(', ')}` : ' none'}</span>
              <button className="link" onClick={() => start(f.id)}>{placing === f.id ? 'placing…' : 'place'}</button>
              {Object.keys(myPins[f.id] ?? {}).map((s) => (
                <button key={s} className="link" onClick={() => useStore.getState().setMyPin(f.id, s, null)}>remove {SIDE[s]}</button>
              ))}
            </li>
          );
        })}
      </ul>
      <CopyPins />
    </details>
  );
}

function CopyPins() {
  const myPins = useStore((s) => s.myPins);
  const [copied, setCopied] = useState(false);
  const n = Object.values(myPins).reduce((a, s) => a + Object.keys(s).length, 0);
  if (!n) return null;
  const text = JSON.stringify(myPins, null, 1);
  return (
    <div>
      <p className="hint">You've placed {n} pin{n === 1 ? '' : 's'} in this browser. Copy them and paste them to Claude to add them for everyone.</p>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
      }}>{copied ? 'Copied' : 'Copy pins'}</button>
    </div>
  );
}
