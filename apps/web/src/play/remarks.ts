/** What the customer of a delivery says on the way, so that the drive is not silent. */

/** Closer than this the customer is at the door, metres. */
const NEAR = 200;

export function createRemarks() {
  /** Metres to the door when the parcel was loaded; -1 between deliveries. */
  let first = -1;
  let condition = 100;
  let heat = 100;
  let bumpAt = 0;
  const said = new Set<'half' | 'near'>();
  /** Call with the delivery while its parcel is aboard. Returns what is to be said now, if anything. */
  return (
    parcel: { fragile?: boolean; food?: string; condition?: number; heat?: number } | undefined,
    metres: number,
    now: number,
  ) => {
    if (!parcel) {
      first = -1;
      return;
    }
    const whole = parcel.condition ?? 100;
    const warm = parcel.heat ?? 100;
    if (first < 0) {
      [first, condition, heat, bumpAt] = [metres, whole, warm, 0];
      said.clear();
      return parcel.fragile ? 'fragile' : 'start';
    }
    const bumped = whole < condition;
    const chilled = warm < heat;
    [condition, heat] = [whole, warm];
    if ((bumped || chilled) && now >= bumpAt) {
      bumpAt = now + 20_000;
      return bumped ? 'bump' : 'cold';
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

export type Moment = 'greet' | 'harsh' | 'fast' | 'half' | 'near' | 'happy' | 'sad';
interface Riding {
  who?: string;
  state: string;
  jolts?: number;
  rushed?: number;
  rating?: number;
}

/**
 * What a taxi passenger says: on getting in, at a jolt or at speed, halfway, near the door and on getting out.
 * Call with the job and the metres to the door. Complaints keep 12 s apart, so that nobody is nagged.
 */
export function createPassenger() {
  /** Metres to the door when they got in; -1 with nobody aboard. */
  let first = -1;
  let jolts = 0;
  let rushed = 0;
  let quietUntil = 0;
  const said = new Set<'half' | 'near'>();
  return (job: Riding | undefined, metres: number, now: number): Moment | undefined => {
    const aboard = first >= 0;
    if (!job?.who || job.state !== 'picked_up') {
      first = -1;
      if (!aboard || job?.state !== 'done') return;
      return (job.rating ?? 0) >= 4 ? 'happy' : 'sad';
    }
    const jolted = (job.jolts ?? 0) > jolts;
    const hurried = (job.rushed ?? 0) > rushed;
    [jolts, rushed] = [job.jolts ?? 0, job.rushed ?? 0];
    if (!aboard) {
      first = metres;
      quietUntil = now + 5000;
      said.clear();
      return 'greet';
    }
    if ((jolted || hurried) && now >= quietUntil) {
      quietUntil = now + 12_000;
      return jolted ? 'harsh' : 'fast';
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
