# Holub

You are a pigeon over the real centre of Prague at sunset. A browser game with undignified goals, in progress.

The buildings, bridges and hills come from the city's own open 3D data, so landmarks stand where they really do.

## Run

```bash
npm install
npm run dev
```

`W`/`S` climb and descend, `A`/`D` turn, `Space` flaps, `Shift` dives, `R` restarts.

- `npm test` runs the flight and city tests
- `npm run build` type-checks and builds
- `npm run data` rebuilds `public/data` from the open data services

## Status

Works: the city with its surroundings, sunset, flight, landing. Next: targets, scoring, sound. Later: Brno as a second level. See [docs/plan.md](docs/plan.md).

## Data

- Buildings, bridges, terrain and aerial images: [© IPR Praha](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), CC BY 4.0, converted and simplified
- Water, weirs, churches, trees, statues, lamps and the buildings around the centre: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL
- Everything else you see (facades, roof tiles, leaves, water, sky, lamps, pedestals) is made in code. No other assets.
