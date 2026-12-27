// Writes that must survive a killed process: first into a file, then into the database, in the order they came.
import {
  appendFileSync,
  closeSync,
  existsSync,
  fdatasyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  truncateSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * `apply` must be safe to repeat: after a kill the whole file is applied again. `hopeless` says that trying again is
 * useless; such an entry is put aside in `<file>.failed` and the rest goes on.
 * shortcut: one process per file; two on one file could cut each other's lines. Servers are told apart by port.
 */
export function openJournal<T>(file: string, apply: (entry: T) => Promise<void>, hopeless: (e: unknown) => boolean) {
  mkdirSync(path.dirname(file), { recursive: true });
  const waiting: T[] = [];
  const old = existsSync(file) ? readFileSync(file, 'utf8') : '';
  for (const line of old.split('\n')) {
    if (!line) continue;
    try {
      waiting.push(JSON.parse(line) as T);
    } catch {
      console.error(`${file}: a half written line is left out`);
    }
  }
  const fd = openSync(file, 'a');
  // the next line must not be glued to a half written one
  if (old && !old.endsWith('\n')) appendFileSync(fd, '\n');

  let added = waiting.length;
  let done = 0;
  let waiters: [number, () => void][] = [];
  let running = false;
  const end = new AbortController();

  /** A full disk must not stop the server, or the saving from memory. */
  const onDisk = (write: () => void) => {
    try {
      write();
    } catch (e) {
      console.error('the journal cannot be written', e);
    }
  };

  async function pump() {
    if (running) return;
    running = true;
    for (let failures = 0; waiting.length && !end.signal.aborted; ) {
      try {
        await apply(waiting[0]);
      } catch (e) {
        if (!hopeless(e)) {
          if (!failures++) console.error('saving failed, will try again', e);
          await sleep(Math.min(100 * 2 ** failures, 5000), undefined, { signal: end.signal }).catch(() => {});
          continue;
        }
        console.error(`saving refused, the entry is kept in ${file}.failed`, e);
        onDisk(() => appendFileSync(`${file}.failed`, `${JSON.stringify(waiting[0])}\n`));
      }
      failures = 0;
      waiting.shift();
      done++;
      waiters = waiters.filter(([mark, go]) => {
        if (done < mark) return true;
        go();
        return false;
      });
    }
    if (!waiting.length) onDisk(() => truncateSync(file));
    running = false;
  }
  void pump();

  /** Resolves when everything added so far is in the database. */
  const settled = (ms: number) =>
    new Promise<void>((ok, no) => {
      if (done >= added) return ok();
      const late = setTimeout(() => no(new Error('the database is behind')), ms);
      waiters.push([
        added,
        () => {
          clearTimeout(late);
          ok();
        },
      ]);
    });

  return {
    /** `durable` also survives a power cut, at the price of waiting for the disk. */
    add(entry: T, durable: boolean) {
      onDisk(() => {
        appendFileSync(fd, `${JSON.stringify(entry)}\n`); // writes all of it, unlike one writeSync
        if (durable) fdatasyncSync(fd);
      });
      waiting.push(entry);
      added++;
      void pump();
    },
    settled,
    /** Waits at most `ms`; what is not saved by then stays in the file for the next start. */
    async close(ms: number) {
      await settled(ms).catch((e) => console.error(e.message));
      end.abort();
      closeSync(fd);
    },
  };
}
