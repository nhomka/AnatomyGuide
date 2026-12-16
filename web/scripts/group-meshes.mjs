// Assigns each mesh in public/models/head-neck/meshes.json its viewer layer and group
// from scripts/mesh-groups.json (first matching rule for the mesh's GLB file).
//   npm run groups        (also run at the end of npm run assets)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const listPath = path.join(here, '..', 'public', 'models', 'head-neck', 'meshes.json');
const { rules } = JSON.parse(fs.readFileSync(path.join(here, 'mesh-groups.json'), 'utf8'));
const compiled = rules.map((r) => ({ ...r, re: new RegExp(r.match, 'i') }));

export function groupMeshes(meshes) {
  return meshes.map((m) => {
    const file = m.file ?? m.layer;
    const name = m.id.replace(/\.(l|r)$/, '');
    const rule = compiled.find((r) => r.file === file && r.re.test(name));
    if (!rule) throw new Error(`no group rule for ${m.id} in ${file}.glb`);
    return { id: m.id, file, layer: rule.layer, group: rule.group, min: m.min, max: m.max };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = groupMeshes(JSON.parse(fs.readFileSync(listPath, 'utf8')));
  fs.writeFileSync(listPath, JSON.stringify(out));
  const counts = {};
  for (const m of out) counts[`${m.layer} / ${m.group}`] = (counts[`${m.layer} / ${m.group}`] ?? 0) + 1;
  console.log(counts);
}
