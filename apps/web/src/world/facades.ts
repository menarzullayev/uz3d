// The material of every building. Its wall is plaster, brick or small tiles over a stone plinth, with downpipes, doors
// and air conditioners; its windows have frames, curtains and a shadow in their depth, and some are lit at night, each
// room in its own light. All of it is drawn here from two numbers a vertex: bays along the wall and floors up it.
import * as THREE from 'three';
import { atlas, FACADES, PLAIN, SIZE } from './atlas.ts';

const layer = (name: (typeof FACADES)[number]) => `${FACADES.indexOf(name)}.0`;
const KINDS = ['house', 'khrushchevka', 'panel', 'tower', 'office', 'shop', 'industrial', 'public', 'worship', 'yard'];
const HEAD = `precision highp sampler2DArray; uniform sampler2DArray facades; uniform float night; varying float vFacade;
float glass; float building; vec3 glow = vec3(0.0);
${KINDS.map((k) => `const float ${k.toUpperCase()} = ${layer(k as (typeof FACADES)[number])};`).join('\n')}
float wallDice(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// 1 inside a box of the middle c and half sizes h, softened over w: all in metres.
float slab(vec2 p, vec2 c, vec2 h, float w) {
  vec2 d = abs(p - c) - h;
  return 1.0 - smoothstep(-w, w, max(d.x, d.y));
}
// Half the width of a kind's windows in bays, their foot and their head in floors (as world/atlas.ts draws them).
vec3 windowOf(float kind) {
  if (kind == HOUSE) return vec3(0.18, 0.32, 0.72);
  if (kind == KHRUSHCHEVKA) return vec3(0.28, 0.3, 0.78);
  if (kind == PANEL) return vec3(0.3, 0.28, 0.8);
  if (kind == TOWER) return vec3(0.46, 0.06, 0.96);
  if (kind == OFFICE) return vec3(0.47, 0.35, 0.82);
  if (kind == SHOP) return vec3(0.42, 0.05, 0.72);
  if (kind == INDUSTRIAL) return vec3(0.25, 0.62, 0.85);
  if (kind == PUBLIC) return vec3(0.36, 0.22, 0.8); // two windows a bay
  if (kind == WORSHIP) return vec3(0.1, 0.2, 0.7);
  return vec3(0.0);
}`;

