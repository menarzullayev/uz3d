# Duel: the same places, before and after

`views.json` holds twelve fixed points within a few hundred metres of the Chorsu dome. Every team compares pictures
from these points, so that "better" means the same thing to everybody.

| field        | meaning                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------- |
| `size`       | window in pixels                                                                                |
| `hours`      | the clock of the city (`?hour=`)                                                                |
| `mode`       | `drive` behind the car, `cab` the driver's eye, `walk` behind the person, `free` a fixed camera |
| `car`        | where the player's car stands: world metres and `yaw` (0 looks to +z, south)                    |
| `eye`, `aim` | `free` only: `[x, metres above the ground, z]`                                                  |

```sh
python tools/gpu.py "who: pictures" -- node tools/duel/duel.mjs
```

With `python tools/gpu.py --surat` it draws beside a heavy job, without frame rates. It builds the client, draws every view at every hour on the graphics card and writes the pictures and `report.json`
(draw calls, triangles, frames a second, megabytes loaded round the first view) to `sinovlar/duel/<time>/` of the main folder.
`--root <other checkout>` draws another state of the code; `--views a,b` and `--hours day` draw a part. The pictures
are taken at `?tier=ultra`; `--tier low` shows what a cheap phone is given to draw.

## Before and after, for a pull request

```sh
python tools/gpu.py "who: before and after" -- node tools/duel/duel.mjs --branch <your branch>
```

Draws where the branch left `origin/main` and then the branch (committed work only), and writes `sheet.html` and
`sheet.jpg` with both side by side, their draw calls, frame rate and megabytes.

`--traffic 200` runs the checkout's game server too, so that the streets have cars and people: real time, a new page for
each picture, the first frame taken. It needs the built city (`GAME_ROADS` comes from the assets). Those pictures have no job,
so no marker or arrows. `--hud` takes instead the main menu and the screen as a player sees it, controls and all, on a computer and on a
phone held both ways. With `--out` of an earlier run they stand beside its pictures. A `section` in `rivals.json` keeps
such pairs apart on the page and counts them by themselves.

## The blind choice

```sh
node tools/duel/pairs.mjs <run folder>
```

Puts our pictures beside the closest competitor pictures, order and sides shuffled, and serves a page on this computer
only: click the better one of each pair; whose they were comes out after the last choice. Choices go to
`pairs/choices.json` of the run as they are made; run again, the same pairs are served with them. Which picture answers
which view, and what of it is cut away or covered, is in `sinovlar/duel/rivals.json` of the main folder, outside the
repository (the form is written at the top of `pairs.mjs`). `UZ3D_DUEL_PORT` fixes the port. Stop it with Ctrl+C.

The city is read from the built assets (`UZ3D_ASSETS`, see the main README). The pictures are the 3D scene alone,
without the buttons and texts over it.
