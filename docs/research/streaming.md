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
2. **Graphics cards without BC1** (phones) get plain bytes not marked sRGB, decoded in the shader, at half the size in each direction. At full size the rough town alone, which is never dropped, would take 307 MB; now 77 MB (computed from the bundled photos). The limit for all tiles is 250 MB there. Not measured on a phone.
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

## The whole game, version 0.2.0

What was recommended above is built. Since then the game got new light, a rebuilt near city, street life and a menu, so everything was measured again in the real game: `npm run bench` loads it in a headless Chrome of its own, waits 3 s on the title, presses the real button and flies.

"Before" is `main` at `84dba3d` (the near city, the first version of the smooth streaming). "Now" adds warming up everything behind the loading screen, materials shared by all tiles and the new order of loading. High quality at a fixed pixel ratio of 1.5, median of three flights of 20 s, flown in turn. The processor was 71 to 82 % idle when each flight began, but other work came and went.

| | Bridge, first flight: before | now | Old Town roofs: before | now | Old Town Square: before | now |
|---|---|---|---|---|---|---|
| Median frame | 16.7 ms | 16.7 | 16.7 | 16.7 | 16.7 | 16.7 |
| 95th percentile | 33.4 ms | **16.8** | 33.3 | **16.7** | 16.8 | **16.8** |
| 99th percentile | 33.4 ms | 33.4 | 33.4 | **16.8** | 33.4 | **16.8** |
| Worst frame | 67 ms | 67 | 233 | **33** | 100 | **33** |
| Frames over 20 ms | 130 | **24** (90, 11, 24) | 116 | **1** (5, 1, 1) | 29 | **3** (5, 3, 3) |
| Main thread per frame, median | 8.8 ms | **5.7** | 14.3 | **8.6** | 13.0 | **9.9** |
| Swaps within 120 m without a fade | 0 | 0 | 0 | 0 | 0 | 0 |
| Loading, local server | 6.4 s | **3.8** | 7.1 | 6.2 | 7.7 | **3.9** |
| Tiles in memory | 454 MB | 454 | 458 | 452 | 479 | 452 |
| All processes of the browser | 2,337 MB | 2,422 | 2,493 | 1,848 | 2,292 | 2,431 |

The square was flown for 14 s in low circles, about 840 frames; "before" has two flights there, because the third was disturbed every time. The square was also flown last, with the lower limits for downloads and picture workers already in; the other two routes without them. In flights over the roofs right after take-off, tiles near the pigeon were still coarse in 278 frames, 44 before: the start now loads what the title shows first, and the roofs lie behind it. Every swap there was faded.

**The target "no frame over 20 ms" is missed by 1 to 5 frames per flight over the roofs and the square, and clearly missed over the bridge.** What is left there is the graphics card, not the main thread: 62 of the 90 slow frames of the worst flight followed a frame with less than 12 ms of work on the main thread.

### What each part costs

Still view, high quality. Each part is left out in every other pair of frames, so other load on the computer mostly cancels out. Milliseconds saved, median; parts overlap, so they do not add up.

| Left out | Over the bridge | Over the roofs | Over the square |
|---|---|---|---|
| Photo tiles with their shadows | **9.6** | **5.5** | **11.5** |
| River, banks, bridge vaults | **6.0** | 0.5 | 0.1 |
| Near city | 1.6 | 0.3 | 3.5 |
| Contact shadows and glow | 1.7 | 1.5 | 4.7 |
| Whole shadow map | 1.8 | 1.5 | 3.6 |
| All street life | 1.5 | 1.3 | 1.8 |
| Pigeon and its effects | 1.1 | 1.1 | 1.9 |
| Sky | 0.7 | 0.3 | 0.3 |
| Half the dots in each direction | 14.3 | 6.4 | 12.7 |
| Whole frame | 32.9 (24.3 in calm moments) | 18.6 (13.7) | 29.7 (22.3) |

Disturbed: the computer was 60, 10 and 42 % idle when these three began. The control, leaving nothing out, came to 1.5, 0.2 and -0.2 ms, so differences below about 1.5 ms over the bridge say little.

These frames are longer than in flight, because here every picture waits until the card has finished.

**Next levers, in this order:**

1. **River over the bridge, 6 ms.** By far the most for its share of the picture. Belongs to `src/city/water.ts`.
2. **Fewer dots.** Half the dots in each direction saves 6 to 14 ms. Automatic quality already lowers the pixel ratio when frames are slow.
3. **Photo tiles, 5.5 to 11.5 ms.** The shader was made cheaper once: in one page, in paired frames, the old one cost 8.7 ms more than the new one. What is left is mostly light and shadow per dot.
4. **Contact shadows, glow and the shadow map over the square,** 4.7 and 3.6 ms, against 1.5 to 1.8 elsewhere.
5. Street life is within its limit of 3 ms everywhere, its own work on the main thread was 0.8 ms at the median over the bridge.

### Loading

Seconds since the page was opened, one flight on a calm computer:

| Step | Ready at |
|---|---|
| Renderer | 0.1 |
| City: files, heights, masks | 0.7 |
| Evening light and river | 1.0 |
| Birds and stage | 1.2 |
| Street life | 1.7 |
| Shaders, textures and shadows warmed up | 2.2 |
| First view complete | 3.8 |

13 starts in a row took 3.5 to 7.4 s, the slower ones while other work came back. With the processor fully busy it was 7.7 to 17.7 s.

What made it long, and what changed:

| Cause, measured | Change |
|---|---|
| Building the river: 2.8 s on the main thread | About 0.3 s (done in `src/world` and `src/city/current.ts`) |
| Shaders built twice, the second time blocking: 2.9 s while loading and 0.9 s in the first frame | Built for the buffer they are used with, beside the main thread |
| Textures and shadows of people, cars and birds sent when first seen: freezes of 280 to 1,500 ms | One picture with everything in it behind the loading screen |
| Tiles prepared for the old start above the roofs | For the real title view, before the rest of the town |
| Files, tiles and building one after the other | Beside each other |
| `arches()`, `addBridges()`, `fill()`: together about 0.6 s | 49, 7 and 9 times faster side by side in Node, with exactly the same results |

**A start could hang for ever** when the computer was completely busy: 64 tiles were on their way and none ever came. The exact cause was not caught. Single picture decodes were seen to hang for up to 6 s in the near city under the same load. Now 12 s without any answer stop everything on its way and ask again, a worker that falls over is replaced, and no wait behind the loading screen is without a limit. Tested with a connection that stays silent for 30 s.

## Not tested

Phones, Safari, Firefox, Windows, a real GitHub Pages deployment, a lost WebGL context.
