# Holub

You are a pigeon over the real centre of Prague at sunset. A browser game with undignified goals, in progress.

The buildings, bridges and hills come from the city's own open 3D data, so landmarks stand where they really do.

## Run

```bash
npm install
npm run dev
```

`W`/`S` climb and descend, `A`/`D` turn, `Space` flaps, `Shift` dives, `E` or a click drops one, `R` restarts.

- `npm test` runs the flight, dropping and placement tests
- `npm run build` type-checks and builds
- `npm run data` rebuilds `public/data` from the open data services; `npm run data -- --routes` only walks, parking and trams

## Status

Works: the city, sunset, flight, landing, droppings, people and other targets. Next: scoring, sound. Later: Brno as a second level. See [docs/plan.md](docs/plan.md).

## Data

- Buildings, bridges, terrain and aerial image: [© IPR Praha](https://geoportalpraha.cz/data-a-sluzby/otevrena-data), CC BY 4.0, converted and simplified
- Water, trees, statues, footpaths, parking areas, tram lines and other points: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL
- People: bodies, skins, clothes, hair and skeleton from [MakeHuman](https://static.makehumancommunity.org/about/license.html), CC0; printed signs removed, thinned out and put together by `scripts/build-people.mjs`. Their motions are made in code. All people are fictional
- Table with chairs, covered car, croissant: [Poly Haven](https://polyhaven.com/license) (`outdoor_table_chair_set_01`, `covered_car`, `croissant`), CC0
- Cars, trams, parasols, umbrellas, other food and stains: made in code. Memorials to victims are left out as targets
