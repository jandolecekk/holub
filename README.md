# Holub

You are a pigeon over the real centre of Prague at sunset. A browser game with undignified goals, in progress.

The buildings, bridges and hills come from the city's own open 3D data, so landmarks stand where they really do.

## Run

```bash
npm install
npm run dev
```

By default `W`/`S` climb and descend, `A`/`D` turn, `Space` flaps, `Shift` dives, `E` or a click drops one, `V` looks back, `Esc` pauses. On a surface, `W` walks and `A`/`D` turn on the spot. Every action can be moved to another key, mouse or gamepad button in the settings, which also offer a one-hand and an expert style. On a touch screen, a stick and buttons appear by themselves.

The menu is one unbroken shot: the pigeon sits on a ledge above Charles Bridge, the camera moves a little for every screen, and take-off goes straight into the flight. There are ten small ads to answer, seven pigeons to earn, a daily edition that is the same for everyone, an archive of front pages, and a link to challenge a friend. Progress stays in the browser.

- `npm test` runs the flight, city, dropping, placement, scoring, controls and settings tests
- `npm run build` type-checks and builds
- `npm run data` rebuilds `public/data` from the open data services; `npm run data -- --routes` only walks, parking and trams

- `npm run data:photo` rebuilds the bundled part of the photographed city (run it after `npm run data`)
- `npm run bench` flies the same line over the city in a separate Chrome and prints frame times, visible swaps, memory and downloads; `bench/suite.mjs` explains how to compare two versions

## The city

What you see is IPR Praha's textured 3D mesh of Prague, made from aerial photos in summer 2023. About 110 MB of it comes with the game: a rough version of the whole town and finer pieces along the usual route from Old Town Square over Charles Bridge. The game loads only what it needs. The rest streams from the city's public service while you fly, 100 to 250 MB per minute over new places at cruise speed. Each spot sharpens on its own, nearest and ahead first. Without the service the bundled version stays.

To keep the flight smooth, photos are unpacked and packed again for the graphics card in background threads, a new tile is sent before anyone sees it, and levels of detail change places in a quarter of a second, dot by dot. How we found out what made it stutter: [docs/research/streaming.md](docs/research/streaming.md).

The daylight photos are relit for sunset in the shader: old shadows are evened out, then a low sun, sky light, real shadows and haze go on top. The river is drawn separately.

## Status

Works: the photographed city, sunset, flight, landing, droppings, people and other targets, three-minute rounds with scoring, the newspaper, sound, settings with remappable controls. Later: Brno as a second level. See [docs/plan.md](docs/plan.md).

## Data

All sound, music and interface graphics are made in code. Fonts are the ones already on the device.

- Photographed 3D mesh `praha2023_merged_WM`, terrain, simple bridge and building shapes: [datový podklad © IPR Praha](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), converted, simplified and relit
- Clean surfaces close to the pigeon (`public/data/near`, made by `node scripts/build-near.mjs`): shapes, colours and heights from the mesh and models of IPR Praha above, changed; window frames, shop fronts, mouldings and the inside of gates and arcades are made up. Stone, plaster, tiles and setts: [ambientCG](https://ambientcg.com) and [Poly Haven](https://polyhaven.com), CC0, listed in `scripts/near/SOURCES-*.md`
- Three statues on Charles Bridge are stand-ins, not the originals: scans of John of Nepomuk ([CC0](https://zenodo.org/records/21569632)), Francis Xavier ([CC BY 4.0](https://zenodo.org/records/21646406)) and Anthony of Padua ([CC BY 4.0](https://zenodo.org/records/21489222)) from Austria by www.noe-3d.at, reduced and recoloured. The other rebuilt statues are plain placeholder figures.
- Water, weirs, trees, statues, footpaths, streets, parking areas, tram lines, stops and other points: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL
- Evening clouds: [kloppenheim_06_puresky](https://polyhaven.com/a/kloppenheim_06_puresky) by Greg Zaal, sky edits Jarod Guest, Poly Haven, CC0, converted to `src/world/sky.jpg`
- Water, haze and the fine grain up close are made in code. The film curve follows AgX in three.js (MIT). Shapes are unpacked with [Draco](https://github.com/google/draco) (Apache 2.0), which comes with three.js.
- The pigeon, its feather textures and all flight effects are made in code, after published measurements of the rock dove; no outside assets
- People: bodies, skins, clothes, hair and skeleton from [MakeHuman](https://static.makehumancommunity.org/about/license.html), CC0; printed signs removed, thinned out and put together by `scripts/build-people.mjs`. Their motions are made in code. All people are fictional
- Table with chairs, covered car, croissant: [Poly Haven](https://polyhaven.com/license) (`outdoor_table_chair_set_01`, `covered_car`, `croissant`), CC0
- Cars, trams, wires, other pigeons, bags, cameras, parasols, umbrellas, other food and stains: made in code. The trams copy no real company's colours or signs. Memorials to victims are left out as targets
