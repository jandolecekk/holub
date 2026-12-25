# Games research and design proposal

Written 25 December 2026. What other games teach us, and what to build for Holub.

**How to read it.** A linked claim comes from that page. *Ours* means it comes from this repository. *Idea* means it is our own proposal or judgement, with no source behind it. Ratings, prices and counts are as seen on 25 December 2026. No game was bought or downloaded and none was played through, so nothing here describes how a game feels in the hand. Player reviews are summarised in our own words from small samples.

**Limits for every proposal:** a static site at no cost, no online backend, no names, art, text or code taken from others, and serious memorials are never targets.

## 1. In short

1. **Nobody we looked at owns "three minutes, instantly, for a laugh".** The closest rival is a large spy sandbox with a long first load. The other pigeon games fail on steering or run out of things to do.
2. **Steering decides everything.** Over-sensitive or missing controls are the most repeated complaint. Remapping, presets and damped steering are core work, not polish.
3. **The victim's reaction is the joke.** Missions should set up a situation and let the city deliver the punchline.
4. **Our front page is already the best thing to share.** It needs a share button, a daily edition and challenge links. None of them needs a server.
5. **The first dropping must come much sooner.** Today it is lesson five of six, and the clock runs during the lessons (*ours*, `src/ui/tutorial.ts`).
6. **Download size is a risk before any promotion.** See section 9.

## 2. Comparison

