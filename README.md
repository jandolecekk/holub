# Holub

You are a pigeon over the real centre of Prague at sunset. A browser game with undignified goals, in progress.

The buildings, bridges and hills come from the city's own open 3D data, so landmarks stand where they really do.

## Run

```bash
npm install
npm run dev
```

`W`/`S` climb and descend, `A`/`D` turn, `Space` flaps, `Shift` dives, `R` restarts. On a surface, `W` walks and `A`/`D` turn on the spot.

A gamepad works as soon as you touch it: left stick or cross steers, A flaps, B or the right trigger dives, X drops, Back restarts. On a touch screen, a stick and buttons appear by themselves.

- `npm test` runs the flight tests
- `npm run build` type-checks and builds
- `npm run data` rebuilds `public/data` from the open data services

## Status

Works: the city, sunset, flight, landing. Next: targets, scoring, sound. Later: Brno as a second level. See [docs/plan.md](docs/plan.md).

## Data

- Buildings, bridges, terrain and aerial image: [© IPR Praha](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), CC BY 4.0, converted and simplified
- Water, trees, statues and other points: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL
- The pigeon, its feather textures and all flight effects are made in code, after published measurements of the rock dove; no outside assets
