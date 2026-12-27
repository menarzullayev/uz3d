// Behind a proxy the staff's routes also ask for the word only the proxy's house port says (deploy/Caddyfile).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

const url = process.env.TEST_API_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
assert.ok(url, 'run through `pnpm test`, which starts the database');
Object.assign(process.env, { DATABASE_URL: url, API_TRUST_PROXY: 'loopback' });
const { createApp } = await import('../dist/app.js');
const app = await createApp();
await app.init();
await app.getHttpAdapter().getInstance().ready();
after(() => app.close());

const ID = '00000000-0000-4000-8000-000000000000';
const STAFF = [
  ['GET', '/mod/cases'],
  ['GET', `/mod/cases/${ID}`],
  ['POST', `/mod/cases/${ID}`],
  ['GET', '/mod/appeals'],
  ['POST', `/mod/appeals/${ID}`],
  ['POST', `/mod/sanctions/${ID}/lift`],
  ['GET', '/staff/players?code=AAAAAAAAAA'],
  ['GET', '/staff/server'],
  ['POST', '/staff/refunds'],
  ['HEAD', '/staff/server'],
];
const status = async (method, url, headers) => (await app.inject({ method, url, headers, payload: {} })).statusCode;

test('without the word the staff routes are not there, however the address is written', async () => {
  for (const [method, url] of STAFF) {
    assert.equal(await status(method, url), 404, `${method} ${url}`);
    for (const word of ['0', '', 'true', '1, 1'])
      assert.equal(await status(method, url, { 'x-uz3d-house': word }), 404, `${method} ${url} "${word}"`);
    // with it they are there, and ask who is asking
    assert.ok(
      [400, 401].includes(await status(method, url, { 'x-uz3d-house': '1' })),
      `${method} ${url} from the house`,
    );
  }
  for (const url of ['/%6Dod/cases', '/mod/%63ases', '/staff/%73erver', '/mod/cases?x=1', '/staff/server#x'])
    assert.equal(await status('GET', url), 404, url);
});

test('every other route is as it was', async () => {
  assert.equal(await status('GET', '/health'), 200);
  assert.equal(await status('GET', '/me'), 401);
  assert.equal(await status('GET', '/blocks'), 401);
});
