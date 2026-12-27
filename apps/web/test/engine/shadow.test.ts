import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShaderChunk } from 'three';
import { cheapShadows } from '../../src/engine/shadow.ts';

test('the shader of this three.js takes one sample of the sun shadow, and none on the side turned away', () => {
  const chunks = { ...ShaderChunk };
  cheapShadows(chunks);
  const from = chunks.shadowmap_pars_fragment.indexOf('float getShadow( sampler2DShadow');
  const lookup = chunks.shadowmap_pars_fragment.slice(
    from,
    chunks.shadowmap_pars_fragment.indexOf('return mix(', from),
  );
  assert.equal(lookup.match(/texture\(/g)?.length, 1);
  assert.doesNotMatch(lookup, /interleavedGradientNoise|vogel/);
  assert.match(lookup, /if \( frustumTest \) \{[^{}]*\}\s*$/);
  assert.match(
    chunks.lights_fragment_begin,
    /geometryNormal, directLight\.direction \) > 0\.0 \) \? getShadow\( directional/,
  );
});
