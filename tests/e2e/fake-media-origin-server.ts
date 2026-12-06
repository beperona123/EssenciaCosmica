import { createFakeMediaOrigin } from './fake-media-origin';

// Started by playwright.config.ts as its second webServer, next to the app (`MEDIA_ORIGIN_URL` points here).
const port = Number(process.env.FAKE_MEDIA_ORIGIN_PORT);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error('FAKE_MEDIA_ORIGIN_PORT must be set to the fake media origin port');
}
createFakeMediaOrigin().listen(port, '127.0.0.1');
