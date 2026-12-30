import { createApp } from './app.js';
import { loadEnv } from './config/env.js';

const env = loadEnv();
const app = createApp(env);

const server = app.listen(env.API_PORT, () => {
  console.log(
    `[sitesage-api] Listening on http://localhost:${env.API_PORT}${env.API_PREFIX} (${env.NODE_ENV})`,
  );
});

function shutdown(signal: string) {
  console.log(`[sitesage-api] Received ${signal}, shutting down gracefully...`);
  const forceExitTimer = setTimeout(() => {
    console.error('[sitesage-api] Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close(() => {
    clearTimeout(forceExitTimer);
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