/** The wall, then what hangs on it, then what stands behind its glass. */
const BODY = `
  // The layer of the atlas, and above it a number of the building's own.
  float kind = floor(vFacade + 0.5);
  building = floor(kind / 16.0);
  float style = kind - building * 16.0;
  vec4 drawn = texture(facades, vec3(vUv, style));
  // Below the ground line there is only wall.
  if (vUv.y < 0.0) drawn = vec4(${(PLAIN / 255).toFixed(4)}, 0.0, 0.0, 1.0);
  glass = drawn.g;
  // Metres along the wall and up it; a bay and a floor are about three, a yard wall about two high.
  vec2 wall = vUv * vec2(3.0, style == YARD ? 2.0 : 3.0);
  float px = max(length(fwidth(wall)), 1e-4); // metres a pixel
  float near = 1.0 - smoothstep(0.015, 0.06, px), mid = 1.0 - smoothstep(0.1, 0.4, px), fine = 1.0 - smoothstep(0.008, 0.035, px);
  float grit = 0.0, blot = 0.0;
#ifdef STANDARD
  // Stones and blotches: in the blue and the alpha of the atlas's plain layer.
  grit = texture(facades, vec3(wall / 1.3, 0.0)).b - 0.5;
  blot = texture(facades, vec3(wall / 11.0, 0.0)).a - 0.5;
#endif
  bool built = style >= HOUSE && style <= WORSHIP;
  vec3 paint = diffuseColor.rgb;
  float pick = wallDice(vec2(building, style) + 0.5);
#ifdef STANDARD
  if (built || style == YARD) {
    bool bricks = (style == HOUSE && pick < 0.45) || (style == KHRUSHCHEVKA && pick < 0.55) || (style == YARD && pick < 0.6);
    if (bricks) {
      float row = floor(wall.y / 0.075), x = wall.x / 0.26 + 0.5 * mod(row, 2.0);
      float mortar = max(step(fract(wall.y / 0.075), 0.16), step(fract(x), 0.05));
      // Fired brick, buff to red, of the building's own shade.
      vec3 fired = mix(vec3(0.5, 0.33, 0.17), vec3(0.34, 0.12, 0.07), step(0.3, pick) * (1.0 - step(0.45, pick)));
      vec3 brick = mix(paint, fired, style == YARD ? 0.45 : 0.75);
      float shade = 1.0 + 0.45 * (wallDice(vec2(floor(x), row)) - 0.5) * fine;
      paint = mix(brick * shade, mix(brick, vec3(0.62, 0.58, 0.5), 0.7), mortar * fine);
    } else if (style == PANEL && pick < 0.6) {
      vec2 tile = wall / 0.1;
      float grout = max(step(fract(tile.x), 0.1), step(fract(tile.y), 0.1));
      paint *= 1.0 + fine * (0.22 * (wallDice(floor(tile)) - 0.5) - 0.25 * grout);
    }
    // Plaster and concrete, weathered: grain, blotches and damp that climbs from the ground.
    paint *= 1.0 + 0.3 * grit * mid + 0.3 * blot;
    paint *= 1.0 - 0.22 * (1.0 - smoothstep(0.55, 1.6, wall.y)) * smoothstep(0.35, 0.75, blot + 0.5);
  }
#endif
  vec3 colour = paint * drawn.r * ${(255 / PLAIN).toFixed(4)};
  vec3 pane = vec3(0.03, 0.05, 0.08);
  float frameDie = wallDice(vec2(building, 3.0));
  vec3 frame = frameDie < 0.65 ? vec3(0.66, 0.66, 0.62) : style == HOUSE ? vec3(0.13, 0.075, 0.035) : vec3(0.1, 0.11, 0.12);
  // The window frames and bars are the atlas's brightest; a shop's sign band is as bright.
  if (built && drawn.r > 0.99 && !(style == SHOP && fract(vUv.y) > 0.76)) colour = frame;

  vec3 shape = windowOf(style);
  vec2 bay = fract(vUv), id = floor(vUv) + building * 7.0;
  // Where in its window a point is: -1 to 1 across, 0 to 1 up.
  vec2 at = vec2((bay.x - 0.5) / max(shape.x, 0.01), (bay.y - shape.y) / max(shape.z - shape.y, 0.01));
  float one = wallDice(id), two = wallDice(id + 17.3), three = wallDice(id + 41.9);
  // A third of the windows are lit.
  float lit = step(wallDice(id + 71.7), 0.35);
  vec3 lamp = one < 0.45 ? vec3(1.0, 0.6, 0.24) : one < 0.7 ? vec3(1.0, 0.8, 0.52) : one < 0.88 ? vec3(0.62, 0.76, 1.0) : vec3(0.3, 0.45, 1.0);
  float through = 1.0;
#ifdef STANDARD
  if (glass > 0.001 && (style == HOUSE || style == KHRUSHCHEVKA || style == PANEL)) {
    if (two < 0.3) { // a thin white curtain in folds
      float fold = 0.8 + 0.2 * sin(at.x * 23.0 + one * 9.0) * mid;
      pane = mix(pane, vec3(0.42, 0.42, 0.4) * fold, 0.8);
      through = 0.75 * fold;
    } else if (two < 0.62) { // two heavier ones drawn aside
      float side = smoothstep(-0.03, 0.03, abs(at.x) - 0.4 - 0.3 * three + 0.12 * at.y * at.y);
      vec3 cloth = three < 0.25 ? vec3(0.22, 0.04, 0.03) : three < 0.5 ? vec3(0.34, 0.25, 0.12) : three < 0.75 ? vec3(0.05, 0.09, 0.19) : vec3(0.16, 0.24, 0.13);
      pane = mix(pane, cloth * (0.82 + 0.18 * sin(at.x * 31.0) * mid), side);
      through = mix(1.0, 0.22, side);
    } else if (two < 0.76) { // a blind, part way down
      float blind = step(0.78 - 0.5 * three, at.y);
      pane = mix(pane, vec3(0.36, 0.34, 0.29) * (0.88 + 0.12 * step(0.5, fract(at.y * 13.0)) * near), blind);
      through = mix(1.0, 0.28, blind);
    }
    if (three > 0.72) { // a plant on the sill
      vec2 pot = vec2(at.x - (one < 0.5 ? -0.5 : 0.5), at.y - 0.14);
      float leaves = 1.0 - smoothstep(0.2, 0.3, length(pot * vec2(1.0, 1.4)) + 0.14 * (wallDice(floor(wall * 22.0)) - 0.5));
      pane = mix(pane, vec3(0.035, 0.09, 0.025), leaves);
      through *= 1.0 - 0.9 * leaves;
    }
  }
  if (style >= TOWER && style <= PUBLIC) {
    float stood = 0.25 + 0.4 * wallDice(vec2(floor(wall.x / 0.7), floor(vUv.y) + building));
    float things = 1.0 - smoothstep(stood - 0.03, stood + 0.03, at.y * (shape.z - shape.y) * 3.0);
    float blind = step(1.0 - 0.6 * three, at.y) * step(two, 0.45);
    through = (1.0 - 0.45 * things * mid) * (1.0 - 0.55 * blind * (0.75 + 0.25 * step(0.5, fract(wall.y * 9.0)) * near));
    pane = mix(pane, vec3(0.3, 0.29, 0.26), blind * glass * 0.8);
  }
#ifdef STANDARD
  // The window stands 12 cm back: the wall above and beside it throws its shadow into it.
  {
    float above = texture(facades, vec3(vUv + vec2(0.0, 0.045), style)).g;
    float beside = texture(facades, vec3(vUv - vec2(0.035, 0.0), style)).g;
    pane *= 1.0 - 0.7 * mid * max(1.0 - above, 0.7 * (1.0 - beside));
  }
#endif
#endif
  colour = mix(colour, pane, glass);
  // What is lit is brighter near the lamp above; brighter than 1 glows.
  glow = lamp * lit * through * (0.3 + 0.8 * two) * (0.35 + 0.65 * clamp(at.y, 0.0, 1.0)) * (style >= TOWER && style <= PUBLIC ? 0.7 : 1.0) * glass;

  // The stone plinth, and its lip.
  if (built) {
    float plinth = 1.0 - smoothstep(0.55 - px, 0.55 + px, wall.y);
    colour = mix(colour, vec3(0.2, 0.18, 0.16) * (1.0 + 0.7 * grit * mid + 0.4 * blot), plinth * (1.0 - glass));
    colour *= 1.0 + 0.35 * slab(wall, vec2(wall.x, 0.57), vec2(1.0, 0.025), px) * mid;
  }
#ifdef STANDARD
  // A greenhouse, told by the colour pipeline/city gives its walls: clouded panes in a thin frame, lit a little inside.
  if (style < 0.5 && all(lessThan(abs(paint - vec3(0.631, 0.812, 0.753)), vec3(0.004)))) {
    vec2 cell = wall / vec2(0.9, 1.5), e = abs(fract(cell) - 0.5);
    float bar = max(smoothstep(0.47 - px, 0.47 + px, e.x), smoothstep(0.48 - px, 0.48 + px, e.y)) * mid;
    float milk = wallDice(floor(cell) + building);
    colour = mix(paint * (0.4 + 0.25 * milk + 0.15 * (1.0 - fract(cell.y))), vec3(0.5, 0.53, 0.52), bar);
    glass = 0.45 * (1.0 - bar);
    glow = vec3(1.0, 0.82, 0.55) * 0.14 * (0.6 + 0.8 * milk) * (1.0 - bar);
  }
#endif
#ifdef STANDARD
  if (built && style != TOWER && style != OFFICE && style != INDUSTRIAL && style != WORSHIP && vUv.y >= 0.0) {
    vec2 spot = vec2((bay.x - 0.5) * 3.0, bay.y * 3.0); // metres from the middle of the bay's floor
    // A sill under each window, and the shadow under the sill.
    if (shape.x > 0.0 && style != SHOP && style != PUBLIC) {
      float wide = shape.x * 3.0 + 0.1;
      colour = mix(colour, frame * 0.8, slab(spot, vec2(0.0, shape.y * 3.0 - 0.12), vec2(wide, 0.03), px) * mid);
      colour *= 1.0 - 0.4 * slab(spot, vec2(0.04, shape.y * 3.0 - 0.2), vec2(wide, 0.05), px + 0.02) * mid;
    }
    // A mahalla house: a door in some bays of the ground floor, a wooden eave over every floor.
    bool doored = style == HOUSE && floor(vUv.y) == 0.0 && wallDice(vec2(floor(vUv.x), building + 2.0)) < 0.2;
    if (doored) {
      vec3 wood = frameDie < 0.33 ? vec3(0.045, 0.1, 0.22) : frameDie < 0.66 ? vec3(0.15, 0.075, 0.03) : vec3(0.05, 0.13, 0.085);
      float door = slab(spot, vec2(0.0, 1.1), vec2(0.56, 1.12), px) * mid;
      float panels = slab(spot, vec2(0.0, 1.55), vec2(0.36, 0.45), px) + slab(spot, vec2(0.0, 0.55), vec2(0.36, 0.3), px);
      colour = mix(colour, frame, slab(spot, vec2(0.0, 1.13), vec2(0.64, 1.19), px) * mid);
      colour = mix(colour, wood * (1.0 - 0.3 * panels * near + 0.6 * grit), door);
      colour = mix(colour, vec3(0.45, 0.36, 0.12), slab(spot, vec2(0.38, 1.05), vec2(0.035), px) * near);
      glow *= 1.0 - door;
      glass *= 1.0 - door;
    }
    if (style == HOUSE) {
      float eave = smoothstep(0.925, 0.935, bay.y) * mid;
      colour = mix(colour, vec3(0.13, 0.08, 0.045) * (1.0 + 0.4 * step(0.5, fract(wall.x / 0.22)) * near), eave);
      colour *= 1.0 - 0.4 * smoothstep(0.85, 0.93, bay.y) * (1.0 - eave) * mid;
    }
    // An air conditioner under a window here and there, with its fan, its slats and its shadow.
    if (style != SHOP && style != PUBLIC && !doored && wallDice(id + 93.1) > 0.84) {
      vec2 box = vec2(0.62, shape.y * 3.0 - 0.52);
      colour *= 1.0 - 0.45 * slab(spot, box + vec2(0.07, -0.12), vec2(0.4, 0.25), 0.03 + px) * mid;
      vec3 unit = vec3(0.6, 0.61, 0.59) * (0.92 + 0.3 * blot);
      float fan = 1.0 - smoothstep(0.17, 0.17 + px, length(spot - box + vec2(0.1, 0.0)));
      unit = mix(unit, vec3(0.1) * (1.0 + 1.6 * step(0.5, fract(wall.y * 28.0)) * (1.0 - smoothstep(0.006, 0.018, px))), fan);
      unit = mix(vec3(0.2, 0.21, 0.21), unit, slab(spot, box, vec2(0.365, 0.215), px));
      float there = slab(spot, box, vec2(0.4, 0.25), px) * mid;
      colour = mix(colour, unit, there);
      glow *= 1.0 - there;
    }
    // A downpipe at every fourth joint between bays, round in its shading.
    float joint = floor(vUv.x + 0.5), off = (vUv.x - joint) * 3.0;
    if (style != PANEL && mod(joint + building, 4.0) == 1.0) {
      colour *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.1, abs(off - 0.1))) * step(0.06, off) * mid;
      float pipe = 1.0 - smoothstep(0.055, 0.055 + px, abs(off));
      colour = mix(colour, vec3(0.2, 0.22, 0.23) * (1.0 + 9.0 * clamp(off, -0.055, 0.055)), pipe);
      glow *= 1.0 - pipe;
    }
  }
#endif
  diffuseColor.rgb = colour;`;

/**
 * Turns `material` into the facade material. `night.value` from 0 (day) to 1 lights the windows; share the object to
 * change it later.
 */
export function facadeMaterial(material: THREE.Material, night: { value: number }) {
  const texture = new THREE.DataArrayTexture(atlas(), SIZE, SIZE, FACADES.length);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  material.defines = { ...material.defines, USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.facades = { value: texture };
    shader.uniforms.night = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _code; varying float vFacade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = _code;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => `#include <common>\n${HEAD}`)
      .replace('#include <color_fragment>', () => `#include <color_fragment>\n${BODY}`)
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.15, glass);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += night * glow;',
      );
  };
  return material;
}
