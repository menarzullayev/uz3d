// Model viewer for development: /src/landmarks/view.html?asset=<code>&tier=low|mid|high
// Without ?asset every model stands in a grid at its real size; with it, all levels of one model, near to far.
// ?eye=x,y,z&look=x,y,z puts the camera there, to stand inside a hall.
// ?sheet&level=N draws one framed tile per model, to review a whole pack at once; &kind=plant narrows the list.
import type { AssetEntry } from '@uz3d/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { chooseTier, createStage, QUALITY } from '../engine/stage.ts';
import { createLibrary } from './library.ts';
import { lit } from './places.ts';
import { wind } from './wind.ts';

const entries = Object.values(
  import.meta.glob<AssetEntry>('../../../../assets/registry/*.json', { eager: true, import: 'default' }),
)
  .filter((e) => ['prop', 'plant', 'landmark', 'material'].includes(e.kind))
  .sort((a, b) => a.code.localeCompare(b.code));
const params = new URLSearchParams(location.search);
const kind = params.get('kind');
const asLevel = chooseTier(params);
const { tier } = QUALITY[asLevel];
const asked = params.get('asset') ?? '';
const sheet = params.has('sheet');
const level = Number(params.get('level') ?? 0);
const at = (e: AssetEntry) => Math.min(level, e.files[tier].length - 1);
const info = document.getElementById('info')!;

const nav = document.querySelector('nav')!;
const link = (label: string, asset: string, quality: string, current: boolean) => {
  const a = Object.assign(document.createElement('a'), { textContent: label, href: `?asset=${asset}&tier=${quality}` });
  a.ariaCurrent = String(current);
  nav.append(a);
};
for (const quality of Object.keys(QUALITY)) link(quality, asked, quality, quality === asLevel);
link('Hammasi', '', asLevel, !asked);
for (const e of entries) link(e.name.uz, e.code, asLevel, e.code === asked);

const stage = createStage(document.getElementById('view') as HTMLCanvasElement, asLevel);
const library = createLibrary(stage.renderer, '/assets/', '/basis/');
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x8f9290, roughness: 0.95 }),
);
ground.receiveShadow = true;
/** A person of 1.75 m, to judge sizes. */
const person = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.22, 1.31, 4, 12).translate(0, 0.875, 0),
  new THREE.MeshStandardMaterial({ color: 0x3c6e8f }),
);
person.castShadow = true;
stage.scene.add(ground, person);

const chosen = entries.filter((e) => (asked ? e.code === asked : !kind || e.kind === kind));
if (!chosen.length) info.textContent = `Model topilmadi: ${asked || 'registry boş'}`;
/** A surface is shown as 3 x 3 of its tile just above the ground, so that the joins can be judged. */
function spread(entry: AssetEntry, model: THREE.Group) {
  if (entry.kind !== 'material') return;
  model.position.y = 0.02;
  model.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!material || material.userData.cells) return;
    for (const map of [material.map, material.normalMap, material.emissiveMap]) map?.repeat.set(3, 3);
    model.scale.set(3, 1, 3);
  });
}
const span = (e: AssetEntry) => Math.max(e.size![0], e.size![1]) * (e.kind === 'material' ? 3 : 1);

const lines: string[] = [];
const shown = new THREE.Group();
stage.scene.add(shown);
try {
  const gap = Math.max(1, ...chosen.map(span)) * 1.3 + 0.4;
  if (asked)
    for (const e of chosen) {
      const levels = await library.load(e, tier);
      for (const [i, model] of levels.entries()) {
        spread(e, model);
        model.position.x = i * gap;
        shown.add(model);
        const file = e.files[tier][i];
        lines.push(`${i}-daraja: ${file.triangles} uçburçak, ${(file.bytes / 1024).toFixed(0)} KB`);
      }
      lines.unshift(`${e.name.uz} (${e.code}): ${e.size!.join(' × ')} m, ${tier}. Çapdan öngga: yaqindan uzoqqa`);
    }
  else {
    const columns = Math.ceil(Math.sqrt(chosen.length * 2));
    for (const [n, e] of chosen.entries()) {
      const [model] = await library.load({ ...e, files: { ...e.files, [tier]: [e.files[tier][at(e)]] } }, tier);
      spread(e, model);
      model.position.set((n % columns) * gap, model.position.y, Math.floor(n / columns) * gap);
      shown.add(model);
    }
    lines.push(`${chosen.length} model, ${tier}, ${level}-daraja`);
  }
} catch (e) {
  lines.push(`Yuklab bölmadi: ${(e as Error).message}`);
  console.error(e);
}

const box = new THREE.Box3().setFromObject(shown);
if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
const centre = box.getCenter(new THREE.Vector3());
const size = box.getSize(new THREE.Vector3());
person.position.set(box.min.x - 0.7, 0, centre.z);
const orbit = new OrbitControls(stage.camera, stage.canvas);
orbit.target.copy(centre);
orbit.maxPolarAngle = 1.55;
const distance = Math.max(size.x + 1.5, size.y * 2, size.z * 1.5) / stage.camera.aspect ** 0.5 + 2;
stage.camera.position.set(centre.x + distance * 0.25, centre.y + distance * 0.45, box.max.z + distance);
const spot = (name: string) => params.get(name)?.split(',').map(Number) as [number, number, number] | undefined;
const [eye, look] = [spot('eye'), spot('look')];
if (eye && look) {
  person.visible = ground.visible = false;
  stage.camera.position.set(...eye);
  orbit.target.set(...look);
  orbit.maxPolarAngle = Math.PI;
  for (const model of shown.children) lit(model);
}
function draw(now: number) {
  wind.time.value = now / 1000;
  orbit.update();
  stage.render();
  const c = stage.counters();
  info.textContent = `${lines.join('\n')}\nEkranda (soya bilan): ${c.triangles} uçburçak, ${c.calls} çizma`;
}

function contactSheet() {
  nav.style.display = info.style.display = 'none';
  person.visible = false;
  const columns = Math.ceil(Math.sqrt((chosen.length * innerWidth) / innerHeight));
  const [width, height] = [innerWidth / columns, innerHeight / Math.ceil(chosen.length / columns)];
  const tiles = shown.children.map((model, i) => {
    const e = chosen[i];
    const [x, y] = [(i % columns) * width, Math.floor(i / columns) * height];
    const label = Object.assign(document.createElement('div'), {
      textContent: `${e.code.replace(/^(prop|plant|mat)-/, '')} ${e.files[tier][at(e)].triangles}`,
    });
    label.style.cssText = `position:fixed;left:${x + 4}px;top:${y + 2}px;font-weight:600`;
    document.body.append(label);
    const bounds = new THREE.Box3().setFromObject(model);
    return { model, x, y, sphere: bounds.getBoundingSphere(new THREE.Sphere()) };
  });
  const way = new THREE.Vector3(0.55, 0.4, 1).normalize();
  return (now: number) => {
    wind.time.value = now / 1000;
    stage.renderer.setScissorTest(true);
    stage.camera.aspect = width / height;
    stage.camera.updateProjectionMatrix();
    for (const tile of tiles) {
      for (const other of tiles) other.model.visible = other === tile;
      const { center, radius } = tile.sphere;
      const distance = (radius * 1.9) / Math.min(1, stage.camera.aspect);
      stage.camera.position.copy(way).multiplyScalar(distance).add(center);
      stage.camera.lookAt(center);
      stage.renderer.setViewport(tile.x, innerHeight - tile.y - height, width, height);
      stage.renderer.setScissor(tile.x, innerHeight - tile.y - height, width, height);
      stage.render();
    }
  };
}
stage.renderer.setAnimationLoop(sheet ? contactSheet() : draw);
Object.assign(window, { viewer: { stage, shown, orbit, entries } });
