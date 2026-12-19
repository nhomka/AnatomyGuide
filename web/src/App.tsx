import { useEffect, useMemo, useState } from 'react';
import { useProgress } from '@react-three/drei';
import { search } from './search';
import { LAYERS, datasetForSex, isWithin, sourceBase, type Layer, type MeshName, attrLabel, attrValue, edgePhrase, type Confidence, type Dataset, type GraphEdge, type GraphNode } from './data';
import { DEFAULT_LAYERS, useStore, type LayerMode } from './store';
import { grade, pickNext, quizPool, type ConfidenceFilter } from './quiz';
import { ContextOverlay, Viewer, resetCamera, viewWholeBody } from './Viewer';
import { PRESETS, applyPreset, restoreView } from './presets';
import { TOPICS } from './topics';
import { LinkedText } from './Linked';
import { CopyLabels, PieceInfo, meshName } from './Pieces';
import { Identify } from './Identify';
import { Landmarks } from './Landmarks';
import { pinId, sideOf, withPins } from './pins';
import type { PlaceHandler } from './Viewer';
import { affectedOnModel, canGo, clearShown, goBack, goTo } from './related';
import { onModel } from './identify';
import { BreakBanner, ProgressPanel, TodayChip, TopicPanel, useStudyClock } from './StudyPanels';
import { useStudy } from './study';
import { studySetName, studySetNodes } from './topics';
import { SlicePanel, SliceQuizOptions, hasBody, nudgeSlice } from './SlicePanel';
import { sliceQuizActive } from './meshMode';
import { askFind, reviewNext } from './reviewSession';
import { Peek, ReviewBar, ReviewButton } from './Review';
import { ContextBar, ContextButton } from './ContextPanel';
import { MixupLine } from './Mixups';
import { MeshReviewPanel, ReviewControls, reviewOf } from './MeshReview';
import { exitContext, showContext, walkContext } from './context';
import { backPlace, leaveContext, placeLabel, savePlace, switchMode } from './nav';

/** Back to the place the last jump left: shown while there is one. Alt+Left does the same. */
function BackButton({ ds }: { ds: Dataset }) {
  const places = useStore((s) => s.places);
  const top = places[places.length - 1];
  if (!top) return null;
  return <button className="back" title="Back to where you were (Alt+Left)" onClick={() => backPlace(ds)}>← {placeLabel(ds, top)}</button>;
}

/** Leaving the daily review for a quiz mode asks a fresh question from the topic, not the review's card. */
function leaveReview(mode: 'quiz' | 'identify') {
  const st = useStore.getState();
  if (st.mode === mode && !st.review) return;
  savePlace();
  if (st.review) st.set({ review: null, quiz: { ...st.quiz, target: null }, identify: { ...st.identify, target: null } });
  st.set({ mode });
}

