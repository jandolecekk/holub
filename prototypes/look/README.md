# Look prototypes

Five ways to make low flight over Prague look photo-real, all drawn from the same two cameras. Results: [docs/research/look.md](../../docs/research/look.md).

```bash
LOOK_OUT=/some/folder npx vite --config prototypes/look/vite.config.ts
```

Open `http://localhost:5201/prototypes/look/index.html?t=<folder>&spot=<square|bridge>&clean&go`. `go` measures 120 frames at 1254 x 1170 (`gl.readPixels` after each) and writes `<folder>-<spot>.jpg` and `.json` to `LOOK_OUT`. `at=x,above,z&look=x,y,z` moves the camera, `file=name` renames the output.

- `harness.ts` loads the real city from `src/city`, waits until it is as sharp as it gets, freezes it, then hands a `LookContext` to `<folder>/index.ts`.
- A technique exports `setup(ctx)`. It may change the scene and return its own `render()`.
- Nothing here is imported by the game. Files over 1 MB go to a folder called `big/`, which git ignores.
