# Credits

Everything in the game that somebody else made, checked against `public/data`, `src` and the built files on 25 December 2026. Whatever is not listed here is made in code for this game.

## City data

### IPR Praha

**Datový podklad © IPR Praha**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified.

Source: [open data of the Prague Geoportal](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), published by Institut plánování a rozvoje hl. m. Prahy.

| Data set | Where it is | What we changed |
|---|---|---|
| Photographed 3D mesh, summer 2023 (`praha2023_merged_WM`) | `public/data/photo/tiles`, `photo/tree.json.gz`; finer tiles come from the service during the flight | Part of the city chosen; cleaned, repacked and lit for sunset while the game runs |
| The same mesh, simple buildings and terrain | `public/data/near` (Charles Bridge, Old Town Square, a piece of Karlova) | Shapes, colours and heights rebuilt by `scripts/build-near.mjs`; window frames, shop fronts, mouldings and the inside of gates and arcades are made up. In Karlova the photos saw almost nothing of the walls: nearly all house fronts and shops there are invented and show no real houses or firms |
| The same mesh | `photo/heights.bin.gz` | Turned into heights on a 1 m grid, joined with river outlines from OpenStreetMap |
| Terrain model (`3D_model_terenu_WEL`) | `terrain.bin` | Cut out and resampled |
| Simple buildings and bridges (`Budovy_3D_WSL1`, `Budovy_3D_WSL2`) | `buildings.bin`, `bridges.bin` | Cut out and packed; used for flying under arches and to line them |

### OpenStreetMap

**[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)**, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Read through the Overpass API.

| What | Where it is |
|---|---|
| River, islands, weirs, trees, statues, fountains, benches, restaurant terraces | `public/data/map.json` |
| Footpaths, squares, streets, parking, tram lines and stops, memorials | `public/data/routes.json` |
| Water around the playable area | part of `public/data/city.json` |
| River outlines | used in `photo/heights.bin.gz` |

### Brno

Prepared for the second city in `public/data/brno`. The game does not load it yet; `prototypes/brno` shows it.

**Data: Statutární město Brno, [data.brno.cz](https://data.brno.cz)**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified. The [items](https://www.arcgis.com/home/item.html?id=dc95041d63e44e129ba0d9258a1dddb4) say "CC BY", the [portal](https://data.brno.cz/pages/licence) names version 4.0.

| Data set | Where it is | What we changed |
|---|---|---|
| 3D model of buildings LOD2 (2020 and 2021) | `buildings.bin`, `around.bin` | Cut out, parts joined to houses, packed |
| Digital terrain model 2019 | `terrain.bin`, `around-terrain.bin` | Cut out and resampled |
| Trees and street lamps | `map.json` | Positions, and the kind of lamp |

**Ortofoto: ČÚZK, 2024**, [CC BY 4.0](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-prostorovych-dat-CUZK.aspx), modified: made smaller, shadows taken out, colours in them estimated. In `colour-*.webp` and `around-colour.webp`.

**[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)**, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/): `routes.json`, `memorials.json`, the rest of `map.json` and the water in `city.json`. A few places in `memorials.json` come from addresses in the Encyclopedia of the History of Brno and from Wikidata.

## Models and pictures

All under [CC0](https://creativecommons.org/publicdomain/zero/1.0/) unless the table says otherwise. CC0 asks for no credit; we give it anyway.

| What | Author | Where it is | What we changed |
|---|---|---|---|
| Bodies, skins, clothes, hair and skeleton of the people: core assets of [MakeHuman](https://static.makehumancommunity.org/about/license.html) | MakeHuman community | `public/data/people.bin`, `people.webp` | Put together, thinned out, printed signs removed. The motions are ours |
| [Outdoor Table Chair Set 01](https://polyhaven.com/a/outdoor_table_chair_set_01) | James Ray Cock, Poly Haven | `props.bin`, `props.webp` | Thinned out, textures made smaller |
| [Covered Car](https://polyhaven.com/a/covered_car) | MP, Poly Haven | the same | the same |
| [Croissant](https://polyhaven.com/a/croissant) | Dario Barresi (scanning), Greg Zaal (processing), Poly Haven | the same | the same |
| [Kloppenheim 06 (Pure Sky)](https://polyhaven.com/a/kloppenheim_06_puresky) | Greg Zaal, sky edits Jarod Guest, Poly Haven | `src/world/sky.jpg`; the sky light in `src/world/atmosphere.ts` is measured from it | Upper half converted to JPEG |
| Stone, plaster, tiles, wood and setts from [ambientCG](https://ambientcg.com) and [Poly Haven](https://polyhaven.com), each listed in `scripts/near/SOURCES-*.md` | see there | `public/data/near/detail` | Made smaller and joined |
| Statue of John of Nepomuk, [scan](https://zenodo.org/records/21569632) | www.noe-3d.at | `public/data/near` | Reduced and recoloured |
| Statue of Francis Xavier, [scan](https://zenodo.org/records/21646406), **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)** | www.noe-3d.at | `public/data/near` | Reduced and recoloured |
| Statue of Anthony of Padua, [scan](https://zenodo.org/records/21489222), **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)** | www.noe-3d.at | `public/data/near` | Reduced and recoloured |

The three statues stand in Austria. On Charles Bridge they are stand-ins, not the originals; the other rebuilt statues are plain placeholder figures.

## Software

| What | Author | Licence | Use |
|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | three.js authors | [MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE) | Drawing. `src/world/atmosphere.ts` contains its AgX film curve, changed; three.js based it on [Filament](https://github.com/google/filament) and Blender |
| [Draco](https://github.com/google/draco) decoder, comes with three.js | Google | [Apache 2.0](https://github.com/google/draco/blob/main/LICENSE) | Unpacks the shapes of the city |
| [Lerc](https://github.com/Esri/lerc) | Esri | Apache 2.0 | Reads the terrain in `scripts/build-city.mjs`; not part of the game |
| [Vite](https://github.com/vitejs/vite), [TypeScript](https://github.com/microsoft/TypeScript), [types for three.js](https://github.com/DefinitelyTyped/DefinitelyTyped) | their authors | MIT, Apache 2.0, MIT | Development only |

## Made for this game

- The pigeons, their feathers and all flight effects
- Cars, trams, wires, flocks, bags, umbrellas, food other than the croissant, stains
- The river, haze, fine grain and the menu ledge
- All sound and music, made from oscillators and noise. No recordings
- All texts and the newspaper

Letters are the fonts already on the player's device. The people, the newspaper and the weddings are invented. The trams copy no company's colours or signs. Memorials to victims are left out as targets.
