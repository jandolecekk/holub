# What to adopt from the best public repositories

Written 25 December 2026, against our `main` at `54b484a`, three.js 0.188.0 and `WebGLRenderer`.

**How to read it.** Repositories were read as source code, at the commits linked below. Nothing of theirs was built or run, and no game code of ours was changed.

- *By reading*: follows from the code, not confirmed in a browser. Measure before relying on it.
- *Estimate*: our own arithmetic or judgement.
- *Peer range allows it*: the package metadata accepts three 0.188. Nobody here has tested the combination.
- Frame times of other projects were measured by their authors on other hardware. No source gives a cost for our scene.
- `look.md` and `games.md` in this folder are sibling studies, written at the same time on their own branches.
- Effort: S is hours, M is a day or a few, L is longer (*estimate*).

## 1. Shortlist

| # | Adopt | Learned from | Our files | Effort | Risk |
|---|---|---|---|---|---|
| 1 | **Upload tiles before they are first seen** | world-explorer | `photo-mesh.ts`, `load.ts` | S | Low |
| 2 | **Free decoded photos after upload, evict in small steps** | 3DTilesRendererJS | `photo-mesh.ts`, `loader.ts` | S | Low |
| 3 | **Remove the doubled sky light, build the tile shader text once** | three.js source | `photo-material.ts` | S | Medium, the look needs retuning |
| 4 | **HDR output built into three.js, then bloom on the sun and its glitter only** | three.js examples | `main.ts`, new `world/finish.ts` | S + S | Medium, measure first |
| 5 | **One unbroken shot from loading to title to take-off** | folio-2025, drone-flight-simulator | `game/index.ts`, `chase-camera.ts`, `ui/loading.ts` | M | Low |
| 6 | **Automatic picture quality** | tailfin, world-explorer | `game/settings.ts`, `storage.ts` | M | Medium, must not fight tile coarseness |
| 7 | **River: wider glitter, foam at bridge piers, ripples that follow the current** | cozywater | `city/water.ts` | S + S + M | Low |
| 8 | **Weight on big hits**: short slow motion, a sprung camera roll, sound that slows with it | folio-2025 | `main.ts`, `chase-camera.ts`, `audio/` | S to M | Low, off with reduced motion |
| 9 | **A flock of other pigeons** that bursts up when you dive past | three.js birds, bird_flocking_lab | new `life/flock.ts` | M | Low |
| 10 | **A repository that shows the game moving and explains how it works** | q1k3, OpenFrontIO, racing-game | README, `CREDITS.md`, `LICENSE`, CI | S to M | Low |

**Order.** 1 to 3 first, because they touch the known stutter, then measure the slowest 5 % again. 4 to 9 add work to the frame and will not cure stutter. 10 can run beside everything.

**No new runtime dependency is needed for any of the ten.** Today's build is 826 kB of JavaScript, 235 kB gzipped, without the Draco decoder (`npm run build`).

**Next in line:** a 250 ms dithered fade between detail levels, crowd shadows from the coarsest body, menus by gamepad, photo compression on the graphics card (licence decision, section 3).

### Fix now, small

