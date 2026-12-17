import app from './app';
import { env } from './config/env.config';
import { pool } from './config/db.config';
import { testCloudinaryConnection } from './config/cloudinary.config';
import { logger } from './utils/logger';

const PORT = parseInt(env.PORT, 10) || 5001;

// Schema safety bootstrap
pool.query(`
  ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS document_url TEXT NULL;
  ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS photo_url TEXT NULL;
  ALTER TABLE staff_profiles ADD COLUMN IF NOT EXISTS photo_url TEXT NULL;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
`).catch((e) => logger.warn({ err: e }, 'DB bootstrap warning'));

// Verify Cloudinary connectivity on startup
testCloudinaryConnection().catch((err: any) => logger.warn({ err }, 'Cloudinary startup check warning'));

app.listen(PORT, () => {
  logger.info({ port: PORT, nodeEnv: env.NODE_ENV }, `School ERP Server listening on port ${PORT}`);
});
