# Brno: shapes and roofs

Looks at `public/data/brno` in the evening light of the game: the city's own building model, the terrain, and the baked aerial photo on roofs and ground. Walls are plain plaster on purpose, there are no facades, trees or statues yet.

```bash
LOOK_OUT=/some/folder npx vite --config prototypes/brno/vite.config.ts
```

Open `http://localhost:5202/prototypes/brno/index.html?at=svobody` (`petrov`, `svobody-high`, `petrov-high`). `save=name.jpg` writes the still to `LOOK_OUT`, `clay` leaves the colours out, `from=x,z,up&to=x,z,up` moves the camera (metres from the middle, height above the ground).

Nothing here is imported by the game.
