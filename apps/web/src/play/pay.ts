/** The moment the money comes: the sum rises over the road, two notes sound and a phone taps once. */
let audio: AudioContext | undefined;

export function celebrate(said: string, volume: number) {
  const sum = document.createElement('p');
  sum.textContent = said;
  sum.setAttribute('aria-hidden', 'true'); // the card says it to a screen reader
  sum.style.cssText =
    'position:fixed;left:50%;top:30%;translate:-50% 0;margin:0;z-index:10;pointer-events:none;white-space:nowrap;' +
    'font:800 clamp(2rem,9vw,4.5rem)/1 system-ui,sans-serif;color:#ffd25a;' +
    'text-shadow:0 3px 0 #5a3d00,0 0 24px rgb(0 0 0 / 0.6)';
  document.body.append(sum);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rise = still
    ? [{ opacity: 1 }, { opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 0, transform: 'translateY(24px) scale(0.5)' },
        { opacity: 1, transform: 'translateY(0) scale(1.15)', offset: 0.15 },
        { opacity: 1, transform: 'translateY(-8px) scale(1)', offset: 0.75 },
        { opacity: 0, transform: 'translateY(-48px) scale(1)' },
      ];
  sum.animate(rise, { duration: 2400, easing: 'ease-out', fill: 'forwards' }).onfinish = () => sum.remove();
  // Neither is allowed before the page has been touched.
  if (!navigator.userActivation?.hasBeenActive) return;
  navigator.vibrate?.(80);
  if (!volume) return;
  audio ??= new AudioContext();
  void audio.resume();
  for (const [i, hz] of [988, 1319].entries()) {
    const tone = audio.createOscillator();
    const loud = audio.createGain();
    const at = audio.currentTime + i * 0.1;
    tone.type = 'triangle';
    tone.frequency.value = hz;
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(0.25 * volume, at + 0.01);
    loud.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
    tone.connect(loud).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.55);
  }
}
