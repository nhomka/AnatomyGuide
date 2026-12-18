# Licence of the 3D assets in this folder

The `.glb` files here are built by `web/scripts/build-female.mjs` from the **HuBMAP Human
Reference Atlas (HRA) 3D Reference Object Library**, Visible Human Female, version 1.2
(https://github.com/hubmapconsortium/ccf-3d-reference-object-library, folder
`VH_Female/v1.2`, commit f1a3a63f110e27ff0736047d52d04dba5d3087f9).

- Creators: Kristen Browne and Heidi Schlehlein, with Bruce W. Herr II, Ellen Quardokus,
  Andreas Bueckle and Katy Börner. Publisher: HuBMAP. Funder: National Institutes of Health
  (award OT2OD026671). Library: https://humanatlas.io/3d-reference-library
- Licence: **Creative Commons Attribution 4.0** (https://creativecommons.org/licenses/by/4.0/).
  The library's licence file is kept unmodified as `UPSTREAM-LICENSE.txt`.
- Neither HuBMAP nor the creators endorse this app.

## Changes we made

Selected 46 objects (bony pelvis compact bone, uterus, uterine tubes, ovaries, vagina,
uterine ligaments and peritoneal folds, uterine vessels); left out the spongy bone, the
uterine wall shells, the uterovesical pouch and the bladder. Moved, rotated and uniformly
scaled all of them by one transform so the pelvis sits on the Z-Anatomy femurs and spine
(see `fit` in `public/data/female-mesh-map.json`). Renamed them, gave them our own colours,
recomputed normals, and recompressed them. No shape was edited and no anatomy was added.

CC BY 4.0 material may be combined into the CC BY-SA 4.0 Z-Anatomy set the app ships. This
is our reading, not legal advice; re-check before any commercial or public release.

## Known gaps and source notes

- No female external genitalia, perineum or pelvic floor, mammary gland, ovarian vessels or
  female urethra in this set. The Z-Anatomy (male) bladder, rectum, pelvic floor and
  perineal muscles stay in place in the female view.
- The HRA ovaries are coarse (about 400 triangles each).
- The HRA's round ligament objects carry the opposite side names to every other object in
  the set (its "right" round ligament lies on the same side as its left ovary). Our ids go by
  position, like the rest of the set.