export function App({ ds: base }: { ds: Dataset }) {
  const mode = useStore((s) => s.mode);
  const review = useStore((s) => s.review);
  const myPins = useStore((s) => s.myPins);
  const sex = useStore((s) => s.sex);
  // Landmark pins become marker meshes: the repo's pins, then any placed in this browser.
  const ds = useMemo(() => withPins(datasetForSex(base, sex), base.pinFile, myPins), [base, sex, myPins]);
  const onPlace: PlaceHandler = (meshId, point, normal) => {
    const st = useStore.getState();
    const node = st.placing;
    if (!node) return;
    const side = sideOf(point[0]);
    st.setMyPin(node, side, { point, ...(normal ? { normal } : {}), on: meshId.replace(/\.(l|r)$/, ''), status: 'candidate', by: 'you' });
    // Check the click against the dataset: a feature should be on the bone it is part of.
    const bones = (ds.out.get(node) ?? []).filter((e) => e.type === 'part_of').map((e) => e.to);
    const clicked = ds.meshLinks.get(meshId)?.node;
    const sideName = side === 'l' ? 'left' : side === 'r' ? 'right' : 'midline';
    const where = clicked ? ds.nodes.get(clicked)!.name : meshId.replace(/\.(l|r)$/, '');
    // Any part of that bone counts too (the zygomatic arch is part of the skull, and is clicked on the zygomatic or temporal bone).
    const notice = bones.length && clicked && !bones.some((b) => isWithin(ds, clicked, b))
      ? `Placed on the ${where} (${sideName}), but the dataset says the ${ds.nodes.get(node)!.name} is part of the ${bones.map((b) => ds.nodes.get(b)?.name).join(' or ')}. Check it, or place it again.`
      : `Placed on the ${where} (${sideName}).`;
    st.set({ placing: null, pinNotice: notice });
    st.select(node, pinId(node, side));
  };
  const onPick = (meshId: string, alt: boolean, cap: boolean) => {
    const st = useStore.getState();
    if (alt) { st.hideMeshes([meshId]); return; } // Alt/Shift-click peels a structure away
    if (st.mode === 'explore' && st.context) {
      // In the context view a click shows the clicked structure's context.
      const n = ds.meshLinks.get(meshId)?.node;
      if (n) { walkContext(ds, n); return; }
      exitContext();
    }
    if (st.mode === 'explore' || st.mode === 'progress') {
      if (st.mode === 'progress') savePlace();
      st.select(ds.meshLinks.get(meshId)?.node ?? null, meshId);
      st.set({ history: [] });
      if (st.mode === 'progress') st.set({ mode: 'explore' });
      return;
    }
    if (st.mode === 'identify') return; // nothing to click: the answer is typed
    if (sliceQuizActive() && !cap) return; // on a cut face, only the cut face counts
    const { target, verdict, revealed, score } = st.quiz;
    if (!target || revealed || (verdict && verdict.kind !== 'wrong')) return;
    const v = grade(ds, target, meshId);
    // A wrong click flashes red for a moment, then clears so it doesn't get in the way of the search.
    if (v.kind === 'wrong') {
      st.set({ wrongFlash: meshId });
      window.setTimeout(() => { if (useStore.getState().wrongFlash === meshId) useStore.getState().set({ wrongFlash: null }); }, 2000);
    }
    const first = !verdict; // only the first click of a question counts toward the score
    st.setQuiz({ verdict: v, score: first ? { right: score.right + (v.kind === 'wrong' ? 0 : 1), tries: score.tries + 1 } : score });
    if (first) useStudy.getState().record({
      node: target, kind: 'find', score: v.kind === 'wrong' ? 0 : 1, ms: Date.now() - st.quiz.shownAt,
      ...(v.kind === 'wrong' ? { wrong: v.clicked?.id ?? v.meshId } : {}),
    });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Typing in a field isn't a shortcut; a checkbox, button or slider with focus doesn't stop one.
      if ((e.target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(e.target.type)) || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      const st = useStore.getState();
      // Esc goes back to the view in use (a topic's or a preset's); with none, it shows everything.
      if (e.key === 'Escape') {
        if (st.placing) { st.set({ placing: null }); return; }
        if (st.wrongFlash) { st.set({ wrongFlash: null }); return; }
        if (st.context) { if (st.context.returns) leaveContext(ds); else if (st.mode === 'explore') exitContext(); else clearShown(); return; }
        if (!restoreView(ds)) st.showAll();
      }
      if (e.key === 'ArrowLeft' && e.altKey) { e.preventDefault(); backPlace(ds); return; }
      // Ctrl+Z (or U) brings back the last structure hidden, and only that one.
      if (((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) || ((e.key === 'u' || e.key === 'U') && !e.ctrlKey && !e.metaKey)) {
        if (st.hideUndo.length) { e.preventDefault(); st.undoHide(); }
        return;
      }
      if (e.key === '[' || e.key === '{') { nudgeSlice(ds, e.shiftKey ? -0.01 : -0.001); return; }
      if (e.key === ']' || e.key === '}') { nudgeSlice(ds, e.shiftKey ? 0.01 : 0.001); return; }
      if (st.mode !== 'explore') return;
      if ((e.key === 'c' || e.key === 'C') && st.selectedNode && st.context?.node !== st.selectedNode) { showContext(ds, st.selectedNode); return; }
      const sel = selectionMeshes(ds);
      if (!sel.length) return;
      if (e.key === 'h' || e.key === 'H') st.hideMeshes(sel);
      if (e.key === 'i' || e.key === 'I') st.set({ isolated: sel });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ds]);
  const clock = useStudyClock();
  return (
    <div className="app">
      <header>
        <h1>AnatomyGuide <span>head and neck prototype</span></h1>
        <nav>
          <BackButton ds={ds} />
          <button className={mode === 'explore' ? 'on' : ''} onClick={() => switchMode('explore', { review: null })}>Explore</button>
          <button className={mode === 'quiz' && !review ? 'on' : ''} onClick={() => leaveReview('quiz')}>Find the structure</button>
          <button className={mode === 'identify' && !review ? 'on' : ''} onClick={() => leaveReview('identify')}>Identify</button>
          <ReviewButton ds={ds} />
          <button className={mode === 'progress' ? 'on' : ''} onClick={() => switchMode('progress', { review: null })}>Progress</button>
          <TodayChip />
        </nav>
      </header>
      <main>
        <aside className="left"><TopicPanel ds={ds} /><Presets ds={ds} /><SlicePanel ds={ds} /><LayerPanel ds={ds} /><CopyLabels /><Landmarks ds={ds} /><MeshReviewPanel ds={ds} /><Gaps ds={ds} /></aside>
        <section className="stage">
          <Viewer ds={ds} onPick={onPick} onPlace={onPlace} />
          <ContextOverlay ds={ds} />
          <Loading />
          <HoverName ds={ds} />
          <UndoHide />
          {clock.breakDue && <BreakBanner onDismiss={clock.dismissBreak} />}
          <button className="reset" onClick={resetCamera}>Reset view</button>
        </section>
        {/* Every mode's panel stays mounted, hidden when not in use, so its scroll and a half-answered question survive a trip elsewhere. */}
        <aside className="right">
          <div className="pane" hidden={mode !== 'explore'}><Explore ds={ds} /></div>
          <div className="pane" hidden={mode !== 'quiz'}><Quiz ds={ds} active={mode === 'quiz'} /></div>
          <div className="pane" hidden={mode !== 'identify'}><Identify ds={ds} active={mode === 'identify'} /></div>
          <div className="pane" hidden={mode !== 'progress'}><ProgressPanel ds={ds} /></div>
        </aside>
      </main>
      <footer>
        3D meshes: <a href="https://www.z-anatomy.com/" target="_blank" rel="noreferrer">Z-Anatomy</a> (CC BY-SA 4.0), derived from{' '}
        <a href="https://lifesciencedb.jp/bp3d/" target="_blank" rel="noreferrer">BodyParts3D</a> (DBCLS, CC BY-SA 2.1 JP), cranial nerves from the
        University of Dundee CAHID (CC BY 4.0); GLB export by{' '}
        <a href={`https://github.com/${ds.meshSource.repo}`} target="_blank" rel="noreferrer">{ds.meshSource.repo}</a>. Head and neck subset, recompressed.
        Female pelvis: <a href="https://humanatlas.io/3d-reference-library" target="_blank" rel="noreferrer">HuBMAP Human Reference Atlas</a> Visible Human Female reference organs (K. Browne, H. Schlehlein et al., NIH OT2OD026671; CC BY 4.0), moved and scaled to fit this body.
        Inner ear: bony labyrinth of specimen F01 from <a href="https://doi.org/10.5281/zenodo.3355272" target="_blank" rel="noreferrer">Wimmer et al. 2019</a> (micro-CT, CC BY 4.0), split into cochlea, vestibule and canals, placed and mirrored to fit this body.
        Latin and official names: <a href="https://bioportal.bioontology.org/ontologies/FMA" target="_blank" rel="noreferrer">Foundational Model of Anatomy</a> (University of Washington, CC BY 3.0), matched by name.
        Study aid only, not for clinical use.
      </footer>
    </div>
  );
}

function Loading() {
  const { active, progress } = useProgress();
  if (!active) return null;
  return <div className="loading">Loading model… {Math.round(progress)}%</div>;
}

function HoverName({ ds }: { ds: Dataset }) {
  const hover = useStore((s) => s.hoverMesh);
  const mode = useStore((s) => s.mode);
  if (!hover || mode !== 'explore') return null; // names would give the answer away
  const link = ds.meshLinks.get(hover);
  const piece = ds.meshes.get(hover)?.parent;
  const mine = useStore.getState().myLabels;
  const latin = ds.meshNames.get(sourceBase(hover))?.latin;
  return <div className="hovername">{link && !piece ? ds.nodes.get(link.node)!.name : meshName(ds, hover, mine)}{link ? '' : ' (not in dataset yet)'}{latin && <span className="latin"> · {latin}</span>}</div>;
}

/** After a hide: a way to bring it back. While quizzed it doesn't say what was hidden, which could give the answer away. */
function UndoHide() {
  const undo = useStore((s) => s.hideUndo);
  const hidden = useStore((s) => s.hiddenMeshes);
  const last = undo[undo.length - 1];
  if (!last || !last.some((m) => hidden.includes(m))) return null;
  return (
    <div className="undohide">Hid {last.length === 1 ? 'a structure' : `${last.length} meshes`}{' '}
      <button className="link" onClick={() => useStore.getState().undoHide()}>Undo (Ctrl+Z or U)</button>
    </div>
  );
}

export const layersOf = (ds: Dataset, meshes: string[]) => [...new Set(meshes.map((m) => ds.meshes.get(m)?.layer).filter((l): l is Layer => !!l))];

export const prettyMesh = (id: string) => id.replace(/\.l$/, ' (left)').replace(/\.r$/, ' (right)');

const MODES: LayerMode[] = ['solid', 'ghost', 'hidden'];
const LAYER_LABEL: Record<string, string> = { senses: 'Eye and ear', brain: 'Brain', landmarks: 'Landmark pins' };
function LayerPanel({ ds }: { ds: Dataset }) {
  const layers = useStore((s) => s.layers);
  const setLayer = useStore((s) => s.setLayer);
  const hiddenGroups = useStore((s) => s.hiddenGroups);
  const hiddenMeshes = useStore((s) => s.hiddenMeshes);
  const isolated = useStore((s) => s.isolated);
  const [open, setOpen] = useState<string | null>(null);
  const toggleGroup = (key: string) => {
    const hg = useStore.getState().hiddenGroups;
    useStore.getState().set({ hiddenGroups: hg.includes(key) ? hg.filter((g) => g !== key) : [...hg, key] });
  };
  const changed = hiddenGroups.length + hiddenMeshes.length + (isolated ? 1 : 0);
  const studySet = useStore((s) => s.studySet);
  const preset = useStore((s) => s.preset);
  const viewName = studySet?.kind === 'topic' ? TOPICS.find((t) => t.id === studySet.id)?.name : PRESETS.find((p) => p.id === preset)?.name;
  return (
    <div className="panel">
      <h2>Layers</h2>
      <p className="hint">Ghost layers are see-through and can't be clicked, so you can reach what's underneath. Open a layer to hide groups within it.</p>
      {LAYERS.map((l) => (
        <div key={l}>
          <div className="layer">
            <button className="expander" aria-expanded={open === l} onClick={() => setOpen(open === l ? null : l)}>
              {open === l ? '▾' : '▸'} {LAYER_LABEL[l] ?? l[0].toUpperCase() + l.slice(1)}
            </button>
            <div className="seg">
              {MODES.map((m) => (
                <button key={m} className={layers[l] === m ? 'on' : ''} onClick={() => setLayer(l, m)}>{m}</button>
              ))}
            </div>
          </div>
          {open === l && (
            <div className="groups">
              {(ds.groups.get(l) ?? []).map((g) => {
                const key = `${l}/${g}`;
                return (
                  <label key={key}><input type="checkbox" checked={!hiddenGroups.includes(key)} onChange={() => toggleGroup(key)} /> {g}</label>
                );
              })}
            </div>
          )}
        </div>
      ))}
      <div className="actions">
        <button onClick={() => useStore.getState().set({ layers: { ...DEFAULT_LAYERS } })}>Reset layers</button>
        {viewName && <button onClick={() => restoreView(ds)} title="Undo hides and layer changes, back to this view">Back to {viewName}</button>}
        <button disabled={!changed} onClick={() => useStore.getState().showAll()}>
          Show all{hiddenMeshes.length ? ` (${hiddenMeshes.length} hidden)` : ''}{isolated ? ' (isolated)' : ''}
        </button>
      </div>
      {hiddenMeshes.length > 0 && (
        <details className="hiddenlist" open={hiddenMeshes.length <= 6}>
          <summary>Hidden structures ({hiddenMeshes.length})</summary>
          <ul>
            {hiddenMeshes.map((id) => (
              <li key={id}><span>{meshName(ds, id, useStore.getState().myLabels)}</span>
                <button className="link" onClick={() => useStore.getState().unhide(id)}>show</button></li>
            ))}
          </ul>
        </details>
      )}
      <p className="hint">Shortcuts: <b>Alt- or Shift-click</b> hides what you click. With something selected, <b>H</b> hides it, <b>I</b> isolates it. <b>Ctrl+Z</b> or <b>U</b> brings back the last thing hidden. <b>Esc</b> goes back to the study topic's or chosen view, or shows everything when there is none.</p>
    </div>
  );
}

function Presets({ ds }: { ds: Dataset }) {
  const preset = useStore((s) => s.preset);
  const wholeBody = useStore((s) => s.wholeBody);
  const sex = useStore((s) => s.sex);
  const p = PRESETS.find((x) => x.id === preset);
  return (
    <div className="panel">
      <h2>Study views</h2>
      <select value={preset ?? ''} onChange={(e) => { const x = PRESETS.find((q) => q.id === e.target.value); if (x) applyPreset(ds, x); }}>
        <option value="" disabled>Choose a view…</option>
        {PRESETS.filter((x) => !x.topicOnly || x.id === preset).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      {p && <p className="hint">{p.note}</p>}
      <label className="clip">
        <input type="checkbox" checked={wholeBody} onChange={(e) => { useStore.getState().set({ wholeBody: e.target.checked }); if (e.target.checked) viewWholeBody(); else resetCamera(); }} /> Whole body
        <span className="muted"> (loads the rest of the body; head and neck stays in depth)</span>
      </label>
      <label className="clip">
        Pelvis{' '}
        <select value={sex} aria-label="Pelvis" onChange={(e) => {
          const st = useStore.getState();
          st.set({ sex: e.target.value as 'male' | 'female', wholeBody: true });
          // Show the pelvis that just changed.
          st.select(e.target.value === 'female' ? 'ag:uterus' : 'ag:prostate', null, true);
        }}>
          <option value="male">Male</option>
          <option value="female">Female</option>
        </select>
        {sex === 'female' && <span className="muted"> Female pelvis and organs from the HRA Visible Human Female, fitted onto this body. No vulva, perineum or pelvic floor of her own yet.</span>}
      </label>
    </div>
  );
}

function Gaps({ ds }: { ds: Dataset }) {
  return (
    <details className="panel">
      <summary>Not on the model yet ({ds.unmapped.length})</summary>
      <p className="hint">Head and neck structures in the dataset with no matching mesh. Foramina and canals are features of bones, so the model has no separate mesh for them.</p>
      <ul>{ds.unmapped.map((u) => <li key={u.node}>{u.name}</li>)}</ul>
    </details>
  );
}

export function Badge({ c }: { c: Confidence }) {
  const label = { high: 'High confidence', moderate: 'Moderate: one source', contested: 'Contested' }[c];
  return <span className={`badge ${c}`}>{label}</span>;
}

export function MappingBadge({ ds, node }: { ds: Dataset; node: string }) {
  const meshes = ds.meshesByNode.get(node) ?? [];
  if (ds.nodes.get(node)?.kind === 'pathology') {
    const shown = affectedOnModel(ds, node);
    return shown.length ? null : <p className="muted">A condition. None of the structures it affects is on the model yet.</p>;
  }
  if (!meshes.length) return <span className="badge none">No mesh on the model</span>;
  const links = meshes.map((m) => ds.meshLinks.get(m)!);
  const rev = reviewOf(ds, node);
  const reviewed = links.every((l) => l.mapping_status === 'verified') || ds.meshReviews?.[node]?.status === 'verified' || (rev?.r.status === 'verified' && !rev.mine);
  const method = links[0].mapping_method;
  if (ds.derivedFromParts.has(node)) {
    const parts = [...new Set(links.map((l) => ds.nodes.get(l.node)!.name))];
    return (
      <div className="mapping">
        <span className="badge unreviewed">Drawn from its parts</span>
        <span className="muted"> Model: no mesh of its own, so it is shown as its parts in the dataset ({parts.join(', ')}).</span>
      </div>
    );
  }
  if (method === 'pin') {
    const bys = [...new Set(meshes.map((m) => ds.pins[node]?.[m.endsWith('.l') ? 'l' : m.endsWith('.r') ? 'r' : 'm']?.by).filter(Boolean))];
    return (
      <div className="mapping">
        <span className={`badge ${reviewed ? 'high' : 'unreviewed'}`}>{reviewed ? 'Pin position reviewed' : 'Pin position not yet reviewed'}</span>
        <span className="muted"> Model: a landmark pin placed by hand ({links.map((l) => l.side).join(', ')}{bys.length ? `; placed by ${bys.join(', ')}` : ''}).</span>
      </div>
    );
  }
  const how = method === 'name-parts' ? 'drawn from its named parts' : method === 'source-name' ? 'named by its source model (HRA Visible Human Female)' : 'matched by name';
  return (
    <div className="mapping">
      <span className={`badge ${reviewed ? 'high' : 'unreviewed'}`}>{reviewed ? 'Mesh label reviewed' : 'Mesh label not yet reviewed'}</span>
      <span className="muted"> Model: {how} ({[...new Set(meshes.map((m) => ds.meshes.get(m)?.parent ?? m))].map(prettyMesh).join(', ')}).</span>
      {links[0].note && <p className="note">{links[0].note}</p>}
      {!reviewed && <ReviewControls ds={ds} node={node} />}
    </div>
  );
}

/** FMA and Latin names for a mesh outside the dataset. Matched by name only, so marked as unreviewed. */
function OfficialNames({ n }: { n?: MeshName }) {
  if (!n) return <p className="muted">No matching name in the FMA, so no official or Latin name yet.</p>;
  return (
    <div className="official">
      {n.latin ? <p className="latin">{n.latin}</p> : <p className="muted">The FMA lists no Latin name for this.</p>}
      <p className="muted">FMA: {n.name} ({n.fma}){n.ta98 ? ` · TA98 ${n.ta98}` : ''}</p>
      <span className="badge unreviewed">Name matched to the FMA by name, not yet reviewed</span>
    </div>
  );
}

function Explore({ ds }: { ds: Dataset }) {
  const selectedNode = useStore((s) => s.selectedNode);
  const selectedMesh = useStore((s) => s.selectedMesh);
  const [q, setQ] = useState('');
  const mapped = useMemo(() => [...ds.meshesByNode.keys()].map((id) => ds.nodes.get(id)!).sort((a, b) => a.name.localeCompare(b.name)), [ds]);
  const results = useMemo(() => search(ds, q), [ds, q]);
  const node = selectedNode ? ds.nodes.get(selectedNode) : null;
  return (
    <div className="panel">
      <h2>Explore</h2>
      <input type="search" placeholder="Search in English or Latin, e.g. hypoglossal, CN XII, buccinator" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <ul className="results">
          {results.map((r) => r.kind === 'node' ? (
            <li key={r.node.id}><button onClick={() => { if (r.node.kind === 'pathology') goTo(ds, r.node.id); else { useStore.getState().revealLayers(layersOf(ds, ds.meshesByNode.get(r.node.id) ?? [])); useStore.getState().select(r.node.id, null, true); } setQ(''); }}>
              {r.node.name}{r.latin && <span className="latin"> {r.latin}</span>}{r.node.kind === 'pathology' && <span className="badge none">condition</span>}</button></li>
          ) : (
            <li key={r.base}><button onClick={() => { useStore.getState().revealLayers(layersOf(ds, [r.mesh])); useStore.getState().select(null, r.mesh, true); setQ(''); }}>
              {r.base}{r.official?.latin && <span className="latin"> {r.official.latin}</span>} <span className="badge none">not in dataset</span></button></li>
          ))}
        </ul>
      )}
      {(node || selectedMesh) && <SelectionActions ds={ds} />}
      {selectedMesh && ds.meshes.get(selectedMesh)?.parent && <PieceInfo key={selectedMesh} ds={ds} id={selectedMesh} />}
      {node ? <NodeInfo ds={ds} node={node} /> : selectedMesh ? (
        <div className="info">
          <h3>{meshName(ds, selectedMesh, useStore.getState().myLabels)}</h3>
          <OfficialNames n={ds.meshNames.get(sourceBase(selectedMesh))} />
          <p className="muted">This mesh isn't linked to anything in the dataset yet, so there are no study facts for it.</p>
        </div>
      ) : (
        <p className="hint">Click a structure on the model, or search. Drag to rotate, scroll to zoom, right-drag to pan. Alt- or Shift-click peels away whatever is in the way. {mapped.length} dataset structures are on the model so far.</p>
      )}
    </div>
  );
}

