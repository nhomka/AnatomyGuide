import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadDataset } from './data';
import { loadModelUrls } from './Viewer';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
Promise.all([loadDataset(), loadModelUrls()])
  .then(([ds]) => root.render(<App ds={ds} />))
  .catch((err: Error) => root.render(<p className="fatal">Could not load the dataset: {err.message}</p>));
