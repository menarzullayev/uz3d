// What devices sent from the check page (deploy/check): the web server's log of those requests, one line for each.
//   node deploy/staging.mjs iphone
// Anybody who reaches the site can send anything there: only numbers and printable text get to the terminal.
const clean = (text) =>
  String(text)
    .replace(/[^\x20-\x7e]/g, '')
    .slice(0, 120);
const NUMBERS = ['fps', 'p95ms', 'loadSeconds', 'pixelRatio', 'metres', 'calls', 'triangles', 'drivenSeconds'];

export function reports(log) {
  const rows = log.split('\n').flatMap((line) => {
    try {
      const { ts, request, user_agent } = JSON.parse(line);
      const sent = JSON.parse(new URL(request.uri, 'http://site').searchParams.get('d'));
      const device = clean(user_agent?.match(/\(([^)]*)\)/)?.[1] ?? 'unknown device');
      const at = new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ');
      if (sent.error) return [`${at} UTC  ${device}: failed: ${clean(sent.error)}`];
      if (!Number.isFinite(sent.fps)) return [];
      const numbers = NUMBERS.filter((name) => Number.isFinite(sent[name])).map((name) => `${name} ${sent[name]}`);
      const tier = ['low', 'mid', 'high'].includes(sent.tier) ? sent.tier : '?';
      const screen = sent.screen ? `, screen ${clean(sent.screen)}` : '';
      // iOS and Android hold a page at 30 pictures a second while they save power
      const low = Math.round(sent.fps) === 30 ? ' (perhaps low power mode)' : '';
      return [`${at} UTC  ${device}, ${tier}: ${numbers.join(', ')}${screen}${low}`];
    } catch {
      return []; // not a report
    }
  });
  return rows.sort();
}
