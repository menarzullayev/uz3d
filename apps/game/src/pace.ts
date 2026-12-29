/**
 * While the server is slow each player is told the state every other tick, half of the players in each. Counting stays
 * at every tick; only the telling is thinned. No change follows another sooner than `holdMs`. Full rate returns below
 * 0.4 of `slowMs`: with 1000 players halving cut a tick by 64 %, and a higher line would hand the full rate back to a
 * server that is at once too slow again.
 */
export function createPace(slowMs = 20, holdMs = 5000) {
  let half = false;
  let since = Number.NEGATIVE_INFINITY;
  return (tickMs: number, now: number): boolean => {
    if (now - since >= holdMs && (half ? tickMs < slowMs * 0.4 : tickMs > slowMs)) {
      half = !half;
      since = now;
    }
    return half;
  };
}
