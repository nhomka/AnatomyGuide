// Following links between structures: Explore selects with Back; quiz modes show in green.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { useStore } from './store';
import { clearShown, goBack, goTo } from './related';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('links between structures', () => {
  it('in Explore, a link selects the structure and Back returns', () => {
    useStore.setState({ mode: 'explore', history: [] });
    useStore.getState().select('ag:masseter');
    goTo(ds, 'ag:mandibular_nerve');
    expect(useStore.getState()).toMatchObject({ selectedNode: 'ag:mandibular_nerve', history: ['ag:masseter'], related: [] });
    goBack(ds);
    expect(useStore.getState()).toMatchObject({ selectedNode: 'ag:masseter', history: [] });
  });
  it('while quizzed, a link shows the structure in green and leaves the question alone', () => {
    useStore.setState({ mode: 'identify', selectedNode: null });
    goTo(ds, 'ag:mandibular_nerve');
    expect(useStore.getState()).toMatchObject({ related: ['ag:mandibular_nerve'], relatedFrom: null, selectedNode: null });
    goTo(ds, 'ag:superior_orbital_fissure'); // no mesh: shown as its bone
    expect(useStore.getState()).toMatchObject({ related: ['ag:sphenoid_bone'], relatedFrom: 'ag:superior_orbital_fissure' });
  });
  it('a condition opens in Explore and shows what it affects in green', () => {
    useStore.setState({ mode: 'explore', history: [] });
    useStore.getState().select('ag:stapes');
    goTo(ds, 'ag:otosclerosis');
    const st = useStore.getState();
    expect(st).toMatchObject({ selectedNode: 'ag:otosclerosis', history: ['ag:stapes'] });
    expect(st.related).toEqual(expect.arrayContaining(['ag:stapes', 'ag:cochlea']));
    goBack(ds);
    expect(useStore.getState()).toMatchObject({ selectedNode: 'ag:stapes', related: [] });
  });
  it('while quizzed, a condition opens beside the question and closes with it', () => {
    useStore.setState({ mode: 'quiz', selectedNode: null, peek: null });
    goTo(ds, 'ag:otosclerosis');
    expect(useStore.getState()).toMatchObject({ peek: 'ag:otosclerosis', selectedNode: null });
    expect(useStore.getState().related).toContain('ag:stapes');
    clearShown();
    expect(useStore.getState()).toMatchObject({ peek: null, related: [] });
  });
});
