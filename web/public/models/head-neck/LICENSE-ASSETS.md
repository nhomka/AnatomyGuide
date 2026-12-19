# Licence of the 3D assets in this folder

The `.glb` files here are a **head and neck subset** of the Z-Anatomy model, taken from the
GLB export published at https://github.com/nqwrc/3d-anatomy (commit
8ca3b7421bcfbe88b85859eb1983d5cf79f21749), flattened, filtered and recompressed by
`web/scripts/extract-head-neck.mjs`. They are distributed under
**CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/), with these attributions:

- "BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan"
- "Z-Anatomy - The open source atlas of anatomy - CC-BY-SA 4.0"
- "Cranial Nerves and Foramina - by University of Dundee, CAHID - CC-BY 4.0"

The upstream notice is kept unmodified as `UPSTREAM-License.txt`.

## Added from another source

- **Inner ear** (`Bony cochlea`, `Bony vestibule`, `Bony semicircular canals`, left and
  right, in `nerves.glb`): the bony labyrinth of specimen F01 from Wimmer W, Anschuetz L,
  Weder S, Wagner F, Delingette H, Caversaccio M, "Human bony labyrinth dataset:
  Co-registered CT and micro-CT images, surface models and anatomical landmarks",
  *Data in Brief* 27:104782 (2019), https://doi.org/10.1016/j.dib.2019.104782; data
  https://doi.org/10.5281/zenodo.3355272, **CC BY 4.0**
  (https://creativecommons.org/licenses/by/4.0/). Changed by `web/scripts/inner-ear.py`:
  split into three parts (our approximate rule, not the authors'), smoothed, decimated,
  moved into this model by a rigid landmark fit, and mirrored for the right ear.

## Left out on purpose

- **Dundee inner ear** (cochlea, vestibule; University of Dundee, CC BY-NC-SA 4.0). Its
  non-commercial clause would make the whole asset set non-commercial. The CC BY inner
  ear above takes its place.
- **Cerebral cortex parcellation and telencephalic white matter** ("Brainder" and
  "White matter", University of Washington). The upstream notice names them but states no
  licence.

The upstream export (nqwrc/3d-anatomy) is published as a whole under CC BY-NC-SA 4.0
because it keeps those NC parts. This subset excludes both NC components (the kidney is
outside the head and neck), so it relies on the CC BY-SA terms of the remaining
components. That repository's own export work is a mechanical conversion of the
Z-Anatomy Blender file. This is our reading, not legal advice; re-check before any
commercial or public release.

These files are separate from the app code and do not change its licence.
