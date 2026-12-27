// Behind the tunnel, is one player told apart from another, and is nobody else believed about who they are?
// Run by `server.sh tunnel check` inside the inner network: node --input-type=module - < addresses.mjs
// The game server lets one address keep 10 lines that have not said hello, once 150 such lines are waiting. So 150
// people knock first, once each; what further lines from one address get then shows what address the server was given.
// Nobody says hello: the server drops these lines within 10 seconds, and nothing is written anywhere.
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Cloudflare names the client in Cf-Connecting-Ip; X-Forwarded-For also carries what the client itself wrote, so the two
// are made to disagree: whoever believes the wrong one is caught.
const headers = ([client, claim]) => ({ 'Cf-Connecting-Ip': client, 'X-Forwarded-For': claim });
const open = (port, client) =>
  new Promise((ok) => {
    const socket = new WebSocket(`ws://uz3d-web:${port}/ws`, { headers: headers(client) });
    socket.onopen = () => ok(socket);
    socket.onerror = () => ok();
  });
const lines = [];
/** Opens `count` lines and says how many more are standing afterwards. */
const more = async (port, count, client) => {
  const standing = () => lines.filter((socket) => socket.readyState === WebSocket.OPEN).length;
  const before = standing();
  const opened = await Promise.all(Array.from({ length: count }, (_, i) => open(port, client(i))));
  lines.push(...opened.filter(Boolean));
  await pause(300); // a line may be closed to make room for another
  return standing() - before;
};

const wrong = [];
const apart =
  (await more(81, 150, (i) => [`198.18.${i}.1`, '198.51.100.1'])) +
  (await more(81, 30, (i) => [`203.0.113.${i + 1}`, '198.51.100.1']));
if (apart < 180) wrong.push(`through the tunnel's port 180 people are taken for fewer: ${apart} got a line`);
const one = await more(81, 30, (i) => ['198.51.100.7', `192.0.2.${i + 1}`]);
if (one < 1 || one >= 30) wrong.push(`through the tunnel's port one address got ${one} lines of 30, not its share`);
const claimed = await more(80, 30, (i) => [`203.0.113.${i + 101}`, `192.0.2.${i + 101}`]);
if (claimed < 1 || claimed >= 30) wrong.push(`on the open port ${claimed} lines of 30 under claimed addresses`);
for (const socket of lines) socket.close();

// The staff's page and routes, the phone check and the game server's figures are not for the internet. Asked as their
// users would, so that an open one does not say 404.
for (const [method, path] of [
  ['GET', '/panel/'],
  ['GET', '/health/game'],
  ['GET', '/check/'],
  ['GET', '/check/report'],
  ['GET', '/api/mod/cases'],
  ['POST', '/api/staff/refunds'],
  // the same route behind an encoded slash, which the proxy and the account server would read differently
  ['GET', '/api/mod/cases/..%2f..%2fme'],
]) {
  const { status } = await fetch(`http://uz3d-web:81${path}`, { method });
  if (status !== 404) wrong.push(`through the tunnel's port ${path} is there: ${status}`);
}

// The account server answers 600 requests a minute from one address, an unknown route too, and that costs it nothing.
// Twice as many, so that a new minute beginning half way cannot hide the limit.
const ask = (port, client) =>
  fetch(`http://uz3d-web:${port}/api/nothing`, { headers: headers(client) }).then((r) => r.status);
const limited = async (port, client) =>
  (await Promise.all(Array.from({ length: 1210 }, (_, i) => ask(port, client(i))))).includes(429);
if (!(await limited(81, () => ['198.51.100.9', '192.0.2.1'])))
  wrong.push('the account server lets one address through the tunnel ask without end');
if ((await ask(81, ['198.51.100.10', '192.0.2.1'])) === 429)
  wrong.push('the account server takes everybody behind the tunnel for one address: it does not believe the proxy');
if (!(await limited(80, (i) => [`203.0.113.${(i % 250) + 1}`, `192.0.2.${(i % 250) + 1}`])))
  wrong.push('the account server believes an address that a client on the open port claims');

console.log(
  wrong.length ? wrong.join('\n') : `addresses are told apart (${apart}, one address ${one}, claimed ${claimed})`,
);
process.exitCode = wrong.length ? 1 : 0;
