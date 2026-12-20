import { appConfig } from './config.js';
import { createApp } from './app.js';
import { closeDb } from './db.js';

const port = Number.parseInt(appConfig('PORT', '3000'), 10) || 3000;
const app = createApp();

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`AzureKiln Link server listening on http://0.0.0.0:${port}`);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] Received ${signal}, shutting down gracefully...`);

  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    // Force-close idle keep-alive sockets / pending requests after the timeout.
    setTimeout(resolve, 5000).unref();
  });

  try {
    await closeDb();
  } catch (error) {
    console.error('[server] Failed to close database pool:', (error as Error)?.message);
  }

  process.exit(0);
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