- **IPR credit wording.** The [open data page](https://geoportalpraha.cz/data-a-sluzby/otevrena-data) asks for the note „datový podklad © IPR Praha“. We write "© IPR Praha" in `index.html`, `README.md` and `src/ui/paper.ts`.
- **Audio may stay silent** (*by reading*). `src/audio/sound.ts:22-27` stops listening after the first key of any kind. Escape does not count as user activation, so if it comes first, sound can stay off. Keep listening until `context.state === 'running'`.

## 2. The ten in detail

### 1. Upload tiles before they are first seen

- **Problem** (*by reading*). `PhotoMesh.renderer` is set only when a tile is first drawn (`photo-mesh.ts:49, 197`). `warmUp` runs earlier, inside `loadCity` (`load.ts:74`), so its `initTexture` call (`photo-mesh.ts:194`) does nothing. `compileAsync` in `main.ts` builds shaders, not textures.
- The warmed set is 244 tiles, 431 MB as RGBA (computed by repeating the selection over our bundled tiles). Those out of view go up later, outside the upload budget, for example when the pigeon first turns round.
- `initTexture` never sends vertex buffers, and shadow casters have no budget at all.
- **Change.** Pass the renderer in. Upload the base set behind the loading screen. After that, draw each new mesh once with culling off in the frame its budget is spent.
- **Model:** world-explorer, [`main.js:1803-1843`](https://github.com/axieyangb/world-explorer/blob/709f2c07bb040417da536a78031f050c757d7b56/src/main.js#L1803-L1843). Its comment reports hitches of 90 to 200 ms before this change.
- Also limit `finish()` by time, not only by bytes. tailfin and world-explorer both work in slices of 4 to 5 ms.

### 2. Free decoded photos, evict gently

- Each `ImageBitmap` stays open until its tile is dropped, next to its copy on the graphics card. Real memory can be near twice the counted photo bytes (*by reading*). three.js calls `texture.onUpdate` right after the upload, which is the place to close it. After a lost WebGL context the tiles must be fetched again.
- `forget()` goes from 100 % to 90 % of the limit in one frame, about 75 MB. The cache of 3DTilesRendererJS frees about 5 % per pass and continues later: [`LRUCache.js`](https://github.com/NASA-AMMOS/3DTilesRendererJS/blob/11d084ce0038a0a79fc86db747dd36e4086ed5ae/src/core/renderer/utilities/LRUCache.js#L320-L486).

### 3. Tile material: doubled light, repeated work

- `photo-material.ts` computes sky light by hand to avoid the environment picture. In 0.188 a Lambert material takes `scene.environment` anyway (`WebGLRenderer.js:2239`) and samples it per pixel (`lights_fragment_maps.glsl.js:13-17`). We pay for both and add both (*by reading*). Removing one darkens the picture, so do it together with the light work in `docs/research/look.md`.
- Every tile has its own material, and three.js runs `onBeforeCompile` for each one even when the program is shared (`WebGLRenderer.js:2246-2288`). That repeats about ten text replacements per tile on the main thread. Keep the two finished shader texts after the first tile. The saving is not known.

### 4. HDR output, then bloom

- `new WebGLRenderer({ outputBufferType: HalfFloatType })` with `renderer.setEffects([...])` draws the scene in linear light and applies tone mapping once at the end ([`WebGLOutput.js`](https://github.com/mrdoob/three.js/blob/r188/src/renderers/webgl/WebGLOutput.js)).
- **What survives** (*by reading*): 4x antialiasing, our haze, and our colour grade, because the output shader includes the same tone mapping chunk we patch. The close-up draws into its own target and does not pass through it.
- **What to check:** transparent things blend differently (streaks, stains). `toneMapped: false` stops working (`bubbles.ts:17`, `food.ts:34`, `life/index.ts:95`). The option exists only when the renderer is created.
- **Memory:** about 240 MB of buffers at 1254 x 1170 and pixel ratio 1.5 (calculated: 4x colour 106, 4x depth 53, resolved 26, two effect targets 53).
- **Bloom:** start with a threshold near 2. By the constants in `sky.ts` that catches the sun disc and strong glitter, not the whole western sky. Write a small pass of our own, because `UnrealBloomPass` as the first effect draws back into the multisampled target.
- **First step:** put it behind a URL flag and compare paired frames. Keep it only if the whole game stays under 14 ms. A free extra that needs no HDR: dither inside `CustomToneMapping` against bands in the sky.

### 5. One unbroken shot

Today Start is a cut: `start()` respawns the pigeon and the camera snaps (`src/game/index.ts`). The loading screen is opaque and disappears in one frame.

- **Blend by weight.** Always compute the play camera, then pull it towards the title pose by a weight that eases to 0. The end is always exactly the play camera, even while the pigeon moves. Model: folio-2025, [`View.js:422-460`](https://github.com/brunosimon/folio-2025/blob/70764a94756cc4de564e493c8ba46c4b5fe03ed1/sources/Game/View.js#L422-L460) and lines 727-734.
- **Start is the take-off.** The pigeon sits on a ledge and flaps off under the first key press. No respawn when coming from the title.
- **Lift the loading screen when the view has settled:** `stats.nearBlur` is 0 for about half a second, with a time limit (*estimate*). Model: drone-flight-simulator, [`world-google.js:198-227`](https://github.com/sewerkde/drone-flight-simulator/blob/ecff6e1011c0c34506ee8ebbcae6fe28f7eb1a9a/src/world-google.js#L198-L227). Its author found that a circling camera never lets the tile queue empty, so keep our title view nearly still.
- With reduced motion, use a short cross-fade.
- folio-2025 runs its animation library at double speed, so its written durations are twice the real ones.

The menu design itself is in `docs/research/games.md`.

### 6. Automatic quality

- Today the default is `high` on every device (`src/game/storage.ts`).
- tailfin takes 90 frames and their 75th percentile, steps down after two bad windows and up only after six good ones, or 18 for a level that failed before: [`flight-quality.ts:43-98`](https://github.com/felixpy/tailfin/blob/c9e70a3bd53fd0f06afbad8f0e4ed0d7c41c0b9d/src/engine/core/flight-quality.ts#L43-L98).
- Change the pixel ratio first, tile coarseness second, shadows last. Use one controller for all three, or they will oscillate against `keepTime()`.

### 7. River

All from cozywater, [`waterMaterial.ts`](https://github.com/LeanEntropy/cozywater/blob/01a0a82fe700d16452d4d4d13c2346509658e471/packages/water/src/webgl2/waterMaterial.ts) and `contacts.ts`:

- **Glitter:** widen the highlight by how much the ripples vary inside a pixel (lines 540-552). Ours is flat geometry, so distant ripples sparkle or vanish.
- **Pier foam:** an arc upstream and two streaks downstream, drawn once into the free blue channel of `waterMask()`.
- **Current:** two copies of the ripples half a cycle apart, crossfaded along a flow map baked from the river banks.

Skip a true mirror of the city for now. It draws the city twice, and `PhotoMesh.update()` would run for the mirror camera too and disturb streaming. A small top-down colour picture for the existing reflection march is the cheaper step (own idea).

### 8. Weight on big hits

- Slow the simulation, not the clock, camera or score. Use it only for special hits; about 0.35 speed for half a second (*estimate*). Models: folio-2025 `Time.js:36-72`, `View.js:358-371` (roll as a spring), `Audio.js:713-766` (sound follows time).
- Vary the pitch of repeated sounds a little and guard against the same sound twice within 0.1 s.

### 9. Flock

- 60 to 150 birds in a few groups, simulated on the CPU, one instanced low-poly bird with wings moved in the vertex shader. Under 0.5 ms (*estimate*).
- Rules from the three.js example `webgl_gpgpu_birds`, including flight from a predator, which is the player. Keep positions on the CPU, so birds can use `heights.surface()` and be hit.
- What makes it look alive is flapping in bursts and gliding between them, each bird copying the one ahead a moment later (bird_flocking_lab). The same project shows an uneven wing beat, a small change also worth making to our own pigeon.

### 10. Repository

See section 5.

## 3. Repositories one by one

"Last commit" is on the default branch, read on 25 December 2026. Gzipped sizes are whole minified files from jsDelivr, before unused code is removed, unless noted.

### City and terrain

| Repository | Licence | Last commit, release | three 0.188 and WebGLRenderer | Verdict |
|---|---|---|---|---|
| [NASA-AMMOS/3DTilesRendererJS](https://github.com/NASA-AMMOS/3DTilesRendererJS/tree/11d084ce0038a0a79fc86db747dd36e4086ed5ae) | Apache-2.0 | 2026-12-15, v0.5.5 | Peer range allows it, WebGL | **Copy the idea** |
| [takram-design-engineering/three-geospatial](https://github.com/takram-design-engineering/three-geospatial/tree/b012ad06d858fc035d88aacfd73f092f93c994e4) | MIT, plus a BSD-style notice on some shaders | 2026-05-27, atmosphere 0.19.1 | WebGL effects **blocked** by `postprocessing` | **Skip** |
| [zeux/meshoptimizer](https://github.com/zeux/meshoptimizer/tree/67a14bf4845963b35b67f857234ab3baf62260d9) | MIT | 2026-12-12, v1.3 | Independent of three.js | **Skip for now** |
| [sparkjsdev/spark](https://github.com/sparkjsdev/spark/tree/71fa92749a8036ba8ff9d067a2e629b222645add) | MIT | 2026-12-24, v2.4.0 | Peer range allows it, WebGL2 | **Skip** |
| [axieyangb/world-explorer](https://github.com/axieyangb/world-explorer/tree/709f2c07bb040417da536a78031f050c757d7b56) | MIT | 2026-12-17, v1.0.0 | An app on r161, WebGL2 | **Copy the idea** |
| [Ludicon/spark.js](https://github.com/Ludicon/spark.js/tree/bae3eeb182f5b0e234b6de16997a55e8c3db054c) (found on the way) | JavaScript MIT, **shaders proprietary** | 2026-12-20, 0.1.6 | Peer range allows it, WebGL2 | **Prototype after a licence decision** |

**3DTilesRendererJS.** Walks a tile tree each frame, sends wishes through download, parse and node queues into a cache with byte limits; plugins add fading and batching.
- Read: `src/core/renderer/utilities/{PriorityQueue,LRUCache}.js`, `src/core/plugins/fade/FadeManager.js:179-228`, `src/three/plugins/fade/wrapFadeMaterial.js:60-137`, `src/three/plugins/mvt/DeadlineTaskQueue.js`.
- It has no i3s support and no upload budget. Our look-ahead, per-spot masks and budget are better. Its gradual eviction and its 250 ms dithered fade are better.
- Cost: 4.0 MB unpacked on npm; size of a real import and frame time not known.

**three-geospatial.** Precomputed scattering tables give physically based sky, sun and haze; a post pass lights every pixel from depth and normals.
- Read: `packages/atmosphere/src/shaders/aerialPerspectiveEffect.frag:102-150, 271-390`, `packages/atmosphere/README.md`, `packages/clouds/README.md:138-166`.
- Its post-pass lighting would lose the sun shadows of our buildings, and it treats the photo as pure surface colour while our shader evens out old shadows per pixel. Our haze already sits in the material without an extra buffer.
- It computes in Earth-centred coordinates, but a matrix can place our metres there. The atmosphere tables are 4 to 8 MB. Clouds are WebGL only, and its README calls them "not a lightweight effect". Useful at most offline, to check our sunset colours.

**meshoptimizer.** Reorders and packs meshes so a very small decoder restores them fast; its simplifier respects seams.
- Read: `README.md:393-456, 544-672`, `js/README.md`.
- Decoder 7.7 kB gzipped, simplifier 20.8 kB. Re-encoding our Draco tiles would not smooth frames, because decoding already runs in workers, and streamed tiles would stay Draco.
- Idea to keep: a second index for shadow casters that ignores photo seams.

**spark (Gaussian splats).** Draws a scan as sorted, blended quads in one instanced call; sorting runs in a worker.
- Read: `docs/docs/system-design.md`, `docs/docs/performance.md`, `src/shaders/splatFragment.glsl`.
- 979 kB gzipped. A splat statue would keep the light of its scan and miss our sun, haze and grade. A scanned triangle mesh gets all three for free.

**world-explorer.** Builds a world from OpenStreetMap tiles in workers and adds finished pieces a few megabytes per frame. Read `src/main.js:1803-1843, 1983-2015` and `src/features/quality.js`. Source of number 1.

**Ludicon spark.js** (unrelated to the splat library). A shader compresses photos into the card's own block formats in the browser.
- Read: `src/spark-gl.js:195-250, 826-1175`.
- The only answer found for JPEG tiles that arrive at run time. About 3.4 times more tiles would fit in the same memory (*estimate*). It does not make the upload itself smaller.
- The [shader licence](https://ludicon.com/sparkjs/eula.html) is free up to US$100,000 of product revenue and asks for a visible linked credit. That conflicts with "free licences only" unless the owner agrees. Version 0.1.6 also has a stall whose fix is not released yet. Encode time on our photos is not known.

**KTX2 and Basis** (part of three.js): skip. Encoding is an offline step, so the streamed JPEG tiles cannot use it, and the loader and transcoder add about 308 kB gzipped.

### Games and flight simulators

| Repository | Licence | Last commit, release | three.js and renderer | Verdict |
|---|---|---|---|---|
| [brunosimon/folio-2025](https://github.com/brunosimon/folio-2025/tree/70764a94756cc4de564e493c8ba46c4b5fe03ed1) | MIT, music CC0, **other sounds unstated** | 2026-11-04, none | `^0.187.0`, WebGPURenderer and TSL | **Copy the ideas** |
| [brunosimon/folio-2019](https://github.com/brunosimon/folio-2019/tree/540f13573a6da282eae942a4c67335b97cd18970) | MIT | 2024-05-06, none | `^0.164.1`, WebGL | **Skip** |
| [swift502/Sketchbook](https://github.com/swift502/Sketchbook/tree/62f4b7986fd1ce1e4f91daba89ef032c20a6ce55) | MIT | 2024-10-10, v0.4.0, **archived** | 0.113.0, WebGL | **Skip** |
| [felixpy/tailfin](https://github.com/felixpy/tailfin/tree/c9e70a3bd53fd0f06afbad8f0e4ed0d7c41c0b9d) | MIT, assets separate | 2026-12-23, v0.1.1 | `^0.187.0`, WebGPU required | **Copy the idea** |
| [sewerkde/drone-flight-simulator](https://github.com/sewerkde/drone-flight-simulator/tree/ecff6e1011c0c34506ee8ebbcae6fe28f7eb1a9a) | MIT | 2026-10-09, none | r170, WebGL | **Copy the idea** |
| [dimartarmizi/web-flight-simulator](https://github.com/dimartarmizi/web-flight-simulator/tree/10cec1f9ef9da51db7694fd3f92d29d00a249fc6) | **Custom, non-commercial** | 2026-02-12, none | `^0.182.0`, WebGL and Cesium | **Skip** |

Frame time is not known for any of them, and none is offered as a package, so there is no bundle cost.

**folio-2025.** One game object owns many systems that subscribe to numbered steps of the frame; loading, title and play are one scene revealed in stages.
- Read: `sources/Game/Reveal.js:46-230`, `View.js:422-460, 620-788`, `Time.js:36-72`, `Audio.js:45-140, 713-766`, `Inputs/Inputs.js:169-300`, `scripts/compress.js`.
- Why it feels finished: one press starts sound, opens the world and hands over control; hints change with the device in use; the back button closes the topmost thing; repeated sounds never sound equal.
- Do not reuse its sound effects: their rights are not stated.

**folio-2019.** Light baked into matcaps, objects rise from the floor after the first click (`src/javascript/World/index.js:78-249`). Still good: the start area is already play. Dated: movement tied to frame rate, fixed pixel ratio 2. Matcaps contradict our photo look.

**Sketchbook.** Every character state is a class that sets its springs and picks the next state (`src/ts/characters/character_states/`). Our plain, tested flight record suits a bird better.

**tailfin.** One simulation step feeds terrain, sky, sound and camera. Very young but the best engineered of the simulators: typed, tested, with an architecture document. Its quality controller does not depend on three.js.

**drone-flight-simulator.** Two stars, chosen because it is the only one found that flies over a photogrammetry city in WebGL. It keeps its camera higher over the city because facades look melted from below, the same limit we have. Its `docs/` also hold an uncoded plan, dated 2026-10-04, for a pigeon game over a real city.

**Skip as ideas:** minimap (a three-minute round needs an arrow at most), floating origin (our map is small enough), howler and gsap (we make sound in code, and one easing helper is enough).

### Effects, water, crowds, birds

| Repository | Licence | Last commit, release | three 0.188 and WebGLRenderer | Verdict |
|---|---|---|---|---|
| [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing/tree/a1f103559d15cf56cbcbb15d4373711b09418f3f) | Zlib | 2026-11-01, v6.39.6 | **No**: peer range is `>= 0.168.0 < 0.188.0` | **Skip** |
| [gkjohnson/three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh/tree/37ea8d772c9260e73df9f9731a4935d6b015836d) | MIT | 2026-12-17, v0.10.1 | Peer range allows it, WebGL | **Skip for now** |
| [N8python/n8ao](https://github.com/N8python/n8ao/tree/15fd53815c1655b004606e0ef96ba9f2681472c5) | CC0 | 2026-12-17, 2.1.2 | Allows it, but also asks for `postprocessing` | **Skip** |
| [LeanEntropy/cozywater](https://github.com/LeanEntropy/cozywater/tree/01a0a82fe700d16452d4d4d13c2346509658e471) | MIT | 2026-12-22, v0.3.4, not on npm | Peer range allows it, WebGL2 | **Copy the ideas** |
| [MikeFernandez-Pro/three-vat](https://github.com/MikeFernandez-Pro/three-vat/tree/185937b70632b9da015b07f9cab1fa42d5a2907a) | MIT | 2026-11-08, 5.0.2 | Peer range allows it, WebGL | **Copy the idea** |
| [agargaro/instanced-mesh](https://github.com/agargaro/instanced-mesh/tree/56786de4651bf5d45d218d720bb09e95d765db93) | MIT | 2026-10-06, 0.3.16 | Peer range allows it, WebGL | **Skip** |
| [luis-herasme/instanced-skinned-mesh](https://github.com/luis-herasme/instanced-skinned-mesh/tree/1fdb57ba346130c0eff0529b551adb63c6640d4e) | **None** | 2024-01-04, none | three 0.159 | **Skip**, may not be copied |
| [willkessler/bird_flocking_lab](https://github.com/willkessler/bird_flocking_lab/tree/318673e948ca607ac103bff2bcc54646d25f9828) | MIT | 2026-11-21, none | One page on r128 | **Copy the ideas** |

**postprocessing.** Joins many small effects into one full-screen shader, so they cost one draw. Read `src/passes/EffectPass.js:19-245, 391-508` and `src/passes/MipmapBlurPass.js:172-250`. With our grade already inside tone mapping there is little left to join, and we would wait for it at every three.js update. 113 kB gzipped.

**three-mesh-bvh.** Sorts triangles into a tree of boxes, so a ray or sphere tests only a few. Read `src/core/MeshBVH.js:488-609`, `example/characterMovement.js:360-450`. Excellent, but our tiles are tiny: among 213 decoded ones the largest has 4,119 triangles, and a copy of our stain search took about 0.009 ms per 2,000 (synthetic, M5, Node). Flight should stay on the 1 m grid, or it would depend on which tiles have arrived. 30 kB gzipped. Return to it if many birds or people must stand on the real mesh.

**Ambient occlusion (n8ao and others).** The photos already contain it, and it would darken the lumps of the mesh. n8ao's README gives 0.70 ms at medium on an M5 Max at 1080p. 107 kB gzipped.

**cozywater.** Ripples carried by a flow map, foam around obstacles, a small blurred mirror of chosen objects. Its own measurement: 1.94 ms median for a river at medium on an NVIDIA T1200 laptop at 1080p. As a package it is wrong for us: stylised, with its own bed, shore and fog. FFT ocean projects were read too and skipped, because a river between weirs has no swell.

**three-vat.** Bakes animation into textures and plays it per instance. That is what `person-model.ts` already does. Take its trick of casting shadows from the coarsest body: README, 4,096 soldiers on an RTX 5080, 8.91 to 5.91 ms. We have far fewer people, so expect less.

**instanced-mesh.** Per-instance culling and detail levels. For animated people it uploads bones from the CPU, a step back from our table.

**bird_flocking_lab.** A physical simulation of a pelican formation in one page (`index.html:2033-2112, 3486-3530`). Take the timing of the beat and of gliding, not the aerodynamics.

## 4. WebGPURenderer: not now

**What it would bring**
- The new effects: temporal antialiasing, ambient occlusion on ambient light only, screen-space reflections, god rays. three.js 0.188 removed `GTAOPass`, `SSAOPass`, `SAOPass`, `SSRPass` and `Water2` for WebGL, so new work happens there.
- Compute shaders for culling, flocks and crowds, and indirect draws. We would write the tile culling ourselves.

**What it would break**
- `onBeforeCompile` is called only in `WebGLRenderer.js`, and the WebGPU build does not export `ShaderChunk`. The city would appear without relighting, masks and haze.
- `ShaderMaterial` has no counterpart there, so our sky goes. `CustomToneMapping` is not registered, so our grade goes.
- To rewrite in TSL: photo tiles, water, haze, sky, grade, plumage, people, cars, trams, stains and the close-up. Effort L.

**What it would not fix:** the stutter. Photos are still sent from the main thread one by one.

**Evidence from others.** folio-2025 relies on three.js' own fallback to WebGL2, and its open [issue 21](https://github.com/brunosimon/folio-2025/issues/21) reports broken image parts on one Windows ARM graphics chip where the fallback was clean. tailfin refuses to run without WebGPU.

**Keep the door open.** Write new effects small and in one file. three.js 0.188 has `WebGLRenderer.setNodesHandler`, which lets TSL materials live beside today's shaders. Try it on one small material before any decision. Revisit when we want an effect that exists only there.

## 5. How our repository should look

Sixteen repositories were compared: both folios, Sketchbook, three-geospatial, 3DTilesRendererJS, postprocessing, three.js, Hextris, 2048, OpenFrontIO, racing-game, luanti, q1k3, ez-tree, shapez.io and BrowserQuest. Two gaps to use: **none shows gameplay in motion in its README, and few of the games explain how they work.**

Best models: [q1k3](https://github.com/phoboslab/q1k3) for order and brevity, [racing-game](https://github.com/pmndrs/racing-game) for one light picture that says everything, [OpenFrontIO](https://github.com/openfrontio/OpenFrontIO) for `CREDITS.md`.

### README outline

About 90 lines, in English. Czech stays in the game.

1. **Holub.** One sentence, then one strong still that links to the game.
2. **Play in the browser · Watch the film · How it works.** What it needs, naming only browsers we tested.
3. **Film**, 20 to 30 s: take-off, low over Charles Bridge, one hit, the newspaper.
4. **Controls.** A table for keyboard, gamepad and touch.
5. **What is real.** The city's own mesh, what we relit, what is made in code. One pair of pictures: daylight photo and our sunset.
6. **How it works.** Four points, each with a number and a link into the code: streaming, relighting, landing, stains. Link to `docs/architecture.md`.
7. **Performance.** Machine, resolution, median, slowest 5 %, memory, how it was measured. Include the bad number.
8. **Known limits.**
9. **Run it yourself.** Install, start, test, build, data scripts, download size.
10. **Credits and licence.** Three lines and a link to `CREDITS.md`.

One badge: the CI state.

**GitHub facts.** A `<video>` pointing at a file in the repository is removed. An uploaded attachment plays, but only after a click, and the limit is 10 MB on a free plan. So the still must work alone: JPEG or WebP, about 1600 px wide, under 300 kB. Attachments of a private repository are visible only to people with access, so upload the film once the repository is public. Social picture: 1280 x 640, under 1 MB. ([attachments](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files))

### Labels

Nine, in place of GitHub's defaults. Colour means group.

| Label | Colour | Meaning |
|---|---|---|
| `bug` | `d73a4a` | Something is broken |
| `idea` | `a2eeef` | Not promised, not planned |
| `performance` | `fbca04` | Frame time, memory or download |
| `area: city` | `c5def5` | Mesh, streaming, water, light |
| `area: pigeon` | `c5def5` | Flight, camera, input, model |
| `area: life` | `c5def5` | People, trams, statues, droppings |
| `area: game` | `c5def5` | Rounds, score, menu, sound |
| `data` | `bfd4f2` | Open data, sources, licences |
| `not planned` | `666666` | Decided against, with the reason |

Issues are the visible list of known problems and next steps, each with one picture or number and "done when". Close them from commits with `Fixes #n`.

### Milestones

Without dates, because none are agreed. 0.1.0 already joins all parts.

| Milestone | Done when |
|---|---|
| **0.2 Smooth** | Shortlist 1 to 3 are in. All parts stay under 14 ms at 1254 x 1170, and the spikes while tiles arrive are gone or explained |
| **0.3 Looks right** | Low flight and light decided after `look.md`, HDR and river judged by measurement, gap in the hill closed |
| **0.4 Feels right** | The unbroken title shot, remappable controls, weight on hits, first dropping early in the round |
| **0.5 Other machines** | Automatic quality. Safari, Firefox, a phone and a slow line tried, results in the README |
| **1.0 Public** | Film, licence files, architecture page, IPR asked about traffic, repository and game public |
| **Later** | Brno as the second level, and everything that is not now |

### Changelog and releases

`CHANGELOG.md` has started well: a plain sentence, what the player gets, known limits. Keep that voice and add groups from the next version on, leaving out empty ones. Version rule: the second number goes up when a player notices something new, the third is for fixes, 1.0 is the first public version.

A release is a tag `v0.x.0` with the same text and **one picture**. None of the last ten releases of any repository compared has one. Do not invent tags for the past.

The format, shown with real commits that are already part of 0.1.0:

```markdown
## 0.x.0 (date)

One sentence on what this version is about.

### New
- The photographed mesh of Prague, streamed in place of the drawn city (34bcd32)

### Better
- Every spot sharpens on its own, nearest and ahead first (39c310c)

### Fixed
- A crash when a tile was dropped while waiting (9ee27dc)

### Under the hood
- Tiles are prepared in workers and warmed up before the first frame (0cf5197)

### Known limits
- The city looks melted from close up
```

### CI checks

One workflow, `.github/workflows/ci.yml`, on pushes to `main` and on pull requests. All 81 tests and the build pass locally; the workflow itself has not been run.

```yaml
name: CI
on:
  push: { branches: [main] }
  pull_request:
permissions: { contents: read }
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npm test
      - run: npm run build # checks types first
```

- **`pages.yml`** at 1.0 only: on a tag `v*` or by hand, the same checks, then `configure-pages@v6`, `upload-pages-artifact@v5` with `dist`, `deploy-pages@v5`.
- **Dependabot** for GitHub Actions only, monthly. Not for npm: our shader patches depend on the exact text of three.js, so that update needs eyes.

### Files to add

| File | When |
|---|---|
| `LICENSE` with the plain MIT text (today only `package.json` says MIT) | now |
| `CREDITS.md`, one row per source: what, owner, link, licence, what we changed | now |
| `.github/workflows/ci.yml` | now |
| `docs/architecture.md`: one page, one mermaid diagram, life of a tile, frame order, why it is built this way | 0.2 |
| `docs/media/` with the still and three or four pictures | 0.3 |
| `pages.yml`, `dependabot.yml` | 1.0 |

`CREDITS.md` must say that files made from OpenStreetMap (`map.json`, `routes.json`) are under ODbL and the IPR data under CC BY 4.0, not MIT. MakeHuman and Poly Haven are CC0, credit them anyway. The Draco licence text (Apache 2.0) should ship with the build. This is our reading of the licences, not legal advice.

### Leave out

Issue templates, code of conduct, Discussions, a project board, an ADR folder, Lighthouse, CodeQL, REUSE headers, rows of badges. For one author they are decoration.

### Before going public

- **Traffic.** GitHub Pages has a soft limit of [100 GB a month](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). That is about 860 first visits if each took all 116 MB, or about 6,600 at the 15 MB noted for the rough town alone (calculated).
- **IPR's tile service** carries every player. We found no rules for heavy use, so ask first.
- **Repository size.** The pack is about 140 MB, and each rebuild of the photo tiles can add up to 110 MB for good (*estimate*). Rebuild rarely.

## 6. Not verified

- Any gain or cost in milliseconds in our own scene. Numbers 1 to 4 come from reading code.
- `setEffects` together with our people, the close-up and the newspaper picture.
- Memory really held by open `ImageBitmap`s.
- Picture quality and speed of spark.js on our photos.
- How GitHub Pages serves our `.tile` and `.gz` files, and how long a deploy takes.
- Whether attachments uploaded while the repository is private open up later.
- Safari, Firefox and phones.
