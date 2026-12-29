// Art's things for the gatherings (assets/registry/prop-*): code-made, one mesh each, coloured by vertex. Each is read
// as plain geometry, so that it is drawn with the city's own surface and can be joined with what this team builds.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import kazan from '../../../../assets/registry/prop-kazan.json' with { type: 'json' };
import varrak from '../../../../assets/registry/prop-varrak.json' with { type: 'json' };
import gate from '../../../../assets/registry/prop-wedding-gate.json' with { type: 'json' };

const PROPS = { gate, kazan, varrak };
export type Prop = keyof typeof PROPS;
export type Props = (name: Prop) => Promise<THREE.BufferGeometry>;

/** A loaded model as one geometry of floats: where the model's nodes put it, with its colours. */
export function flat(model: THREE.Object3D): THREE.BufferGeometry {
  model.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const from = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      // Read one by one: the files hold them packed into bytes and shorts.
      const a = from.getAttribute(name);
      const values = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) values.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
      out.setAttribute(name, new THREE.BufferAttribute(values, 3));
    }
    parts.push(out.applyMatrix4(o.matrixWorld));
  });
  return mergeGeometries(parts)!;
}

/** Reads a thing's model for this tier; a weak phone takes the far one, with a fifth of the triangles. */
export function props(tier: keyof typeof gate.files): Props {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return async (name) => {
    const file = PROPS[name].files[tier][tier === 'low' ? 1 : 0];
    return flat((await loader.loadAsync(`assets/${file.path}`)).scene);
  };
}

/** `mesh` with the model of a thing for its shape: unseen until the model has come, and for good if it never does. */
export function propped<T extends THREE.Mesh>(
  mesh: T,
  name: Prop,
  prop: Props | undefined,
  joined = (model: THREE.BufferGeometry) => model,
): T {
  mesh.visible = false;
  prop?.(name)
    .then((model) => {
      mesh.geometry = joined(model);
      mesh.visible = true;
    })
    .catch((e) => console.error(`people: ${name}: ${e}`));
  return mesh;
}
