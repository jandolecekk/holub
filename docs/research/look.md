# Which technique makes low flight look real

Five prototypes, the same two cameras: Old Town Square at 8 m, Charles Bridge at 5 m above the deck. Code: `prototypes/look`. The stills named here are in the side-session notes, folder `look/`, not in the repo.

## Recommendation

**Build the hybrid (D, `mix=1`): the evening light of A on the rebuilt buildings and paving of B near the pigeon, the photographed mesh further away.** It is the only one that fixes the shape, and shape is what makes today's city look unloaded.

**It is proven for open places only.** In three views of two streets nobody had tuned it fails: the walls are flat and clean, but the facade pictures are smears, because the aerial photos hardly saw into the streets. So build it first for the square, the bridge and the embankments. Narrow streets need facades that do not come from this photo; that is not solved here.

## Why today's city looks like unloaded chunks

Everything was already loaded. In both views the streamer reports nothing missing, and every tile near the camera is level 16, the finest the source has. Faster loading cannot fix this.

Bridge view, visible tiles of each level:

| Level | Nearest tile | Triangle edge, median | Photo dot, median |
|---|---|---|---|
| 16 (finest) | at the camera | 0.90 m | 6.5 cm |
| 15 | 72 m | 1.9 m | 13 cm |
| 14 | 131 m | 3.1 m | 26 cm |

1. **Shape, the main cause.** With triangles 0.9 m wide a person is a block of a few faces, a statue a stump, a wall a crumpled sheet: `diag-clay-bridge.jpg`, `diag-clay-square.jpg`.
2. **Photo resolution.** A screen pixel covers about 1 cm at 10 m, a photo dot 6.5 cm: `diag-texel-bridge.jpg`, red is 4 pixels and more per dot.
3. **Baked light.** The shadows and people of that day are printed on the ground and contradict the evening sun: `diag-photo-square.jpg`.
4. **Relighting.** A low sun on crumpled walls gives false shading. West walls were in the shade when photographed, so today they stay dark.
5. **Level swaps** are not the cause in these views: `diag-level-bridge.jpg` is one level (red) out to about 70 m.

## Comparison

Frame time in ms, 1254 x 1170, `gl.readPixels` after each frame. Lowest and highest **median** of the runs, in brackets the single fastest frame. Other sessions used the same graphics card, so the same scene differs up to 2.8 times between runs: read these as "fits" or "does not fit", not as a ranking.

| | Runs | Square | Runs | Bridge |
|---|---|---|---|---|
| Today | 3 | 9.5 to 13.3 (4.9) | 2 | 9.3 to 12.4 (5.3) |
| A light and detail | 3 | 11.5 to 16.2 (8.6) | 1 | 15.1 (9.7) |
| B rebuilt | 3 | 6.4 to 17.7 (5.2) | 2 | 10.8 to 11.7 (8.3) |
| C splats, 1.5 million, moving | 1 | 78 (43) | 1 | 90 (38) |
| D hybrid (mix) | 2 | 8.7 to 14.8 (7.4) | 1 | 11.1 (8.8) |
| E procedural detail | 2 | 8.7 to 16.0 (6.4) | 1 | 11.3 (9.8) |

These are pictures of the city alone, without pigeon, people and streaming. In five of the square runs (two of A, two of B, one of E) only 112 to 118 of the 125 tiles had arrived when the measurement began, because the test page waited 30 seconds at most; those runs are slightly too kind. A and D redraw their shadow maps every frame here (`cache=0`), as flight would.

| | A light and detail | B rebuilt | C splats | **D hybrid (mix)** | E procedural detail |
|---|---|---|---|---|---|
| Looks real at 5 to 8 m | light yes, shapes no | shapes yes, light and tone weaker | not shown: no usable input | **best in both views** | plain facades better, the rest still melted |
| Extra download | 2.55 MB | 1.72 MB, plus the baked facades below | 17.5 MB per place (test splat) | 5.8 MB, plus the baked facades below | 0 |
| Licence | CC0 | CC0, IPR CC BY | Spark MIT | CC0, IPR CC BY | IPR CC BY |
| Effort (estimate) | about 1 week | part of D | own capture, about 1 to 2 days per place | about 6 weeks for square and bridge, see the steps | 1.5 to 2 weeks |
| Whole centre | yes | shape about 80 % of walls by script, facades only where the photo saw them | 2 to 5 places at most | as B | yes |

Stills: `today-*`, `a-photo-light-*`, `b-rebuilt-*`, `c-splats-*` (frame cost only, not looks), `d-mix-*`, `e-detail-*`; streets: `street-today.jpg`, `street-mix.jpg`, `street-mix-2.jpg`, `wide-street-mix.jpg`.

