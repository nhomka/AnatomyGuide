// Rebuilds the dataset and copies dist/graph.json into the app.
//   npm run data      (needs Python with requirements.txt installed)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const py = process.platform === 'win32' ? 'python' : 'python3';
execFileSync(py, [path.join(repo, 'tools', 'build.py')], { cwd: repo, stdio: 'inherit' });
fs.copyFileSync(path.join(repo, 'dist', 'graph.json'), path.join(repo, 'web', 'public', 'data', 'graph.json'));
console.log('copied dist/graph.json -> web/public/data/graph.json. Run "npm run assets" if structures changed.');
