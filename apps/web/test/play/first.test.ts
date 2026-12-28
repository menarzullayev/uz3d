import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isKey, type Key, translate } from '@uz3d/i18n';
import { coach, DRIVE_FIRST, holdsBack, stageOf, TOUCH_STEPS, withoutKeys } from '../../src/play/first.ts';

test('a newcomer drives first, then takes a passenger, and only the paid see the rest', () => {
  assert.equal(stageOf('job', false, 0), 'drive');
  assert.equal(stageOf('job', false, DRIVE_FIRST - 1), 'drive');
  assert.equal(stageOf('job', false, DRIVE_FIRST), 'first');
  assert.equal(stageOf('job', true, 0), 'first', 'a running job is not hidden behind the driving lesson');
  for (const step of ['find', 'photo', undefined]) assert.equal(stageOf(step, false, 0), 'all');
});

test('after the first pay one thing still comes at a time: the place, then its picture', () => {
  for (const step of ['find', 'photo']) assert.equal(stageOf(step, false, 0, true), 'tour');
  assert.equal(stageOf(undefined, false, 0, true), 'all', 'both done');
  assert.equal(stageOf('find', false, 0, false), 'all', 'who has played before keeps everything');
});

test('a finger is told of no key', () => {
  for (const lang of ['uz', 'uz-latn', 'uz-cyrl', 'ru', 'en'] as const) {
    for (const code of ['play.taxi.ask', 'play.taxi.accept', 'play.goal.job'] as const)
      assert.doesNotMatch(withoutKeys(translate(lang, code)), /\([A-Z]\)/, `${lang} ${code}`);
    for (const step of TOUCH_STEPS) {
      const key = `play.goal.${step}.touch`;
      assert.ok(isKey(key), key);
      assert.doesNotMatch(translate(lang, key as Key), /\b[WASDF]\b/, `${lang} ${key}`);
    }
  }
  assert.equal(withoutKeys('Daromadni yiğiş: 500 söm (H)'), 'Daromadni yiğiş: 500 söm');
});

test('a free warning does not go under the first call to work', () => {
  for (const job of [undefined, 'offered', 'done']) assert.ok(holdsBack(true, 'first', job), String(job));
  assert.ok(holdsBack(true, 'drive', undefined));
  assert.ok(!holdsBack(true, 'first', 'accepted'));
  assert.ok(!holdsBack(true, 'first', 'picked_up'));
  assert.ok(!holdsBack(true, 'all', undefined), 'who has been paid is told');
  assert.ok(!holdsBack(false, 'first', undefined), 'money taken is always explained');
});

test('on the first ride: go while standing far off, slow down at the mark, go round what stays in the way', () => {
  assert.deepEqual(
    [coach(120, 0), coach(120, 8), coach(25, 8), coach(25, -2), coach(5, 0)],
    ['gas', undefined, 'stop', undefined, undefined],
  );
  assert.deepEqual([coach(120, 0, 14), coach(120, 0, 15), coach(8, 0, 60)], ['gas', 'stuck', undefined]);
});
