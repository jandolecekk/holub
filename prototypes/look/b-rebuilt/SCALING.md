# How far technique B scales

Made with `node prototypes/look/b-rebuilt/tools/scale.mjs <folder with the square bake>` (about 15 s). Everything is computed from `public/data`; the download part also needs `b-atlas-0.jpg`, `b-mask-0.png` and `b-ground.jpg` of `?t=b-rebuilt&spot=square&bake=1`.

## What the words mean

- **Route:** `ROUTE` in `scripts/build-photo.mjs`; areas count what lies within that distance of the line. Whole area: about 2.1 x 1.6 km.
- **Building:** a separate solid of the model with at least 30 m² of footprint that has any wall or roof in the area. The data has no building ids or addresses; solids are found by shared corners.
- **Outside wall:** a spot of wall above ground with nothing of the model as high within 0.9 m on at least one side. Shared walls drop out. Courtyards count, although a low flight along the street does not see them.
- **Roof:** the sloped area of what lies on top.
- **Open ground:** outside footprints and mapped water. The data does not tell paving from grass, so parks and gardens are in it. "Level enough" is the slope limit the script uses (16 %, more than 2.5 m above the river level).
- **Script alone:** photo height and model height differ by at most 1.5 m over at least 75 % of the inner footprint (0.5 m grid, 1 m from the edge), not higher than 35 m, at most 10 % of the roof steeper than 65°, at least 30 m² of footprint, not on the landmark list. Everything else is hand work.
- **What the rule does not test:** whether a facade has balconies, statues or deep arcades, and whether it was photographed well. "Script alone" means the shape is trustworthy, not that the result was looked at.
- **By hand, walls:** includes the small solids that are not counted as buildings.
- **Landmarks:** names and positions are from general knowledge, matched to the highest solid within 40 m. `map.json` names only statues. There are no street names in the data, so other places are given as x, z in metres (x east, z south of the middle of the area).
- **Download:** bytes per painted pixel of the square bake (jpg colour plus png mask), times pixels per m² of wall and of roof. Resolution: walls mostly 3 to 6 cm, roofs 5 to 12 cm, ground 12 cm per dot. Extrapolated from one view, 192 faces; other streets may compress differently.
- **Photo tiles:** the set the game would show, worked out again from the tile index for a window 1170 px high. It gives 123 and 142 tiles where the measured runs had 125 and 130, so it is close but not the same set.
- **Replaced:** all of the tile lies where the photo is cut away. **Behind:** the rest is off screen or behind the clean surfaces from this camera, so that saving changes with every move. Arcades and gates count as closed.
- **Height map** looks at the highest point of each square metre of every tile. **Real mesh** checks all triangles, only for tiles that come with the game. For the bridge all planned faces count as painted, so that row is an upper bound.

### Areas

| area | ground plan m² | buildings | outside walls m² | roofs m² | open ground m² | of it level enough to pave m² |
| --- | --- | --- | --- | --- | --- | --- |
| route, 60 m each side | 160 010 | 214 | 164 054 | 89 836 | 51 659 | 46 902 |
| route, 100 m | 279 170 | 340 | 293 524 | 159 527 | 91 774 | 85 465 |
| route, 150 m | 442 089 | 517 | 482 033 | 255 875 | 151 223 | 142 460 |
| whole area | 3 286 372 | 2396 | 2 947 106 | 1 397 140 | 1 715 204 | 1 269 273 |

### Script alone or by hand

| area | buildings script | buildings by hand | share script | walls script m² | walls by hand m² | share script |
| --- | --- | --- | --- | --- | --- | --- |
| route, 60 m each side | 193 | 21 | 90 % | 126 141 | 37 913 | 77 % |
| route, 100 m | 307 | 33 | 90 % | 235 357 | 58 167 | 80 % |
| route, 150 m | 459 | 58 | 89 % | 382 350 | 99 683 | 79 % |
| whole area | 2043 | 353 | 85 % | 2 346 332 | 600 774 | 80 % |

### Why buildings fall out (whole area, one building can have several reasons)

| reason | buildings | walls m² |
| --- | --- | --- |
| less than 75 % of the inner footprint within 1.5 m | 710 | 243 595 |
| higher than 35 m | 89 | 309 440 |
| more than 10 % of the roof steeper than 65° | 100 | 164 622 |
| footprint under 30 m² | 1060 | 22 831 |
| too narrow to compare | 941 | 17 877 |
| named landmark | 18 | 93 728 |

### How much the tolerance matters (whole area)

