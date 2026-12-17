import bcrypt from 'bcrypt';
import { PoolClient } from 'pg';
import { pool } from '../config/db.config';
import { BCRYPT_SALT_ROUNDS } from '../config/security.constants';

const BCRYPT_HASH_PATTERN = '^\\$2[aby]\\$[0-9]{2}\\$.{53}$';

async function hasLoginPasswordColumn(client: PoolClient, tableName: 'staff_profiles' | 'student_profiles'): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = $1
         AND column_name = 'login_password'
     ) AS exists`,
    [tableName]
  );
  return Boolean(rows[0]?.exists);
}

async function backfillTable(client: PoolClient, tableName: 'staff_profiles' | 'student_profiles'): Promise<{
  backfilledHashes: number;
  clearedPlaintextRows: number;
  flaggedInvalidRows: number;
}> {
  const hasColumn = await hasLoginPasswordColumn(client, tableName);
  if (!hasColumn) {
    return { backfilledHashes: 0, clearedPlaintextRows: 0, flaggedInvalidRows: 0 };
  }

  const missingHashRes = await client.query<{
    profile_id: string;
    user_id: string;
    login_password: string;
  }>(
    `SELECT p.id AS profile_id, u.id AS user_id, p.login_password
     FROM ${tableName} p
     JOIN users u ON u.id = p.user_id
     WHERE p.login_password IS NOT NULL
       AND TRIM(p.login_password) <> ''
       AND (u.password_hash IS NULL OR u.password_hash = '' OR u.password_hash !~ $1)
     FOR UPDATE OF p, u`,
    [BCRYPT_HASH_PATTERN]
  );

  let backfilledHashes = 0;
  for (const row of missingHashRes.rows) {
    const hashed = await bcrypt.hash(row.login_password.trim(), BCRYPT_SALT_ROUNDS);
    await client.query(
      `UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [hashed, row.user_id]
    );
    backfilledHashes += 1;
  }

  const clearedRes = await client.query(
    `UPDATE ${tableName} p
     SET login_password = NULL
     FROM users u
     WHERE p.user_id = u.id
       AND p.login_password IS NOT NULL
       AND u.password_hash ~ $1`,
    [BCRYPT_HASH_PATTERN]
  );

  const flaggedRes = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM ${tableName} p
     JOIN users u ON u.id = p.user_id
     WHERE u.password_hash IS NULL OR u.password_hash = '' OR u.password_hash !~ $1`,
    [BCRYPT_HASH_PATTERN]
  );

  return {
    backfilledHashes,
    clearedPlaintextRows: clearedRes.rowCount || 0,
    flaggedInvalidRows: Number(flaggedRes.rows[0]?.count || '0'),
  };
}

export async function runPasswordBackfill(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const staffSummary = await backfillTable(client, 'staff_profiles');
    const studentSummary = await backfillTable(client, 'student_profiles');

    await client.query('COMMIT');

    console.log('[BackfillPasswordHashes] Completed safely:', {
      staff: staffSummary,
      students: studentSummary,
    });

    if (staffSummary.flaggedInvalidRows > 0 || studentSummary.flaggedInvalidRows > 0) {
      console.warn(
        '[BackfillPasswordHashes] WARNING: Some users still lack valid bcrypt password_hash values; inspect and reset via admin before dropping login_password.'
      );
    }
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[BackfillPasswordHashes] Failed and rolled back:', error);
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runPasswordBackfill()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async () => {
      await pool.end();
      process.exit(1);
    });
}
