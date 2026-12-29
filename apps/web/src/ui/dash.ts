// What the dashboard says besides the speed: the gear, and the sky over the city as a small picture by the clock.
import { type Motor, revs } from '../audio/engine.ts';

/** Metres a second under which the car is standing. */
const STANDING = 0.5;

/** R backing, N standing, D for an electric motor, else the gear the motor's sound is in. */
export function gearText(speed: number, motor: Motor): string {
  if (Math.abs(speed) <= STANDING) return 'N';
  if (speed < 0) return 'R';
  return motor === 'electric' ? 'D' : String(revs(speed, motor).gear);
}

export type Sky = 'clear' | 'night' | 'cloud' | 'rain' | 'snow' | 'fog' | 'dust';

/** What one would name, looking up: what falls first, then what hides the far end of the street, then the cloud. */
export function skyOf(w: { cloud: number; rain: number; snow: number; fog: number; dust: number }, dark: number): Sky {
  if (w.snow > 0.1) return 'snow';
  if (w.rain > 0.1) return 'rain';
  if (w.fog > 0.25) return 'fog';
  if (w.dust > 0.25) return 'dust';
  if (w.cloud > 0.6) return 'cloud';
  return dark > 0.5 ? 'night' : 'clear';
}

const CLOUD = '<path d="M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6 1.5A3.3 3.3 0 0 1 17 18Z"/>';
const RAISED = `<g transform="translate(0-3)">${CLOUD}</g>`;

/** The inside of a 24 x 24 drawing, filled with the text's colour. */
export const SKY_ICONS: Record<Sky, string> = {
  clear:
    '<circle cx="12" cy="12" r="4.5"/><path d="M11 1h2v4h-2zm0 18h2v4h-2zM1 11h4v2H1zm18 0h4v2h-4zM3.5 5 5 3.5 7.8 6.3 6.3 7.8zM16.2 17.7l1.5-1.5 2.8 2.8-1.5 1.5zM3.5 19l2.8-2.8 1.5 1.5L5 20.5zM16.2 6.3 19 3.5 20.5 5l-2.8 2.8z"/>',
  night: '<path d="M14 3a9 9 0 1 0 7 12 7.5 7.5 0 0 1-7-12Z"/>',
  cloud: CLOUD,
  rain: `${RAISED}<path d="m7 17 2 .6-1.4 4.4-2-.6zm5 0 2 .6-1.4 4.4-2-.6zm5 0 2 .6-1.4 4.4-2-.6z"/>`,
  snow: `${RAISED}<circle cx="7" cy="19" r="1.5"/><circle cx="12" cy="21" r="1.5"/><circle cx="17" cy="19" r="1.5"/>`,
  fog: '<path d="M3 6h18v2H3zm2 5h16v2H5zm-2 5h15v2H3z"/>',
  dust: '<path d="M3 7h12v2H3zm4 5h14v2H7zm-4 5h10v2H3z"/><circle cx="18" cy="8" r="1.5"/><circle cx="17" cy="18" r="1.5"/><circle cx="4" cy="13" r="1.5"/>',
};
