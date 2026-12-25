# Testing outside Chrome

Done on 25 December 2026 for issue 24, on one MacBook with an M5 and 16 GB, version 0.2.0 plus the fixes listed below. No real phone, no Windows, no Linux and no Safari was used. **Other programs loaded the computer heavily all the time** (load average 30 to 400, where 10 is full), so read every time as "no worse than", not as a benchmark.

## Results

| Where | How | Result |
|---|---|---|
| Firefox 162, Mac | Real program without a window, empty throwaway profile, key and mouse input sent through WebDriver BiDi | Works after one fix. Mouse lock not verified |
| Phone, portrait and landscape | Headless Chrome set to 390 x 844 and 844 x 390, three device pixels per page pixel, real touch events, desktop texture compression switched off; looks also checked in a second browser | Works after fixes. Memory is a risk |
| Gamepad | Simulated standard pad in headless Chrome, through every menu, a shortened round and the newspaper | Works after fixes |
| Long flight | Headless Chrome, 1254 x 800, autopilot, new place every 45 s | 17.5 minutes, no leak |
| Safari | Code read, nothing run | Checklist below |

### Firefox

- Loading to the title took 4 to 5 s in the calmer runs, 18 to 37 s when the computer was overloaded. Firefox cannot build shaders in the background, so the page stands still for that part.
- Colours, sky, glow, textures and the newspaper look like in Chrome. Compressed textures (BC1) and half float drawing are available, workers run, no error in the console.
- Steering, flapping, dive, dropping, pause, settings and the newspaper work. Settings, score, archive and its photo survive a reload.
- One finished frame costs the same as in Chrome: 17 ms in both, measured one after the other at one pixel per page pixel. Frames came every 25 ms in flight, Chrome's every 17 ms. Without a window Firefox has to copy each picture, so a visible window may be faster. Under heavy load it fell to 77 ms.
- **Mouse lock:** Firefox refuses it for a window without focus. The game then follows the pointer, and that works. The real lock was not seen.

### Phone

- Title, take-off, stick, stick and drop together, dive, tap on the picture (drops nothing), pause, resume and "fly again" work in both directions. All buttons are at least 44 px high.
- A device with touch, or with at most 4 processors or 4 GB, now starts with the saver download, medium quality and one pixel per page pixel. Quality rises by itself when frames come fast enough.
- **Download:** 34 to 50 MB until the title is ready, about 50 to 65 MB after the first half minute. Every further district adds more. On a mobile plan that is a lot.
- **Memory, an estimate for a real phone:** phones do not read the packed photos made for desktops, so photos go to the graphics card eight times larger. We counted 315 MB (portrait) and 595 MB (landscape) of city photos plus 150 to 170 MB for the clean streets. The limit for saver is 300 MB, but the rough town never leaves memory and is not held back by it. An iPhone may close such a page. This is the most important thing left to fix.
- Frame times of an emulated phone say nothing about a real one.

### Gamepad

All screens can be opened, walked through and left. In flight: stick, flap, drop, dive, look back, pause and resume. The round was cut short by running its clock forward.

### Long flight

21 samples between second 91 and 1138, load 47 to 408. The run was meant to last 20 minutes; it was ended early by mistake and not repeated, to spare the other work on the computer.

| | First third | Last third |
|---|---|---|
| Memory of the game's script | 44 to 73 MB | 47 to 74 MB |
| Memory of the page's process | 402 to 560 MB | 249 to 531 MB |
| City photos on the graphics card | 387 to 454 MB | 449 to 454 MB (limit 450) |
| Shapes, textures | 1509 to 1689, 1259 to 1420 | 1658 to 1860, 1300 to 1508 |
| Shader programs | 74 | 74 |
| Middle frame time, 95th percentile | 16.7, 16.8 ms | 16.7, 16.8 ms |

- 63,897 frames, 27 of them over 100 ms. The longest, 1.2 to 3 s, came around the start of a round and in the most loaded minutes.
- No error or warning. For a moment after a jump to a new place up to 4 spots had nothing to show; in normal flight one never jumps.
- The archive grew by about 25 kB a round. It keeps a fixed number of pages, and old photos go first when the browser is full.

## Fixed on the way

- Sound stayed silent in Firefox after a click on "Take off", until the first key.
- Sound comes back after something outside the page has stopped it, such as a phone call.
- Weak devices started with full quality. Quality also reacts sooner when frames crawl; below four frames per second it did not react at all.
- The picture could be stretched on phones while the browser shows its bars.
- When the browser takes the graphics away, or has no WebGL 2, the game says so and offers to load again.
- Gamepad: settings values could hardly be reached from the list of tabs. On the newspaper the first press now shows "fly again" instead of doing nothing.
- Landscape phone: the row under the newspaper took two fifths of the height.
- In saver mode the clean streets keep half as much in memory.

## Not verified

- Not tried on a real iPhone, and not in the iOS Simulator either.
- Safari on a Mac, any Android phone, any real gamepad, Windows, Linux, Firefox in a visible window.
- How the sound sounds. Only that it runs.
- Share sheets and the saved picture on a phone.
- Sound after a real phone call.

## Safari: what the code tells

- **Safari 16.4 is the oldest that can work.** Unpacking files and drawing in workers need it.
- Half float drawing, module workers and `dvh` are there in 16.4. A Mac should offer the packed photos; an iPhone does not.
- An iPhone has no mouse lock and does not tell how much memory it has. It counts as weak because of touch.
- Safari may delete saved scores after seven days without a visit.
- In low power mode an iPhone draws 30 frames per second. Automatic quality takes that for a slow device and goes down to the lowest level. Choosing the quality by hand avoids it.

## Safari za pět minut (kontrola ručně)

Otevři v Safari http://localhost:5187. U každého bodu stačí ano, nebo ne.

1. **Načtení:** objeví se úvodní obrazovka s holubem na římse? Kolik sekund to trvalo?
2. **Obraz:** jsou nebe, řeka a domy normálně barevné, bez černých nebo bílých ploch?
3. **Zvuk:** klikni na „Vzlétnout“. Slyšíš hned zvuk, ještě než stiskneš klávesu?
4. **Let:** zkus A, D, W, S, mezerník, Shift a E. Zatáčí holub, mává, letí střemhlav a pouští bobky? Je let plynulý?
5. **Pauza:** stiskni Esc a pak „Pokračovat“. Letí holub dál?
6. **Myš:** Nastavení, Ovládání, styl „Expert“, Hotovo, vzlétni. Zmizí kurzor a holub se řídí myší? Vrátí Esc kurzor?
7. **Noviny:** doleť kolo do konce (tři minuty). Ukážou se noviny s fotkou? Funguje „Uložit jako obrázek“?
8. **Paměť:** zavři záložku a otevři hru znovu. Je v Archivu tvoje vydání a drží se nastavení?

Když něco nesedí, napiš číslo bodu a co jsi viděl.
