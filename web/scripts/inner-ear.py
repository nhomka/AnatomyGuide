"""Builds the inner ear meshes (bony labyrinth) for the head and neck model.

    pip install nibabel scikit-image scipy trimesh fast-simplification
    python3 web/scripts/inner-ear.py

Writes web/scripts/sources/inner-ear.glb, which scripts/extract-head-neck.mjs adds to the
nerves file (layer "senses", group "Ear").

Source: specimen F01 (a left ear) of Wimmer W, Anschuetz L, Weder S, Wagner F, Delingette H,
Caversaccio M. "Human bony labyrinth dataset: Co-registered CT and micro-CT images, surface
models and anatomical landmarks." Data in Brief 27:104782 (2019),
doi:10.1016/j.dib.2019.104782; data doi:10.5281/zenodo.3355272. Licence CC BY 4.0.

Changes made here (CC BY asks us to say so):
1. The micro-CT label (one region: the whole bony labyrinth) is split into three parts by
   Claude's rule below, NOT by the authors: the vestibule is the widest chamber around the
   authors' vestibule landmark (V) - every voxel inside a ball that fits a lumen at least
   1 mm in radius; what is left falls into two pieces, the cochlea (the piece holding the
   helicotrema landmark, A) and the semicircular canals. The borders are approximate.
2. Each part is smoothed, turned into a surface and decimated.
3. It is moved into the Z-Anatomy model's space by a rigid fit (no scaling) of three of the
   authors' landmarks onto points of the Z-Anatomy meshes (CC BY-SA parts only):
     OW (oval window centre)   -> centre of the stapes footplate (medial end of Stapes.l)
     C  (basal turn centre)    -> lateral end of Cochlear nerve.l
     V  (vestibule centre)     -> lateral end of Vestibular nerve.l
   The points are fixed below (measured from Z-Anatomy @ 8ca3b74, in mm). As a check only,
   the placed parts lie a median 0.5-1.2 mm from the excluded Dundee inner ear meshes.
4. The right ear is the left ear mirrored (one specimen serves both sides).
"""
import io, json, os, sys, urllib.request, zipfile
import numpy as np
import nibabel as nib
import trimesh
from scipy import ndimage
from skimage import measure

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '..', '.cache', 'inner-ear')
OUT = os.path.join(HERE, 'sources', 'inner-ear.glb')
SPECIMEN = 'F01'
URL = f'https://zenodo.org/api/records/3355272/files/{SPECIMEN}.zip/content'
CORE_RADIUS_MM = 1.0
FACES = {'Bony cochlea': 8000, 'Bony vestibule': 4000, 'Bony semicircular canals': 6000}
COLOR = [0.86, 0.75, 0.66, 1.0]
# Z-Anatomy points (mm, model space: Y up, model faces +Z, its left is +X).
TARGET = {'OW': [41.65, 1581.26, -4.27], 'C': [37.32, 1580.05, 0.24], 'V': [39.15, 1582.17, -4.34]}


def fetch():
    os.makedirs(CACHE, exist_ok=True)
    d = os.path.join(CACHE, SPECIMEN)
    if not os.path.isdir(d):
        print('download', URL)
        with urllib.request.urlopen(URL) as r:
            zipfile.ZipFile(io.BytesIO(r.read())).extractall(CACHE)
    return d


def split(a, zooms, marks):
    """Label volume -> {part: mask}. See the module notes for the rule."""
    dt = ndimage.distance_transform_edt(a, sampling=zooms)
    lab, _ = ndimage.label(dt > CORE_RADIUS_MM)
    core = lab == lab[tuple(marks['V'])]
    assert core.any(), 'vestibule landmark is not inside the wide chamber'
    d2, ind = ndimage.distance_transform_edt(~core, sampling=zooms, return_indices=True)
    vest = a & (d2 <= dt[ind[0], ind[1], ind[2]] + 0.05)
    rl, n = ndimage.label(a & ~vest)
    sizes = ndimage.sum(rl > 0, rl, range(1, n + 1))
    big = [i + 1 for i in np.argsort(sizes)[::-1][:2]]
    idx = np.argwhere(np.isin(rl, big))
    coch = rl[tuple(idx[np.argmin(((idx - marks['A']) ** 2).sum(1))])]
    canals = [b for b in big if b != coch][0]
    seeds = np.zeros(a.shape, np.int8)
    seeds[vest], seeds[rl == coch], seeds[rl == canals] = 2, 1, 3
    # Crumbs (tiny pieces) join the nearest part.
    _, ind = ndimage.distance_transform_edt(seeds == 0, return_indices=True)
    full = np.where(a, seeds[ind[0], ind[1], ind[2]], 0)
    return {'Bony cochlea': full == 1, 'Bony vestibule': full == 2, 'Bony semicircular canals': full == 3}


def kabsch(src, dst):
    cs, cd = src.mean(0), dst.mean(0)
    U, _, Vt = np.linalg.svd((src - cs).T @ (dst - cd))
    D = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))])
    R = Vt.T @ D @ U.T
    return R, cd - R @ cs


def main():
    d = fetch()
    im = nib.load(os.path.join(d, 'uCT', f'{SPECIMEN}_uCT_LABELS.nii'))
    a = np.asarray(im.dataobj) > 0
    A, inv = im.affine, np.linalg.inv(im.affine)
    desc = json.load(open(os.path.join(d, f'{SPECIMEN}_DESC.json')))
    assert desc['SIDE'] == 'LEFT'
    L = desc['LANDMARKS']
    marks = {k: np.round(inv @ np.r_[p, 1])[:3].astype(int) for k, p in L.items()}
    R, t = kabsch(np.array([L[k] for k in TARGET]), np.array(list(TARGET.values())))
    res = np.linalg.norm((R @ np.array([L[k] for k in TARGET]).T).T + t - np.array(list(TARGET.values())), axis=1)
    print('landmark fit residuals (mm):', res.round(2))

    scene = trimesh.Scene()
    mat = trimesh.visual.material.PBRMaterial(baseColorFactor=COLOR, roughnessFactor=0.65, metallicFactor=0)
    for name, mask in split(a, im.header.get_zooms(), marks).items():
        m = ndimage.gaussian_filter(mask.astype(np.float32), 1.0)
        v, f, _, _ = measure.marching_cubes(np.pad(m, 2), 0.5)
        v = (A[:3, :3] @ (v - 2).T).T + A[:3, 3]          # voxel -> specimen mm
        v = ((R @ v.T).T + t) / 1000                        # -> model metres
        left = trimesh.Trimesh(v, f[:, ::-1]).simplify_quadric_decimation(face_count=FACES[name])
        right = trimesh.Trimesh(left.vertices * [-1, 1, 1], left.faces[:, ::-1])
        for side, mesh in (('l', left), ('r', right)):
            mesh.visual = trimesh.visual.TextureVisuals(material=mat)
            scene.add_geometry(mesh, node_name=f'{name}.{side}', geom_name=f'{name}.{side}')
        print(f'{name}: {len(left.faces)} faces, {abs(left.volume) * 1e9:.1f} mm3 per side')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    scene.export(OUT)
    print('wrote', OUT, os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    sys.exit(main())
