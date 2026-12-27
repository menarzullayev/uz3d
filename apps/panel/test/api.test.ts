import assert from 'node:assert/strict';
import test from 'node:test';
import { client, find, KINDS, TIMED, whole } from '../src/api.ts';

const answering = (status: number, body: unknown = {}) => {
  const asked: [string, RequestInit][] = [];
  const ask = (async (url: string, o: RequestInit) => {
    asked.push([url, o]);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { asked, call: client('/api', () => 'tok', ask) };
};

test('asks as the signed-in account; a body makes it a POST', async () => {
  const get = answering(200, [1]);
  assert.deepEqual(await get.call('/mod/cases'), { data: [1] });
  assert.equal(get.asked[0][0], '/api/mod/cases');
  assert.equal(get.asked[0][1].method, 'GET');
  assert.deepEqual(get.asked[0][1].headers, { authorization: 'Bearer tok' });

  const post = answering(204);
  assert.deepEqual(await post.call('/mod/appeals/1', { state: 'upheld' }), { data: undefined });
  assert.equal(post.asked[0][1].method, 'POST');
  assert.equal(post.asked[0][1].body, '{"state":"upheld"}');
});

test('every refusal has its own words', async () => {
  const why = async (status: number, message?: string) => {
    const a = await answering(status, { message }).call('/mod/cases');
    return 'trouble' in a ? a.trouble : 'none';
  };
  assert.equal(await why(401), 'signed-out');
  assert.equal(await why(403), 'not-moderator');
  assert.equal(await why(403, 'a case about you is for somebody else'), 'own-case');
  assert.equal(await why(403, 'your own appeal is for somebody else'), 'own-case');
  assert.equal(await why(403, 'a sanction you gave is for somebody else'), 'own-case');
  assert.equal(await why(403, 'sign in again first'), 'stale');
  assert.equal(await why(409, 'a newer report'), 'newer');
  assert.equal(await why(409, 'already lifted'), 'gone');
  assert.equal(await why(404), 'gone');
  assert.equal(await why(409), 'gone');
  assert.equal(await why(500), 'failed');
});

test('nobody signed in asks nothing; a lost line is a failure', async () => {
  let asked = 0;
  const lost = (async () => {
    asked++;
    throw new TypeError('offline');
  }) as typeof fetch;
  assert.deepEqual(await client('/api', () => null, lost)('/mod/cases'), { trouble: 'signed-out' });
  assert.equal(asked, 0);
  assert.deepEqual(await client('/api', () => 'tok', lost)('/mod/cases'), { trouble: 'failed' });
});

test('the sanctions that end are all sanctions', () => {
  assert.ok(TIMED.every((k) => KINDS.includes(k)));
  assert.ok(!TIMED.includes('warning') && !TIMED.includes('permanent_ban'));
});

test('a word and a number is a name, one word is a code; a sealed code is left as typed', () => {
  assert.equal(find('Öyinçi 1234'), `/staff/players?name=${encodeURIComponent('Öyinçi 1234')}`);
  assert.equal(find(' k7m2pqrs9t '), '/staff/players?code=K7M2PQRS9T');
  assert.equal(find('aB-cd_ef012345'), '/staff/players?code=aB-cd_ef012345');
  assert.equal(find('   '), undefined);
});

test('too many searches are said as such', async () => {
  assert.deepEqual(await answering(429).call('/staff/players?code=X'), { trouble: 'too-many' });
});

test('a code that has run out is not told as a silent service', async () => {
  const dead = answering(400, { message: 'that code does not work any more' });
  assert.deepEqual(await dead.call('/staff/players?code=X'), { trouble: 'dead-code' });
});

test('header values that cannot be read are left out, not shown', () => {
  const bad = new Headers({
    'x-total-count': '250, 250',
    'x-oldest-unread-kind': 'a_kind_to_come',
    'x-oldest-unread-since': 'soon',
  });
  assert.deepEqual(whole(bad), { total: undefined, oldest: undefined });
  assert.deepEqual(whole(undefined), { total: undefined, oldest: undefined });
});
