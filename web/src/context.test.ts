// Show in context: a structure with everything the dataset links it to, and back to the view.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { useStore } from './store';
import { contextBack, contextOf, exitContext, showContext, shownNodes, walkContext } from './context';
import { askFind } from './reviewSession';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('show in context', () => {
  it('lists what a nerve supplies and where it runs, each with its link', () => {
    const items = contextOf(ds, 'ag:hypoglossal_nerve');
    expect(items).toContainEqual(expect.objectContaining({ id: 'ag:genioglossus', rel: 'Innervates', at: 'ag:genioglossus' }));
    // The canal has no mesh: it is shown as the bone it is on.
    const canal = items.find((i) => i.id === 'ag:hypoglossal_canal');
    expect(canal?.rel).toBe('Passes through');
    expect(canal?.at).toBeTruthy();
    // Systems are groupings, not neighbours on the model.
    expect(items.some((i) => ds.nodes.get(i.id)?.kind === 'system')).toBe(false);
  });
  it('a foramen shows what passes through it', () => {
    const items = contextOf(ds, 'ag:jugular_foramen');
    const through = items.filter((i) => i.rel === 'Transmits').map((i) => i.id);
    expect(through).toEqual(expect.arrayContaining(['ag:glossopharyngeal_nerve', 'ag:vagus_nerve', 'ag:accessory_nerve']));
  });
  it('a condition shows what it affects', () => {
    const items = contextOf(ds, 'ag:otosclerosis');
    expect(items.some((i) => i.rel === 'Affects' && i.id === 'ag:stapes')).toBe(true);
  });
  it('sets up the view and goes back to the one it replaced', () => {
    useStore.setState({ mode: 'explore', context: null, isolated: null, hiddenMeshes: [], hiddenGroups: ['muscles/Tongue'] });
    const before = useStore.getState().layers;
    useStore.getState().select('ag:hypoglossal_nerve');
    showContext(ds, 'ag:hypoglossal_nerve');
    const st = useStore.getState();
    expect(st.context?.node).toBe('ag:hypoglossal_nerve');
    expect(st.related).toContain('ag:genioglossus');
    expect(st.related).toEqual(shownNodes(ds, 'ag:hypoglossal_nerve', st.context!.items));
    for (const m of ds.meshesByNode.get('ag:genioglossus')!) expect(st.isolated).toContain(m);
    expect(st.layers.muscles).toBe('solid');
    walkContext(ds, 'ag:genioglossus');
    expect(useStore.getState()).toMatchObject({ selectedNode: 'ag:genioglossus', context: { node: 'ag:genioglossus', trail: ['ag:hypoglossal_nerve'] } });
    contextBack(ds);
    expect(useStore.getState()).toMatchObject({ selectedNode: 'ag:hypoglossal_nerve', context: { node: 'ag:hypoglossal_nerve', trail: [] } });
    // Something hidden meanwhile stays hidden: only what the view changed is undone.
    const gg = ds.meshesByNode.get('ag:genioglossus')!;
    useStore.getState().hideMeshes(gg);
    exitContext();
    expect(useStore.getState()).toMatchObject({ context: null, isolated: null, related: [], hiddenGroups: ['muscles/Tongue'], layers: before });
    for (const m of gg) expect(useStore.getState().hiddenMeshes).toContain(m);
  });
  it('while quizzed, a linked structure opens beside the question', () => {
    useStore.setState({ mode: 'identify', context: null, peek: null });
    useStore.getState().setIdentify({ target: 'ag:hypoglossal_nerve' });
    showContext(ds, 'ag:hypoglossal_nerve');
    walkContext(ds, 'ag:genioglossus');
    expect(useStore.getState()).toMatchObject({ peek: 'ag:genioglossus', context: { node: 'ag:genioglossus' } });
    contextBack(ds);
    expect(useStore.getState()).toMatchObject({ peek: null, context: { node: 'ag:hypoglossal_nerve' } });
    exitContext();
  });
  it('leaves on a new question or a change of mode', () => {
    useStore.setState({ mode: 'quiz', context: null, isolated: null });
    showContext(ds, 'ag:masseter');
    askFind(ds, 'ag:temporalis', null);
    expect(useStore.getState().context).toBeNull();
    showContext(ds, 'ag:masseter');
    useStore.getState().set({ mode: 'explore' });
    expect(useStore.getState()).toMatchObject({ context: null, isolated: null });
  });
});
