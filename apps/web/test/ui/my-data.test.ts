import assert from 'node:assert/strict';
import test from 'node:test';
import { type Reply, why } from '../../src/ui/my-data.ts';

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
