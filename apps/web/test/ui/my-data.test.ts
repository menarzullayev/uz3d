import assert from 'node:assert/strict';
import test from 'node:test';
import { translate } from '@uz3d/i18n';
import { type Reply, why, years } from '../../src/ui/my-data.ts';

test('each refusal of the account service has its own words', () => {
  const said = (reply: Reply) => why(reply);
  assert.equal(said('switched'), 'account.why.switched');
  assert.equal(said('unreached'), 'account.why.failed');
  assert.equal(said({ status: 403, data: { message: 'sign in again first' } }), 'account.data.stale');
  assert.equal(said({ status: 401, data: undefined }), 'account.data.ended');
  assert.equal(said({ status: 429, data: { message: 'too many exports' } }), 'account.export.many');
  assert.equal(said({ status: 429, data: undefined }), 'account.too-fast');
  assert.equal(said({ status: 500, data: undefined }), 'account.why.failed');
});

test('the age said back counts the birthday, and shows a slipped year', () => {
  const today = new Date(2026, 11, 27);
  assert.equal(years('2008-12-27', today), 18);
  assert.equal(years('2008-12-28', today), 17);
  assert.equal(years('2019-01-05', today), 7);
  assert.match(translate('ru', 'account.age.sure', { years: 21 }), /21 год$/);
});
