// The Tashkent chimes: hands that show the real Tashkent time on every dial, and a bell on the hour.
import * as THREE from 'three';

export interface Dials {
  /** Metres above the ground of the dial's centre, its distance from the tower's axis, and its radius. */
  clock: { height: number; out: number; radius: number };
  /** Tower axes as [x, z] from the landmark's anchor. */
  towers: [number, number][];
  /** A clock that does not strike the hours. */
  silent?: boolean;
}

/** Tashkent is five hours ahead of UTC all year. */
export function tashkent(ms: number) {
  const t = new Date(ms + 5 * 3_600_000);
  const minutes = t.getUTCMinutes() + t.getUTCSeconds() / 60;
  const hour = t.getUTCHours();
  return {
    hour,
    /** Clockwise turns of the hands, radians from twelve o'clock. */
    hourHand: (((hour % 12) + minutes / 60) / 12) * Math.PI * 2,
    minuteHand: (minutes / 60) * Math.PI * 2,
  };
}

/** True in the first minute of an hour: a tab that was asleep on the hour does not ring late. */
export const struck = (ms: number) => ms % 3_600_000 < 60_000;

export function createHands({ clock, towers }: Dials) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0x14100d });
  // The tower dials are 1.3 m in radius; a smaller clock has thinner hands with shorter tails.
  const fine = Math.min(1, clock.radius / 1.3);
  const hand = (w: number, length: number) =>
    new THREE.BoxGeometry(w * fine, length, 0.02 * fine).translate(0, length / 2 - 0.12 * fine, 0);
  const [short, long] = [hand(0.13, clock.radius * 0.65), hand(0.08, clock.radius * 0.95)];
  const hours: THREE.Mesh[] = [];
  const minutes: THREE.Mesh[] = [];
  for (const [x, z] of towers)
    for (let side = 0; side < 4; side++) {
      const turn = (side * Math.PI) / 2;
      const face = new THREE.Group();
      face.position.set(x + Math.sin(turn) * clock.out, clock.height, z + Math.cos(turn) * clock.out);
      face.rotation.y = turn;
      const h = new THREE.Mesh(short, material);
      const m = new THREE.Mesh(long, material);
      h.position.z = 0.03 * fine;
      m.position.z = 0.06 * fine;
      face.add(h, m);
      hours.push(h);
      minutes.push(m);
      group.add(face);
    }
  return {
    group,
    set(ms: number) {
      const t = tashkent(ms);
      for (const h of hours) h.rotation.z = -t.hourHand;
      for (const m of minutes) m.rotation.z = -t.minuteHand;
      return t.hour;
    },
  };
}

/**
 * Two bell strokes, `loudness` 0..1. Browsers allow sound only after the player has touched the page: until then the
 * context stays suspended and nothing is scheduled.
 */
export function createBell() {
  let audio: AudioContext | undefined;
  const wake = () => {
    audio ??= new AudioContext();
    if (audio.state !== 'running') void audio.resume();
  };
  // A finger going down does not count as a touch for the browser; lifting it does.
  for (const type of ['keydown', 'pointerdown', 'pointerup'] as const) addEventListener(type, wake);
  return (loudness: number) => {
    if (audio?.state !== 'running' || loudness <= 0.01) return;
    for (const start of [0, 1.6])
      for (const [pitch, share] of [
        [392, 0.5],
        [784, 0.25],
        [1178, 0.12],
      ]) {
        const at = audio.currentTime + start;
        const tone = new OscillatorNode(audio, { frequency: pitch });
        const gain = new GainNode(audio, { gain: 0 });
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(share * loudness * 0.5, at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, at + 2.5);
        tone.connect(gain).connect(audio.destination);
        tone.start(at);
        tone.stop(at + 2.6);
      }
  };
}
