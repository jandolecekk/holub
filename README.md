# Holub

You are a pigeon over the real centre of Prague at sunset. A browser game with undignified goals, in progress.

The buildings, bridges and hills come from the city's own open 3D data, so landmarks stand where they really do.

## Run

```bash
npm install
npm run dev
```

`W`/`S` climb and descend, `A`/`D` turn, `Space` flaps, `Shift` dives, `E` drops, `R` restarts, `Esc` pauses, `M` mutes.

- `npm test` runs the flight and scoring tests
- `npm run build` type-checks and builds
- `npm run data` rebuilds `public/data` from the open data services

## Status

Works: the city, sunset, flight, landing, three-minute rounds with scoring, the newspaper, sound. Next: targets to hit. Until then, `npm run dev` with `?fake` in the address lets `E` drop and `F` eat on made-up targets. Later: Brno as a second level. See [docs/plan.md](docs/plan.md).

## Data

All sound, music and interface graphics are made in code. Fonts are the ones already on the device.

- Textured 3D mesh, buildings, bridges, terrain and aerial image: [© IPR Praha](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), converted and simplified
- Water, trees, statues and other points: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL
