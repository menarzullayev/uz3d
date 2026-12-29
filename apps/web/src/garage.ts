// Showroom: every car at its real size, three detail levels side by side. Drag to turn, wheel or pinch to zoom.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadFleet, sky } from './vehicles/fleet.ts';

const $ = (id: string) => document.getElementById(id)!,
  canvas = $('view') as HTMLCanvasElement,
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400),
  orbit = new OrbitControls(camera, canvas);
scene.background = new THREE.Color(0xcfd9de);
scene.environment = sky(renderer);
orbit.enableDamping = true;
orbit.maxPolarAngle = 1.55;
scene.add(new THREE.HemisphereLight(0xdfeaff, 0x5b5548, 1.6));
const sun = new THREE.DirectionalLight(0xfff1dc, 3);
sun.position.set(24, 40, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 30, bottom: -30, far: 120 });
sun.shadow.normalBias = 0.04;
scene.add(sun);
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x9aa3a6, roughness: 0.95 }),
);
floor.receiveShadow = true;
scene.add(floor);
const fleet = await loadFleet(renderer, true, 0);
await fleet.more();
const paint = [0xf3f3f0, 0xf3f3f0, 0x2f5a45, 0xf3f3f0, 0xf3f3f0, 0x7b1c22, 0xd8cfb8, 0x1f3f6e, 0x17191c],
  places: Record<string, { x: number; L: number; car: ReturnType<typeof fleet.still> }> = {};
let last: ReturnType<typeof fleet.still> | undefined;
fleet.mesh.setInstanceCount(fleet.kinds.length * 7 + 220);
let x = 0;
fleet.kinds.forEach((k, n) => {
  const i = fleet.info[k],
    gap = i.length > 5.3 ? 7 : 1.1;
  x += i.width / 2 + (gap - 1.1);
  const [car] = [0, 1, 2].map((lod) =>
    fleet.still(k, lod, new THREE.Matrix4().makeTranslation(x, 0, -lod * 15), paint[n % paint.length]),
  );
  places[k] = { x, L: i.length, car };
  x += i.width / 2 + gap;
});
scene.add(fleet.mesh);
sun.position.x += x / 2;
sun.target.position.set(x / 2, 0, -12);
scene.add(sun.target);
const show = (k: string) => {
  const all = k === '',
    i = fleet.info[k],
    p = all ? { x: x / 2, L: 0, car: undefined } : places[k];
  last?.plain();
  last = p.car;
  p.car?.fine();
  orbit.target.set(p.x, all ? 1 : i.height * 0.45, all ? -10 : 0);
  const d = all ? x * 1.05 : i.length * 1.75;
  camera.position.set(p.x + d * (all ? 0 : 0.62), all ? d * 0.42 : d * 0.3, d * 0.78);
  document
    .querySelectorAll('#panel button')
    .forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.k === k)));
  $('info').textContent = all
    ? "Oldinda to'liq, o'rtada o'rtacha, orqada uzoqdagi daraja"
    : `${i.name}: ${i.length} x ${i.width} x ${i.height} m. Uchburchak: yaqinda ${i.triangles[0] + Object.values(i.wheels).reduce((a, w) => a + w.triangles, 0)}, o'rtada ${i.triangles[1]}, uzoqda ${i.triangles[2]}`;
};
for (const k of ['', ...fleet.kinds]) {
  const b = document.createElement('button');
  b.dataset.k = k;
  b.textContent = k ? fleet.info[k].name : 'Hammasi';
  b.onclick = () => show(k);
  $('panel').append(b);
}
const size = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', size);
size();
show(new URLSearchParams(location.search).get('k') ?? '');
renderer.setAnimationLoop(() => {
  orbit.update();
  renderer.render(scene, camera);
});
document.title = 'Garaj';
Object.assign(window, { garage: { show, fleet, renderer, camera, orbit } });
