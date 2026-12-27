// Behind the tunnel, is one player told apart from another, and is nobody else believed about who they are?
// Run by `server.sh tunnel check` inside the inner network: node --input-type=module - < addresses.mjs
// The game server takes 40 lines from one address, so 45 tries show what address it was given.
const LINES = 45;
// Cloudflare names the client in Cf-Connecting-Ip; X-Forwarded-For also carries what the client itself wrote, so the two
// are made to disagree: whoever believes the wrong one is caught.
const open = (port, [client, claim]) =>
  new Promise((ok) => {
    const headers = { 'Cf-Connecting-Ip': client, 'X-Forwarded-For': claim };
    const socket = new WebSocket(`ws://uz3d-web:${port}/ws`, { headers });
    socket.onopen = () => ok(socket);
    socket.onerror = () => ok();
  });
/** How many of the lines the server lets stay open at once. */
const held = async (port, client) => {
  const sockets = (await Promise.all(Array.from({ length: LINES }, (_, i) => open(port, client(i))))).filter(Boolean);
  for (const socket of sockets) socket.close();
  await new Promise((ok) => setTimeout(ok, 1000)); // until the server has forgotten them
  return sockets.length;
};

const wrong = [];
const apart = await held(81, (i) => [`203.0.113.${i + 1}`, '198.51.100.1']);
if (apart < LINES) wrong.push(`through the tunnel's port ${LINES} people are taken for fewer: ${apart} got a line`);
const one = await held(81, (i) => ['198.51.100.7', `192.0.2.${i + 1}`]);
if (!one || one >= LINES) wrong.push(`through the tunnel's port one address got ${one} lines, not its share`);
const claimed = await held(80, (i) => [`203.0.113.${i + 101}`, `192.0.2.${i + 101}`]);
if (!claimed || claimed >= LINES) wrong.push(`on the open port ${claimed} lines under claimed addresses`);
console.log(
  wrong.length ? wrong.join('\n') : `addresses are told apart (${apart}, one address ${one}, claimed ${claimed})`,
);
process.exitCode = wrong.length ? 1 : 0;
