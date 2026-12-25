# Technique D: hybrid

`?t=d-hybrid&spot=square` or `bridge`. Near the camera clean things, further away the photo mesh.

- `ground=0`, `props=0`, `flat=0`: leave the photographed ground; statues, column, bush and river wall; or wavy walls as they are.
- `shadow=2048`: size of the shadow map (4096 if left out). `facades=b`: walls of technique B in the light of the game.
- `mix=1`: walls, parapets and gate of technique B, paving of B with our setts and colour, our stone things, light and passes of A.
  With it: `r=120` metres that are rebuilt, `tint=b` keeps the paving of B, `props=0`; `ground` does nothing, `flat` is the switch of A. Other switches of A work too.
- `notes`: saves what was measured about the light in the photos.

`survey.ts` reads clean ground, its colour without midday shadows, and what has to go. `walls.ts` pulls facades straight. `ground.ts` lays setts
stone by stone. `stone.ts` builds column, pedestals, parapets, gate and river wall. `figures.ts` holds placeholder statues. `trees.ts` grows leaves on a melted
bush. `bridge.ts` holds lines measured by hand for Charles Bridge.

Only for `mix=1`: `mix.ts` joins the three techniques, `evening.ts` puts a standard material under the light of A, `match.ts` gives every rebuilt wall
the colour its photo has in A, `cull.ts` removes photo triangles that are hidden anyway.
