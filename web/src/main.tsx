import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadDataset } from './data';
import { loadModelUrls } from './Viewer';
import './styles.css';
import { useStore } from './store';
import { loadStudy, useStudy } from './study';

// For automated checks and review renders.
(window as unknown as { __agStore: typeof useStore; __agStudy: typeof useStudy }).__agStore = useStore;
(window as unknown as { __agStudy: typeof useStudy }).__agStudy = useStudy;

const root = createRoot(document.getElementById('root')!);
Promise.all([loadDataset(), loadModelUrls(), loadStudy()])
  .then(([ds]) => root.render(<App ds={ds} />))
  .catch((err: Error) => root.render(<p className="fatal">Could not load the dataset: {err.message}</p>));
