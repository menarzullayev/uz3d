import { createApp } from './app.ts';

const app = await createApp();
await app.listen(Number(process.env.API_PORT ?? 4600), process.env.API_HOST ?? '127.0.0.1');
console.log(`api on ${await app.getUrl()}`);
