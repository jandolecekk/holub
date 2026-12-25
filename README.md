# Holub

You are a pigeon over the real centre of Prague at sunset. You have three minutes and no manners.

**[Play in the browser](https://jandolecekk.github.io/holub/)** The start downloads about 36 MB and the flight more, so use Wi-Fi.

> **This is a fun project, just for testing things out.** Please do not take it seriously. Things break, half of Prague looks melted, and the main character is a pigeon with digestive problems.

![A pigeon seen from behind, gliding along Charles Bridge towards the setting sun, with people walking below](docs/media/flight.jpg)

*A frame from the game, 25 December 2026. Datový podklad © IPR Praha, CC BY 4.0, modified. Map © OpenStreetMap contributors.*

A browser game in Czech and English, still in development. The buildings, bridges and hills are the city's own 3D model made from aerial photos, so landmarks stand where they really do.

[How it works](docs/architecture.md) · [Changelog](CHANGELOG.md) · [Credits](CREDITS.md)

## How to play

Drop things on tourists, statues, washed cars, trams, café tables and one wedding. Hitting different kinds in quick succession multiplies the points. You start with eight droppings; food in the streets gives you more. When the clock strikes nine, the evening paper writes about what you did.

Besides that there are fifteen tasks, six more pigeons to earn, a daily edition that is the same for everyone, and a link to challenge a friend. Progress stays in your browser.

| | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Turn, climb, descend | `A` `D`, `W` `S` or arrows | Left stick | Stick under your thumb |
| Flap | `Space` | A | Button |
| Dive | `Shift` | B or right trigger | Button |
| Drop one | `E` or left click | X or right bumper | Button |
| Land, brake | `C` | Y | |
| Look back | `V` | Left bumper | |
| Pause | `Esc` | Start | Button on screen |

This is the default style on a computer, with Xbox names for the gamepad. Every action can be moved to another button in the settings, which also have a one-hand and an expert style. Touch screens start with the one-hand style, where the pigeon flaps by itself.

## Run it

Needs Node 24 and a browser with WebGL 2. The city data in the repository takes about 145 MB.

```bash
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm test` | Tests of the rules, flight, city, streaming, controls and texts |
| `npm run build` | Checks types and builds into `dist` |
| `npm run data` | Rebuilds the map, terrain and streets from open data |
| `npm run data:photo` | Rebuilds the bundled part of the photographed city, after `npm run data` |
| `npm run bench` | Flies a fixed line and measures frame times |

## How it works

- **The city streams while you fly.** A rough version of the whole town and finer pieces along the usual route come with the game. The rest arrives from IPR Praha's public service, nearest and ahead first, so an internet connection makes the city sharper.
- **Tiles are prepared out of sight.** Shapes and photos are unpacked in background threads and sent to the graphics card before anybody sees them. Then they replace the old ones dot by dot. [What made the game stutter and how we found it](docs/research/streaming.md)
- **Daylight photos become an evening.** The shader takes the light of the original day out of the photos and lights them again with a low sun, real shadows, sky light and haze.
- **The pigeon lands on what it sees.** Heights are measured on the photographed mesh in every square metre: roofs, trees, statues, boats.
- **The sound has no recordings.** Everything you hear is made from oscillators and noise.

The whole picture, with a diagram: [docs/architecture.md](docs/architecture.md).

## Status

Version 0.3.0 rebuilt the whole of Karlova street, so the way from Charles Bridge to Old Town Square holds up close by; [the changelog](CHANGELOG.md) lists every step.

Known limits:
- Charles Bridge, Karlova street and Old Town Square are rebuilt. Everywhere else the city looks melted from low down.
- Played in Chrome on a Mac and checked in Firefox. Phones and gamepads were only simulated; Safari, Windows and real phones are not tested. [What was tested](docs/testing.md)
- The sounds have not been tuned by ear yet.

Next steps are in the issues.

## Credits

- City: **datový podklad © IPR Praha**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified
- Map: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL

People, props, sky and software are in [CREDITS.md](CREDITS.md).
