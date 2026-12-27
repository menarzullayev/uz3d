// The server has read a newer city than this page loaded, so their walls differ: say so and load the page anew.

const KEY = 'uz3d.renewed';
/** Seconds the line stands before a player who is still is reloaded, and the most one who does not stop is given. */
const READ = 4;
const MOST = 60;

export function createRenewal(
  say: () => void,
  reload: () => void,
  kept: () => Pick<Storage, 'getItem' | 'setItem'> = () => sessionStorage,
) {
  let wanted: string | undefined;
  let waited = 0;
  let done = false;
  /** `served`: the version the server names; `loaded`: the page's own; `dt` in seconds. */
  return (served: string | undefined, loaded: string | undefined, still: () => boolean, dt: number) => {
    if (done) return;
    try {
      if (wanted === undefined) {
        // once for a version: a CDN that still hands out the old city must not reload the page for ever
        if (!served || !loaded || served === loaded || kept().getItem(KEY) === served) return;
        wanted = served;
        say();
      }
      waited += dt;
      if (waited < READ || (waited < MOST && !still())) return;
      done = true;
      kept().setItem(KEY, wanted);
      reload();
    } catch {
      // without storage "once" cannot be kept, so the page stays as it is
      done = true;
    }
  };
}
