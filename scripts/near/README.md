# Near city

`node scripts/build-near.mjs [square] [bridge] [karlova]` rebuilds `public/data/near`: clean surfaces drawn instead of the photographed mesh close to the pigeon. Needs `npm install --prefix scripts/near` once.

- `types.ts` is the contract. A builder is a file here that exports `build: Build`. It reads the city through `Site` and hands surfaces, cuts and heights to `Out`. `build-near.mjs` runs them in order.
- `../../src/city/near/format.ts` is the file format shared with the game.
- Colours are plain surface colours without light: the midday sun of the photo is taken out here, the game puts the evening on.
- The output has to be the same every time: no `Math.random`, no dates.
- At most 50 MB for the whole route, 5 MB per file.
