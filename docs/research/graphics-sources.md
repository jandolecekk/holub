# Graphics sources for a photo-real Prague close up

Checked 25 December 2026. Goal: 0.5 to 15 m from the camera, where the IPR photo mesh melts. Only free and legal sources; nothing was downloaded beyond pages, metadata, thumbnails and small samples.

**Short answer**
- No free source replaces the city mesh with a sharper one. Nothing newer than summer 2023 covers the centre.
- No free scan of any of the 30 Charles Bridge statue groups exists in the places we could search.
- What does exist: excellent CC0 paving and stone, a good Prague lamp plus the real position of every lamp, one scan of the Astronomical Clock front, Baroque saints from Austria, and photos of the real bridge under CC BY-SA.
- So the realistic route is a hybrid: keep the IPR mesh for shape and colour, add CC0 detail up close, replace lamps, trees and chosen statues with separate models.

**Words used.** *Checked twice*: licence read at the source by two separate passes. *Checked*: read once at the item page or its API record. *Not opened*: seen only in a filtered search. "Est." is our estimate. Quality is judged from thumbnails or metadata; **no model was opened in 3D**.

## Top 10

Ranked by visible gain on the usual route, then by how ready and how clean the licence is.

| # | Source | What it fixes | Licence | Account | Size | Verdict |
|---|---|---|---|---|---|---|
| 1 | CC0 surfaces: [PavingStones151](https://ambientcg.com/a/PavingStones151), [large_sandstone_blocks](https://polyhaven.com/a/large_sandstone_blocks), plaster and roofs in table 4 | Mushy paving, walls and roofs everywhere | CC0, checked twice at site level | No | 8 to 30 MB per 2K set, before compression | **Use now** |
| 2 | [Prague Street Lamp](https://sketchfab.com/3d-models/fa36a2d2f4824cefbdb6d510eb13afd7) by BumBácBonifác, placed by the [city lighting list](https://opendata-storage.praha.eu/enoproxio/Verejne_osvetleni_MHMP.zip) | Melted lamps. The list has 330 gas posts in our box, 37 on Charles Bridge | Lamp CC BY 4.0, checked twice. List: city states no copyright and no database right, checked | Lamp yes, list no | 18 MB, 18,061 triangles; list 2 MB | **Use** |
| 3 | Baroque sandstone saints by noe-3d.at on Zenodo: [Nepomuk CC0](https://zenodo.org/records/21569632), [Nepomuk](https://zenodo.org/records/21489345), [Francis Xavier](https://zenodo.org/records/21646406), [Anthony](https://zenodo.org/records/21489222) | Melted bridge statues | CC0 / CC BY 4.0, checked twice | No | 15 to 22 MB, 410k to 550k triangles; light copies from 0.5 MB for some | **Use if stand-ins are acceptable**: real scans, right saints and style, but they stand in Austria |
| 4 | [MegaScenes](https://registry.opendata.aws/megascenes/): Wikimedia photos with camera positions already solved | The only open route to the *real* statues: our own reconstruction. Photos placed: Nepomuk 105, Calvary 70, Charles IV 120, Hus 242, Old Town Bridge Tower 385 | Positions CC BY 4.0, checked twice. Photos mostly CC BY-SA, each its own | No | Poses about 7 MB for Calvary | **Test on one statue**; result unproven |
| 5 | [Astronomical Clock front](https://sketchfab.com/3d-models/bed9ade9ab57403496a2530a6be56438) by iviz | The clock on Old Town Square | CC BY 4.0, checked twice | Yes | 81 MB, 1.38 M triangles, 1 texture | **Use**, cut and decimate; made from 15 photos, so sculpture is probably soft |
| 6 | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | People and their motions: 115 characters, 471 motion files (stroll, take picture, sit, drink, angry, run) | MIT, checked twice | No | About 95 MB raw per character, 7,000 to 8,000 triangles; must be converted | **Use**, motions first; faces look dated under 2 m |
| 7 | KartaView walks over Charles Bridge: [7566713](https://api.kartaview.org/2.0/sequence/7566713), [7566729](https://api.kartaview.org/2.0/sequence/7566729) | Real setts and parapets of the bridge, flat light, July 2023 | CC BY-SA 4.0, checked | No | 453 photos, 3840 x 2160; total size not measured | **Use for reference**; as texture only if CC BY-SA is accepted |
| 8 | [Linden tree](https://sketchfab.com/3d-models/c0c3aa73cc9945d2a36c01a0d8d6d4bb) by Georgeous | Melted trees, right species | CC BY 4.0, checked twice | Yes | 11 MB, 46,236 triangles over two detail levels | **Use** |
| 9 | [IPR spring orthophoto](https://www.arcgis.com/home/item.html?id=58f81453af4143b8be33d7dbab9dd387) | Clean ground colour from above, no leaves | "CC BY", no version stated, checked twice | No | 5 cm per pixel service, crops on request | **Use** under the paving detail; people and shadows are baked in |
| 10 | [Rock Dove scan](https://sketchfab.com/3d-models/ce371f5cfed844de816f178b0577a7f6) by Arribada Club | The pigeon itself, always closest to the camera | CC BY 4.0, checked twice | Yes | 20 MB, 41,628 triangles, 4K, wings spread | **Use as the base**; needs our own rig and animation |

Just outside the ten: the original IPR mesh files (table 3), a low-sun sky (table 4), the Tatra T3 (table 4).

**Best result by asking, not downloading:** a scan of the Old Town Bridge Tower already exists in a 200,000-polygon textured version (Czech Technical University), and IPR has a coloured laser scan of Old Town Square with over 1,300 points per m2. Neither shows an open licence. Nobody was contacted.

## Licences: what they mean for us

**This is our reading, not legal advice.**

| Licence | In the repo and the game | We must |
|---|---|---|
| CC0 | Free to bundle | Nothing; credit is courtesy |
| MIT (Rocketbox) | Free to bundle | Ship the MIT text with "Copyright (c) 2020 Microsoft" |
| CC BY 4.0 | Free to bundle, change and combine | Name author, link item and licence, say it was modified |
| **CC BY-SA** | Allowed, with strings, see below | As CC BY, **and** publish the changed asset under CC BY-SA |
| NC, ND, "Free Standard", Fab / Megascans | Not usable here | Leave out |
| AGPL / GPL models | Would bring copyleft terms | Leave out unless the author relicenses |

**CC BY-SA in our bundle**, from the [legal code](https://creativecommons.org/licenses/by-sa/4.0/legalcode.en), sections 1 and 3(b):
1. The duty applies when we share "Adapted Material": something based on the work and altered enough to need permission. A texture cut from a BY-SA photo, or a statue rebuilt from BY-SA photos, should be treated as adapted, so **that file must be CC BY-SA too**.
2. We read our code, and other models loaded beside it, as separate works in a collection. They keep their own licences. Creative Commons leaves the exact line to national copyright law, so this is the least certain point.
3. **Do not bake BY-SA pictures into the IPR textures or a shared atlas.** The mixed file would have to be BY-SA as a whole. Use separate files, meshes or decals.
4. No extra limits on those files: no copy protection, no "all rights reserved" over the whole repo.
5. Anyone may reuse those files, also commercially, on the same terms.
6. Versions 2.0, 2.5 and 3.0 are common on Wikimedia Commons. Keep author, version and link per file and do not mix them blindly.

If accepted, put them in their own folder (for example `public/data/by-sa/`) with their own licence and credits file.

**Credit lines**
- CC BY models: `"<title>" by <author> (<item URL>), CC BY 4.0, modified`. The author names in the tables are written as the source shows them.
- IPR: its [open data page](https://www.geoportalpraha.cz/en/data-and-services/open-data) asks for `data base © IPR Praha`.
- KartaView: the uploader's name is missing in the API, so credit KartaView, the sequence link and the licence.

**Old statues** are out of copyright; the scan's licence decides. Modern works differ: Czech Copyright Act section 33 lets people picture works in public places, but [its second paragraph](https://www.wipo.int/wipolex/en/text/186403) excludes three-dimensional reproductions. Check the sculptor before modelling Cyril and Methodius, the 2020 Marian column or modern works on Kampa.

**Brands:** a licence covers the model, not the maker's marks. Remove car badges and operator logos.

## 1. Scans of Prague

All CC BY 4.0 on Sketchfab, checked, account needed unless a Zenodo copy is given. Licence page: <https://creativecommons.org/licenses/by/4.0/>. Format GLB. Zenodo copies are smaller, so their textures are probably reduced (not checked).

| Item | Author | Triangles, size | Look | Verdict |
|---|---|---|---|---|
| [Astronomical Clock front](https://sketchfab.com/3d-models/bed9ade9ab57403496a2530a6be56438) | iviz | 1,382,489; 81 MB | Readable dials, torn edges | use |
| ["plague-monument"](https://sketchfab.com/3d-models/5c17eb2ccd7343f18d794cad7fbb8b8d), which we take for Kranner's Fountain by the river | Jeffrey Martin | 449,926; size unknown, no texture listed | Strong shapes | use, confirm place and colour first |
| [Prague Street Lamp](https://sketchfab.com/3d-models/fa36a2d2f4824cefbdb6d510eb13afd7) (hand-made) | BumBácBonifác | 18,061; 18 MB, 4K | Green post, glass lantern | use |
| [Lamppost base, arms of Bohemia](https://sketchfab.com/3d-models/dd567f3085fd48fc903f25c611c97265), [Zenodo](https://zenodo.org/records/10354590) | JCodes | 85,712; 37 MB, Zenodo 6 MB | Crisp ironwork | use |
| [Facade, Všehrdova Street](https://sketchfab.com/3d-models/39ea284215e9470a8b4550bd389f8779) | BumpkinCZ | 651,674; 44 MB | Good wall, holes in glass | use |
| [Entrance with red door](https://sketchfab.com/3d-models/624f101eba1841498844865a9e85fd5e) | BumpkinCZ | 274,072; 28 MB | Very good | use |
| ["Stará radnice" portal, sgraffito, paving](https://sketchfab.com/3d-models/9a5757df33434079b4e17e83f26ad822), address unknown | BumpkinCZ | 498,814; size unknown | Very good | use |
| [Gothic portal, St Henry](https://sketchfab.com/3d-models/455261ab2e284c05a698e1ffea8d780b), [Zenodo](https://zenodo.org/records/10387617) | Tomáš Musílek | 500,000; 23 MB, Zenodo 16 MB | Very good | use as a generic portal |
| [Sandstone Block Wall](https://sketchfab.com/3d-models/820e9985e88244909bac9d14d04a04c8) | Tomáš Musílek | 500,000; size unknown | Very good | use for parapets and piers |
| [John Lennon Wall](https://sketchfab.com/3d-models/518c475f153e4deab1de6409830029ac) | Jeffrey Martin | 1,544,270; 205 MB | Excellent | maybe: heavy, graffiti rights unclear |
| [Seated stone figure, Castle](https://sketchfab.com/3d-models/d13f98281ca84a2e9408598e0f6da48f) | Domingos Studios | 167,009; 26 MB | Very good | maybe: sculptor unknown |
| [Cathedral door](https://sketchfab.com/3d-models/06a19ddd4745419b894d60e815c3e53b) | Domingos Studios | 389,040; 24 MB | Excellent | maybe: off route |
| [Column base, National Theatre](https://sketchfab.com/3d-models/8566a65543f34d0986ed9d3347e77488) | BumpkinCZ | 385,290; 33 MB | Good | maybe: off route |
| [Cubist lamp](https://sketchfab.com/3d-models/14a1cdf6eb2f4fa687a0b78882f6bef0) | Simurghson | 87,732; 21 MB | Good | maybe: off route |

**Stand-ins for bridge statues** (not Prague; say so in the credits). Author `www.noe-3d.at` unless noted. Many other items by this author are NC: check each one.

| Saint | Files, no account | Licence | Original GLB | Verdict |
|---|---|---|---|---|
| John of Nepomuk, whole group with plinth | [Zenodo 21569632](https://zenodo.org/records/21569632) | CC0 | 546k triangles, 21 MB; light copies from 0.7 MB | use |
| John of Nepomuk, closest pose | [Zenodo 21489345](https://zenodo.org/records/21489345) | CC BY 4.0 | 492k, 18 MB; light copies from 0.5 MB | use |
| John of Nepomuk, dark stone | [Zenodo 21378966](https://zenodo.org/records/21378966) | CC BY 4.0 | 616k, 23 MB | use |
| Francis Xavier | [Zenodo 21646406](https://zenodo.org/records/21646406) | CC BY 4.0 | 412k, 15 MB | use; the real group is far larger |
| Anthony of Padua, 1720 | [Zenodo 21489222](https://zenodo.org/records/21489222) | CC BY 4.0 | 510k, 19 MB | use |
| John of Nepomuk, Brno, by 3dhdscan | [Sketchfab](https://sketchfab.com/3d-models/6b559515f88449138a9366d22b0ccaed), account | CC BY 4.0 | 43k, 37 MB | use |
| Hope, Wisdom, Chastity from Kuks by M. B. Braun, who also made the bridge's St Luthgard; scans by trackmeifyoucan | [10244508](https://zenodo.org/records/10244508), [10302278](https://zenodo.org/records/10302278), [10365361](https://zenodo.org/records/10365361) | **CC BY-SA** (Zenodo says 2.5) | 31k to 62k, game-ready | maybe |

**Ask the author** (view only today, no open licence)

| What | Who | Why |
|---|---|---|
| Old Town Bridge Tower, 200,000 polygons with textures | Czech Technical University, [paper](https://doi.org/10.5194/isprs-archives-XLVIII-M-9-2025-1161-2025) | Already game-sized |
| Lesser Town Bridge Tower [ground floor](https://sketchfab.com/3d-models/f6c1167e210f473aa360ed3b20c871b4), [lion](https://sketchfab.com/3d-models/af9109a8459048e18cdcb3d530c50c91) and more details | Tomáš Musílek | On the route; other scans by this author are CC BY |
| [Golden Snake sign, Karlova](https://sketchfab.com/3d-models/4814da51226d418c8926fbe221bcd793), [Týn tympanum](https://sketchfab.com/3d-models/77a358e793494133832f13dc425aad97) and more | Héctor Fonseca | On the route, excellent |
| [Old Town Square](https://sketchfab.com/3d-models/824dec93518247ef805d256f9ee58049) at street level | Jeffrey Martin | Best close-up facades seen; may cost money |
| [Clock digital twin](https://orloj.cesnet.cz/en/) with apostles | CESNET | Best clock there is; no licence on the page |

**No:** two city blocks by CMBC labelled CC BY (origin suspect); the free "Statue of Jan Hus" (not the Old Town Square memorial); Prague Street Light by gigajeff, tower interiors by tankaru, doors by alex.pripis. and Lapidarium casts from Scan the World (all NC); Sketchfab "Free Standard" items; AI-made saints; Il Commendatore (sculpture from 1993).

## 2. Photos from the street

| Source | Content | Licence as stated | Account | Verdict |
|---|---|---|---|---|
| [KartaView](https://kartaview.org/terms) | 2,700 photos in the box, 19 walks and drives, 2016 to 2023, mostly 3840 x 2160, flat. Faces blurred in the three frames viewed; skip the 17 marked ORIGINAL | "Creative Commons Attribution-ShareAlike 4.0 International" | No | use, if BY-SA is accepted |
| [Commons: Old Town Hall renovation](https://commons.wikimedia.org/wiki/Category:Renovation_of_the_Old_Town_Hall_Tower_%28Prague%29) | 6,387 files, mostly 6720 x 4480, 2017 to 2018 in the sample; clock parts from the scaffold | CC BY-SA 4.0; credit per file | No | use for clock and tower |
| [MegaScenes](https://registry.opendata.aws/megascenes/) | Solved camera positions, COLMAP format | Dataset "Creative Commons Attribution 4.0 International License. The photos have their own licenses." | No | use to test one statue |
| Commons, single files | See counts below | Per file | No | use; prefer CC0 and CC BY |
| [Panoramax](https://api.panoramax.xyz/) | At least 1,000 photos in the box, flat 4000 x 3000, 2023 to 2026; pictures themselves not viewed | CC BY-SA 4.0 on every item found here; other servers differ, one is NC | No | maybe, embankment and Lesser Town Square |
| [Openverse](https://openverse.org/), [Flickr](https://www.flickr.com/creativecommons/) | Search tools with licence filters; 568 Flickr hits for bridge statues, not opened | Per photo | Not checked for originals | maybe |
| [Mapillary](https://www.mapillary.com/terms) | Prague coverage **unknown** | CC BY-SA, version not stated; logo and link required | **Yes** | maybe |
| [Mosaic REALMAP](https://www.mosaic51.com/featured/the-mosaic-prague-realmap-is-here/) | 210,469 panoramas in 13.5K, ideal | **Non-commercial** | Form | no |
| [Mapy.com](https://developer.mapy.com/terms-and-conditions/) | Full street panorama | API terms forbid use for a 3D model | - | no |

Photos per place. Areas differ between sources, so compare only within a column. Commons licences do not add up, some files have several or none recorded.

| Place | KartaView | Panoramax | Commons, geotagged | of that BY-SA / BY / CC0+PD |
|---|---|---|---|---|
| Charles Bridge | 453 (2023-07) | 4 | 1,698 | 1,009 / 543 / 100 |
| Old Town Square | 0 | 2 | 2,136 | 1,316 / 550 / 36 |
| Karlova | 66 (2016 to 2023) | 41 | 472 | 396 / 38 / 52 |
| Křižovnické náměstí | 145 (2016 to 2023) | 36 | 403 | 226 / 138 / 19 |
| Smetanovo nábřeží | 272 (2016 to 2023) | 268 | 565 | 435 / 80 / 8 |
| Kampa | 0 | 94 | 401 | 300 / 92 / 1 |
| Mostecká | 198 (2017 to 2023) | 17 | 250 | 157 / 60 / 5 |
| Malostranské náměstí | 97 (2017) | 112 | 466 | 314 / 109 / 11 |

**Can we rebuild statues from these?** No bridge statue has a proven complete set from one session. Best chances: Calvary (18 photos of one day, 70 placed by MegaScenes) and John of Nepomuk (105 placed). Off the bridge: Charles IV, Hus, Old Town Bridge Tower. The other bridge groups have 29 placed photos or fewer. Commons and Flickr do not blur people: use crops without faces and plates.

**Cleanest alternative:** walk around 3 to 5 statues once with a phone and take our own photos. Complete sets, no share-alike.

## 3. Official data

| Source | What it adds | Licence as stated | Size, date | Verdict |
|---|---|---|---|---|
| [Spring orthophoto](https://www.arcgis.com/home/item.html?id=58f81453af4143b8be33d7dbab9dd387), [service](https://gs-pub.praha.eu/imgs/rest/services/ort/mimovegetacni_letecke_snimkovani/ImageServer) | Ground colour and paving pattern; single stones not visible | "CC BY" | 5 cm per pixel in the service, item text says 7 cm; April 2026 per item, March 2025 per service | use |
| [Public lighting](https://opendata-storage.praha.eu/enoproxio/Verejne_osvetleni_MHMP.zip) | Position and type of every city lamp: 3,311 in the box | Catalogue: no copyright work, no protected database | CSV, 2 MB zip, June 2026 | use |
| [Our 2023 mesh as original OBJ](https://www.arcgis.com/home/item.html?id=1d468ed856cb4361bc034863c212cba4) | Same shapes and about the same pixel size, **much lighter JPEG compression** | "CC BY" | Tile 57-14 has the bridge and Old Town Square: 1.29 GB; all six tiles about 7.5 GB | use for chosen spots, needs download approval |
| [Summer orthophoto](https://www.arcgis.com/home/item.html?id=325519f7f44a4172bb0925e217be2ba7) | Green trees | "CC BY" | 10 cm per pixel, August 2026 per item | maybe |
| [Tree rows](https://www.arcgis.com/home/item.html?id=3615fd648f1f4182b5f42dcdfba03b54), [fountains](https://www.arcgis.com/home/item.html?id=3d3add84fb784ed297725c566f149a51) | Positions | "CC BY" | Services | maybe |
| [Old Town Square laser scan](https://www.arcgis.com/home/item.html?id=1bd5345b8cab42e8967f4246b3d8b176) | Over 1,300 coloured points per m2; our mesh has 3 to 7 triangles | **None stated**, checked twice | 545 MB, published 2022 | maybe, ask IPR |
| [CUZK orthophoto](https://geoportal.gov.cz/php/micka/record/basic/CZ-CUZK-ORTOFOTO-R?dlang=eng) | Nothing over IPR | [CC BY 4.0](https://www.cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-prostorovych-dat-CUZK.aspx) | 12.5 cm per pixel | no |

None of these needs an account. IPR writes "CC BY" without a version on the items we opened; our README says "CC BY 4.0".

**Is there a sharper mesh?** Not in the centre. IPR's 2026 test meshes and Gaussian splats lie south of our area and show no licence. Two meshes by other owners ([2023](https://www.arcgis.com/home/item.html?id=cb70a22364264f4d978ef29633b64874), [2022](https://www.arcgis.com/home/item.html?id=248df3b6d172460792cfc63003c2dfb3)) are no clear gain and have no licence. The [Langweil model](https://langweil.geoportalpraha.cz/) shows the 1830s and its known terms are non-commercial.

## 4. Materials, skies, trees, objects

**CC0, no account, raw files allowed in a public repo:** [Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/) (both licence pages checked twice). Items below were checked once. Sizes are 2K JPG sets; formats also include PNG and EXR at higher resolution.

| Need | First choice | Second choice |
|---|---|---|
| Prague mosaic | [PavingStones151](https://ambientcg.com/a/PavingStones151), scanned 5.4 x 5.4 m, up to 12K, 29 MB | [147](https://ambientcg.com/a/PavingStones147), [150](https://ambientcg.com/a/PavingStones150) |
| Granite setts | [cobblestone_floor_08](https://polyhaven.com/a/cobblestone_floor_08), 7 MB | [patterned_cobblestone](https://polyhaven.com/a/patterned_cobblestone), [PavingStones070](https://ambientcg.com/a/PavingStones070) |
| Kerb, tram rails | [PavingEdge002](https://ambientcg.com/a/PavingEdge002) | [Rails001](https://ambientcg.com/a/Rails001), rails in concrete |
| Blackened sandstone | [large_sandstone_blocks](https://polyhaven.com/a/large_sandstone_blocks), up to 8K, 8 MB | [stone_block_wall](https://polyhaven.com/a/stone_block_wall) |
| Pale sandstone | [large_sandstone_blocks_01](https://polyhaven.com/a/large_sandstone_blocks_01) | [sandstone_blocks_08](https://polyhaven.com/a/sandstone_blocks_08) |
| Plaster, any colour | [PaintedPlaster017](https://ambientcg.com/a/PaintedPlaster017), tinted | [yellow_plaster](https://polyhaven.com/a/yellow_plaster), [red_plaster_weathered](https://polyhaven.com/a/red_plaster_weathered) |
| Red roof | [clay_roof_tiles_03](https://polyhaven.com/a/clay_roof_tiles_03) | [RoofingTiles002](https://ambientcg.com/a/RoofingTiles002), tinted; neither is a true bobrovka |
| Copper, gold | [Metal058C](https://ambientcg.com/a/Metal058C), [Metal048A](https://ambientcg.com/a/Metal048A) | [Metal058B](https://ambientcg.com/a/Metal058B) |
| Door, manhole | [Door002](https://ambientcg.com/a/Door002), [ManholeCover010](https://ambientcg.com/a/ManholeCover010) | [large_castle_door](https://polyhaven.com/a/large_castle_door) |
| Sky with low sun | [drackenstein_quarry_puresky](https://polyhaven.com/a/drackenstein_quarry_puresky), sun about 4 degrees (est.), no skyline, HDR 1.3 MB at 1K, 5 MB at 2K | [spaichingen_hill](https://polyhaven.com/a/spaichingen_hill), [lilienstein](https://polyhaven.com/a/lilienstein) |
| Cafe, sign, shrub | [outdoor_table_chair_set_01](https://polyhaven.com/a/outdoor_table_chair_set_01), [standing_chalkboard_01](https://polyhaven.com/a/standing_chalkboard_01), [shrub_03](https://polyhaven.com/a/shrub_03) | |

Memory (est.): a 2K material with three maps takes about 17 MB on the graphics card in KTX2, so 8 to 10 materials is a sensible limit.

**Models, CC BY 4.0, Sketchfab account needed**, checked once unless in the top 10. Format GLB.

| Item | Author | Triangles, size | Verdict |
|---|---|---|---|
| [Linden tree](https://sketchfab.com/3d-models/c0c3aa73cc9945d2a36c01a0d8d6d4bb) | Georgeous | 46,236; 11 MB | use |
| [Silver willow](https://sketchfab.com/3d-models/dc36cac786c34948a5ae2cb41faaecfd), [white poplar](https://sketchfab.com/3d-models/b47ff662f35644638cbf4c95eca4772a) | Georgeous | 30,524 and 26,415; 9 MB each | use |
| [Tatra T3](https://sketchfab.com/3d-models/2c08e2e39ace45569c45a2fdbb4052c0) | SimonStrikesBack | 206,368; 7 MB, no textures | use after decimating and recolouring |
| [Tatra T3 (reworked)](https://sketchfab.com/3d-models/a932f7c3850643fd92dadad7f5771d6c) | Randonavt | 141,198; 52 MB, Kyiv livery | maybe |
| [European Delivery Van](https://sketchfab.com/3d-models/0b2f1ad95a79419f9a092420024d329c) | Evan Hiltz | 21,317; 36 MB | use |
| [Skoda Felicia](https://sketchfab.com/3d-models/1ff62fd01ecb4dd8bd01fd098b499c05) | SimonStrikesBack | 34,724; 1.5 MB | use |
| [Hatchback](https://sketchfab.com/3d-models/d7ac4672e23c4705b6bb3050fa3a6bbe), [Compact sedan](https://sketchfab.com/3d-models/2ce316358582406691fcea73d15009ef) | MaG80 | about 18,000 each; 1 MB each | use |
| [19th Century Carriage](https://sketchfab.com/3d-models/db4460e67e164cdcb33b0c3ba31c641d), no horses | Digital Goblin | 4,580; 8 MB | use |
| [Rowing Boat](https://sketchfab.com/3d-models/748e9f5262a24a489d10af0d87e0e9f7) | J.J.West | 4,744; 62 MB, shrink textures | use |
| [Classic Park Bench](https://sketchfab.com/3d-models/01a5b64427984632bb44242da3813bb1) | Berk Gedik | 4,796; 22 MB | use |
| [Metal Scaffolding](https://sketchfab.com/3d-models/c1f03864ec72449c8968f0630c287c8d) | Jungle Jim | 28,028; 5 MB | use |

Without an account: [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT, "Copyright (c) 2024 Daniel Greenheck") grows trees in Three.js, but has no linden preset.

**No, or not yet:** Megascans on [Fab](https://www.fab.com/eula) (terms ban standalone redistribution; we read raw files in a public repo as that), ShareTextures (own terms), Kenney and Quaternius props (stylised), Poly Haven trees (0.3 to 4.7 M polygons), 2020 Skoda Rapid (re-upload), models from GTA, Sleeping Dogs and other games. IPR's own [bench and bin models](https://iprpraha.cz/stranka/3413/3d-vykresy-mobiliare) state no licence. The most accurate T3 seen is in [prague-transport-sim](https://github.com/jnd-cz/prague-transport-sim), a Three.js tram game under AGPL-3.0: worth reading, not copying.

## 5. People, birds, motion

| Item | Licence, credit | Data | Account | Verdict |
|---|---|---|---|---|
| [Rocketbox people and motions](https://github.com/microsoft/Microsoft-Rocketbox) | MIT, "Copyright (c) 2020 Microsoft" | FBX, 80 bones, 2K TGA; archived repo of about 4 GB, fetch single files | No | use |
| Rocketbox animals: sparrow, mallard, geese, beagle, shepherd | MIT | 900 to 2,900 triangles, bones, no animation in the files opened | No | use beyond 3 m |
| MakeHuman packs: [hats01](https://static.makehumancommunity.org/assets/assetpacks/hats01.html), [glasses01](https://static.makehumancommunity.org/assets/assetpacks/glasses01.html), [poses01](https://static.makehumancommunity.org/assets/assetpacks/poses01.html) | CC0 | 1 to 6 MB; fit our people | No | use |
| MakeHuman packs: [shirts03](https://static.makehumancommunity.org/assets/assetpacks/shirts03.html), [pants03](https://static.makehumancommunity.org/assets/assetpacks/pants03.html), [shoes02](https://static.makehumancommunity.org/assets/assetpacks/shoes02.html), [dress02](https://static.makehumancommunity.org/assets/assetpacks/dress02.html), [hats03](https://static.makehumancommunity.org/assets/assetpacks/hats03.html), [equipment03](https://static.makehumancommunity.org/assets/assetpacks/equipment03.html) | "CC-BY", no version; credit each item's author | 46 to 145 MB; summer clothes, apron, bags | No | use |
| Renderpeople on Sketchfab: [Nathan, walking](https://sketchfab.com/3d-models/143a2b1ea5eb4385ae90a73657aca3bc), [Sophia](https://sketchfab.com/3d-models/dc448c3be0e74f96a55fb475a13433cf), [Eric](https://sketchfab.com/3d-models/a46bc9f67aaa415bb4f3241eef900e7f) | CC BY 4.0, "Renderpeople" | Scanned people, 16,000 to 23,000 triangles, 8K, 13 to 65 MB | Yes | maybe: best close up, but the [shop terms](https://renderpeople.com/general-terms-and-conditions/) are stricter, and these are real people's faces |
| [Rock Dove](https://sketchfab.com/3d-models/ce371f5cfed844de816f178b0577a7f6) | CC BY 4.0, "Arribada Club" | Museum specimen, wings spread, no rig | Yes | use |
| [Pigeon](https://sketchfab.com/3d-models/ddd5ef4a94eb4159937a9de25c45697c) | CC BY 4.0, "kenchoo", based on "Pigeon #1" by ₦₥₵ ฿₵ | 6,928 triangles, 1K, one clip, standing | Yes | maybe: most lifelike, doubtful origin |
| [Low poly 3D Pigeon](https://opengameart.org/content/low-poly-3d-pigeon-model-rigged-animated-untextured) | CC0 | Rigged and animated, untextured, 0.8 MB | No | maybe, motion only |
| [Feral pigeon in flight](https://commons.wikimedia.org/wiki/File:Feral_pigeon_in_flight.jpg) | CC BY 4.0, Alexis Lours | Photo, 3892 x 2595 | No | use for plumage |
| [Seagull](https://sketchfab.com/3d-models/dc42ffc81c86480e9e7f7752fa134174) | CC BY 4.0, Dayvable | 4,400 triangles, 0.5 MB, flying clip | Yes | use |
| [Mallard](https://sketchfab.com/3d-models/16c14682b3414f34b26bf4d558d40a0f) | CC BY 4.0, ucdavisterc | 5,300 triangles, 20 MB, one clip | Yes | use, shrink textures |
| [100STYLE](https://zenodo.org/records/8127870) | CC BY 4.0; Mason, Starke, Komura | Walk and run styles, BVH, 1.47 GB | No | maybe |
| [Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) | CC0 | 45 free clips, 15 MB, game-like | Not confirmed | maybe |

**No:** LAFAN1, Bandai Namco motions, SMPL bodies (non-commercial); AXYZ (no redistribution); Ready Player Me (closed in January 2026); Mixamo (account; its ban on sharing raw files is known only from search summaries); game rips labelled CC BY.

## Gaps

- **Statues:** no scan of any bridge group, Bruncvík, the Hus memorial, the Marian column or Charles IV.
- **Buildings:** nothing free for Týn, either St Nicholas, the Clementinum, the bridge itself or its towers; no textured or LOD3 buildings on the route.
- **Street imagery:** no open 360 pictures and no usable drone or walking video of the centre.
- **Materials:** no black-and-white Prague mosaic patterns, no true bobrovka roof, no setts with tram rails. Build them from the CC0 parts.
- **Objects:** no Škoda 14T or 15T, open vintage car, open carriage with horses, river tour boat, swimming mute swan, plane tree or horse chestnut.
- **Characters:** no pigeon with flight, walk, peck and landing clips; no startled, selfie, fist or tray-carrying clips; no ready set of summer tourists.

**Could not be checked:** MyMiniFactory, Thingiverse, eSbírky and Smithsonian 3D (blocked or down); part of the Wikimedia Commons 3D search; heritage institute (NPU) terms; data.gov.cz; digital technical map; Mapillary coverage; Vimeo and YouTube; Polycam's catalogue; openVertebrate, Digital Life and Objaverse.

## Questions for the owner

1. **Sketchfab:** will you sign in with your own free account and download the chosen files? Needed for top 10 numbers 2, 5, 8 and 10.
2. **CC BY-SA:** is it acceptable for a few separate files? Needed for numbers 4 and 7.
3. **Statues:** are Austrian stand-ins fine on the bridge if credited, or only real Prague ones?
4. **Big downloads:** Rocketbox (about 95 MB per person), KartaView frames, one IPR tile (1.29 GB)?
5. **Letters:** will you write to the Czech Technical University (bridge tower) and IPR (Old Town Square laser scan)? This has the largest possible gain.
6. **Repo licence:** the repo has no LICENSE file. Which one should it have? Mixed assets need it stated clearly.
