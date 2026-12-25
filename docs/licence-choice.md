# Which licence: a note for the owner

A draft for a decision, not legal advice. No `LICENSE` file exists yet. `package.json` already says `MIT`, so please confirm or change it.

## What is already decided for us

Other people's work keeps its own licence, whatever we choose. The full list is in [CREDITS.md](../CREDITS.md).

| Part | Licence | What it asks for |
|---|---|---|
| City from IPR Praha | CC BY 4.0 | The wording „datový podklad © IPR Praha“, a link to the licence, saying that we changed it |
| Map from OpenStreetMap | ODbL 1.0 | Credit; a changed database that we publish stays under ODbL |
| People, props, sky | CC0 | Nothing |
| three.js, Draco | MIT, Apache 2.0 | Their licence texts travel with the game |

## Decision 1: the code

| Choice | Others may | Good when |
|---|---|---|
| **MIT** (recommended) | Do anything, also sell it, if they keep your copyright line | The repository should show how you work and be useful to others |
| AGPL 3.0 | Use it, but a changed version offered to players must publish its code | You mind closed copies |
| No licence | Read it on GitHub, hardly more | You want to decide later |

MIT is short, common among the projects we compared, and fits everything we use.

## Decision 2: what we made ourselves besides code

The newspaper and interface texts, the tune, the look of the pigeons, pictures in `docs/media`.

| Choice | Others may |
|---|---|
| **CC BY 4.0** (recommended) | Use it anywhere with credit, the same terms as the city |
| CC BY-NC 4.0 | The same, but not commercially |
| All rights reserved | Play, but not reuse |

Much of this lives inside code files, so the licence file has to name them, for example `src/ui/texts`, `src/game/newspaper*.ts` and `src/audio/organ.ts`. The simplest alternative is MIT for everything of ours.

## What the choice means

With MIT and CC BY anybody may publish their own copy of the game, even a paid one, as long as they give credit. If that bothers you, pick a stricter line in decision 2.

## Still open before publishing

1. **Whose name** goes into the copyright line: yours or your GitHub login.
2. **Licence texts in the build.** The built game contains three.js and Draco but not their licence texts. They have to be added.
3. **Mixed files.** `city.json` and `photo/heights.bin.gz` join data from IPR and OpenStreetMap. We have not settled whether ODbL then covers the whole file. Keeping the two sources in separate files would avoid the question.

## What happens after you decide

`LICENSE` with the text for the code, a paragraph in `CREDITS.md` for our own content and for the data, and the same answer in `package.json`.
