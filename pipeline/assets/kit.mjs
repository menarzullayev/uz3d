// Models written as code: plain coloured solids in metres, y up, front towards +z. The result is a glTF document
// that the pipeline treats like a downloaded one. A maker gets the detail level and draws less for the far ones.
import { Document } from '@gltf-transform/core';
import * as THREE from 'three';
import { LETTERS } from './letters.mjs';

export function kit() {
  const solids = new Map(); // colour -> geometries
  const parts = []; // bounding box of every solid, for the tests
  const metals = new Map(); // colour -> roughness, of the ones that are polished metal
  const add = (geometry, colour, at = [0, 0, 0], turn = [0, 0, 0]) => {
    geometry.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...at),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    geometry.computeBoundingBox();
    parts.push(geometry.boundingBox);
    if (!solids.has(colour)) solids.set(colour, []);
    solids.get(colour).push(geometry);
  };
  const flat = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return {
    add,
    parts,
    /** What is painted `colour` is polished metal: it mirrors the sky, on a computer. */
    metal: (colour, roughness) => metals.set(colour, roughness),
    /** A box standing on `at`. */
    box: (w, h, d, colour, at, turn) => add(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), colour, at, turn),
    /** A flat rectangle seen from both sides (4 triangles), standing on `at`: far levels of bars and boards. */
    panel: (w, h, colour, [x, y, z] = [0, 0, 0]) => {
      add(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), colour, [x, y, z]);
      add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(0, h / 2, 0), colour, [x, y, z]);
    },
    /** An upright cylinder or cone standing on `at`. */
    cylinder: (top, bottom, h, sides, colour, at, turn) =>
      add(new THREE.CylinderGeometry(top, bottom, h, sides).translate(0, h / 2, 0), colour, at, turn),
    /** A profile of [radius, height] points turned around the vertical axis: domes, posts, vases. */
    turned: (profile, sides, colour, at) =>
      add(
        new THREE.LatheGeometry(
          profile.map(([r, y]) => new THREE.Vector2(r, y)),
          sides,
        ),
        colour,
        at,
      ),
    /** A flat outline of [x, y] points pushed `depth` towards +z: letters, arches, gables. */
    slab: (points, depth, colour, at, turn) =>
      add(new THREE.ExtrudeGeometry(flat(points), { depth, bevelEnabled: false }), colour, at, turn),
    /** A flat one-sided outline of [x, y] points facing +z, then turned: windows and dials laid on walls. */
    face: (points, colour, at, turn) => add(new THREE.ShapeGeometry(flat(points)), colour, at, turn),
    /** A footprint of [x, z] points raised from height `y` by `h`: walls, floors and roofs of any plan; `holes` are courtyards. */
    prism(points, y, h, colour, holes = []) {
      const turned = (ring) => ring.map(([x, z]) => [x, -z]);
      const shape = flat(turned(points));
      shape.holes = holes.map((hole) => new THREE.Path(turned(hole).map(([x, v]) => new THREE.Vector2(x, v))));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      add(geometry.rotateX(-Math.PI / 2).translate(0, y, 0), colour);
    },
    /**
     * A closed tube through [x, y, z] points, `radii` one per point: a number, or [sideways, upward] for an oval.
     * Shaded smooth: limbs, bodies, tails, ribs of a dome.
     */
    tube(points, radii, sides, colour) {
      const path = points.map((p) => new THREE.Vector3(...p));
      const P = [];
      const I = [];
      let side = null;
      for (const [i, at] of path.entries()) {
        const along = path[Math.min(i + 1, path.length - 1)]
          .clone()
          .sub(path[Math.max(i - 1, 0)])
          .normalize();
        // The frame is carried along the path, so that the tube does not twist.
        side ??= Math.abs(along.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(along);
        side = side.clone().addScaledVector(along, -side.dot(along)).normalize();
        const up = along.clone().cross(side);
        const [rx, ry] = [radii[i]].flat().length > 1 ? radii[i] : [radii[i], radii[i]];
        for (let j = 0; j < sides; j++) {
          const a = (j / sides) * Math.PI * 2;
          const v = at
            .clone()
            .addScaledVector(side, Math.cos(a) * rx)
            .addScaledVector(up, Math.sin(a) * ry);
          P.push(v.x, v.y, v.z);
        }
      }
      for (let i = 0; i + 1 < path.length; i++)
        for (let j = 0; j < sides; j++) {
          const [a, b] = [i * sides + j, i * sides + ((j + 1) % sides)];
          I.push(a, b, a + sides, b, b + sides, a + sides);
        }
      // Both ends are closed with a fan around the path point.
      for (const [ring, centre, flip] of [
        [0, path[0], true],
        [path.length - 1, path.at(-1), false],
      ]) {
        const c = P.length / 3;
        P.push(centre.x, centre.y, centre.z);
        for (let j = 0; j < sides; j++) {
          const [a, b] = [ring * sides + j, ring * sides + ((j + 1) % sides)];
          I.push(c, ...(flip ? [b, a] : [a, b]));
        }
      }
      const geometry = new THREE.BufferGeometry().setIndex(I);
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geometry.computeVertexNormals();
      add(geometry, colour);
    },
    /** A one-sided flat outline of [x, y] points, seen from +z, or from -z with `back`. */
    sheet(points, colour, at, back) {
      const shape = flat(back ? points.map(([x, y]) => [-x, y]) : points);
      add(new THREE.ShapeGeometry(shape).rotateY(back ? Math.PI : 0), colour, at);
    },
    /** Flat signboard letters `size` metres high, centred on `at`, facing +z (turn them for other sides). */
    text(words, size, colour, at, turn) {
      const unit = size / 6;
      const pen = unit * 0.9;
      const strokes = [];
      [...words].forEach((letter, n) => {
        const shape = LETTERS[letter];
        if (shape === undefined) throw new Error(`no sign letter "${letter}"`);
        const x0 = (n * 5.6 - (words.length * 5.6 - 1.6) / 2) * unit;
        for (const line of shape ? shape.split('|') : []) {
          const points = line.split(' ').map((p) => [x0 + Number(p[0]) * unit, (Number(p.slice(1)) - 3) * unit]);
          for (let i = 1; i < points.length; i++) strokes.push([points[i - 1], points[i]]);
        }
      });
      for (const [[ax, ay], [bx, by]] of strokes) {
        const stroke = new THREE.PlaneGeometry(Math.hypot(bx - ax, by - ay) + pen, pen)
          .rotateZ(Math.atan2(by - ay, bx - ax))
          .translate((ax + bx) / 2, (ay + by) / 2, 0);
        const flip = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(turn ?? [0, 0, 0])));
        add(stroke.applyMatrix4(flip), colour, at);
      }
    },
    document() {
      const doc = new Document();
      const buffer = doc.createBuffer();
      const scene = doc.createScene();
      const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
      for (const [colour, list] of solids) {
        const P = [];
        const N = [];
        const I = [];
        for (const g of list) {
          const base = P.length / 3;
          for (const x of g.attributes.position.array) P.push(x);
          for (const x of g.attributes.normal.array) N.push(x);
          if (g.index) for (const i of g.index.array) I.push(base + i);
          else for (let i = 0; i < g.attributes.position.count; i++) I.push(base + i);
        }
        const c = new THREE.Color(colour);
        const material = doc.createMaterial(colour).setBaseColorFactor([c.r, c.g, c.b, 1]).setMetallicFactor(0);
        const primitive = doc
          .createPrimitive()
          .setMaterial(material)
          .setAttribute('POSITION', accessor('VEC3', new Float32Array(P)))
          .setAttribute('NORMAL', accessor('VEC3', new Float32Array(N)))
          .setIndices(accessor('SCALAR', new Uint32Array(I)));
        if (metals.has(colour))
          material.setName('polished-metal').setMetallicFactor(1).setRoughnessFactor(metals.get(colour));
        scene.addChild(doc.createNode(colour).setMesh(doc.createMesh(colour).addPrimitive(primitive)));
      }
      return doc;
    },
  };
}