/** Meshes of the current selection: the whole structure if it is in the dataset, else the clicked mesh. */
export function selectionMeshes(ds: Dataset): string[] {
  const { selectedNode, selectedMesh } = useStore.getState();
  if (selectedMesh && ds.meshes.get(selectedMesh)?.parent) return [selectedMesh]; // a single nerve piece
  if (selectedNode && ds.nodes.get(selectedNode)?.kind === 'pathology') return affectedOnModel(ds, selectedNode).flatMap((n) => ds.meshesByNode.get(n) ?? []);
  if (selectedNode) return ds.meshesByNode.get(selectedNode) ?? [];
  return selectedMesh ? [selectedMesh] : [];
}

function SelectionActions({ ds }: { ds: Dataset }) {
  const node = useStore((s) => s.selectedNode);
  return (
    <div className="actions">
      {node && <ContextButton ds={ds} id={node} />}
      <button onClick={() => useStore.getState().hideMeshes(selectionMeshes(ds))}>Hide (H)</button>
      <button onClick={() => useStore.getState().set({ isolated: selectionMeshes(ds) })}>Isolate (I)</button>
      <button onClick={() => useStore.setState((s) => ({ focusToken: s.focusToken + 1 }))}>Zoom to it</button>
    </div>
  );
}

function EdgeRow({ ds, e, outgoing, onGo }: { ds: Dataset; e: GraphEdge; outgoing: boolean; onGo: (id: string) => void }) {
  const other = ds.nodes.get(outgoing ? e.to : e.from);
  const q = e.qualifiers ? Object.entries(e.qualifiers).map(([k, v]) => `${k}: ${attrValue(v)}`).join(', ') : '';
  return (
    <li>
      {other && canGo(ds, other.id) ? <button className="link" title={other.kind === 'pathology' ? 'Open this condition and show what it affects' : ds.meshesByNode.has(other.id) ? 'Show it on the model' : `Not on the model itself: shows the ${onModel(ds, other.id)!.via?.name}`} onClick={() => onGo(other.id)}>{other.name}</button> : <span>{other?.name ?? (outgoing ? e.to : e.from)}</span>}
      {q && <span className="muted"> ({q})</span>} <Badge c={e.confidence} />
      {e.confidence_note && <p className="note">{e.confidence_note}</p>}
    </li>
  );
}

