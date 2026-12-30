# pipeline/cars

Turns the downloaded vehicle models into the game fleet.

```
bash pipeline/cars/build.sh          # everything; ONLY=yutong,man recomputes just these
node pipeline/cars/model.mjs cobalt  # report for one model, writes nothing
```

Originals: `<assets>/source/cars/<key>/<key>.glb`. Result: `<assets>/cars/` (`fleet-far.glb`: every car's
far level, all the game waits for; `fleet.glb`: the whole fleet, fetched once one drives; `vehicles.json`,
`plates-*.ktx2`, `hero-<high|low>-<key>.glb`). `<assets>` is `aktivlar/` of the main folder or `UZ3D_ASSETS`.

The files all cars share have a number behind their name (`fleet-2.glb`, `fleetFile` in model.mjs), and so has a hero file whose
build changed (`version`): a file the main branch reads is never rewritten. Raise the number with every car that comes or changes.

## cars.json

| Key             | Meaning                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `source`        | title, author, link and download date of the model, copied to the asset registry                                   |
| `bus`           | registry code starts with `bus-` instead of `car-`                                                                 |
| `name`          | shown to the player                                                                                                |
| `size`          | metres: length scales the model, width goes to the manifest, height comes from the model                           |
| `yaw`           | degrees to turn the model so that its front looks along +z                                                         |
| `share`         | how often it appears in the street                                                                                 |
| `paintable`     | the body takes any colour                                                                                          |
| `material`      | model material name, `/regex/` or `#node` -> `paint glass chrome rim tyre black headlight tail turn taxi own drop` |
| `factoryColour` | body colour of a vehicle that is not paintable                                                                     |
| `from`          | build from another car's model (taxi, Labo)                                                                        |
| `sourceLength`  | length of that model, when the result is longer                                                                    |
| `cabCut`        | cut everything behind this z and build a flat bed (Labo)                                                           |
| `signZ`         | taxi sign on the roof at this z                                                                                    |
| `plateHeight`   | front and rear number plate height as a share of the car                                                           |
| `lampBelow`     | glass lower than this becomes a headlight                                                                          |
| `tyreRatio`     | rim and tyre are one picture: outside this share of the radius is tyre                                             |
| `pictured`      | materials whose windows and paint exist only in their texture                                                      |
| `roofCut`       | `[y, z0, z1]` removes what the local vehicle does not have                                                         |
| `covers`        | `[type, x0, y0, z0, x1, y1, z1]` boxes that close openings                                                         |
