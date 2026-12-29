/**
 * While the server is slow each player is told the state every other tick, half of the players in each. Counting stays
 * at every tick; only the telling is thinned. Full rate returns below 0.7 of `slowMs`, and no change follows another
 * sooner than `holdMs`.
 */
export function createPace(slowMs = 20, holdMs = 5000) {
  let half = false;
  let since = Number.NEGATIVE_INFINITY;
  return (tickMs: number, now: number): boolean => {
    if (now - since >= holdMs && (half ? tickMs < slowMs * 0.7 : tickMs > slowMs)) {
      half = !half;
      since = now;
    }
    return half;
  };
}