export function NodeInfo({ ds, node, nav = true }: { ds: Dataset; node: GraphNode; nav?: boolean }) {
  const groups = new Map<string, { e: GraphEdge; outgoing: boolean }[]>();
  for (const e of ds.out.get(node.id) ?? []) { const k = edgePhrase(e.type, true); groups.set(k, [...(groups.get(k) ?? []), { e, outgoing: true }]); }
  for (const e of ds.in.get(node.id) ?? []) { const k = edgePhrase(e.type, false); groups.set(k, [...(groups.get(k) ?? []), { e, outgoing: false }]); }
  const go = (id: string) => goTo(ds, id);
  const ctxNode = useStore((s) => s.context?.node);
  return (
    <div className="info">
      {ctxNode === node.id ? <ContextBar ds={ds} /> : nav && <LinkNav ds={ds} />}
      <h3>{node.name}</h3>
      {node.synonyms?.length ? <p className="muted">Also: {node.synonyms.join(', ')}</p> : null}
      {ds.latinByNode.get(node.id)?.latin && <p className="latin">{ds.latinByNode.get(node.id)!.latin} <span className="muted">(TA98 {ds.latinByNode.get(node.id)!.ta98}, via the FMA)</span></p>}
      <p><Badge c={node.confidence} /> <span className="muted">{node.subtype?.replace(/_/g, ' ')}</span></p>
      {node.confidence_note && <p className="note">{node.confidence_note}</p>}
      <MappingBadge ds={ds} node={node.id} />
      {node.attributes?.length ? (
        <dl>
          {node.attributes.map((a, i) => (
            <div key={i}>
              <dt>{attrLabel(a.key)}</dt>
              <dd><LinkedText ds={ds} text={attrValue(a.value)} self={node.id} /> <Badge c={a.confidence} />{a.confidence_note && <p className="note">{a.confidence_note}</p>}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {[...groups].map(([label, rows]) => (
        <div key={label}>
          <h4>{label}</h4>
          <ul className="edges">{rows.map((r, i) => <EdgeRow key={i} ds={ds} e={r.e} outgoing={r.outgoing} onGo={go} />)}</ul>
        </div>
      ))}
      <details>
        <summary>Sources ({node.citations?.length ?? 0})</summary>
        <ul className="cites">
          {node.citations?.map((c, i) => {
            const s = ds.sources.get(c.source);
            return <li key={i}><b>{s?.title ?? c.source}</b>{s?.edition ? `, ${s.edition} ed.` : ''}{c.locator ? `: ${c.locator}` : ''}{c.checked_by ? <span className="muted"> (checked {c.checked_on} by {c.checked_by})</span> : <span className="muted"> (pointer, not yet checked)</span>}</li>;
          })}
        </ul>
        {node.xrefs && <p className="muted">{Object.entries(node.xrefs).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(' · ')}</p>}
      </details>
    </div>
  );
}

function Quiz({ ds, active }: { ds: Dataset; active: boolean }) {
  const quiz = useStore((s) => s.quiz);
  const filter = useStore((s) => s.filter);
  const studySet = useStore((s) => s.studySet);
  const wholeBody = useStore((s) => s.wholeBody);
  const onCut = useStore((s) => s.sliceQuiz.on);
  const sliceMiss = useStore((s) => s.sliceMiss);
  const pool = useMemo(() => quizPool(ds, filter, studySetNodes(ds, studySet), wholeBody).filter((n) => !onCut || hasBody(ds, n.id)), [ds, filter, studySet, wholeBody, onCut]);
  const target = quiz.target ? ds.nodes.get(quiz.target)! : null;

  const next = () => {
    const st = useStore.getState();
    if (st.review) { reviewNext(ds); return; }
    const n = pickNext(pool, st.quiz.recent);
    if (!n) return;
    // Make the target clickable (its layer solid, its group shown), after taking away what the last question added.
    askFind(ds, n.id, studySetNodes(ds, st.studySet), pool.length);
  };
  // A structure with no closed cut face anywhere (an open mesh) can't be asked on a cut face: skip it.
  useEffect(() => { if (active && onCut && sliceMiss && sliceMiss === quiz.target) next(); }, [sliceMiss]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new question when there is none, or when the topic changes and the current one isn't in it.
  // Only while this mode is in use: the panel stays mounted, hidden, in the other modes.
  useEffect(() => {
    if (!active) return;
    const st = useStore.getState();
    const t = st.quiz.target;
    if (st.review ? !t : (!t || !pool.some((n) => n.id === t))) next();
  }, [pool, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const reveal = () => {
    const st = useStore.getState();
    const sc = st.quiz.score;
    // Giving up without clicking counts as a miss.
    st.setQuiz({ revealed: true, score: st.quiz.verdict ? sc : { right: sc.right, tries: sc.tries + 1 } });
    if (!st.quiz.verdict && st.quiz.target) useStudy.getState().record({ node: st.quiz.target, kind: 'find', score: 0, ms: Date.now() - st.quiz.shownAt });
    useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
  };
  const v = quiz.verdict;
  const done = quiz.revealed || (v && v.kind !== 'wrong');
  return (
    <div className="panel">
      <h2>Find the structure</h2>
      <ReviewBar ds={ds} />
      <Peek ds={ds} />
      <div className="score">Score: {quiz.score.right} / {quiz.score.tries}
        <button className="link" onClick={() => useStore.getState().setQuiz({ score: { right: 0, tries: 0 } })}>reset</button>
      </div>
      {target ? (
        <>
          <p className="prompt">Click the <b>{target.name}</b>{target.synonyms?.find((s) => s.startsWith('CN ')) ? ` (${target.synonyms.find((s) => s.startsWith('CN '))})` : ''}{onCut ? ' on the cut face' : ''}.</p>
          <p className="hint">{onCut ? 'Either side counts. Only clicks on the cut face count; drag to turn the model if you want to see it in 3D.' : 'Either side counts. If something is in the way, Alt- or Shift-click it to hide it, or ghost its layer.'}</p>
          {v?.kind === 'correct' && <p className="ok">Correct: {target.name}.</p>}
          {v?.kind === 'part' && <p className="ok">Correct: you clicked the {v.clicked.name}, which is part of the {target.name} in the dataset.</p>}
          {v?.kind === 'wrong' && !quiz.revealed && (
            <p className="bad">Not quite. That was {v.clicked ? <>the <b>{v.clicked.name}</b></> : <b>{prettyMesh(v.meshId)}</b>}. Try again, or show the answer.</p>
          )}
          {quiz.revealed && <p className="muted">The {target.name} is highlighted in green.</p>}
          <div className="actions">
            {!done && <button onClick={reveal}>Show me</button>}
            {done && <button onClick={() => useStore.setState((s) => ({ focusToken: s.focusToken + 1 }))}>Zoom to it</button>}
            {done && <ContextButton ds={ds} id={target.id} />}
            <button className="primary" onClick={next}>{done ? 'Next' : 'Skip'}</button>
          </div>
          {done && <MixupLine ds={ds} node={target.id} />}
          {done && <NodeInfo ds={ds} node={target} />}
        </>
      ) : <p>No structures match this filter.</p>}
      <SliceQuizOptions />
      <StudySetLine />
      <label className="filter">Ask about facts with
        <select value={filter} onChange={(e) => useStore.getState().set({ filter: e.target.value as ConfidenceFilter })}>
          <option value="high">High confidence only</option>
          <option value="high+moderate">High and moderate</option>
          <option value="all">All, including contested</option>
        </select>
      </label>
      <p className="hint">{pool.length} structures in the pool. Every mesh label is a name match that hasn't been reviewed yet, so tell Claude if one is wrong.</p>
    </div>
  );
}

/** Which topic or drill list the questions come from, with a way back to everything. */
export function StudySetLine() {
  const studySet = useStore((s) => s.studySet);
  if (!studySet) return null;
  return (
    <p className="studyset">Studying: <b>{studySetName(studySet)}</b>{' '}
      <button className="link" onClick={() => useStore.getState().set({ studySet: null })}>study everything</button></p>
  );
}

/** Above the info panel: what a followed link is showing, and the way back. */
function LinkNav({ ds }: { ds: Dataset }) {
  const mode = useStore((s) => s.mode);
  const history = useStore((s) => s.history);
  const related = useStore((s) => s.related);
  const from = useStore((s) => s.relatedFrom);
  const shownName = related.map((n) => ds.nodes.get(n)?.name ?? n).join(', ');
  const prev = history[history.length - 1];
  const inContext = useStore((s) => !!s.context);
  if (inContext) return null; // the context view has its own bar
  if (mode === 'explore') {
    if (!prev && !related.length) return null;
    return (
      <div className="linknav">
        {prev && <button className="link" onClick={() => goBack(ds)}>← Back to {ds.nodes.get(prev)?.name ?? prev}</button>}
        {related.length > 0 && (ds.nodes.get(useStore.getState().selectedNode ?? '')?.kind === 'pathology'
          ? <span className="muted"> What it affects is shown in green: {shownName}.</span>
          : <span className="muted"> No model of its own yet: the {shownName}, which it is part of, is shown in green.</span>)}
      </div>
    );
  }
  if (!related.length) return null;
  return (
    <div className="linknav">
      <span>{from ? <>The <b>{ds.nodes.get(from)?.name}</b> has no model of its own yet, so the <b>{shownName}</b> it is part of is shown in green.</> : <>Showing <b>{shownName}</b> in green.</>}</span>{' '}
      <button className="link" onClick={clearShown}>Back to the question</button>
    </div>
  );
}
