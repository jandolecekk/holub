# Why the city hitched, and what removes it

Measured on 25 December 2026 on an Apple M5, three.js 0.188, headless Chrome 159 with Metal, 1881 x 1755 pixels (1254 x 1170 at pixel ratio 1.5).

## In short

- **One texture format caused most of the stutter.** Sending one photo of 1024 x 512 to the graphics card as an sRGB texture took about 6 ms. The same bytes without the sRGB mark took 0.5 ms, packed as BC1 blocks 0.1 ms. Up to five photos went up in one frame.
- **Pops had two causes.** Tiles were asked for too late, 1.6 s ahead and only in view, and a regulator made the city coarser when frames were slow, which itself swaps tiles.
- **Recommended and built:** pack photos into BC1 in workers, plan 3.5 s ahead and all around the pigeon, send few tiles per frame and before they are seen, and fade between levels in 250 ms.
- **Cost:** no larger game files. The first view needs about 50 MB of tiles instead of 21 MB before the flight starts.

## How it was measured

`bench/` flies the same 40 s line every time by the clock: Old Town, Charles Bridge, then south off the usual route and back east, 12 m above the roofs, 18 to 25 m/s. Tiles come from a local HTTP/2 server with a speed limit of 50 Mbit/s and 40 ms delay, so each run downloads the same files.

Two clocks:
- **pixels**: own loop, every frame ends with `gl.readPixels`. Counts main thread and graphics card one after the other, so it is stricter than what a player sees.
- **raf**: time between displayed frames at 60 Hz, as a player gets them.

A **swap** is a change of the tile that draws a spot of ground which stays in view, within 120 m of the pigeon. One pair of tiles in one frame counts once. It is **hard** when it happens without a fade.

**Disturbance.** Other work ran on the same machine all the time, often with no idle processor. Variants flew in turn and tables show medians of the runs. Costs of single actions come from paired frames, which cancel other load. In some raf runs the local tile server itself was held up for seconds by our own script, so swap, blur and download columns are taken from the pixel runs only. Two of the three "before" flights downloaded 7 to 11 % less than the third, probably for the same reason.

## Causes, ranked

Extra time for one action in a still view, median of 40 paired frames:

| Action in one frame | Extra ms |
|---|---|
| nothing (control) | -0.05 |
| 1 photo as before: `ImageBitmap` to sRGB texture | **6.2** |
| 1 photo from plain bytes, sRGB | 6.1 |
| the same into a texture made earlier | 6.0 |
| a quarter of a photo, sRGB | 1.2 |
| 1 photo from plain bytes, **not** marked sRGB | **0.55** |
| 1 photo as BC1 blocks | **0.05** |
| 3 whole new tiles as before, drawn | **18.5** |
| 3 whole new tiles with BC1, drawn | 1.3 |
| 8 whole new tiles with BC1, drawn | 3.1 |
| first draw of a new shape | 0.9 |
| first draw of a new material | within noise |

1. **sRGB photo upload**, 6 ms each. It is not the number of bytes, not the allocation and not `ImageBitmap`. Why the format matters is not proven: reading the source of ANGLE, the layer between WebGL and Metal, suggested a conversion row by row, but the lines that decide it could not be checked. Other browsers and Windows were not measured.
2. **The budget counted bytes, not time**, and let one tile overshoot. In flight up to 11.5 MB went up in one frame.
3. **Tiles loaded behind the loading screen were not sent there.** The class did not know the renderer yet, so 126 of 216 photos were still waiting two seconds into the flight and went up when they first came into view, outside any budget (simulated with the real class, not timed).
4. **Shadow shapes had no budget.** At most 0.5 to 4 MB of geometry in a frame, below 1 ms.
5. **Dropping about 75 MB of tiles in one frame** when memory is full. Below 1 ms on the main thread here.
6. **Garbage.** Collections of up to 47 ms showed up in a trace on the main thread, on a loaded machine.

Not causes: shader compilation during flight (none happened), Draco and JPEG decoding (in workers), picking tiles (median 0.6 ms).

**Pops.** With instant loading and the old rules only about 1 tile per 100 m would change within 120 m of the pigeon (computed). Everything else came late. With `coarseness` at its slow-machine limit the rules alone cause 28 to 30 swaps per 100 m at 15 m/s, because of a hard edge at 90 m (computed).

