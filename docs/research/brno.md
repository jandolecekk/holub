# Brno as the second level: open data and a build plan

Checked 25 December 2026. Every source marked *proved* answered a real request without an account. Nothing over 5 MB was downloaded in one piece.

## Verdict

**Yes, Brno can look as good as Prague, and on náměstí Svobody and the main streets possibly better. It will be a different picture, and it is not proven yet.**

| | Prague today | Brno |
|---|---|---|
| Shape of houses | Simple city model, rebuilt near the route | **City model with real roofs, spires, dormers and chimneys, for the whole box**, CC BY |
| Ground | Terrain from the city | Terrain 0.25 m, CC BY |
| Photo mesh | Yes, whole city, melted below roof height | **None found.** Nothing to stream, nothing to melt, but also no free detail |
| Walls | Aerial photos, smeared in narrow streets | **360-degree street photos, 7680 x 3840, but CC BY-SA** |
| Roof and ground colour | From the mesh | National aerial photo, 12.5 cm per pixel, CC BY 4.0 |
| Icons | Bridge, Týn and tower built by hand | Built by hand too; the famous modern ones are legally risky |

It depends on three things:
1. **CC BY-SA for wall pictures.** With it, real facades on Svobody and in the main streets. Without it, facades are generated from plaster colour, floor counts and window rhythm, plus a few CC BY photos: clean, but less like Brno.
2. **A test of one facade.** Nobody has yet put a street panorama onto a Brno wall. Do that first (step 2 of the plan).
3. **Views from high up.** Without a mesh, everything that is not a building, a tree or a street object is flat photo. Prague will keep more small detail from above.

## Sources

IDs: `S6` = `https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services`. Counts are for the box 49.186 to 49.200 N, 16.594 to 16.616 E (1,600 x 1,560 m).

### Shape and colour

