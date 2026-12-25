# Which technique makes low flight look real

Draft. Diagnosis done, prototypes in progress.

## Why today's city looks like unloaded chunks

Everything was already loaded. In both test views the streamer reports nothing missing, and every tile near the camera is level 16, the finest level the source has. Faster loading cannot fix this.

Measured in the bridge view, over the visible tiles of each level:

| Level | Nearest tile | Triangle edge, median | Photo dot, median |
|---|---|---|---|
| 16 (finest) | at the camera | 0.90 m | 6.5 cm |
| 15 | 72 m | 1.9 m | 13 cm |
| 14 | 131 m | 3.1 m | 26 cm |

1. **Shape (the main cause).** With triangles about 0.9 m wide a person is a block of a few faces, a statue is a stump and a flat wall is a crumpled sheet. Removing the photo from the mesh shows it at once: `diag-clay-bridge.jpg`, `diag-clay-square.jpg`.
2. **Photo resolution.** A screen pixel covers about 1 cm at 10 m, a photo dot 6.5 cm. Within roughly 25 m each dot spreads over several pixels: `diag-texel-bridge.jpg`, red is 4 pixels and more.
3. **Baked light.** Midday shadows and the people of that day are printed on the ground, so they contradict the evening sun: `diag-photo-square.jpg`.
4. **Light.** Lit from the low sun, the crumpled walls throw false shading. The same photo without relighting looks more real than the relit one, but it is noon.
5. **Level swaps** are not the cause in these views: `diag-level-bridge.jpg` shows one level (red) out to about 70 m.
