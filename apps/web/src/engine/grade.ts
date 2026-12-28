// How light becomes a picture: the exposure, the curve and the colours of the film. The weak tiers do it in every
// material (three's own tone mapping), the strong ones once at the end of the picture (picture.ts), by the same words.
import type * as THREE from 'three';

/** What a scene's light is on the screen, both linear. `film` is all of it; the exposure comes before. */
export const FILM = `
vec3 filmCurve(vec3 x) {
  // Uchimura's curve: a soft foot, a straight middle and a shoulder that keeps the colour of what is bright.
  const float TOP = 1.0, SLOPE = 1.06, START = 0.2, LENGTH = 0.38, TOE = 1.24;
  const float L0 = (TOP - START) * LENGTH / SLOPE, S0 = START + L0, S1 = START + SLOPE * L0;
  const float C2 = SLOPE * TOP / (TOP - S1);
  vec3 foot = 1.0 - smoothstep(0.0, START, x), high = step(S0, x);
  return START * pow(max(x, 0.0) / START, vec3(TOE)) * foot + (START + SLOPE * (x - START)) * (1.0 - foot - high)
    + (TOP - (TOP - S1) * exp(-C2 * (x - S0) / TOP)) * high;
}
vec3 film(vec3 light) {
  float grey = dot(light, vec3(0.2126, 0.7152, 0.0722));
  light = max(mix(vec3(grey), light, 1.06), 0.0);
  // The shadows lean to the sky, the lights to the sun.
  float bright = grey / (grey + 0.35);
  light *= mix(vec3(0.99, 0.995, 1.02), vec3(1.035, 1.0, 0.95), bright);
  return clamp(filmCurve(light), 0.0, 1.0);
}`;

const ORDER = /#include <tonemapping_fragment>\s*#include <colorspace_fragment>\s*#include <fog_fragment>/;

/** Changes three's own shaders, before the first material is compiled. */
export function installFilm(three: Pick<typeof THREE, 'ShaderChunk' | 'ShaderLib'>) {
  const chunks = three.ShaderChunk as unknown as Record<string, string>;
  chunks.tonemapping_pars_fragment = chunks.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    () => `${FILM}\nvec3 CustomToneMapping( vec3 color ) { return film(color * toneMappingExposure); }`,
  );
  // Haze is light on its way to the eye: it belongs before the film, not over the finished picture.
  for (const shader of Object.values(three.ShaderLib))
    shader.fragmentShader = shader.fragmentShader.replace(
      ORDER,
      '#include <fog_fragment>\n#include <tonemapping_fragment>\n#include <colorspace_fragment>',
    );
}
