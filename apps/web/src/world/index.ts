import * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { facadeCanvas, type Instances, loadWorld, type Mesh, type World } from './prototype.ts';

declare module '../engine/feature.ts' {
  interface Services {
    world: World;
  }
}

const geometry = (m: Mesh) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 3));
  if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
};

let city: World;
let people: THREE.InstancedMesh;
let clock = 0;
const trees: { mesh: THREE.InstancedMesh; x: number; z: number }[] = [];

export const world: Feature = {
  name: 'world',
  async start(ctx) {
    const { scene } = ctx.stage;
    city = await loadWorld('assets/city/prototype/scene.json');
    const windows = new THREE.CanvasTexture(facadeCanvas());
    windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
    windows.colorSpace = THREE.SRGBColorSpace;
    windows.anisotropy = 4;
    const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const wall = new THREE.MeshStandardMaterial({ vertexColors: true, map: windows, roughness: 0.85 });
    const still = (m: Mesh, material: THREE.Material, cast: boolean) => {
      const o = new THREE.Mesh(geometry(m), material);
      o.castShadow = cast;
      o.receiveShadow = true;
      o.matrixAutoUpdate = false;
      scene.add(o);
    };
    still(city.ground, plain, false);
    for (const t of city.buildings) still(t.mesh, wall, true);
    const shapes = new Map<Mesh, THREE.BufferGeometry>();
    const crowd = (i: Instances, moving: boolean) => {
      const shape = shapes.get(i.mesh) ?? geometry(i.mesh);
      shapes.set(i.mesh, shape);
      const o = new THREE.InstancedMesh(shape, plain, i.count);
      o.instanceMatrix = new THREE.InstancedBufferAttribute(i.matrices, 16);
      o.instanceColor = new THREE.InstancedBufferAttribute(i.colors, 3);
      o.castShadow = o.receiveShadow = true;
      o.matrixAutoUpdate = false;
      if (moving) {
        o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        o.frustumCulled = false;
      } else o.computeBoundingSphere();
      scene.add(o);
      return o;
    };
    for (const t of city.trees) trees.push({ mesh: crowd(t, false), x: t.x, z: t.z });
    people = crowd(city.people, true);
    ctx.provide('world', city);
  },
  update(dt, ctx) {
    clock += dt;
    city.animate(clock);
    people.instanceMatrix.needsUpdate = true;
    const { position } = ctx.stage.camera;
    const range = ctx.stage.quality.treeRange + 350;
    for (const t of trees) t.mesh.visible = Math.hypot(t.x - position.x, t.z - position.z) < range;
  },
};
export default world;
