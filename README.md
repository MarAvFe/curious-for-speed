# curious-for-speed

**A street-racing game for a young kid: race three rivals through two cities, a desert canyon and a snowy mountain pass, in cars covered in spider webs. Up to 4 players in split screen. No crashes, no losing, no reading. Every finished race wins a new car.**

## ▶ [Play it in your browser](https://marcelloavila.com/curious-for-speed/)

Nothing to install. It works with a keyboard, controllers or touch.

![Four tracks](docs/media/web-tracks.jpg)

The twin of [rail-shooter](https://github.com/MarAvFe/rail-shooter), a step less "kiddo". It's faster and darker, with rivals, traffic, nitro and driving synthwave/EDM by [Nihilore](https://www.nihilore.com/). Like rail-shooter it's wordless and has no fail state.

Every car, building, mountain and sound effect is made by code in this repository. The one exception is the music: six songs by [Nihilore](https://www.nihilore.com/) (CC BY 4.0). See [PROMPT.md](PROMPT.md) for how an AI agent built it.

![The garage with four players](docs/media/web-garage.jpg)

## What came from the first playtest
| Seen while he played rail-shooter | Became |
|---|---|
| Leans his whole body when steering | Curves push the car outward (gently), so he steers *into* turns and leans |
| Avoids enemies instead of shooting | **Traffic to dodge**. Passing a car close without touching it refills nitro with a *swish* |
| Laughs spamming the horn | The horn **does something**: traffic ahead moves over a lane with hazards flashing |
| Shoots with intention (hold, not toggle) | **Nitro** is a hold button with a tank that drains and refills |
| "No prob dad, I'll resolve that problem" (moving door) | **Railway crossings** (the arms take turns) and **sliding barriers**. There's always an open side |
| Noticed the birds | Birds, neon-lit towers, harbour cranes, crowds in the grandstands, a tunnel, a frozen lake |
| Excited to finish a level | Fanfare, fireworks, camera swing, then a **flat podium**: all four cars side by side, no places |
| Got the hang of it after 3 levels | Starts at the back of the grid; leading rivals ease off so overtakes stick |

## Made for a young kid
- **No fail state.** Walls make you scrape, cars bump, closed gates stop you until they open. Nothing ends the race. If he lets go of everything, the car keeps driving.
- **No places.** The top bar shows every racer's progress. The finish is a flat podium with everyone level.
- **Always a reward.** Every finished race unlocks the next car, even when he repeats the same track, until all 8 are open.
- **Play together.** Up to 4 players in split screen (2 stacked, 3–4 in quarters). Rivals fill the empty grid slots and ease off for whoever is furthest back.
- **No text.** Icons only. The grown-up menu is hidden behind a 3-second hold.
- **Comfort:** the horizon never rolls, there's no screen shake, and the only FOV change is a gentle widening on nitro.
- **Invisible help.** If he keeps bumping into things, the curve push softens and leading rivals ease off. It never gets harder.
- **Button-mash proof.** Any unbound button honks.

## Play
Open **[marcelloavila.com/curious-for-speed](https://marcelloavila.com/curious-for-speed/)**.

Pick a track by the shape of its road (or press 1–4) and it appears outside the garage window, pick your car and colour, and press play.

| | Player 1 | Player 2 | Player 3 | Player 4 |
|---|---|---|---|---|
| Steer (sides) | A D | ← → | J L | V N |
| Horn (up) | W | ↑ | I | G |
| Nitro, hold (down) | S | ↓ | K | B |

- **Alone**, the arrows steer too, and Space or Shift is nitro.
- **Controllers:** the first is player 1, the second player 2, and so on. Press any button in the garage to join. For an unusual one, such as a PS2-to-USB adapter, open the grown-up menu and choose *Set up an unusual controller*.
- **Touch:** hold the left or right side of the screen to steer, and tap the big middle button for nitro.
- **Everyone on their own screen:** in the grown-up menu choose *Play on several screens*, then scan the code with the other phones on the same Wi-Fi. Internet is needed to join, not to race. On Android use Chrome; Firefox can't join.
- **Esc** pauses, and holding **R** for a second restarts the race.
- **Grown-up menu:** hold ⚙ or F1 for 3 seconds (or Start + Select on a controller). It has speed, volume, *Open every car*, sharing and controllers.

Won cars and settings are saved in the browser you play in.

**Offline on Windows:** the original Godot version, with the older look, is on the [Releases](../../releases) page: one `.exe`, no install.

## Tracks
| # | Track | Idea |
|---|---|---|
| 1 | Night Harbor | dusk city loop, lit towers, palms, a bridge along the harbour with cranes, a railway crossing |
| 2 | Red Canyon | desert sunset highway, rolling hills, a rock arch, hot-air balloons, a tunnel through a butte, two sliding barriers |
| 3 | Neon Downtown | night city figure-8: the road climbs onto an overpass and crosses over itself; light rings and flying cars |
| 4 | Frost Pass | snowy mountain road at dawn, big climbs, falling snow, cable cars, a bridge across a frozen lake |

Two laps, about 2.5–3 minutes per race. Traffic only drives your way, never oncoming.

## Cars
Eight vehicles, all playable, won in this order: **low wedge, muscle car, hatchback, pick-up, van, bubble car, jeep, monster truck**. Any vehicle can wear any of six web liveries: **orange, black, red, green, blue, purple**. Rivals take colours nobody picked.

## How the web version is made
Plain JavaScript and [three.js](https://threejs.org) in `web/`, with no build step. Cars, places and webs are drawn by code. Run it from source with `python3 -m http.server 8000 -d web`, and run every check (bots on each track, then the real page) with `web/test.sh`. Every push to `main` publishes it.

## How the offline version is made
```
tools/*.py ──► assets/cars/*.glb, assets/tracks/*.glb, tracks/*.json, assets/audio/*.wav|ogg, assets/ui/*.png ──► Godot 4 ──► .exe
```
- **Cars (build123d):** the body is a side profile ∩ top outline (visual hull), filleted. It has a tapered greenhouse with a painted roof, and wheels sit in boolean-cut arches.
- **Web liveries:** a 2D web (spokes plus sagging threads) is extruded through the car and intersected with a thin skin just outside the paint, so every strand hugs the bodywork. Each vehicle is baked once in orange. The game swaps the exact paint and web colours for the chosen livery when it loads the car, and the build checks those colours appear nowhere else on the car.
- **Tracks are data:** a closed Catmull-Rom spline is resampled every 2 m into the road ribbon, lane dashes, curbs, walls and embankment. Overpasses and bridges get a deck underside and pillars, and a pillar never lands on another stretch of road. Props are placed only where they clear every stretch of road, and everything is merged into 400 m chunks.
- **Racing model:** each car is *(distance along the track, lateral offset, speed)*. Collisions, near misses, drafting and gates are all analytic in track space, so physics can never trap a car. Cars on the overpass and under it never interact.
- **Audio:** an engine loop with a fake gearbox, a two-tone horn, whooshes, a crossing bell and a fanfare, all synthesised.
- **Music:** each screen gets its own Nihilore track. The garage plays *Disconnected*, Night Harbor *Motion Blur*, Red Canyon *This Is My Time* (metal), Neon Downtown *Chalk Ninja*, Frost Pass *An Unwavering Will*, and the podium *A Tremendous Thing*. `tools/music.py` downloads them once (cached in `build/`), levels them to −21 LUFS so they sit level with the engine, and writes Ogg files. To swap a track, change its line in `TRACKS`. Nihilore's rule: keep the title exactly as published. While the game is paused the music drops by 20 dB.
- **Checks:** triangle budgets, minimum curve radius, loop closure, audio peak and seam. A self-test covers input, save and unlock rules. Good and bad bots race every track using input actions only.

## Build the offline version
Requirements: [Godot 4.7.2](https://godotengine.org/download) (as `godot` on PATH), Python 3.10+.
```bash
pip install build123d trimesh numpy scipy pillow   # plus ffmpeg on PATH for the music
python3 tools/build_all.py            # everything (~3 min; the web booleans are the slow part)
python3 tools/build_all.py --no-cars  # tracks, audio, icons only (~1 min)
tools/run_tests.sh                    # build, import, compile check, self-test, bots on every track
godot --path .                        # play from source
godot --headless --export-release "Windows" build/windows/curious-for-speed.exe   # needs export templates
python3 tools/media.py                # README images (after the --shots / --snap / --podium tours)
```
Flags (after `--`): `--level=N` starts a track directly, `--car=N` picks a vehicle (0–7), `--players=N` races N split-screen players (with `--bot` the bot drives them all), `--bot=good|bad` turns on autopilot, `--laps=N`, `--shots` takes a screenshot tour, `--podium` shoots the flat podium, `--snap=NAME` saves a title screenshot, `--check` compile-checks the scripts, `--test` runs the input/save/unlock/pause/garage self-test.

Screenshots need a display. With `xvfb` installed, `run_tests.sh` takes them on an invisible one.

### Add a track
In `tools/tracks.py`, add a `track_N()` that returns spline control points, heights, scenery, and `gates`/`slides`/`birds`/`traffic` (use `flat_spot()` to place gates). Add it to `DEFS`, give it a palette in `tools/palette.py` and music in `tools/music.py`, then bump `LEVEL_COUNT` in `scripts/systems/save.gd`.

## Licence
MIT (code and generated assets). Music by Nihilore, CC BY 4.0. See `LICENSES.md`.
