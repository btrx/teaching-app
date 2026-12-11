import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || (isProd ? null : 'dev-only-secret-do-not-use-in-production'),
  // Set COOKIE_SECURE=true once the app is served over HTTPS (e.g. Synology reverse proxy).
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  // Set TRUST_PROXY=true when running behind a reverse proxy, so the login limiter sees real IPs.
  trustProxy: process.env.TRUST_PROXY === 'true',
  dbPath: process.env.DB_PATH || path.join(serverRoot, 'data', 'app.db'),
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(serverRoot, 'uploads')),
  // Big projects live on GitHub; this is for handouts, slides and small ZIPs.
  maxUploadBytes: (Number(process.env.MAX_UPLOAD_MB) || 20) * 1024 * 1024,
  migrationsDir: path.join(serverRoot, 'migrations'),
  clientDist: process.env.CLIENT_DIST || path.join(serverRoot, '..', 'client', 'dist'),
  adminUsername: process.env.ADMIN_USERNAME || 'guru',
  adminPassword: process.env.ADMIN_PASSWORD || (isProd ? null : 'guru12345'),
  adminName: process.env.ADMIN_NAME || 'Guru',
};