| Source | Licence on its own page | Format, date, resolution | Proof | Verdict |
|---|---|---|---|---|
| [Buildings LOD2](https://gis.brno.cz/ags1/rest/services/OMI/OMI_3D_budovy_lod2_wgs/SceneServer/layers/0) | "CC BY" on the [item](https://www.arcgis.com/home/item.html?id=dc95041d63e44e129ba0d9258a1dddb4); the [portal](https://data.brno.cz/pages/licence) says CC BY 4.0 unless stated otherwise | I3S, captured 2020 and 2021. Box: 2,126 buildings, 275,430 triangles, no textures. Also OBJ of the whole city, 97 MB | Node 41: HTTP 200, 97,278 bytes; all nodes of the box decoded and drawn | **use** |
| [Terrain 2019](https://gis.brno.cz/ags1/rest/services/OMI/OMI_DMT_2019_wgs_elevation/ImageServer) | "CC BY", credit Statutární město Brno, [item](https://www.arcgis.com/home/item.html?id=a64020774e1c433c9b8aa717fa955df0) | 0.25 m, LERC tiles in Web Mercator, spring 2019 | Tile 18/89809/143165: 200, 20,239 bytes, reads with our `lerc` package | **use** |
| [National orthophoto](https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO/MapServer) | [Current terms](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-prostorovych-dat-CUZK.aspx): free under "Creative Commons CC-BY 4.0"; credit "ČÚZK, [rok]", say what was changed | 12.5 cm per pixel, 17 June 2024. Very little lean; morning shadows are black, crowns hide the ground | Export of Svobody: 200, image viewed | **use**, baked, not streamed: [their rules](https://geoportal.cuzk.gov.cz/Dokumenty/Podminky.pdf) allow blocking heavy load |
| [City orthophoto](https://gis.brno.cz/ags2/rest/services/PUBLIC/basemap_ortofoto_wgs_aktualni_tiled/MapServer) | **None stated** | About 5 cm grid, spring 2025, bare trees; visibly sharper | 49 tiles, 364 KB, viewed | maybe, ask the city |
| [City surface model 2025](https://gis.brno.cz/ags2/rest/services/OMI/OMI_DMP/ImageServer) | "CC BY", [item](https://www.arcgis.com/home/item.html?id=9f363546c8c843b2871ff6ab71b5a3f1) | 0.25 m | 200, 3.2 MB | helper: tree and roof heights |
| National height models DMR 5G, DMP 1G, DMP OK | CC BY 4.0, same terms | 0.12, 0.45 and 25 points per m² | Headers read | helper only |
| [Bridges 2017](https://tiles.arcgis.com/tiles/fUWVlHWZNxUvTUh8/arcgis/rest/services/3D_model_mostů_2017/SceneServer) | "CC BY" | I3S without node pages: our reader cannot read it | Metadata only | not needed for the play area |

**Photo mesh: none found**, open or viewable, on the city's three public servers, in its data portal or on ArcGIS Online. A company demo of photo-textured houses touches only the east edge and has no licence. No open oblique photos either.

### Street photos

| Source | Licence on its own page | What there is | Proof | Verdict |
|---|---|---|---|---|
| [Panoramax](https://api.panoramax.xyz/) | CC BY-SA 4.0 on every photo; the two hosts [say the same](https://pano.kasik-gis.eu/api/configuration) | 4,001 photos in the box, 2024 to October 2026. In the play area below: 3,044, of them 2,613 in 360 degrees. Faces blurred | Counted by us; one panorama of Svobody viewed: whole facades and single paving slabs clear | **use if CC BY-SA is accepted** |
| Wikimedia Commons | Per file | 500+ files at Svobody, 268 at Zelný trh, 169 at Petrov, 168 at Špilberk; mostly CC BY-SA. Best CC BY facade: `Ditrichštejnský palác, Brno.jpg` | API counts, 10 thumbnails viewed | use one by one |
| [MegaScenes](https://registry.opendata.aws/megascenes/) | CC BY 4.0, photos have their own | Solved camera positions: Petrov 94, Zelný trh 61, Svobody 50, no real scale | File headers read | helper for Petrov |
| KartaView | Not confirmed on its own page | A handful, 2016 to 2018 | API | no |
| [Mapillary](https://www.mapillary.com/terms) | CC BY-SA | **Unknown**, needs an account | - | not needed |

How much of each street has a 360 photo within 15 m (OSM street length, our measurement):

| Good | Partly | Almost nothing |
|---|---|---|
| Masarykova, Radnická, Rašínova, Zámečnická 100 %, Moravské náměstí 98 %, Kobližná 87 %, **náměstí Svobody 84 %** | Orlí 68 %, Dominikánské náměstí 58 %, Běhounská 55 %, Josefská 54 % | Česká 23 %, **Zelný trh 19 %**, Starobrněnská 12 %, Biskupská 6 %, **Petrov 0 %, Špilberk 0 %** |

All streets for cars and walkers in the play area: 53 % of 24 km. Distance alone does not show that a wall is free of market huts and trees.

### Streets and life

| Source | Licence | In the box | Verdict |
|---|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | ODbL, "© OpenStreetMap contributors" | See below | **use** |
| [Street lamps](https://gis.brno.cz/ags1/rest/services/ODAE/ODAE_street_lights/FeatureServer/0) | "CC BY" | 2,496 with type of pole and lamp; 142 historic lanterns, 210 hanging on wires | **use**, count proved twice |
| Trees and shrubs `S6/stromy_kere/FeatureServer/0` | "CC BY" | 3,470 with species | **use** |
| Benches `S6/mobiliar_nabytek_a_vybaveni`, bins `S6/odpadkove_kose`, bike racks `S6/mobiliar_doprava` | "CC BY" | 854, 487, 102 | **use** |
| [Building survey](https://gis.brno.cz/ags1/rest/services/Hosted/KAM_pruzkum_budov_OD_WGS_Projekt/FeatureServer/0) | "CC BY" | 2,960 footprints with **number of floors and use of each floor**, 2018 to 2020; joins to the buildings by RUIAN code | **use**: windows and shop fronts in the right rows |
| [Land-use map](https://gis.brno.cz/ags3/rest/services/PUBLIC/opendata_mtvu/MapServer/1) | Not found | 31,014 areas: carriageway, pavement, tram bed | maybe, ask |
| City pavements `S6/chodniky` | CC BY-SA 4.0 | Lines, no material | no |

OpenStreetMap, using the exact filters of `scripts/build-city.mjs`; the comparison box in Prague is smaller (1.83 against 2.49 km²):

| | Brno | Prague | Enough? |
|---|---|---|---|
| Footpaths and pedestrian streets | 76.4 km | 59.1 km | yes |
| Streets open to cars | 28.0 km | 21.5 km | yes |
| Tram day lines, stops | 11 lines (1 to 10, 12), 55 | 9 lines, 14 | yes, trams are Brno's strength; 4 and 9 cross Svobody |
| Statues kept, with a name | 93, 42 | 183, 131 | fewer, enough |
| Fountains, benches, terraces | 54, 714, 110 | 70, 610, 117 | yes |
| Trees | 631 | 499 | use the city's 3,470 |
| Kerbside parking areas | **23** | 283 | weak: use `parking:*` tags on streets |
| River | none; Svratka is about 1 km away | Vltava | the level has no water apart from fountains |
| Paving | slabs and asphalt; Zelný trh has setts | setts | do not reuse the Prague look |

The main Overpass server was overloaded; `overpass.openstreetmap.fr` answered.

## Play area

**49.1885 to 49.1990 N, 16.5980 to 16.6150 E: 1,240 x 1,170 m, centre 49.19375 N, 16.6065 E.** About 44 % of Prague's 2,107 x 1,558 m.

- Route for the finest detail, about 1 km: Moravské náměstí, Rašínova, **náměstí Svobody**, Masarykova, **Zelný trh**, Petrov. A side branch leads to the main station.
- Špilberk castle closes the view to the west, where the sun sets. It is a hill to fly over, not a place for jokes.
- The north edge leaves out the Red Army memorial (about 50 m outside, still visible); the west edge leaves out Mendlovo náměstí, where the 1945 expulsion of Germans is remembered.
- Draw plain buildings about 1 km further out, so the town does not end at the edge. The same layer covers the whole city.

## Landmarks and jokes

Web facts were read through page summaries: open the page before quoting it. "Risky" is our reading, not legal advice: Czech Copyright Act section 33(2) does not let anyone spread a protected work as a three-dimensional reproduction. Whether a model in a game counts is a question for a lawyer.

| Place | Joke | Shape and photos | Rights |
|---|---|---|---|
| **Black clock**, Svobody, 49.19480 16.60859 | Drops a glass ball at eleven, [hardly anyone can read it](https://english.radio.cz/node/8551035) | No scan; simple shape; 44 Commons files | **Risky**, authors of 2010 |
| **Four Mamlas house**, 49.19460 16.60886 | Four giants with full hands who cannot defend themselves | House in the city model, figures by hand, 22 files | Safe, 1902 |
| **Parnas fountain**, Zelný trh, 49.19239 16.60900 | Market stalls, bathing pigeons | No scan; rock by hand, 113 files at the square | Safe, 1690s |
| **Old Town Hall**, 49.19313 16.60871 | Crooked pinnacle: "it was like that already" | [Scan of the portal](https://sketchfab.com/3d-models/9415264ce096484d96a32a676802fa7e) is **CC BY-NC**, so no; 52 files | Safe |
| **The dragon** is a crocodile, in the passage there | "The pigeon claims to be an eagle" | Hangs under a roof: sound or headline only | Safe |
| **Petrov**, 49.19102 16.60749 | Noon rings at eleven | Both spires are in the city model; photos only on Commons | Safe; active church, no hits |
| **St James**, 49.19660 16.60838 | The little man baring his bottom: "a colleague at last" | In the city model | Safe; fly past only |
| **Courage**, the horse at 49.19764 16.60754 | Locals call it the Giraffe | 78 files, no scan | **Very risky**, 2015, living author |
| Mozart, 49.19225 16.60957; light bulbs, 49.19529 16.61330 | A bird has a bright idea | No scan | **Risky** |
| **Main station**, 49.19109 16.61305 | Has been about to move for a hundred years | In the city model | Probably safe |

- **Tram is "šalina"**; the centre is "štatl". The red "Drak" (dragon) tram often runs on line 4, so it is the natural star. No free model of it exists; the T3 found for Prague also runs in Brno. No source was found for "cirok", so leave it out. A native speaker should read every line in dialect.
- **Free scans, CC BY 4.0, by 3dhdscan:** St John of Nepomuk below Špilberk (safe), cathedral reliefs (church). [Bronze model of old Brno](https://zenodo.org/records/10349164) needs its sculptor checked first.
- Ideas: *Poledne v jedenáct* (noon at eleven), *Čtyři mamlasi, čtyři zásahy* (four blockheads, four hits), *Šalinou přes štatl* (ride the roof of the number 4), *Nádraží se zase nestěhuje. Holub ano* (the station is not moving again, the pigeon is).

## Memorials that must not be targets

**The Prague rule fails here.** `src/game/memorials.ts` looks at names. Run on 32 sensitive Brno objects it catches 5, because most have only a personal name or none at all. The script's `QUIET` pattern misses them too. Brno needs a list by OSM id **and** tag rules.

1. By tag: `memorial=stolperstein`, `memorial=plaque`, `memorial=war_memorial`, every church, chapel, synagogue and crypt: no points, no names in the newspaper.
2. By id, **no points and no people, cars, missions or jokes within 25 m** (radius is our estimate):

| Place | OSM id | Position |
|---|---|---|
| Young woman shot in August 1969, **37 m from the Courage horse** | n4299733367 | 49.19731 16.60758 |
| Man shot in August 1969 | n6123882048 | 49.19367 16.61177 |
| Deportation of over 10,000 Jewish citizens | n11160359168 | 49.18997 16.61031 |
| Victims of totalitarian regimes | n1977366151 | 49.19639 16.61237 |
| Victims of 1948 to 1989 | n13119683474 | 49.19058 16.60832 |
| Red Army memorial | w52143518 | 49.19948 16.60868 |
| Two firefighters killed in 2002 | n5141281257, n9757345944 | 49.19179 16.61264 |
| Homeless man killed in 2013 | n13116077955 | 49.19055 16.60705 |
| Špilberk prisoners | n335442525, n13275160371, n13275197647, n13275213903, n13275213904 | 49.19385 16.60374; 49.1947 16.6005 |
| Orthodox victims of the occupation | n1652118933 | 49.19664 16.59563 |
| Capuchin crypt; St James ossuary | n6352951731; none | 49.19111 16.60986; 49.19643 16.60816 |
| Memorial to the vanished at the station | none, exact spot not verified | Nádražní 1 |

3. By id, **no points, no reaction**: n13471012568, n5247459163, n12496771463, n12496771464, n13471012670, n13907507478, n3741595188, n9081911281, n13470628686, n13907087624, n13907104218, n13471012569, n13788465589, n5387293385, n12745257535, n13471011928.
4. 56 stolpersteine are mapped in the box; a city encyclopedia lists more addresses that OSM lacks.

The full list with names, sources and places just outside is in the side-session notes. The city changes: read the list again before release.

## What is tied to Prague in our code

Read only, `main` at `9655a22`. Many things already come from `city.json`, `map.json` and `routes.json`; these do not.

| Where | Tied to Prague | Becomes |
|---|---|---|
| `scripts/build-city.mjs` | `AREA`, service addresses, layer names, height check 150 to 450 m, `name: 'Praha'`, `QUIET`, one Overpass server | `levels/<id>/source.json` |
| same, `findLeaves`, `readLayer` | Reads coordinates as Web Mercator metres; **Brno's are degrees**, so no building would be found. Joins pieces by object id; Brno needs the building code (`RUIAN_IBO`). Byte layout is the same | One conversion, one join key |
| same, terrain and output | Fixed grid 641 x 433, one folder `public/data` | Grid from the size, `public/data/<level>/` |
| `scripts/build-photo.mjs` | `ROUTE`, `LANDMARKS`, levels 10 to 16, height 184 | Not run for Brno |
| `scripts/near/site.ts`, `claims.ts`, `ground.ts`, `facades.ts` | Places, bridge line, landmark boxes; opens the photo mesh and its heights | Places from the level; another picture source |
| `scripts/near/photo.ts`, `shadows.ts` | Pictures come from the mesh; sun of the Prague flight | A second reader: aerial photo from above, panoramas from the side; sun per source |
| `scripts/near/{bridge,tower,tyn,column,statues}.ts` | Prague buildings | Stay Prague only; Brno gets its own |
| `src/city/load.ts` | `DATUM = 184` (Svobody lies at about 215 m), `START`, `TARGET`; **needs `photo/heights.bin.gz`, `tree.json.gz` and a mesh address** | Values in `city.json`; the photo mesh becomes optional |
| `src/city/load.ts`, type `City` | `photo` is always there; `src/city/meshes.ts` and `src/main.ts` use it directly | `photo: PhotoMesh \| null`, base layer instead |
| `src/city/photo/tree.ts` | Petřín tower | Level data |
| `src/city/water.ts`, `current.ts`, `meshes.ts` | Expect a river and arches | Skipped when the map has no river; not tested |
| `src/world/atmosphere.ts` | Direction of the sunset | Can stay, Brno is one degree further south |
| `src/life/layout.ts`, `people.ts` | Bridge crowd and statues on a bridge | Harmless, simply empty |
| `src/life/trams.ts`, `lines.ts`, `src/ui/texts` | Look of the tram, spoken lines | Tram colours and lines per level |
| `src/game/memorials.ts` | Prague names | Ids and tags per level |
| `src/game/missions.ts`, `career-types.ts`, `birds.ts` | Coordinates, `onCharlesBridge`, Prague mission ids | Mission list per level |
| `src/game/stage/place.ts`, `ledge.ts`, `src/game/index.ts` | Menu ledge at the bridge tower, first glide along the bridge | Start point, heading and a guide line per level |
| `src/game/newspaper*.ts`, `src/ui/texts`, `index.html`, credits | Prague texts and sources | Texts and credits per level |
| `tests/life-prague.test.ts`, `missions.test.ts`, `near-*` and others | Read Prague data | Run per level |

## Build plan

Times are estimates for one developer.

| Step | What | Reused | Time |
|---|---|---|---|
| 1 | **Level as data.** One `Level` record: name, area, height zero, start, guide line, missions, memorials, texts, credits. Prague moves into it and looks the same as before | All of `src`; tests prove nothing changed | 1 week |
| 2 | **Test one wall first.** One facade on Svobody: city model, panorama straightened onto it, evening light. Compare with a generated facade. Decide on CC BY-SA from the two pictures | `facades.ts`, `windows.ts`, `shadows.ts`, `src/city/near` | 2 to 3 days |
| 3 | **Base city without a mesh.** Read buildings and terrain, colour roofs and ground from the aerial photo, take the black shadows out, set heights and hits from the model | `build-city.mjs` with two fixes, `HeightField`, `packMesh`, `shadows.ts` | 1.5 weeks |
| 4 | **Life.** Paths, roads, trams, stops, terraces; city lamps, trees and benches; memorial list | `buildRoutes` almost unchanged, all of `src/life` | 1 week |
| 5 | **Near layer** for Svobody, Masarykova and Zelný trh: facades, slabs and setts, shop fronts from the survey | `near/{plan,facades,windows,roofs,ground,trees,out}.ts`, the format and loader | 2 to 3 weeks |
| 6 | **Icons by hand:** Parnas, Mamlas figures, plague column, Old Town Hall portal, Petrov portal, a clock of our own | `masonry.ts`, `solid.ts` as the kit; `tyn.ts` as the pattern | 1.5 weeks |
| 7 | **Play:** missions, headlines, Drak tram colours, level choice, native check of dialect | `missions.ts`, `newspaper.ts`, menu | 1 week |

About 8 to 9 weeks together. After step 4 the level can be flown; it then looks like a clean model with photo roofs, not yet like a street.

- **Download (est.):** the aerial photo of the play area about 20 MB as JPEG at full detail, buildings about 5 MB, near layer 15 to 25 MB (Prague's square and bridge take 16 MB). No streaming, so Brno can live entirely on GitHub Pages and start faster than Prague.
- **CC BY-SA files stay apart:** a page of facade pictures that contains one Panoramax photo is CC BY-SA as a whole. Keep those pages out of the ones made from CC BY sources. Reasoning in [graphics-sources.md](graphics-sources.md).

**Credits needed:** Statutární město Brno, data.brno.cz, CC BY 4.0, modified; Ortofoto © ČÚZK, 2024, CC BY 4.0, modified; © OpenStreetMap contributors, ODbL; for each street photo its author, Panoramax and CC BY-SA 4.0.

## Gaps

- No photo mesh, oblique photos, facade data or open list of paving materials.
- Petrov, Špilberk and most of Zelný trh have no usable street panoramas. A walk with a 360 camera or a phone would close this and avoid share-alike.
- How exactly the panoramas know their position and direction is not measured. If poorly, each wall needs matching by hand.
- No scan of the clock, Parnas, plague column, Mamlas figures, dragon, Mozart, Courage or the bulbs.
- No free model of Brno's modern trams.
- Completeness of the buildings was judged by eye from a drawing.
- Not verified: colours of the trams, exact places of memorials inside buildings, graves under the Red Army memorial.

## Questions for the owner

1. Is **CC BY-SA** acceptable for wall pictures in separate files? It decides how real Brno's streets can look.
2. **Modern statues:** may the clock be a clearly own caricature, and Courage, Mozart and the bulbs only named or left out? We suggest so.
3. **Saints and the plague column:** targets or not? We suggest not.
4. Will you write to the city (data@brno.cz) for a licence to the sharper aerial photo and the land-use map?
5. Could somebody take a 360 walk over Zelný trh and Petrov?

## Prepared data and what the game needs for it

Added on 25 December 2026. `scripts/cities/brno.mjs` describes the city, `npm run data -- --city=brno` and `npm run data:colour -- --city=brno` write `public/data/brno`. The game loads nothing of it; it is only copied into the build.

| File | What |
|---|---|
| `city.json` | As in Prague, plus `datum` (200 m), `town` (houses and ground up to 400 m outside), `memorials`; `photo` is `null` |
| `buildings.bin`, `terrain.bin`, `routes.json` | Same formats as in Prague |
| `bridges.bin` | Empty: no bridge data was taken over |
| `map.json` | `points.statues` holds **only allowed targets**. New: `points.spared` with a reason, `points.lamps` with a kind; statues have an `osm` id |
| `memorials.json` | Place, radius and reason of every memorial, no names |
| `colour.json`, `colour-*.webp`, `around-colour.webp` | Colour of roofs and ground from above, 0.3 m and 1 m per dot |

**For "level as data" in `src`:**
1. **`src/city/load.ts`:** take a folder per level; `DATUM`, `START` and `TARGET` from the level; do not ask for `photo/heights.bin.gz` and `photo/tree.json.gz` when `photo` is `null`. The type `City.photo` becomes `PhotoMesh | null`.
2. **Heights without a photo:** `HeightField.setPhoto` fills roofs and decks today. Without it call `addBuildings` with the inner and the outer houses, as `prototypes/brno/main.ts` does. `openWater()` takes every place without a roof for water, so it needs another source in Brno.
3. **A base layer in place of the photo mesh:** houses, ground and the town outside with `colour-*.webp`. `prototypes/brno/main.ts` has the material and the split into four pictures. Users of `city.photo` to change: `src/main.ts`, `src/city/meshes.ts`.
4. **`src/life/skin.ts` (stains):** finds the triangles under a dropping among the visible meshes. Untested with the base layer; one mesh with 185,000 triangles is probably too large to search and should be cut into squares.
5. **`src/game/memorials.ts`:** the list becomes data of the level. `memorials.json` has the same fields (`at`, `reach`, `why`); `osm` is text with a letter in front, not a number. Prague's list can move into the same format.
6. **`src/life/layout.ts`:** reads `points.statues` as it is. `points.spared` must be kept free of cars and tables with `footing.take`, as is done for memorials now.
7. **Level data that does not exist yet:** start and guide line of the first glide, menu ledge, missions, newspaper and spoken lines, look of the trams.
8. **Water:** two small ponds and no river. `findCurrent`, the river mesh and `createVaults` have not been tried with that.

**Left out on purpose:** saints, the plague column, modern works and everything nobody has looked at yet. That leaves 7 targets: Parnas, the four Mamlas figures, a bust of 1883 and Štursa's Eva. 58 statues are marked `unclear` and wait for a decision.

**Estimated, not measured:** the radii around memorials; positions of the 17 memorials without an OpenStreetMap id, exact only to the house; colours in places that were in shadow, where the photo holds hardly any colour; the plaster colours of the preview, which are invented.

**What the preview shows** (`prototypes/brno`, two places from two heights each):
- **Shapes hold up close.** Petrov with both spires, buttresses and dormers, St James and the blocks around Svobody are clean from 12 m above the ground. This is the part that was the main fault of the Prague mesh.
- **Roof colours fit in general**, but the picture lies a metre or two off in places, so edges of roofs show a strip of street or neighbour. From near, roofs need tiles of their own on top of the colour.
- **The ground is only a colour.** Shadows of lamps, benches and tree crowns are still printed on it, and paving is blurred below about 15 m.
- **Terrace walls below Petrov are missing:** the terrain has them as steep slopes, so they look like earth. They have to be built by hand.
- Without facades the squares look like a model. That was expected; walls are the next big step.
