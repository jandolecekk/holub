# Plan

The base is done: open data pipeline, city, sunset, flight. The next four parts can be built at the same time, each on its own branch and in its own folder.

| Part | Folder | Done when |
|---|---|---|
| 1. City and light | `src/city`, `src/world` | Facades have variety up close, roofs are not blurry, trees stand on their mapped spots, the map edge fades out, water looks right from low flight |
| 2. Pigeon | `src/pigeon`, `src/input.ts` | Detailed model, wing and landing animation, dive and near-miss feel, gamepad and touch input |
| 3. Life and targets | `src/life` | Droppings, tourists, washed cars, trams and statues that react; emits `drop`, `splat` and `hit` |
| 4. Rules and interface | `src/game`, `src/ui`, `src/audio` | Three-minute round, combos, food as ammunition, newspaper headline at the end, menu, sound |

Then: 5. performance, README video and GitHub Pages. 6. Brno as the second level.

## Rules for every part

- Stay in your folders. Register a part with one line in `src/systems.ts`.
- Parts talk only through `src/game/events.ts`.
- Units are metres: x east, z south, y up from the Vltava. Use `city.heights` for anything that stands on something.
- Budget on an Apple M5 at 1254 x 1170: the base costs about 7 ms per frame. All parts together must stay under 14 ms, so use instancing for anything repeated.
- Free assets only, CC0 or made in code. List every one in `CREDITS.md`.
- `npm test` and `npm run build` pass before each commit. Small commits, one change each.
