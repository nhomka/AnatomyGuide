// Back to where you were: a jump to another mode saves the place it left.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { useStore } from './store';
import { backPlace, leaveContext, placeLabel, switchMode } from './nav';
import { openCompare } from './Mixups';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('back to where you were', () => {
  it('returns to the mode, selection and link trail left', () => {
    useStore.setState({ mode: 'explore', places: [], context: null, history: ['ag:masseter'] });
    useStore.getState().select('ag:mandibular_nerve');
    useStore.getState().set({ history: ['ag:masseter'] });
    switchMode('progress');
    expect(placeLabel(ds, useStore.getState().places[0])).toBe('Mandibular nerve');
    useStore.getState().select(null);
    backPlace(ds);
    expect(useStore.getState()).toMatchObject({ mode: 'explore', selectedNode: 'ag:mandibular_nerve', history: ['ag:masseter'], places: [] });
  });
  it('a comparison opened from Progress goes back to Progress when left', () => {
    useStore.setState({ mode: 'progress', places: [], context: null, isolated: null });
    openCompare(ds, 'ag:masseter', 'ag:temporalis');
    expect(useStore.getState()).toMatchObject({ mode: 'explore', context: { compare: 'ag:temporalis', returns: true } });
    leaveContext(ds);
    expect(useStore.getState()).toMatchObject({ mode: 'progress', context: null, isolated: null, places: [] });
  });
  it('comes back to a comparison it left', () => {
    useStore.setState({ mode: 'explore', places: [], context: null });
    useStore.getState().select('ag:masseter');
    useStore.getState().set({ history: [] });
    // opened in place (not from Progress), then a jump away
    openCompare(ds, 'ag:masseter', 'ag:temporalis');
    switchMode('identify');
    expect(useStore.getState().context).toBeNull();
    backPlace(ds);
    expect(useStore.getState()).toMatchObject({ mode: 'explore', context: { node: 'ag:masseter', compare: 'ag:temporalis' } });
  });
});

describe('undo a hide', () => {
  it('brings back only the last structure hidden', () => {
    useStore.setState({ hiddenMeshes: ['x'], hideUndo: [] });
    useStore.getState().hideMeshes(['a']);
    useStore.getState().hideMeshes(['b', 'c']);
    useStore.getState().undoHide();
    expect(useStore.getState().hiddenMeshes.sort()).toEqual(['a', 'x']);
    useStore.setState({ hiddenMeshes: ['x'] }); // 'a' came back some other way
    useStore.getState().hideMeshes(['d']);
    useStore.getState().undoHide();
    useStore.getState().undoHide();
    expect(useStore.getState()).toMatchObject({ hiddenMeshes: ['x'], hideUndo: [] });
  });
});
