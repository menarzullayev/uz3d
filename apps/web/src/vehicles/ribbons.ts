// The ribbons, flowers and rings on the cars of the wedding motorcade (the server names them `toy`). Each decor is made
// for one model, in that car's own frame (assets/registry/prop-wedding-car*), so it takes the car's matrix.
import type { AssetEntry } from '@uz3d/core';
import * as THREE from 'three';
import cobalt from '../../../../assets/registry/prop-wedding-car.json' with { type: 'json' };
import gentra from '../../../../assets/registry/prop-wedding-car-gentra.json' with { type: 'json' };
import malibu from '../../../../assets/registry/prop-wedding-car-malibu.json' with { type: 'json' };

const DECOR: Record<string, unknown> = { cobalt, gentra, malibu };
/** Cars in the motorcade. */
const MOST = 5;
/** Farther from the eye than this the ribbons are too small to see, m. */
const SEEN = 150;

/** `load` brings a decor's model; it is asked once for each, and only when such a car is first near. */
export function createRibbons(scene: THREE.Scene, load: (entry: AssetEntry) => Promise<THREE.Group>) {
  const kinds = new Map<string, { n: number; parts: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] }>();
  const at = new THREE.Matrix4();

  const fetch = (kind: string) => {
    const decor: typeof kinds extends Map<string, infer T> ? T : never = { n: 0, parts: [] };
    kinds.set(kind, decor);
    load(DECOR[kind] as AssetEntry).then(
      (model) => {
        model.updateMatrixWorld(true);
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const mesh = new THREE.InstancedMesh(o.geometry, o.material, MOST);
          // shaded as the car under them is
          mesh.receiveShadow = true;
          mesh.count = 0;
          mesh.visible = false;
          scene.add(mesh);
          decor.parts.push({ mesh, local: o.matrixWorld.clone() });
        });
      },
      (e) => console.error('wedding ribbons', e),
    );
    return decor;
  };

  return {
    /** A car of the motorcade stands here this frame, `away` m from the eye. */
    add(kind: string, car: THREE.Matrix4, away: number) {
      if (!Object.hasOwn(DECOR, kind) || away > SEEN) return;
      const decor = kinds.get(kind) ?? fetch(kind);
      if (decor.n === MOST) return;
      for (const { mesh, local } of decor.parts) mesh.setMatrixAt(decor.n, at.multiplyMatrices(car, local));
      if (decor.parts.length) decor.n++;
    },
    /** Draws those told since the last call, and only those. */
    flush() {
      for (const decor of kinds.values()) {
        for (const { mesh } of decor.parts) {
          mesh.count = decor.n;
          mesh.visible = decor.n > 0;
          if (!decor.n) continue;
          mesh.instanceMatrix.needsUpdate = true;
          // out of view it is not drawn
          mesh.computeBoundingSphere();
        }
        decor.n = 0;
      }
    },
  };
}
