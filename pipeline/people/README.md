# People

The grown-ups are made with the MakeHuman add-on for Blender (MPFB 2, `mh.py`): faces with eyes, brows and lashes,
hair as its own part (so each has one of two styles, and none under a scarf or a hat), hands with fingers, clothes
with their folds, three detail levels. The skin takes each person's tone and plain shirts take their colour; jackets
and suits keep their own. All pictures are one atlas, `aktivlar/people/people-4.ktx2` (`atlas.mjs`).

`build.py` puts them on one 21-bone skeleton with clothing layers (doppi, chapan, romol, atlas dress; winter jacket,
fur hat, work vest and white coat for both bodies) and baked bone animations, taken from fourteen rigged source
models. Who wears what is in `apps/web/src/people/looks.ts`.

MPFB is installed in Blender 4.5 as the extension `user_default/mpfb`; its system assets
(https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip) are
unpacked into `aktivlar/source/people/mpfb-system-assets/data`.

`children.py` makes boys and girls of about seven and eleven from the source models: a child's proportions (5.7 and 6.2 heads),
a short round face with eyes, one plain T-shirt, legs in shorts, trousers or bare under a knee-long skirt, a school
pinafore, trainers, a plain standing pose, and the man's gaits on the short legs.

Sources go to `aktivlar/source/people/<folder>` (authors and links end up in `assets/registry/person-*.json`):

| Folder              | Sketchfab uid                      |
| ------------------- | ---------------------------------- |
| `male-basic-walk`   | `2e17b1413acf413eb28a553b072cfd98` |
| `male-slow-walk`    | `44b52c09d8de40ecb9c8322dc6def8c3` |
| `male-phone-walk`   | `b293815188874ddb9963b6c41981c84f` |
| `female-basic-walk` | `7355f0617d144c018c190175429de1c6` |
| `female-slow-walk`  | `99da339f27dc4e10985f46b0262b7721` |
| `female-phone-walk` | `b0dd0afc25f44eadbe6dd8faed5ada36` |
| `male-idle`         | `4add87eb9b7744c593e6684c5df3551b` |
| `female-idle`       | `6d11a31d2f864f3ea35f4fd3e0d044b1` |
| `male-jog`          | `a43e5f5cb96b44f39eaa8083c56dafe6` |
| `female-jog`        | `677ed671c45c4de199ef3deeaee0bed9` |
| `male-run`          | `ed3d7a4b8b124e1591be83ccb4c02dcd` |
| `female-run`        | `a2d122fc447248559dc842a0f2865153` |
| `male-wave`         | `dd18f016797e484ca2e1e3faddab61be` |
| `male-phone-idle`   | `e6699dea686146f085fa1f737655b18e` |

```
python pipeline/assets/sketchfab.py <uid> aktivlar/source/people/<folder>
python tools/gpu.py "life: people" -- blender -b --factory-startup --python-exit-code 1 -P pipeline/people/build.py
```

The woman takes `wave` and the phone call from the man. Sitting, talking, the ta'zim bow, opening a door, dancing,
sitting cross-legged on the ground, getting into a car and driving are made in `poses.py` (hands and feet by inverse kinematics). In the game a person gets them
through `action` (`motion.ts`). Where the person stands matters: for `sit` the seat (0.45 m) is 0.33 m behind the
feet; for `drive` the person stands beside the left door facing the car's way and the seat is 0.75 m to their right.

One person at a time may have a pose of its own instead of a clip (`Person.pose`): the hero of the first scene, who
leans on the car and gets in by the time of its door, is posed in the browser each frame (`hero.ts`, `rig.ts`). The
skeleton's joints are read off the clips, so a rebuilt file needs nothing changed there.

December to February in Tashkent people are dressed for winter (`?season=winter|summer` overrides). On foot the player
changes clothes with K or the shirt button; the choice is remembered, `?me=worker` wins over it.

The build checks its own skinning against Blender. `test/` covers the client logic of `apps/web/src/people`.
Development page: `/src/people/preview.html` on the web dev server.

`voices.ts` reads every line said by the people one can speak to (`apps/web/src/people/talk.ts`) with the Uzbek
Navoiy model and writes `people/voice/*.mp3` and the registry entry `person-voice`. Run it again after a line changes. A run takes about
5.3 GB of memory at its highest; the queue waits until 6 are free.
