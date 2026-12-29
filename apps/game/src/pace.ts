/**
 * A tick has 67 ms (15 a second). Past 45, two thirds of it, the telling is thinned: an emergency, not the normal state.
 * While the server is slow each player is told the state every other tick, half of the players in each. Counting stays
 * at every tick; only the telling is thinned. No change follows another sooner than `holdMs`. Full rate returns below
 * half of `slowMs`: telling half as often can at most halve a tick, so under a steady load the full rate is never
 * handed back to a server that would at once be too slow again.
 */
export function createPace(slowMs = 45, holdMs = 5000) {
  let half = false;
  let since = Number.NEGATIVE_INFINITY;
  return (tickMs: number, now: number): boolean => {
    if (now - since >= holdMs && (half ? tickMs < slowMs / 2 : tickMs > slowMs)) {
      half = !half;
      since = now;
    }
    return half;
  };
}
