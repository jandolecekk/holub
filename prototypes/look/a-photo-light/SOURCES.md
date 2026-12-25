# Sources of technique A

All from [Poly Haven](https://polyhaven.com), licence [CC0](https://polyhaven.com/license). No file is over 1 MB, so nothing sits in `big/`.

| File here | Made from | Author |
| --- | --- | --- |
| `sky.jpg` | [kloppenheim_06_puresky](https://polyhaven.com/a/kloppenheim_06_puresky), `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/kloppenheim_06_puresky_4k.hdr` | Greg Zaal, sky edits Jarod Guest |
| `cobble.jpg` | [patterned_cobblestone](https://polyhaven.com/a/patterned_cobblestone) | Rob Tuytel |
| `plaster.jpg` | [painted_plaster_wall](https://polyhaven.com/a/painted_plaster_wall) | Amal Kumar |
| `stone.jpg` | [sandstone_cracks](https://polyhaven.com/a/sandstone_cracks) | Rob Tuytel |
| `roof.jpg` | [clay_roof_tiles_02](https://polyhaven.com/a/clay_roof_tiles_02) | Amal Kumar |

The tone curve in `passes.ts` follows AgX in three.js (MIT), which is based on Filament (Apache 2.0).

## Making the files again

Python 3 with numpy and pillow. `IN` is an empty folder outside the repo.

```bash
for t in patterned_cobblestone painted_plaster_wall sandstone_cracks clay_roof_tiles_02; do for m in diff nor_gl; do
  curl -sSf "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/$t/${t}_${m}_1k.jpg" -o "$IN/${t}_$m.jpg"; done; done
python3 tools/bake_detail.py "$IN" .
curl -sSf https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/kloppenheim_06_puresky_4k.hdr -o "$IN/sky.hdr"
python3 tools/bake_sky.py "$IN/sky.hdr" .   # prints the numbers at the top of light.ts
```
