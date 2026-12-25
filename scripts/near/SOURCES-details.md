# Sources of the detail layers

`node scripts/near/details.mjs` downloads these and writes `public/data/near/detail/*.webp` (1.1 MB). All CC0, 1K JPG.

| Layer | From | Licence | Author |
|---|---|---|---|
| `setts` | https://ambientcg.com/a/PavingStones046 | CC0 | ambientCG |
| `blocks` | https://polyhaven.com/a/medieval_blocks_03 | CC0 | Rob Tuytel, Poly Haven |
| `stone` | https://polyhaven.com/a/sandstone_cracks | CC0 | Rob Tuytel, Poly Haven |
| `plaster` | https://polyhaven.com/a/painted_plaster_wall | CC0 | Amal Kumar, Poly Haven |
| `rooftile` | https://polyhaven.com/a/clay_roof_tiles_03 | CC0 | Amal Kumar, Poly Haven |
| `slate` | https://polyhaven.com/a/roof_slates_02 | CC0 | Rob Tuytel, Poly Haven |
| `wood` | https://polyhaven.com/a/weathered_planks | CC0 | Dario Barresi and Dimitrios Savva, Poly Haven |

Each file is four grey pictures of 512 x 512 below each other: slope to the right, slope up, brightness against the surroundings
(128 = the same), roughness. Colour is left out: it comes from the pictures and tints of the near city.

The leaf pattern is made in code (`src/city/near/leaves.ts`).
