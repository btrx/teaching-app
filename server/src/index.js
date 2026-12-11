import { config } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';

if (!config.jwtSecret) {
  console.error('JWT_SECRET is not set. Set it to a long random string (see .env.example).');
  process.exit(1);
}

let db;
try {
  db = openDb();
} catch (err) {
  console.error(`[db] ${err.message}`);
  process.exit(1);
}
const app = createApp(db);

const server = app.listen(config.port, () => {
  console.log(`[server] http://localhost:${config.port} (${config.isProd ? 'production' : 'development'})`);
  console.log(`[server] database: ${config.dbPath}`);
});

// Close cleanly when Docker / Synology stops the container.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
