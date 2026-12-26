# People

`build.py` turns six rigged source models into `aktivlar/people/people.glb`: a man and a woman on one 21-bone
skeleton, three detail levels, clothing layers (doppi, chapan, romol, atlas dress) and the baked bone animations.

Sources go to `aktivlar/source/people/<folder>` (authors and links end up in `assets/registry/person-*.json`):

| Folder              | Sketchfab uid                      |
| ------------------- | ---------------------------------- |
| `male-basic-walk`   | `2e17b1413acf413eb28a553b072cfd98` |
| `male-slow-walk`    | `44b52c09d8de40ecb9c8322dc6def8c3` |
| `male-phone-walk`   | `b293815188874ddb9963b6c41981c84f` |
| `female-basic-walk` | `7355f0617d144c018c190175429de1c6` |
| `female-slow-walk`  | `99da339f27dc4e10985f46b0262b7721` |
| `female-phone-walk` | `b0dd0afc25f44eadbe6dd8faed5ada36` |

```
python pipeline/assets/sketchfab.py <uid> aktivlar/source/people/<folder>
python tools/gpu.py "life: people" -- blender -b --factory-startup --python-exit-code 1 -P pipeline/people/build.py
```

The build checks its own skinning against Blender. `test/` covers the client logic of `apps/web/src/people`.
Development page: `/src/people/preview.html` on the web dev server.