**Steady cost, not streaming.** The still view took about 16 ms of graphics time without a single upload. About 10 ms of that was the shader of the photo tiles, shadow map 1.0, sky 0.7, water 0.7 ms.

## Before and after of the prototypes

City, pigeon and water only, no people or cars.

| pixels clock, median of 3 flights | Before | Only the format fixed | Everything |
|---|---|---|---|
| Median frame | 21.5 ms | 19.6 | 22.2 |
| 95th percentile | 42.3 ms | 25.4 | 26.9 |
| 99th percentile | 50.6 ms | 29.7 | 29.9 |
| Worst frame | 71.7 ms | 49.5 | 39.3 |
| Swaps within 120 m, all / hard | 90 / 90 | 60 / 60 | **0 / 0** |
| Frames with blur near the pigeon | 105 | 137 | **0** |
| Tile memory, highest | 941 MB | 932 | 750 (its limit then; 450 is enough) |
| Tiles before the start | 21 MB | 21 | 63 |
| Downloaded in all | 146 MB | 159 | 197 |
| Loading at 50 Mbit/s | 7.4 s | 7.1 | 14.3 |

The median rises a little with everything on because more and sharper tiles are drawn: 517 draws instead of 407.

| raf clock, 40 s | Before (3 flights) | Only the format fixed (2 flights) | Everything (3 flights) |
|---|---|---|---|
| Frames over 20 ms | 62, 50, 80 | 4, 6 | 1, 4, 0 |
| 99th percentile | 33.4 ms | 16.8 | 16.8 |
| Worst frame | 66.7 ms | 33 and 83 | 33, 33, 17 |

One more flight of the full variant, with the processor completely busy with other work, had 137 frames over 20 ms. No streaming design helps against that.

## Recommended design

1. **One path for all photos.** A worker decodes the JPEG, closes the black gaps between its pieces with nearby colour, makes smaller copies and packs them into BC1. This also works for tiles streamed live from the city's service, which ready-made KTX2 files would not. Packing one photo takes about 27 ms of worker time. Quality on a test pattern was 39.9 dB.
2. **Graphics cards without BC1** (phones) get plain bytes not marked sRGB, decoded in the shader.
3. **Nothing is seen in the frame it is sent.** A new tile is drawn once with every square hidden, at most 3 per frame.
4. **Plan 3.5 s ahead** along the whole way, load 140 m around in every direction, sharpen without a hard edge at 90 m, coarsen later than refine.
5. **Fade in 250 ms** with complementary dots. One of the two tiles always draws, so there are no holes and no sorting.
6. **No regulator inside the city.** The game already adapts picture quality; two of them would fight.

Rejected:

| Idea | Why not |
|---|---|
| KTX2 files | Live tiles would need a second path; size against JPEG not shown to be better |
| meshopt instead of Draco | Unpacking already runs in workers and does not cost frames |
| Texture arrays, merged draw calls | Uploads are no longer the problem; high effort |
| Sending a photo in slices | A quarter still costs 1.2 ms in the old format; not needed in the new ones |
| Preloading the whole play area | All finest tiles of the map: 14,102. Within 150 m of the usual route: 1,978, about 130 MB of downloads (computed from the mean tile) |

## Hosting on GitHub Pages

- A site may be up to [1 GB, with a soft limit of 100 GB of traffic a month](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). Files over [100 MiB are blocked](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github). Ours: 116 MB, largest file about 4.3 MB. Fine.
- Pages serves over HTTP/2 and lets browsers keep files for 10 minutes (`max-age=600`, seen on a public Pages site). For returning players a service worker with versioned names would keep tiles longer. Not built. Whether the terms of the city's service allow storing its tiles that way is open.
- Tiles outside the bundle come from the city's service and do not count against our traffic.

Transfer time alone, computed, and visits within 100 GB a month if every visit loads this much:

| Loaded | 10 Mbit/s | 25 | 50 | 100 | Visits |
|---|---|---|---|---|---|
| 15 MB | 12 s | 4.8 | 2.4 | 1.2 | 6,666 |
| 30 MB | 24 s | 9.6 | 4.8 | 2.4 | 3,333 |
| 60 MB | 48 s | 19.2 | 9.6 | 4.8 | 1,666 |
| 116 MB | 93 s | 37 | 18.6 | 9.3 | 862 |

## Not tested

Phones, Safari, Firefox, Windows, a real GitHub Pages deployment, a lost WebGL context.
