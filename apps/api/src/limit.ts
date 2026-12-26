// Fixed window counters in memory. One API process; a shared store comes with more of them.
import { isIPv6 } from 'node:net';

export class Limit {
  private readonly counts = new Map<string, number>();
  private window = 0;
  constructor(
    private readonly most: number,
    private readonly ms: number,
  ) {}
  /** True when this call is still within the limit. */
  take(key: string, now = Date.now()): boolean {
    const window = Math.floor(now / this.ms);
    if (window !== this.window) {
      this.window = window;
      this.counts.clear();
    }
    const n = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, n);
    return n <= this.most;
  }
}

/** One home or phone gets a whole IPv6 /64, so that is what is counted. */
export function network(ip: string): string {
  if (!isIPv6(ip) || ip.includes('.')) return ip;
  const [head, tail = ''] = ip.split('::');
  const groups = head ? head.split(':') : [];
  if (ip.includes('::')) {
    const rest = tail ? tail.split(':') : [];
    groups.push(...Array<string>(8 - groups.length - rest.length).fill('0'), ...rest);
  }
  return `${groups
    .slice(0, 4)
    .map((g) => Number.parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}
