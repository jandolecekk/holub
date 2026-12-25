# How the game is put together

One page for somebody opening the code for the first time. It describes the code as of 25 December 2026.

Vite and TypeScript, three.js 0.188 with its `WebGLRenderer`. No framework, no game engine, no server of our own: the build is a folder of static files. The browser also talks to one outside service, which sends the photographed city.

```mermaid
flowchart LR
  subgraph sources [Open sources]
    IPR[IPR Praha<br/>mesh, terrain, buildings]
    OSM[OpenStreetMap<br/>water, streets, trams, statues]
    CC0[MakeHuman, Poly Haven<br/>people, props, sky]
  end
  scripts[scripts/<br/>run by hand] --> data[public/data<br/>and src/world/sky.jpg]
  IPR --> scripts
  OSM --> scripts
  CC0 --> scripts
  data --> city[src/city<br/>mesh, heights, river]
  IPR -. finer tiles during the flight .-> city
  input[src/input<br/>keys, pad, touch] --> game
  game[src/game<br/>rules, menu, settings] --> pigeon[src/pigeon<br/>flight, model, camera]
  city -- height field --> pigeon
  city -- height field --> life[src/life<br/>people, traffic, droppings]
  pigeon -- position --> life
  life -- hit, splat, eat --> game
  game --> ui[src/ui, src/audio]
  city --> world[src/world<br/>light, haze, finish]
  pigeon --> world
  life --> world
  world --> screen[Screen]
```

## Where things live

| Folder | What it does | Start reading at |
|---|---|---|
| `src/main.ts` | Builds everything, then runs the frame | the whole file |
| `src/systems.ts` | List of the parts that update once per frame | the whole file |
| `src/city` | Loads the city, answers "how high is it here", draws the river | `load.ts`, `height-field.ts`, `water.ts` |
| `src/city/photo` | Streams and draws the photographed mesh | `photo-mesh.ts`, then `loader.ts`, `tree.ts`, `photo-material.ts` |
| `src/world` | Sun, sky, haze, shadows of the whole town, the last pass over the picture | `light.ts`, `atmosphere.ts` |
| `src/pigeon` | Flight, model, wing beat, chase camera, feathers and vapour | `flight.ts`, `model.ts`, `chase-camera.ts` |
| `src/life` | People, cars, trams, tables, flocks, food, falling droppings and stains | `index.ts`, `layout.ts`, `ballistics.ts` |
| `src/game` | Round, scoring, tasks, birds, daily edition, newspaper, options, saving | `index.ts`, `round.ts`, `campaign.ts` |
| `src/game/stage` | The ledge above Charles Bridge and the camera of the menu | `director.ts` |
| `src/input.ts`, `src/input` | Keyboard, mouse, gamepad and touch turned into actions | `input.ts`, `bindings.ts` |
| `src/ui` | Menu, settings, score, tutorial, drawing the newspaper, texts in Czech and English | `menu/index.ts`, `texts/` |
| `src/audio` | All sound, made from oscillators and noise | `sound.ts` |
| `scripts` | Turn open data into `public/data` | `build-city.mjs`, `build-photo.mjs` |
| `bench` | Scripted flight that measures frame times | `suite.mjs` |
| `tests` | Run in Node without a browser | |

Coordinates are metres everywhere: x east, z south, y up. Zero height is 184 m above sea level, about the level of the Vltava.

## Rules the code keeps

- **The city says how high things are; everybody asks it.** `HeightField` answers with one number per square metre. Flight, camera, people, cars and droppings all use it, and none of them collides with the drawn triangles. The exception is a stain: `life/skin.ts` reads the triangles near the landing spot, so the stain lies on the roof or statue that is on screen.
- **Hits travel as events.** `src/life` knows what was hit, `src/game` knows what it is worth. Between them is `game/events.ts` with `drop`, `splat`, `hit`, `eat`, `flock`, `load`, `quality` and `options`. A few direct calls remain, such as "may I drop?" and "is anybody ahead?".
- **Rules are plain code.** Flight, ballistics, scoring, tasks, options and layout touch neither the page nor the renderer, so the tests can run them.
- **Light is shared.** `world/atmosphere.ts` changes the text of three.js shaders once, before the first frame. After that every lit material gets the same sky light and haze.

## From open data to the game

Three steps, all run by hand. The results are in the repository, so playing and building need none of them.

**1. `npm run data`** (`scripts/build-city.mjs`)

| Input | Output in `public/data` |
|---|---|
| IPR: simple buildings and bridges | `buildings.bin`, `bridges.bin` |
| IPR: terrain model | `terrain.bin` |
| OpenStreetMap: river, weirs, trees, statues, fountains, benches, terraces | `map.json` |
| OpenStreetMap: footpaths, squares, streets, parking, tram lines and stops, memorials | `routes.json` |
| Size and place of the area, address of the mesh, water further away | `city.json` |

