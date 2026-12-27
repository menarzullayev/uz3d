// A traffic thread that fails as the test asks for: it gets ready, then `file` says whether it dies or hangs.
import { parentPort, workerData } from 'node:worker_threads';

parentPort!.postMessage(null);
parentPort!.on('message', () => {
  if ((workerData as { file: string }).file.startsWith('crash')) throw new Error('a crash on purpose');
});
