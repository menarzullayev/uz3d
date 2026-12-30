#!/usr/bin/env bash
# Whole fleet: geometry, then number plate textures as KTX2. TOKTX = path of the toktx tool.
set -euo pipefail
cd "$(dirname "$0")"
assets=$(node --input-type=module -e "import('../../tools/home.mjs').then((m) => console.log(m.assetsDir()))")
toktx=${TOKTX:-$(node --input-type=module -e "import('../../tools/home.mjs').then((m) => console.log(m.home()))")/vositalar/bin/toktx}
node build.mjs
fleet() { node --input-type=module -e "import('./model.mjs').then((m) => console.log(m.fleetFile('$1')))"; }
for n in 4096 2048; do
  "$toktx" --t2 --encode etc1s --clevel 2 --qlevel 180 --genmipmap --assign_oetf srgb "$assets/cars/$(fleet "plates-$n.ktx2")" "$assets/cars/$(fleet "plates-$n.png")" &
done
for job in $(jobs -p); do wait "$job"; done
node registry.mjs
pnpm exec biome format --write ../../assets/registry
