// Windows that shine at night: the vertices painted in the panes' colours give light of their own while the floors
// behind them are lit. They are marked in the model's own mesh, so it costs no draw call.
import * as THREE from 'three';

export interface Lit {
  /** The colours of the panes, as the maker paints them. */
  colours: string[];
  /** The city's hours between which the floors behind them are lit. */
  from: number;
  to: number;
}

/** How brightly the panes shine at an hour: as dark as it is, and not at all when the lamps inside are off. */
export const shineAt = ({ from, to }: Lit, hour: number, dark: number) => (hour >= from && hour < to ? dark : 0);

/** Marks the panes of a model and its levels, and has their materials shine by `shine`. */
export function shining(model: THREE.Object3D, colours: string[], shine: { value: number }) {
  const panes = colours.map((c) => new THREE.Color(c));
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    const colour = mesh.isMesh ? mesh.geometry.getAttribute('color') : undefined;
    if (!colour) return;
    const glow = new Float32Array(colour.count);
    let any = false;
    for (let i = 0; i < colour.count; i++) {
      // Half a step of a byte on either side: the colours may have been stored as bytes.
      const at = panes.findIndex(
        (p) =>
          Math.abs(p.r - colour.getX(i)) < 0.003 &&
          Math.abs(p.g - colour.getY(i)) < 0.003 &&
          Math.abs(p.b - colour.getZ(i)) < 0.003,
      );
      if (at < 0) continue;
      // Not every pane burns alike: a floor has its bright corners and its dim ones.
      glow[i] = 0.35 + ((at * 3) % panes.length) / panes.length / 2;
      any = true;
    }
    if (!any) return;
    mesh.geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    const material = mesh.material as THREE.Material;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.shine = shine;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float shine; varying float vGlow;')
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.6, 0.42, 0.2) * vGlow * shine;',
        );
    };
    material.needsUpdate = true;
  });
}
