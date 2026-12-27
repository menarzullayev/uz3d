// The shadow lookup of three.js for a weak phone: one filtered sample instead of five turned at random in every pixel.

/** Changes three's own `ShaderChunk`, before the first material is compiled. */
export function cheapShadows(chunks: { shadowmap_pars_fragment: string; lights_fragment_begin: string }) {
  // The card itself still mixes four neighbours, so the edge stays soft.
  chunks.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment.replace(
    /vec2 texelSize = vec2\( 1\.0 \) \/ shadowMapSize;[^;]*;[^;]*;\s*shadow = \([^;]*\) \* 0\.2;/,
    'shadow = texture( shadowMap, shadowCoord.xyz );',
  );
  // What is turned away from the light is dark without a look at the map.
  chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(
    '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap',
    '( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getShadow( directionalShadowMap',
  );
}