**C is closed.** 1.5 million splats, sampled from today's mesh as a cost test, take 78 ms on the square and 90 ms on the bridge with a moving camera. Open photos are too poor as well: 86 of 150 photos of the square fit together, in mixed light; those of the bridge tower fell into pieces of at most 31; the one video tried only turns on the spot. A free trainer for Apple Silicon exists (Brush 0.3.0, Apache-2.0). It was prepared but **not run**, because the frame cost alone rules the technique out. So "an M5 can train one" is likely, not shown.

## Frame cost

- **Rebuilt surfaces are not measurably dearer than today.** B is in the same range as today although it draws more triangles. How much replacing tiles saves in the hybrid could not be separated from the noise.

- **A cheaper tile shader is the biggest lever.** Alternating frames, 1254 x 1170, saving against today:

| | Square | Bridge |
|---|---|---|
| One texture read, plain Lambert | 3.2 ms | 3.3 ms |
| No photo tiles at all | 4.6 ms | 4.5 ms |
| Tiles within 120 m hidden, nothing in their place | 0.9 ms | 1.7 ms |

  The streaming research measured about 10 ms for the tile shader at 1.5 times the pixels per side.
- Hiding near tiles saves little by itself: what lies behind them is drawn instead. Only 12 of 123 tiles in the square and 4 of 142 on the bridge are fully replaced. 38 and 88 more are out of sight behind the clean surfaces, which needs an occlusion test in flight (computed from the height map, the bridge is an upper bound).
- **Textures in flight:** do not upload `SRGBColorSpace` pictures (about 6 ms each, against 0.5 ms for plain RGBA8, measured by the streaming research). Decode sRGB in the shader or use compressed blocks. The prototypes upload everything before the first frame, so they do not show this cost.
- The prototype prepares everything while loading: 23 s on the square. The game has to ship this as finished files.

## How far a script gets

Computed by `prototypes/look/b-rebuilt/tools/scale.mjs`, details in `prototypes/look/b-rebuilt/SCALING.md`. The route is Old Town Square, Charles Bridge, Malá Strana.

| Area | Buildings | of them script alone | Outside walls | of them script alone | Open ground | Download |
|---|---|---|---|---|---|---|
| Route, 60 m each side | 214 | 193 | 164,000 m² | 77 % | 52,000 m² | 50 MB |
| Route, 100 m | 340 | 307 | 294,000 m² | 80 % | 92,000 m² | 90 MB |
| Route, 150 m | 517 | 459 | 482,000 m² | 79 % | 151,000 m² | 148 MB |
| Whole centre | 2,396 | 2,043 | 2,947,000 m² | 80 % | 1,715,000 m² | 911 MB |

- **"Script alone" is about shape only:** model and photo agree within 1.5 m over 75 % of the footprint, no higher than 35 m, no steep roofs, no landmark. It does **not** say the facade picture is usable. The street views passed no such test and look bad, so the usable share is smaller. It is not measured.
- Download is extrapolated from the square alone (2.48 MB). The bridge bake is 2.77 MB, the street bake 3.85 MB.
- The data has no street names, so streets cannot be listed by name. Open ground includes parks.
- **By hand near the route:** Charles Bridge and its towers, Týn, Old Town Hall, St Francis, St Salvator, the Clementinum tower, Our Lady below the Chain, and 55 statues within 100 m.

## What still looks wrong in the hybrid

- Týn: frayed thin spires, rebuilt and photo pieces side by side. Gable tops on the right of the square are ragged.
- Ground floors on the right of the square are vertical streaks where awnings hid the wall.
- The statues are placeholders made in code, not the real ones. The other statues, the Hus monument and all trees but one are still melted. Real statues need scans with a clear licence; three scans without one were tried and removed.
- The bridge tower is flat: its sculptures are only a blurred picture.
- The river bank left of the bridge is a bare brown slope, as in the game today.
- Shadows follow the still camera; in flight they have to be redrawn.

## Steps into `src`

Each step can ship alone. Times are estimates for one developer.

1. **Cheap tile shader** in `src/city/photo/photo-material.ts`: fewer texture reads, detail only near the camera. It pays for the rest. A few days.
2. **Light:** sky, sun, tone and passes from `a-photo-light/{light,passes,material,maps}.ts` into `src/world`, with quality levels. About 1 week.
3. **Offline bake:** turn `b-rebuilt/{plan,facades,windows,bake,ground}.ts` and the shadow removal in `d-hybrid/survey.ts` into `scripts/build-near.mjs`, which writes finished pieces for the square and the bridge. 2 weeks.
4. **Near layer:** a new `src/city/near` that loads those pieces next to the photo tiles, cuts the photo with `b-rebuilt/cut.ts` and blends by distance, without sRGB uploads. 1 to 2 weeks.
5. **Paving, parapets, column, tree** from `d-hybrid/{ground,stone,trees,match}.ts`. Heights and hits must follow the new surfaces. About 1 week.
6. **Check before going further:** fly the route, mark every bad facade, and try generated facades (plaster colour from the photo, window rhythm from the upper floors) on one narrow street. Only then decide about the whole centre.

Until step 6 succeeds, keep narrow streets out of low flight, or accept today's look there.
