/** What the customer of a delivery says on the way, so that the drive is not silent. */

/** Closer than this the customer is at the door, metres. */
const NEAR = 200;

export function createRemarks() {
  /** Metres to the door when the parcel was loaded; -1 between deliveries. */
  let first = -1;
  let condition = 100;
  let bumpAt = 0;
  const said = new Set<'half' | 'near'>();
  /** Call with the delivery while its parcel is aboard. Returns what is to be said now, if anything. */
  return (parcel: { fragile?: boolean; condition?: number } | undefined, metres: number, now: number) => {
    if (!parcel) {
      first = -1;
      return;
    }
    const whole = parcel.condition ?? 100;
    if (first < 0) {
      [first, condition, bumpAt] = [metres, whole, 0];
      said.clear();
      return parcel.fragile ? 'fragile' : 'start';
    }
    const bumped = whole < condition;
    condition = whole;
    if (bumped && now >= bumpAt) {
      bumpAt = now + 20_000;
      return 'bump';
    }
    if (metres < NEAR) {
      if (said.has('near')) return;
      said.add('near').add('half');
      return 'near';
    }
    if (metres < first / 2 && !said.has('half')) {
      said.add('half');
      return 'half';
    }
  };
}
