// What an address limit counts. One home or phone gets a whole IPv6 /64, so single addresses mean nothing there.
import { isIPv6 } from 'node:net';

export function network(ip: string, bits: 32 | 48 | 64 = 64): string {
  // for /32 an IPv4 address counts by its /16
  const four = (dotted: string) => (bits === 32 ? `${dotted.split('.', 2).join('.')}/16` : dotted);
  if (!isIPv6(ip)) return ip.includes('.') ? four(ip) : ip;
  if (ip.includes('.')) return bits === 32 ? four(ip.slice(ip.lastIndexOf(':') + 1)) : ip;
  const [head, tail = ''] = ip.split('::');
  const groups = head ? head.split(':') : [];
  if (ip.includes('::')) {
    const rest = tail ? tail.split(':') : [];
    groups.push(...Array<string>(8 - groups.length - rest.length).fill('0'), ...rest);
  }
  const n = groups.map((g) => Number.parseInt(g, 16));
  // An IPv4 caller of an IPv6 socket, written all in hex as uWebSockets.js does: everybody would share one /64.
  if (n.slice(0, 5).every((g) => g === 0) && n[5] === 0xffff)
    return four([n[6] >> 8, n[6] & 255, n[7] >> 8, n[7] & 255].join('.'));
  return `${n
    .slice(0, bits / 16)
    .map((g) => g.toString(16))
    .join(':')}::/${bits}`;
}
