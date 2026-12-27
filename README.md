# uz3d

Toşkentning brauzerda işlaydigan 3D şahri: haydaş, piyoda yuriş, köp öyinçi.
_A 3D city of Tashkent in the browser: driving, walking, multiplayer._

Three.js, TypeScript, uWebSockets.js, NestJS, PostgreSQL + PostGIS, LiveKit. City data © OpenStreetMap contributors.

## Run

```
pnpm install
pnpm dev                              # client, http://localhost:4400
pnpm --filter @uz3d/game dev          # game server, port 4500
bash db/test.sh                       # database schema and its checks, needs Docker
pnpm check                            # everything the CI runs for the code
```

Models, textures, sounds and city tiles are not in the repository. They are read from `aktivlar/` in the main folder, or from `UZ3D_ASSETS`.

| Page           | What it is                                                           |
| -------------- | -------------------------------------------------------------------- |
| `/`            | the city. `?car=yutong`, `?tier=low`, `?debug`                       |
| `/garage.html` | every vehicle with its detail levels                                 |
| `/bench.html`  | the same 60 second flight on every device, result in `window.result` |

## Layout

| Folder          | Contents                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------- |
| `packages/core` | shared contracts: coordinates, city tiles, asset registry, network messages, driving physics |
| `apps/web`      | client. Every folder in `src/` is one feature, joined through `src/engine/feature.ts`        |
| `apps/game`     | game server                                                                                  |
| `apps/api`      | accounts, shop, reports                                                                      |
| `db`            | schema as a compact model (`model/*.er`), generated SQL, rules and tests                     |
| `pipeline`      | turns open data and source models into game files                                            |
| `tools`         | secret scanner, ownership check, time log                                                    |

## Rules

- Coordinates: metres from Amir Temur square, x east, y up, z south (`packages/core/src/geo.ts`).
- Branches are `<team>/<topic>`. A team changes only its own paths, see `OWNERS.json`. Shared contracts change through `core/...`.
- Every change needs a test that fails without it. Text shown to players goes through translations, never straight into code.
- `main` always runs.
- The game draws the whole city from tiles, which are not in the repository: `pnpm --filter @uz3d/pipeline-city sources`, then `terrain`,
  `roads`, `areas`, `buildings` and `tiles`. `?world=prototype` draws the small flat city, which the tests use.
