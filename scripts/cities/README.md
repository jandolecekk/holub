# Cities

One file describes one city for `scripts/build-city.mjs`: plain data, no code. `node scripts/build-city.mjs --city=brno` reads `brno.mjs`; without `--city` it is `prague.mjs`.

| Field | Meaning |
|---|---|
| `name`, `folder` | Name in `city.json`; folder inside `public/data` (`''` for Prague) |
| `area` | Playable area in degrees |
| `datum` | Height above sea level that becomes y = 0. Written to `city.json` when it is given; Prague's is still in `src/city/load.ts` |
| `heights` | Plausible lowest and highest point. Anything else stops the build |
| `buildings`, `bridges` | I3S layers. `degrees`: coordinates come as longitude and latitude, not as Web Mercator metres. `join`: attribute whose value is the same for all parts of a house |
| `terrain` | LERC tiles in Web Mercator, the level to read, and the grid that is written |
| `photo` | Textured mesh the game streams, or `null` |
| `overpass` | OpenStreetMap servers, tried in turn |
| `water` | Metres around the area in which water is mapped |
| `quiet` | Names of memorials to victims |
| `around` | Optional: plain houses and ground outside the area, up to `margin` metres |
| `trees`, `lamps` | Optional: the city's own list in place of OpenStreetMap |
| `statues` | Optional. With it nothing is a target unless it is in `targets`; all others are written to `points.spared` with a reason. Without it every statue on the map is a target, as in Prague |
| `memorials` | Optional: places where nothing funny happens, by OpenStreetMap id. Written to `memorials.json` |
| `credits` | Who has to be named, see `CREDITS.md` |

The output does not depend on which download finishes first. Answers are kept in `.cache`; delete it to get newer data.
