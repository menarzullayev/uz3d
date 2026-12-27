// Told to save, then killed by the test.
import { openSaves } from '../../src/save/saves.ts';

const [url, file, change] = process.argv.slice(2);
(await openSaves(url, file)).store(JSON.parse(change));
console.log('stored');
setInterval(() => {}, 1000);