| tolerance | buildings script | walls script |
| --- | --- | --- |
| 1 m | 79 % | 74 % |
| 1.5 m | 85 % | 80 % |
| 2 m | 87 % | 81 % |
| 3 m | 90 % | 83 % |

Solids found: 3456, of them 2396 with at least 30 m² of footprint. The source had 2501 objects.

Median of photo minus model over all inner cells: -0.01 m.

### Landmarks by hand

| place | middle of the solid x, z | m from route | height m | agrees | would the rule alone catch it |
| --- | --- | --- | --- | --- | --- |
| Church of Our Lady before Týn | 641, -135 | 92 | 73 | 87 % | tall, steep |
| Old Town Hall with its tower | 469, -54 | 21 | 54 | 90 % | tall |
| St Nicholas, Old Town | 438, -156 | 122 | 48 | 81 % | tall |
| Old Town Bridge Tower | -10, 37 | 29 | 41 | 62 % | differs, tall, steep |
| St Francis (dome by the bridge) | 40, 5 | 6 | 44 | 87 % | tall |
| St Salvator, Clementinum | 92, 40 | 21 | 39 | 70 % | differs, tall, steep |
| Clementinum, astronomical tower | 214, -30 | 67 | 47 | 96 % | tall |
| Malá Strana bridge towers | -493, -90 | 23 | 44 | 28 % | differs, tall, steep |
| St Nicholas, Malá Strana | -753, -164 | 152 | 65 | 90 % | tall |
| St Vitus Cathedral | -941, -484 | 509 | 89 | 52 % | differs, tall, steep |
| St George at the Castle | -799, -523 | 469 | 39 | 91 % | tall, steep |
| St Thomas, Malá Strana | -582, -246 | 160 | 61 | 90 % | tall, steep |
| Our Lady below the Chain | -562, 0 | 78 | 30 | 73 % | differs |
| Rudolfinum | 122, -381 | 401 | 32 | 93 % | no |
| National Theatre | -16, 611 | 601 | 44 | 100 % | tall |
| Powder Tower | 1004, -135 | 446 | 55 | 91 % | tall, steep |
| St James, Old Town | 809, -206 | 275 | 60 | 84 % | tall |
| St Gall | 618, 95 | 185 | 48 | 74 % | differs, tall, steep |

### Largest other buildings within 100 m of the route that the rule sends to hand work

| middle x, z | walls m² | height m | agrees | reasons |
| --- | --- | --- | --- | --- |
| 130, -21 | 11 756 | 41 | 96 % | tall |
| 461, 21 | 3 088 | 33 | 72 % | differs |
| 165, 29 | 2 086 | 37 | 97 % | tall |
| 336, -80 | 1 668 | 31 | 88 % | steep |
| 195, 68 | 1 614 | 39 | 91 % | tall |
| 599, -152 | 1 505 | 31 | 83 % | steep |
| 197, 87 | 764 | 28 | 59 % | differs |
| 626, -162 | 602 | 21 | 79 % | steep |
| -493, -71 | 461 | 29 | 69 % | differs, steep |
| 146, 113 | 454 | 13 | 99 % | steep |
| 446, -25 | 389 | 22 | 87 % | steep |
| -589, -5 | 388 | 14 | 89 % | steep |

Statues in map.json: 245, named 165. Within 60 / 100 / 150 m of the route: 50 / 55 / 65. Bridges in the model: 7.

### Download, extrapolated from the one square view

Square bake: 192 of 250 faces painted; walls 8 058 m² in 6.99 Mpx, roofs 3 045 m² in 0.68 Mpx; mean wall dot 4.0 cm; 2.28 MB, 0.297 bytes per painted pixel. Ground: 0.20 MB for 4 307 m² in view.
Bytes per m²: walls 258, roofs 66, ground 46.6.

| area | walls MB | roofs MB | ground MB | together MB | only buildings safe for the script, with ground MB |
| --- | --- | --- | --- | --- | --- |
| route, 60 m each side | 42 | 6 | 2.2 | 50 | 39 |
| route, 100 m | 76 | 11 | 4.0 | 90 | 73 |
| route, 150 m | 124 | 17 | 6.6 | 148 | 119 |
| whole area | 760 | 92 | 59.2 | 911 | 738 |

### Photo tiles that could be skipped

| view | tiles shown | touching the rebuilt circle | replaced (height map) | replaced or behind (height map) | checked on the real mesh | of them replaced | of them replaced or behind | the same, allowing 1 % left over |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| square | 123 | 51 | 12 | 50 | 66 | 5 | 48 | 52 |
| bridge | 142 | 52 | 4 | 92 | 105 | 0 | 88 | 93 |

Always by hand as well: Charles Bridge and the other bridges in the model, and the statues.