The area is about 2.1 by 1.6 km. Coordinates come in Web Mercator, which stretches distances in Prague by more than a half; the script undoes that.

**2. `npm run data:photo`** (`scripts/build-photo.mjs`, after step 1)

IPR's photographed mesh is a tree of square tiles, each level twice as fine as the one before. The script takes three things from it:
- `photo/tiles/`: the rough town and finer pieces along the usual route, 1,276 tiles, 108 MB. Their contents are IPR's files unchanged, shape and photo joined into one.
- `photo/tree.json.gz`: the part of the tree the game needs to know in advance.
- `photo/heights.bin.gz`: the highest point of the mesh in every square metre. River outlines from OpenStreetMap decide what is open water, because the photographed river is a crust of random lumps.

**3. People and props** (`build-people.mjs`, `build-props.mjs`, `paint-textures.html`)

These need the MakeHuman and Poly Haven files downloaded first. They thin the models out and pack them into `people.bin` and `props.bin` with one texture each. The conversion of the evening sky to `src/world/sky.jpg` has no script in the repository.

**While loading,** `loadCity` reads all of this and builds the height field: terrain, then bridges, then the heights measured on the mesh. The simple buildings and bridges are not drawn. The bridges tell where one can fly under an arch, and their undersides line the arches, which the photos never saw.

## The path of a frame

`frame` in `src/main.ts`, in this order:

1. **Is it due?** `game.due` skips frames above the player's limit and, on automatic quality, watches how fast frames come.
2. **Input.** Devices are read through the player's own bindings. `game.steer` adds flying help and the character of the chosen bird.
3. **Flight.** `stepFlight` runs in fixed steps of 1/120 s, as many as the time since the last frame needs. Flight therefore behaves the same at 30 and at 144 frames per second. On the ledge the director moves the pigeon instead.
4. **Pigeon model.** Wings, tail and head follow the state of the flight.
5. **Parts from `systems.ts`.** First life: people, trams, cars, flocks, food, aiming, falling droppings, the close-up in the corner. Then the game: clock, tasks, score display. The game goes last so that a hit shows in the same frame.
6. **Camera.** The chase camera keeps clear of walls with the help of the height field. In the menu and during take-off the director leads it.
7. **Effects and light.** Feathers and vapour, then the sharp shadows move with the pigeon.
8. **Drawing.** three.js first calls `PhotoMesh.update`, which picks the tiles for this camera, then draws the shadow map and the scene in full brightness range. `world/finish.ts` adds contact shadows and the glow around the sun, and the film curve brings the result to the screen.

## The path of a tile

1. **Wish.** For every spot in view `PhotoMesh` walks down the tree to the piece that would look sharp from here, or from where the pigeon will be in a few seconds. If that piece is missing, the finest one already here stands in for that spot only.
2. **Download.** The most visible wishes go first, at most 64 at a time. Tiles that come with the game are read from `public/data`, the others from IPR's service. A wish the pigeon has flown past is cancelled.
3. **Preparation in workers.** Draco unpacks the shape; another worker joins its corners, computes normals and drops loose crumbs. The photo is decoded, gaps are filled and smaller copies made. Where the graphics card can read BC1, the photo is packed eight times smaller.
4. **First drawing, unseen.** At most three new tiles per frame go to the graphics card, drawn with nothing of them visible.
5. **Change of place.** The new tile replaces the old one dot by dot within a quarter of a second.
6. **Farewell.** Once memory is full, the tiles not used for longest go, four per frame. The rough town always stays, so no spot is ever empty.

Without the service the bundled tiles stay, and failed downloads are tried again after a few seconds. The measurements behind this design are in [research/streaming.md](research/streaming.md).

## Light

The mesh carries photos taken in daylight, with the shadows of that day. The tile shader first divides that light out as well as it can, then lights the plain colour again for the evening:
- a low sun with a sharp shadow map near the pigeon,
- shadows of the whole town further away, worked out once while loading (`shade-map.ts`),
- sky light that knows how narrow a street is,
- haze that lies low and is complete before the land ends.

## Changing something

- **A new part of the game:** one line in `src/systems.ts` and an object with `update(dt)`.
- **A new kind of target:** `TargetKind` in `game/events.ts`, points in `game/round.ts`, a place in `src/life`. TypeScript points to most of the rest.
- **A new version of three.js:** the light and several materials replace exact pieces of its shader text. Run the tests, look for `three.js changed` in the console and compare pictures before merging.
- **Another city:** the layout of life is worked out from data only. The start, the menu ledge, the first glide, the bundled route and the lookout tower are still fixed places in Prague.