| Game | What it is | Controls and settings | Praised | Criticised | Lesson for us |
|---|---|---|---|---|---|
| **Holub** (*ours*) | Browser, free. Photo-real Prague, 3-minute score rounds | Fixed keys. Settings: volume, mute, three quality levels, repeat the lessons. Gamepad and touch exist on the pigeon branch | Not tested with players | Not tested with players | |
| [COO: Covert Ornithological Operations](https://coo.mx/) | Browser, [free](https://www.gadgetreview.com/new-browser-game-coo-turns-players-into-canadian-spy-pigeons-in-a-gta-inspired-world), 2026. Spy pigeon in Toronto, nine story operations, shared live city | About 20 keyboard and mouse actions, gamepad, touch. Sensitivity, invert, shake, captions, but [no remapping seen](https://coo.mx/) | [Comic look, real map data, fun](https://gizmodo.com/new-browser-game-coo-reimagines-grand-theft-auto-from-the-pov-of-a-canadian-spy-pigeon-2000837873) | [Frame rate and loading](https://gizmodo.com/new-browser-game-coo-reimagines-grand-theft-auto-from-the-pov-of-a-canadian-spy-pigeon-2000837873); its creator is reported as [calling a dedicated graphics card a must](https://browsergaming.com/games/coo/) | Win on time to fun, laptops and simplicity |
| [Wonky Pigeon!](https://store.steampowered.com/app/364710/) | PC, 2015. Hit people and cars. 20% positive of 62 | [Mouse only](https://steamcommunity.com/app/364710/discussions/0/523897653313599948/) | [The premise, steering the dropping](https://steamcommunity.com/app/364710/reviews/?browsefilter=toprated) | [Controls, in 10 of 19 reviews read; about five minutes of content](https://steamcommunity.com/app/364710/reviews/?browsefilter=toprated) | A funny idea does not excuse bad steering |
| [Grand Pigeon's Duty](https://store.steampowered.com/app/449530/) | PC, 2016. Side view, story. 76% of 448 | Left, right, drop | [Story and humour](https://steamcommunity.com/app/449530/reviews/?browsefilter=toprated) | [Precision, wind and scarce ammunition, in 8 of 20 read](https://steamcommunity.com/app/449530/reviews/?browsefilter=toprated) | Generous hits and ammunition, no wind |
| [Born Tubi Wild](https://store.steampowered.com/app/756150/) | PC, free. Really a pigeon-pooping game: 20 pedestrians, a timer mode, a "tipsy" mode. 88% of 26 | Not found | [Mostly jokes; one player likes the timer and tipsy modes](https://steamcommunity.com/app/756150/reviews/?browsefilter=toprated) | Too little evidence | Cheap modifiers add variety |
| [Bird Poo Game](https://store.steampowered.com/app/4217790/) | PC, not out yet (2027). A 2D crow whose victims become laundry customers | Not stated | No reviews | No reviews | A reason behind the prank is funny |
| [Pigeon Simulator](https://www.xbox.com/en-US/games/store/pigeon-simulator/9NRHQLZX3900) | Xbox and PC, 2025. Co-op anomaly hunting | Not found | [Co-op comedy and upgrades](https://www.thexboxhub.com/pigeon-simulator-review/) | [Sluggish turns, camera jerks near buildings, stutter in dives](https://ztgd.com/?p=168478) | Our closest technical risk |
| [AER](https://store.steampowered.com/app/331870/) | PC, 2017. Exploration by flight. 86% of 2,225 | [Steer, flap, sharp turn](https://wccftech.com/review/aer-memories-of-old/amp/) | [Intuitive flight, camera pulls back with speed](https://www.pcgamer.com/au/aer-memories-of-old-review) | [Flight is used too little, in 6 of 18 read](https://steamcommunity.com/app/331870/reviews/?browsefilter=toprated) | Keep the player in the air |
| [Feather](https://store.steampowered.com/app/545040/) | PC, 2019. Calm flight. 84% of 502 | Gamepad or keyboard and mouse | [Fluid, needs no learning](https://steamcommunity.com/app/545040/reviews/?browsefilter=toprated) | [Little to do, in 11 of 19 read; forced rewind after a crash](https://steamcommunity.com/app/545040/reviews/?browsefilter=toprated) | Easy handling still needs goals |
| [The Falconeer](https://store.steampowered.com/app/1135260/) | PC, 2020. Air combat. 82% of 421 | [Rebinding, sensitivity, several mouse modes](https://steamcommunity.com/app/1135260/reviews/?browsefilter=toprated) | [Art and world](https://steamcommunity.com/app/1135260/reviews/?browsefilter=toprated) | [Controls in 6, repetition in 7 of 17 read](https://steamcommunity.com/app/1135260/reviews/?browsefilter=toprated) | Good defaults beat buried options |
| [Fugl](https://store.steampowered.com/app/643810/) | PC, 2017. Goal-free flight. 84% of 599 | [Configurable](https://kotoristudios.itch.io/fugl) | [Bliss once airborne](https://steamcommunity.com/app/643810/reviews/?browsefilter=toprated) | [Clunky controls or take-off in 7, sameness in 7 of 17 read](https://steamcommunity.com/app/643810/reviews/?browsefilter=toprated) | Instant take-off, simple collisions |

The samples for AER, Feather, The Falconeer and Fugl mixed top-rated with negative pages, so their complaint counts run high.

### COO in more detail

Seen in its own menus, settings and manual on [coo.mx](https://coo.mx/) unless linked otherwise. We did not get into the air, because deployment stalled in a background browser.

- **Path to play:** a long loader, menu, animated comic, mission file, then the first mission with a par of eight minutes. Our one load took about two minutes and had passed 120 MB at 80%. That is one computer and one connection.
- **Menu:** four large items over a live city scene.
- **Good ideas there:** automatic quality, one comfort switch for larger text and fewer flashes, captions, a camera-shake slider, a free mode with time and weather.
- **View:** [first person](https://www.dexerto.com/gaming/free-pigeon-gta-game-lets-you-terrorize-toronto-on-a-massive-map-bigger-than-gta-5-3426952/) with a switchable outside view.
- **Droppings** are [reported as pigeon behaviour](https://unwire.hk/2026/11/10/coo-spy-pigeon-toronto-game-gta5-map/game-channel/), and we saw no scoring built on them.
- **Size:** its developer states [630 km² and 438,819 buildings](https://www.dexerto.com/gaming/free-pigeon-gta-game-lets-you-terrorize-toronto-on-a-massive-map-bigger-than-gta-5-3426952/). We should not compete on area, live data, vehicles or amount of content.
- Player opinions are thin. Reddit was not reachable for us.

## 3. What makes mischief and short games work

**Mischief**
- Untitled Goose Game gives a short list per place, and [only part of it is needed to move on](https://en.wikipedia.org/wiki/Untitled_Goose_Game). The list [states the setup and the player performs the punchline](https://www.acmi.net.au/stories-and-ideas/untitled-goose-player-comedians/).
- The comedy is [a prank followed by an exaggerated reaction, and being caught costs almost nothing](https://www.redbull.com/us-en/untitled-goose-game-interview). Characters [tidy up, so a prank can be repeated](https://gamedeveloper.com/design/behind-the-honk-an-i-untitled-goose-game-i-q-a). Its hidden later goals were [mostly things players could already do](https://gamedeveloper.com/design/behind-the-honk-an-i-untitled-goose-game-i-q-a).
- Goat Simulator is [points and a multiplier for chained tricks, with optional goals](https://en.wikipedia.org/wiki/Goat_Simulator). Its team [kept it small on purpose](https://www.gamedeveloper.com/business/the-hilarious-success-story-of-i-goat-simulator-i-). The third game is criticised as [a repetitive checklist world](https://pcgamer.com/goat-simulator-3-review), and its unlocks as [underused by the missions](https://press-start.com.au/reviews/xbox-series-x-reviews/2022/11/17/goat-simulator-3-review-the-best-dumbest-fun/).
- Catlateral Damage is the nearest format: [levels of three to eight minutes, random events, little reason to return once everything is collected](https://gamegrin.com/reviews/catlateral-damage-review).
- Katamari Damacy [wanted no time limit but was not fun without one, and showed combos as fireworks rather than numbers](https://gamedeveloper.com/design/postmortem-the-singular-design-of-namco-s-katamari-damacy-2004-).

**Short browser games that spread**
- Wordle: [one puzzle a day, the same for everyone, and a result that hides the answer](https://en.wikipedia.org/wiki/Wordle). Its picture grid is hard on [screen readers](https://slate.com/culture/2022/02/wordle-word-game-results-accessibility-twitter.html).
- Slow Roads is also a 3D driving toy in the browser. It [loads a light splash first, and points players with a low frame rate to the settings; 52% of players get above 55 frames per second](https://web.dev/case-studies/slow-roads).
- TimeGuessr players miss [context for their score](https://hn.svelte.dev/item/44233063).
- Poki advises [a start in under 10 seconds](https://developers.poki.com/guide/requirements-quality).

**Menus**
- Session opens on an idle skater and one option. The choice makes him [stand up and ride off without a cut](https://www.pcgamer.com/our-favorite-title-screens-and-main-menus-in-pc-gaming).
- Burnout Paradise [uses the world as the menu](https://www.gamedeveloper.com/design/burnout-a-paradise-interface). DiRT 2 was admired and still marked down for [slow menus between races](https://www.gamereactor.eu/colin-mcrae-dirt-2-review/).
- Moving backgrounds make some people ill: [a swaying title scene](https://www.vintagestory.at/forums/topic/11207-disable-title-screen-background-movement/), [a pause camera that never stops](https://forums.flightsimulator.com/t/add-an-option-to-stop-the-camera-rotation-from-all-loading-screens-and-the-pause-menu/686264). Microsoft's guideline asks for [a way to turn it off](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117).

## 4. Where we can be clearly better

*All of this section is our judgement.*

| Promise to the player | Why it is open | What it takes |
|---|---|---|
| **Laughing within a minute** | COO takes a loader, a menu, a comic and a mission file | First dropping within 10 seconds of take-off, reaction in close-up |
| **Your pigeon, your controls** | COO shows no remapping; pigeon games lose players on steering | Every action remappable, three presets, live try-out while the menu is open |
| **A real city as a joke partner** | Rivals use invented towns or a drawn city | Missions tied to real statues, trams and terraces, already in our data |
| **Your own front page** | None of the games above gives the player a story to keep | Newspaper archive, share button, daily edition |
| **Runs on an ordinary laptop** | COO asks for strong hardware | Automatic quality and a data saver, tested on weak machines |

**Pick one to be known for:** the newspaper. It is Czech, funny, already works, and spreads the game by itself.

## 5. Proposal A: menu

**Idea.** The menu is one continuous shot in the live city. The pigeon sits on a ledge at sunset with Charles Bridge behind it. Every screen is a small move of the same camera and a small act by the pigeon. "Vzlétnout" makes it jump off the ledge, and the menu camera becomes the flight camera without a cut.

Today the title already flies the pigeon beside the text and moves the picture sideways to make room (*ours*, `frame()` in `src/game/index.ts`), so the base exists.

```
Loading ── Title ─┬─ Vzlétnout ──────────── Flight ── Pause
                  ├─ Dnešní vydání (daily) ─┘   │
                  ├─ Úkoly (missions)           └── Newspaper ─┬─ Letět znovu
                  ├─ Holubník (pigeons)                        ├─ Sdílet / Vyzvat kamaráda
                  ├─ Archiv (front pages)                      └─ Úvod
                  ├─ Nastavení ── Ovládání / Obraz / Zvuk / Pohodlí / Jazyk a data
                  └─ O hře (data, licences)
```

| Screen | What is on it | What the live city does |
|---|---|---|
| **Loading** | Title, progress, one line of humour | Nothing yet: a still, light picture. The scene appears as soon as the first district is ready |
| **Title** | Game name, one large button, five small items, best score | Pigeon on the ledge, trams and people below, very slow drift. After 20 s idle it dozes off; any key wakes it. Pointing at an item makes it look that way |
| **Dnešní vydání** | Date, today's three tasks, today's pigeon, your best today | The camera looks towards the district of today's first task |
| **Úkoly** | Fifteen tasks as small ads cut from a newspaper; found ones stamped, hidden ones as "???" | Choosing a task points a long lens at its place in the real city |
| **Holubník** | Pigeons side by side with their strength and weakness; locked ones as shadows with the condition | They land next to yours on the same ledge. Choose one and the others leave |
| **Archiv** | Your last front pages as a pile of papers, each can be opened and saved | Pigeon sits on the pile and pecks |
| **Nastavení** | Five tabs, see section 6 | City dimmed and still. The pigeon preens. In Ovládání and Pohodlí it hovers and shows each change at once |
| **Vyzkoušet** (inside Ovládání) | A strip with every action; it lights up when you press it | The pigeon performs the action: flap, turn, dive. Nothing scores |
| **Flight** | Time, score, ammunition, combo, one task at a time | The game |
| **Pause** | Continue, restart, settings, title, current keys | Frozen frame. No camera movement |
| **Newspaper** | Front page, tasks done, share, fly again | The paper lies over the frozen photo spot. "Letět znovu" goes straight into the air |
| **O hře** | Data credits, licences, link to the code | As on the title |

**Rules for all screens**
- **One press from title to flight, one from newspaper to flight.** A menu between short rounds is a [known irritation](https://www.gamereactor.eu/colin-mcrae-dirt-2-review/), and a guideline asks for [a start without layers of menus](https://gameaccessibilityguidelines.com/allow-the-game-to-be-started-without-the-need-to-navigate-through-multiple-levels-of-menus/).
- The whole menu works with keys alone and with a gamepad's buttons alone ([guideline 112](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/112)), with a clearly visible focus ([guideline 113](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/113)). A gamepad cannot press our menu buttons yet (*ours*, hand-over notes).
- Text sits on a dark panel or gradient, because a moving city cannot promise [4.5:1 contrast](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/102).
- With reduced motion the menu is a still picture, and the change to flight is a short fade.
- Escape always goes one step back. In flight it pauses.

**Two traps in our data** (*ours*, hand-over notes)
- The photographed mesh melts within about 10 m. The ledge must be a small modelled prop with the city far behind it, not a real roof in close-up.
- Every new camera position downloads new city tiles. Keep menu shots inside the first district and move the lens, not the position.

## 6. Proposal B: settings

### 6.1 Actions and presets

The most important change underneath: the game should ask "is *flap* pressed?", never "is Space pressed?". Now the keys are fixed in `src/input.ts`, the lessons print fixed key names, and gamepad and touch pretend to press `E` (*ours*).

| Action | Simple (one hand) | Classic (default) | Expert | Gamepad |
|---|---|---|---|---|
| Turn left / right | `A` `D` or arrows | `A` `D` or arrows | `A` `D` or mouse | Left stick, cross |
| Climb / descend | `W` climbs, height is otherwise kept | `W` `S` or arrows | `S` nose up, `W` nose down, or mouse | Left stick, cross |
| Flap | Automatic | `Space` | `Space` | A |
| Dive | `S` held | `Shift` or `Q` | `Shift` | B, right trigger |
| Drop | `Space` or click | `E` or left click | `F` or left click | X, right bumper |
| Land / brake | Automatic near a roof | `C` | `C` | Y |
| Look back | not set | `V` | `V` or right click held | Left bumper |
| Coo | `Q` | `G` | `G` | Left stick press |
| Centre the camera | not set | `X` | `X` | Right stick press |
| Restart round | hold `R` | hold `R` | `R` | hold Back |
| Pause | `Esc` or `P` | `Esc` or `P` | `Esc` or `P` | Start |
| Mute | `M` | `M` | `M` | not set |

Land, look back, coo and centre are new actions. Letters are physical positions, as `event.code` gives them. `Q` stands in for `Shift` because repeated Shift presses can open Sticky Keys on Windows (general knowledge, not sourced here).

Behaviour that comes with the preset:

| | Simple | Classic | Expert |
|---|---|---|---|
| Flight assist | Full: flaps, levels, keeps height, slides off walls | Some: levels, slides off walls | None |
| Aim help | Strong | Light | None |
| Landing mark on the ground | Yes | Yes | Yes, can be off |
| Score | Counts the same | Counts the same | Counts the same |

Offering whole presets that stay editable follows [The Last of Us Part II](https://www.playstation.com/en-gb/games/the-last-of-us-part-ii/accessibility/) and [Flight Simulator](https://flightsimulator.com/accessibility). Changing any item renames the preset to "Vlastní".

**Remapping rules**
- Every action, on keyboard, mouse and gamepad, [inside the game](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/107), with [presets and a custom option](https://gameaccessibilityguidelines.com/allow-controls-to-be-remapped-reconfigured/). *Idea:* two slots per action.
- *Idea:* if a key is taken, offer "swap", "use for both" or "cancel". Reset one action or everything. Refuse to leave turn or drop empty.
- Lessons, hints and the pause screen always print [the player's current keys](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/107).
- Store the physical key, [`event.code`, which says nothing about the printed letter](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code). On a Czech QWERTZ keyboard Y and Z are swapped, so also remember the letter seen while binding. Only Chrome and Edge can [look letters up](https://developer.mozilla.org/en-US/docs/Web/API/Keyboard/getLayoutMap) ([support](https://bcd.developer.mozilla.org/bcd/api/v0/current/api.Keyboard.json)).
- Do not offer `Ctrl`, `Alt` or `Cmd`: with a letter they are browser shortcuts, and Ctrl+W closes the tab.
- `Esc` stays as an extra way to pause. The browser [uses it to release the mouse](https://w3c.github.io/pointerlock/).
- A gamepad with an unknown layout ([`mapping` is not `standard`](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad/mapping)) opens "press the button for…". A gamepad shows up only [after its first button press](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API/Using_the_Gamepad_API), so the menu should say so.

### 6.2 Full list

Fun and effort are not scored here. "Now" means it exists today. First, second and third are the order to build in.

| Tab | Setting | Values | Default | When |
|---|---|---|---|---|
| **Ovládání** | Preset | Simple, Classic, Expert, own | Classic; Simple on touch | First |
| | Keys, mouse and gamepad buttons | Every action, two slots | By preset | First |
| | Try it out | Live pigeon | | Second |
| | Flight assist | Full, some, none | By preset | First |
| | Aim help | Strong, light, none | By preset | Second |
| | Landing mark | On, off | On | First |
| | Mouse steering | On, off | Off; on in Expert | Second |
| | Mouse sensitivity | 25 to 300% | 100% | Second |
| | Stick sensitivity | 25 to 300% | 100% | First |
| | Keyboard turning | Soft, medium, sharp | Medium | First |
| | Stick dead zone | 5 to 40% | 16% (now fixed) | Second |
| | Invert climb, flight | On, off, separately per device | Off; on in Expert | First |
| | Invert left and right, flight | On, off, separately per device | Off | Second |
| | Invert camera, both axes | On, off | Off | Second |
| | Dive, flap: hold or press once | Hold, toggle | Hold | Second |
| | Vibration | 0 to 100% | 60% | Third |
| | Touch: button size and spacing | 80 to 160% | 100% | Second |
| | Touch: left- or right-handed | Left, right | Right | Second |
| | Touch: tilt to steer | On, off | Off | Third |
| **Obraz** | Quality | Auto, low, medium, high | Auto (now high) | First |
| | Sharpness (drawn pixels) | 50 to 150% | By quality | Second |
| | Shadows, crowd size | Low, medium, high | By quality | Third |
| | Frame limit | 30, 60, screen | 60 | First |
| | City detail download | Saver, normal, full | Normal; saver if the browser asks for it | First |
| | Camera distance | Near, normal, far | Normal | First |
| | Field of view | 50 to 90° | 60° | Second |
| | Camera moves back with speed | 0 to 100% | 100% | Second |
| | Close-up of the hit | On, off | On | First |
| | Full screen | On, off | Off | First |
| | Show frame rate | On, off | Off | Third |
| **Zvuk** | Everything | 0 to 100% | 70% (now) | Now |
| | Music, city, pigeon and hits, voices | 0 to 100% each | 100% | First |
| | Mute | On, off | Off (now) | Now |
| | Mute when the window is in the background | On, off | On | Second |
| | Mono | On, off | Off | Third |
| **Pohodlí** | Text size | 100, 125, 150, 200% | 100% | First |
| | Reduced motion | Follow the device, on, off | Follow the device | First |
| | Camera shake | 0 to 100% | 30%; 0 with reduced motion | First |
| | Camera tilt in turns | 0 to 100% | 50%; 0 with reduced motion | First |
| | Moving menu background | On, off | On; off with reduced motion | First |
| | Subtitles for sounds and voices | On, off | On | First |
| | High contrast | On, off | Off | Second |
| | Target outlines | Off, outline, outline and symbol | Off | Second |
| | Round length | 3 minutes, 5 minutes, no clock | 3 minutes; others keep separate records | Second |
| | Game speed | 70, 85, 100% | 100%; slower keeps separate records | Third |
| **Jazyk a data** | Language | Čeština, English | From the browser | First |
| | Repeat the lessons | Button | (now) | Now |
| | Task hints | On, off | On | Second |
| | Save to file, load from file | Buttons | | Third |
| | Reset settings; delete everything | Two separate buttons, the second asks first | | First |

**Where the values come from**
- Sensitivity should reach [at least 50% to either side of the default](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/107). Holding a button through a three-minute race is that guideline's own example of a tiring control, and our round is three minutes long.
- Feather players ran into [one invert switch for both flight and camera](https://samuraipunk.itch.io/feather/comments?before=122), so ours are separate.
- Text: [at least 18 px at 1080p on a computer, and scalable to 200%](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/101). A stricter guideline asks for [28 px](https://gameaccessibilityguidelines.com/use-an-easily-readable-default-font-size/). Subtitles: [two lines of at most 40 characters on a backing](https://gameaccessibilityguidelines.com/if-any-subtitles-captions-are-used-present-them-in-a-clear-easy-to-read-way/).
- Touch buttons: [15 mm on a phone](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/107), and size and place can change.
- Separate volumes and mono: [guideline 105](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/105). Shake, blur and automatic camera movement that can be turned off: [guideline 117](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117). Vibration strength: [guideline 110](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/110).
- Never [colour alone](https://gameaccessibilityguidelines.com/ensure-no-essential-information-is-conveyed-by-a-fixed-colour-alone/): a target gets an outline and a symbol, a full or empty stock gets a shape. That is why there is no colour-blind palette in the list.
- No published guideline was found for frame limits, quality levels or two slots per action. Those values, and all other defaults, are our starting points for testing.

**Browser limits to design around**
- Sound is silent [until the first press](https://developer.chrome.com/blog/autoplay).
- Mouse steering needs a click to start, and [a new lock right after Escape fails](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestPointerLock). So losing the mouse means pause, and a click means continue.
- Full screen is [not available to pages on an iPhone](https://bcd.developer.mozilla.org/bcd/api/v0/current/api.Element.json). Vibration is [missing in Firefox and on iOS](https://bcd.developer.mozilla.org/bcd/api/v0/current/api.GamepadHapticActuator.json). Hide what does not work.
- Safari can [delete saved data after seven days of use without a visit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/). Hence "save to file", and no harsh streaks.

## 7. Proposal C: missions and pigeons

**How it works.** Each round offers three small ads. Two of three unlock the next set. Nothing is lost by ignoring them, and score always counts. Each ad names the situation, never the method. After five rounds "???" entries appear for odd things the game already allows.

**One surprise per round** (*idea*, prompted by [Catlateral Damage's random events](https://gamegrin.com/reviews/catlateral-damage-review)): around the middle a wedding steps out, a tour group arrives, or it starts to rain and umbrellas open.

Fun and effort run from 1 to 5 and are our estimates. Effort 1 uses events the game already has; 5 needs a new system. Places and names are in `public/data/map.json`.

| # | Ad in the newspaper | What must happen | Fun | Effort |
|---|---|---|---|---|
| 1 | **Přestupní jízdenka** — „Hledám někoho, kdo označí dvě tramvaje.“ | Hit two trams of different lines in one combo | 4 | 1 |
| 2 | **Polévka dne** — „Přijmeme kuchaře. Létání výhodou.“ | Hit three terraces in one combo | 4 | 1 |
| 3 | **Tradice od nepaměti** — „Prastarý recept. Pamatuje i loňský rok.“ | Eat a trdelník, then hit a tourist with it. The [cake's "old Czech" story is a known joke](https://english.radio.cz/node/8772809) | 5 | 1 |
| 4 | **Procházka po Karlově mostě** — „Sochy prosí o něco na hlavu. Je zima.“ | Hit five different bridge statues in one round | 4 | 1 |
| 5 | **Něco bílého** — „Nevěsta má něco starého, nového i půjčeného. Bílé jí chybí.“ | Hit a wedding from at least 40 m | 5 | 1 |
| 6 | **Dvakrát Kafka** — „Pan K. čeká na zprávu z úřadu. Přijde shora.“ | Hit both Franz Kafka statues in one round. One is the [moving head of 42 layers](https://en.wikipedia.org/wiki/Head_of_Franz_Kafka); check first how it looks in our mesh | 4 | 1 |
| 7 | **Přesně v devět** — „Orloj se opozdil. Zaskočíte?“ | Score a hit in the last five seconds | 4 | 1 |
| 8 | **Herkulova další práce** — „Dvanáct prací zvládl. Na třináctou nebyl připraven.“ | Hit three different Hercules statues (the map has four) | 3 | 1 |
| 9 | **Kolegům ne** — „Žlutí tučňáci hledají klid. Zn.: Taky ptáci.“ | Fly low past the Kampa penguins and hit a tourist nearby, but no penguin | 4 | 2 |
| 10 | **Umyto, leštěno** — „Myju auto. Zase. Kdo to dělá?!“ | Hit the same car again after its owner has washed it | 5 | 3 |
| 11 | **Černý pasažér** — „Ztratil se revizor. Naposledy viděn, jak kouká nahoru.“ | Land on a tram roof and ride it for ten seconds | 5 | 4 |
| 12 | **Pošta pro Hrad** — „Doručím psaní. Rychleji než úřad.“ | Take a letter on Old Town Square and land by the Castle within 60 seconds | 4 | 3 |
| 13 | **Následujte deštník** — „Průvodkyně ztratila skupinu. Skupina ztratila čistá trička.“ | Hit four people of one tour group before the umbrellas open | 5 | 4 |
| 14 | **???: Slušný holub** | Finish a round without a single dropping. The newspaper already has a text for it | 5 | 1 |
| 15 | **???: Inventura** | Hit a tourist, statue, car, tram and terrace in one combo. It needs a combo that grows to five | 4 | 1 |

**A better combo.** Now any five quick hits give the top multiplier (*ours*, `src/game/round.ts`). Proposal: a new kind of target raises the multiplier, a repeated kind only keeps it alive. It sends the player around the city instead of over one crowd. Fun 4, effort 1.

**Make the crowd funnier** before adding targets: look up, wipe, blame the neighbour, open an umbrella, photograph the sleeve. A small bonus for a victim who did not see you. Fun 5, effort 3.

### Pigeons

Few, each with one strength, one weakness and one task that suits it. Colours and shapes only from our own model.

| Pigeon | Strength | Weakness | Unlocked by |
|---|---|---|---|
| **Pražák** | None, the standard | None | From the start |
| **Pan Bochník**, round | Carries 18 instead of 12 | Climbs slowly | Eat 10 things in one round |
| **Závodník**, lean | Faster | Turns wide | Task 12 |
| **Svatebčanka**, white | People notice her late | Small stock | Task 5 |
| **Mostecký**, old and grey | Longer landing mark | Slow | Task 4 |
| **Štamgast**, ruffled | Combo lasts longer | Flies a little crooked | Task 2 |
| **Zlatý**, a golden sheen | Only for looks | None | All fifteen tasks |

The daily edition gives everyone the same pigeon, so results can be compared. Fun 4, effort 3.

**Memorials.** No task goes near one, and the quiet zones stay. One gap to close: the filter in `src/game/memorials.ts` stops "Pomník mistra Jana Husa", but **lets through "Jan Hus"**, the second entry for the same monument. "Pieta" and "svatý Kříž s Kalvárií" on the bridge and "Rabbi Löw" also pass. The first is a clear gap; the other three are the owner's call. No game code was changed here.

## 8. Proposal D: the first 60 seconds

Advice we follow: [doing beats reading, at most eight words on screen, help only for those who need it](https://www.gamedeveloper.com/design/gdc-2012-10-tutorial-tips-from-i-plants-vs-zombies-i-creator-george-fan); [let players skip, and keep help replayable](https://developer.apple.com/app-store/onboarding-for-games/); [keep a hint until the step is done](https://create.roblox.com/docs/production/game-design/onboarding-techniques).

| Time | What the player sees | What they learn |
|---|---|---|
| Load, target under 10 s | Title and a light picture, then the live city | It is Prague, and it is a pigeon |
| 0 s | One press. The pigeon drops off the ledge into a glide | No menu, no text |
| 0 to 5 s | Glide straight over a slow, dense group. A round mark on the ground shows where a dropping would land | The mark explains itself |
| 5 s | Hint: **`E` Pusť to!** | Drop. The first hit is nearly certain: a wide hit zone, and the path is set |
| 6 to 10 s | Close-up of the reaction, a shout, +100 | Why this is fun |
| 10 s | The clock starts: 3:00 | The lesson cost no time |
| 10 to 25 s | A washed car ahead to the right. Hint only if needed: **`A` `D` Zatoč** | Turning |
| 25 to 40 s | The street rises. Hint only if needed: **`Mezerník` Mávej** | Flapping. Climbing comes along with it |
| 40 to 50 s | A terrace, with a roll on the table. The stock is low | Food is ammunition |
| 50 to 60 s | Charles Bridge opens up, the first small ad slides in | There is more to do, and a goal |

- A hint appears only when the player has not done the thing for five seconds, and shows the player's own key.
- Dive and landing wait until the second round.
- Whoever has flown before gets none of this and starts with the clock running.
- Skip: the first press of any other action, or `Esc`.
- The start has to move. Today a round begins 62 m up over the Old Town, facing the bridge (*ours*, `src/main.ts`). A prepared group on the path has to be added.
- After each round the newspaper gives a context for the score: personal best, a title such as "Postrach podloubí", and what the next title needs.

Fun 5, effort 3.

## 9. Daily edition, sharing, and the limits of a free site

- **Daily edition.** The date chooses the three tasks, the pigeon, the start and the surprise. Use Prague time for everyone. Browser randomness [cannot be repeated from a seed](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/random), so a small generator of our own is needed. The crowd uses the browser's randomness now, so the first version should promise "the same tasks", not "the same crowd". Fun 4, effort 2.
- **Challenge a friend.** A link carries task set, pigeon, version and score after `#`, which [never reaches a server](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment). Anyone can fake the number, so word it as a boast: "Kamarád tvrdí, že má 4 200. Věříš mu?" Fun 4, effort 1.
- **Share the front page.** The picture exists already. Add the phone's share sheet, which needs [a click and a check that files are supported](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share), and fall back to copy and download. Put the site address in the picture. Add one line of words for chats and screen readers. Fun 5, effort 1.
- **Streaks:** count editions played, not days in a row. Saved data can disappear through no fault of the player.
- **Later:** a ghost of your best flight, short clips.
- **No global leaderboard.** Without a server it could not be trusted.

**Bandwidth is the real ceiling.** GitHub Pages has [a soft limit of 100 GB a month and at most 1 GB per site](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). Our city data is 116 MB in total, and one flight of 22 to 26 seconds already downloaded 54 to 158 MB in tests (*ours*, hand-over notes; the largest figure exceeds the bundle, so it needs checking). If each new visitor takes 100 to 116 MB, the limit is reached at **about 860 to 1,000 new visitors a month** (our estimate). A popular post could pass that in a day. Before any promotion: a data saver, tiles kept in the browser between visits, and a second free home for the tiles. We did not check hosting terms.

## 10. Ranking

Fun and effort are our estimates, 1 to 5. Sorted by what to do first: the most fun for the least effort, but groundwork before what depends on it.

| Order | Proposal | Fun | Effort | Needs |
|---|---|---|---|---|
| 1 | First hit within ten seconds, clock starts after it (D) | 5 | 3 | Landing mark, prepared group |
| 2 | Landing mark, generous hits, camera that never jumps on a drop | 5 | 2 | Partly on the life branch |
| 3 | Share the front page, with a text line | 5 | 1 | |
| 4 | Actions instead of keys, remapping, three presets | 4 | 3 | |
| 5 | Ten tasks that need only today's events (1 to 8, 14, 15) | 5 | 2 | |
| 6 | Combo for variety | 4 | 1 | |
| 7 | Challenge link | 4 | 1 | |
| 8 | Automatic quality, frame limit, data saver | 3 | 3 | Work on streaming |
| 9 | Comfort settings: text size, shake, tilt, motion, subtitles | 3 | 2 | |
| 10 | Menu as one shot, take-off without a cut | 5 | 4 | Modelled ledge, camera blend |
| 11 | Daily edition | 4 | 2 | Tasks |
| 12 | Funnier reactions and the unseen bonus | 5 | 3 | |
| 13 | One surprise per round | 5 | 3 | |
| 14 | Pigeons with a trait | 4 | 3 | Tasks |
| 15 | English version | 3 | 3 | The newspaper needs its own English writer, not a translation |
| 16 | Archive of front pages | 3 | 2 | |
| 17 | Tasks 9 to 13 | 5 | 4 | New behaviour of cars, trams and groups |
| 18 | Mouse steering, touch layout, gamepad in menus | 3 | 3 | Actions instead of keys |
| 19 | Free flight without a clock as a reward | 3 | 1 | |
| 20 | Ghost and clips | 3 | 4 | Measure frame cost first |

**Leave out:** a bigger map, wind, limited lives, currency or a shop, hundreds of collectables, a cut scene in the middle of a round, an online leaderboard.

## 11. What we do not know

- How COO flies, and how it runs on a real phone. How Pigeon Simulator is controlled.
- Whether players prefer `W` as up or down. No source settled it, so it is a switch.
- Whether any of this is fun in *our* game. The first five proposals should be watched with five people who have never seen it, without a word of help.
- Steam and press reviews were read in small samples and some only in part. Several articles were read through a summarising tool, so check the page before quoting it.
- Not tested: Czech keyboard labels, Safari, Firefox, phones, slow connections, share sheets.
