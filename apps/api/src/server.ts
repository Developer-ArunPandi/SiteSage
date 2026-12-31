import 'dotenv/config';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { loadEnv } from './config/env.js';

async function bootstrap() {
  const env = loadEnv();

  try {
    await connectDatabase(env.MONGODB_URI);
    console.log('[sitesage-api] Connected to MongoDB.');
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unknown connection error';
    console.error(`[sitesage-api] Failed to connect to MongoDB: ${reason}`);
    if (env.NODE_ENV === 'production') {
      process.exit(1);
    }
    console.warn(
      '[sitesage-api] Starting in degraded mode without MongoDB connection (readiness will report 503).',
    );
  }

  const app = createApp(env);
  const server = app.listen(env.API_PORT, () => {
    console.log(
      `[sitesage-api] Listening on http://localhost:${env.API_PORT}${env.API_PREFIX} (${env.NODE_ENV})`,
    );
  });

  let isShuttingDown = false;
  const shutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`[sitesage-api] Received ${signal}, shutting down gracefully...`);
    const forceExitTimer = setTimeout(() => {
      console.error('[sitesage-api] Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    server.close(() => {
      void disconnectDatabase()
        .catch((err) => {
          console.error('[sitesage-api] Error closing MongoDB connection:', err);
        })
        .finally(() => {
          clearTimeout(forceExitTimer);
          process.exit(0);
        });
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void bootstrap();
