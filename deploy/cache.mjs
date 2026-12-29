// What a cache in front of the site (Cloudflare) may keep, checked against a running server.
//   node deploy/cache.mjs http://server:port        or: node deploy/staging.mjs cache
// An address that never gets other content is kept for a year; every other one is asked about each time.
const forever = (header) => /max-age=31536000/.test(header) && /immutable/.test(header);

export async function check(url) {
  const wrong = [];
  const get = async (path, method = 'HEAD') => {
    const r = await fetch(url + path, { method });
    return { r, cache: r.headers.get('cache-control') ?? '' };
  };
  const expect = async (path, kept, status = 200) => {
    const { r, cache } = await get(path);
    if (r.status !== status) wrong.push(`${path}: answered ${r.status}, not ${status}`);
    else if (kept ? !forever(cache) : forever(cache) || (status === 200 && cache !== 'no-cache'))
      wrong.push(`${path}: Cache-Control is "${cache}", ${kept ? 'should be kept for a year' : 'should not be kept'}`);
  };
  const page = await get('/', 'GET');
  const script = (await page.r.text()).match(/code\/[\w.-]+\.js/)?.[0];
  const { version, format } = await (await fetch(`${url}/assets/city/manifest.json`)).json();
  if (!/-[0-9a-f]{8}$/.test(version))
    wrong.push(`the city's folder ${version} is not named by its content: send it again`);
  await expect('/', false);
  await expect('/assets/city/manifest.json', false);
  // a fixed name outside the versioned folder
  await expect('/assets/city/prototype/scene.json', false);
  // a model comes packed (publish.py): without it a phone loads almost twice as much
  const model = await get('/assets/cars/fleet.glb');
  if (model.r.headers.get('content-encoding') !== 'gzip')
    wrong.push(`/assets/cars/fleet.glb: answered ${model.r.status}, not packed (no Content-Encoding: gzip)`);
  // the small map of the whole city's roads: the page asks for it by name, so an upload must bring it
  await expect('/assets/city/overview.json', false);
  await expect(`/assets/city/${version}/start.json`, true);
  // the list of tiles, beside them since format 2
  if (format === 2) await expect(`/assets/city/${version}/index.bin`, true);
  await expect(`/assets/city/${version}/nothing.json`, false, 404);
  if (script) {
    await expect(`/${script}`, true);
    // and the large ones come packed with brotli (precompress.mjs)
    const { headers } = await fetch(`${url}/${script}`, { method: 'HEAD', headers: { 'accept-encoding': 'br' } });
    if (headers.get('content-encoding') !== 'br') wrong.push(`/${script}: not packed with brotli`);
  } else wrong.push('the page names no script under code/');
  await expect('/code/nothing.js', false, 404);
  return wrong;
}

if (import.meta.main) {
  const wrong = await check(process.argv[2]);
  console.log(wrong.length ? wrong.join('\n') : 'cache rules hold');
  process.exit(wrong.length ? 1 : 0);
}
