import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadDataset } from './data';
import { loadModelUrls } from './Viewer';
import './styles.css';
import { useStore } from './store';

// For automated checks and review renders.
(window as unknown as { __agStore: typeof useStore }).__agStore = useStore;

const root = createRoot(document.getElementById('root')!);
Promise.all([loadDataset(), loadModelUrls()])
  .then(([ds]) => root.render(<App ds={ds} />))
  .catch((err: Error) => root.render(<p className="fatal">Could not load the dataset: {err.message}</p>));
